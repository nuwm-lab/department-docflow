// Підказки ШІ (Gemini) у вікні збереження: тип, теми, короткий зміст, текст для Telegram.
// Тут — чисті функції: запит (інструкція, схема відповіді) і перевірка відповіді. Покриті тестами.
// Сам виклик API — у background/api/gemini.ts.
import type { TopicRule } from './config';

/** Модель за замовчуванням: дешева й швидка, з безкоштовним тарифом. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

/** Скільки символів тексту документа надсилати (довгі листи обрізаються — про це сказано в запиті). */
export const AI_TEXT_LIMIT = 20_000;

export interface AiInput {
  subject: string;
  from: string;
  text: string;
  attachmentNames: string[];
  documentTypes: string[];
  topics: TopicRule[];
  /** Чи потрібен текст для Telegram (канал налаштовано). */
  wantTelegram: boolean;
}

export interface AiSuggestion {
  /** Порожньо — ШІ не вибрав тип зі списку. */
  type: string;
  topics: string[];
  summary: string;
  /** Порожньо — не просили або ШІ не написав. */
  telegram: string;
}

export const AI_SYSTEM =
  'Ти допомагаєш секретарю кафедри українського університету реєструвати вхідні документи ' +
  '(накази, розпорядження, листи, оголошення). Відповідай лише JSON за заданою схемою, українською мовою.';

/** JSON Schema відповіді; переліки обмежують тип і теми значеннями з _config.json. */
export function aiSchema(input: AiInput): Record<string, unknown> {
  const topicNames = input.topics.map((t) => t.name);
  return {
    type: 'object',
    properties: {
      type: { type: 'string', enum: input.documentTypes },
      topics: { type: 'array', items: topicNames.length ? { type: 'string', enum: topicNames } : { type: 'string' } },
      summary: { type: 'string' },
      telegram: { type: 'string' },
    },
    required: ['type', 'topics', 'summary', 'telegram'],
  };
}

export function buildAiPrompt(input: AiInput): string {
  const truncated = input.text.length > AI_TEXT_LIMIT;
  const text = truncated ? input.text.slice(0, AI_TEXT_LIMIT) : input.text;
  const topics = input.topics.length
    ? input.topics.map((t) => `- ${t.name}${t.keywords.length ? ` (наприклад: ${t.keywords.join(', ')})` : ''}`).join('\n')
    : '(тем немає — поверни порожній список)';

  return [
    'Визнач для документа нижче:',
    `1. type — один тип зі списку: ${input.documentTypes.join('; ')}. Якщо жоден не підходить — «Інше».`,
    '2. topics — теми зі списку нижче, яких документ справді стосується (за ними кафедра потім збирає докази для ' +
      'акредитації освітньої програми). Можна кілька або жодної. Нових тем не вигадуй; ключові слова в дужках — лише приклади.',
    topics,
    '3. summary — короткий зміст для реєстру й назви папки: до 120 символів, як заголовок, без дати й номера документа.',
    input.wantTelegram
      ? '4. telegram — повідомлення для викладачів кафедри в Telegram-каналі: 2–4 короткі речення простою мовою — що це, ' +
        'кого стосується, що зробити й до якої дати (якщо в документі є). Без привітань, емодзі, посилань і заголовка.'
      : '4. telegram — порожній рядок.',
    '',
    '--- ДОКУМЕНТ ---',
    `Від кого: ${input.from || 'невідомо'}`,
    `Тема: ${input.subject || '(без теми)'}`,
    `Вкладення: ${input.attachmentNames.length ? input.attachmentNames.join('; ') : 'немає'}`,
    'Текст:',
    text.trim() || '(без тексту)',
    truncated ? `\n(текст обрізано: показано перші ${AI_TEXT_LIMIT} символів)` : '',
  ].join('\n');
}

/** Відповідь ШІ → підказки; усе, чого немає в списках з _config.json, відкидається. */
export function parseAiSuggestion(raw: string, input: AiInput): AiSuggestion {
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new Error('ШІ повернув відповідь не у форматі JSON.');
  }
  if (typeof data !== 'object' || data === null) throw new Error('ШІ повернув порожню відповідь.');
  const d = data as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const names = new Set(input.topics.map((t) => t.name));
  const type = str(d.type, 100);
  return {
    type: input.documentTypes.includes(type) ? type : '',
    topics: Array.isArray(d.topics) ? [...new Set(d.topics.filter((t): t is string => typeof t === 'string' && names.has(t)))] : [],
    summary: str(d.summary, 200),
    telegram: input.wantTelegram && typeof d.telegram === 'string' ? d.telegram.trim().slice(0, 1500) : '',
  };
}

/** Ключі з текстового поля налаштувань: по одному в рядку, без порожніх і повторів. */
export const parseKeyList = (text: string) => [...new Set(text.split(/[\s,;]+/).map((k) => k.trim()).filter(Boolean))];

/** «AIzaSy…x7Qk» — щоб показати, який ключ спрацював, не розкриваючи його. */
export const maskKey = (key: string) => (key.length > 10 ? `${key.slice(0, 6)}…${key.slice(-4)}` : '…');
