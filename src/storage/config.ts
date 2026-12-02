// Спільні налаштування кафедри: файл _config.json у кореневій папці (тій, що вказана в налаштуваннях розширення).
// Розбір і перевірка — без звернень до Google (чисті функції, покриті тестами).

export const CONFIG_FILE_NAME = '_config.json';

/** Правило автоматичного визначення типу документа. */
export interface ClassificationRule {
  type: string;
  /** Ключові слова в темі (без урахування регістру). */
  subjectContains?: string[];
  /** Ключові слова в тілі листа. */
  bodyContains?: string[];
  /** Домени відправника: «mon.gov.ua» спрацює й для «osvita.mon.gov.ua». */
  fromDomains?: string[];
  /** Точні адреси відправника. */
  fromAddresses?: string[];
}

/** Тема для колонки «Теми» реєстру: ставиться, якщо в документі є ключове слово. */
export interface TopicRule {
  /** Назва теми в реєстрі, напр. «Олімпіади». */
  name: string;
  /** Корені слів без урахування регістру: «олімпіад» знайде й «олімпіади», й «олімпіаді». */
  keywords: string[];
}

/** Бот і канал для повідомлень про нові документи. */
export interface TelegramSettings {
  /** Токен від @BotFather, «123456789:AA…». */
  botToken: string;
  /** Канал чи група: «@назва» або числовий ID «-100…». */
  chatId: string;
  /** Тема в групі з темами («News»): message_thread_id; null — загальний чат / канал. */
  topicId: number | null;
}

/**
 * Посилання на тему чи повідомлення в ній → група й тема:
 * «https://t.me/c/1234567890/5» або «…/c/1234567890/5/123» → { chatId: "-1001234567890", topicId: 5 };
 * «https://t.me/kafedra/5/123» → { chatId: "@kafedra", topicId: 5 }.
 * Також «…/c/1234567890/123?thread=5» (так копіює Telegram Desktop) і «tg://privatepost?channel=…&post=…&thread=5».
 * Посилання шукається будь-де в рядку (зайві пробіли, лапки, дужки не заважають).
 */
export function parseTelegramLink(link: string): { chatId: string; topicId: number } | null {
  const s = link.normalize('NFKC');
  const thread = s.match(/[?&](?:thread|topic)=(\d+)/i)?.[1];
  const tg = s.match(/tg:\/\/privatepost\?\S*?channel=(\d+)/i);
  if (tg && thread) return { chatId: `-100${tg[1]}`, topicId: Number(thread) };
  const priv = s.match(/t\.me\/c\/(\d+)\/(\d+)(?:\/(\d+))?/i);
  if (priv) return { chatId: `-100${priv[1]}`, topicId: Number(thread ?? priv[2]) };
  const pub = s.match(/t\.me\/([A-Za-z]\w{3,})\/(\d+)(?:\/(\d+))?/i);
  if (pub) return { chatId: `@${pub[1]}`, topicId: Number(thread ?? pub[2]) };
  return null;
}

export interface DocflowConfig {
  /** Назва папки поточного навчального року; null — визначати за датою. */
  currentYearFolder: string | null;
  /**
   * Підпапка в папці року, куди зберігати документи й реєстр, напр. «05. Вхідна документація».
   * null — просто в папку року. Якщо задано, папку року розширення не створює (її копіюють зі зразка).
   */
  incomingFolder: string | null;
  documentTypes: string[];
  rules: ClassificationRule[];
  folderNameTemplate: string;
  bodyFormat: 'markdown';
  alsoSavePdf: boolean;
  /** Шукати дублікати й у реєстрі попереднього року (листи кінця серпня). */
  checkPreviousYear: boolean;
  /** null — кнопки «Зберегти й повідомити в Telegram» немає. */
  telegram: TelegramSettings | null;
  /** Теми для реєстру; порожньо — блоку «Теми» у вікні збереження немає. */
  topics: TopicRule[];
}

export const FALLBACK_TYPE = 'Інше';

export const DEFAULT_CONFIG: DocflowConfig = {
  currentYearFolder: null,
  incomingFolder: null,
  documentTypes: ['Наказ', 'Розпорядження', 'Вхідний лист', 'Службова записка', 'Протокол', FALLBACK_TYPE],
  rules: [
    { type: 'Наказ', subjectContains: ['наказ'] },
    { type: 'Розпорядження', subjectContains: ['розпорядження'] },
  ],
  folderNameTemplate: '{date}_{type}_№{number}_{summary}',
  bodyFormat: 'markdown',
  alsoSavePdf: false,
  checkPreviousYear: true,
  telegram: null,
  topics: [],
};

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export interface ParsedConfig {
  config: DocflowConfig;
  /** Некритичні зауваження (невідомі поля тощо) — показуються на сторінці налаштувань. */
  warnings: string[];
}

const KNOWN_KEYS = new Set<string>([...Object.keys(DEFAULT_CONFIG)]);
const RULE_LIST_KEYS = ['subjectContains', 'bodyContains', 'fromDomains', 'fromAddresses'] as const;
const TEMPLATE_PLACEHOLDERS = ['{date}', '{type}', '{number}', '{summary}'];

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

const clean = (list: string[]) => [...new Set(list.map((s) => s.trim()).filter(Boolean))];

/**
 * Розбирає текст _config.json. Відсутні поля беруться зі значень за замовчуванням.
 * Кидає ConfigError з поясненням українською, якщо файл пошкоджено.
 */
export function parseConfig(text: string): ParsedConfig {
  const warnings: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch (err) {
    throw new ConfigError(`Файл ${CONFIG_FILE_NAME} пошкоджено — це не коректний JSON (${(err as Error).message}).`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ConfigError(`Файл ${CONFIG_FILE_NAME} має містити об’єкт { … }.`);
  }
  const obj = raw as Record<string, unknown>;
  const config: DocflowConfig = structuredClone(DEFAULT_CONFIG);

  for (const key of Object.keys(obj)) {
    if (!KNOWN_KEYS.has(key)) warnings.push(`Невідоме поле «${key}» — його пропущено.`);
  }

  const folderNames = [
    ['currentYearFolder', '"2026-2027"'],
    ['incomingFolder', '"05. Вхідна документація"'],
  ] as const;
  for (const [key, example] of folderNames) {
    if (!(key in obj)) continue;
    const v = obj[key];
    if (v === null || (typeof v === 'string' && !v.trim())) config[key] = null;
    else if (typeof v === 'string') config[key] = v.trim();
    else throw new ConfigError(`Поле «${key}» має бути рядком, наприклад ${example}.`);
  }

  if ('documentTypes' in obj) {
    if (!isStringArray(obj.documentTypes) || clean(obj.documentTypes).length === 0) {
      throw new ConfigError('Поле «documentTypes» має бути непорожнім списком рядків.');
    }
    config.documentTypes = clean(obj.documentTypes);
  }
  if (!config.documentTypes.includes(FALLBACK_TYPE)) config.documentTypes.push(FALLBACK_TYPE);

  if ('rules' in obj) {
    if (!Array.isArray(obj.rules)) throw new ConfigError('Поле «rules» має бути списком правил.');
    config.rules = obj.rules.map((r, i) => parseRule(r, i + 1, config.documentTypes, warnings));
  } else {
    config.rules = config.rules.filter((r) => config.documentTypes.includes(r.type));
  }

  if ('folderNameTemplate' in obj) {
    const v = obj.folderNameTemplate;
    if (typeof v !== 'string' || !v.trim()) {
      throw new ConfigError('Поле «folderNameTemplate» має бути непорожнім рядком.');
    }
    if (!TEMPLATE_PLACEHOLDERS.some((p) => v.includes(p))) {
      throw new ConfigError(
        `Шаблон «folderNameTemplate» не містить жодного з полів ${TEMPLATE_PLACEHOLDERS.join(', ')}.`,
      );
    }
    config.folderNameTemplate = v.trim();
  }

  if ('bodyFormat' in obj && obj.bodyFormat !== 'markdown') {
    warnings.push('Підтримується лише bodyFormat "markdown" — використано його.');
  }

  for (const key of ['alsoSavePdf', 'checkPreviousYear'] as const) {
    if (key in obj) {
      if (typeof obj[key] !== 'boolean') throw new ConfigError(`Поле «${key}» має бути true або false.`);
      config[key] = obj[key];
    }
  }

  // Помилка в блоці Telegram не має зупиняти збереження документів — лише вимикає Telegram.
  if ('telegram' in obj) {
    try {
      config.telegram = parseTelegram(obj.telegram);
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      warnings.push(`${err.message} Повідомлення в Telegram вимкнено, доки це не виправлено.`);
    }
  }
  if ('topics' in obj) config.topics = parseTopics(obj.topics, warnings);

  return { config, warnings };
}

function parseTopics(v: unknown, warnings: string[]): TopicRule[] {
  if (!Array.isArray(v)) {
    throw new ConfigError('Поле «topics» має бути списком { "name": "Олімпіади", "keywords": ["олімпіад", …] }.');
  }
  return v.map((t, i) => {
    const n = i + 1;
    if (typeof t !== 'object' || t === null || Array.isArray(t)) {
      throw new ConfigError(`Тема №${n} у «topics» має бути об’єктом { "name": …, "keywords": […] }.`);
    }
    const obj = t as Record<string, unknown>;
    if (typeof obj.name !== 'string' || !obj.name.trim()) {
      throw new ConfigError(`Тема №${n} у «topics» не має поля «name».`);
    }
    const name = obj.name.trim();
    const kw = typeof obj.keywords === 'string' ? [obj.keywords] : obj.keywords;
    if (kw !== undefined && !isStringArray(kw)) {
      throw new ConfigError(`Тема «${name}»: «keywords» має бути списком рядків.`);
    }
    const keywords = clean(kw ?? []).map((k) => k.toLowerCase());
    if (!keywords.length) warnings.push(`Тема «${name}» не має ключових слів — її можна вибрати лише вручну.`);
    return { name, keywords };
  });
}

const TELEGRAM_EXAMPLE = '{ "botToken": "123456789:AA…", "chatId": "@назва_каналу" }';

function parseTelegram(v: unknown): TelegramSettings | null {
  if (v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) {
    throw new ConfigError(`Поле «telegram» має бути об’єктом ${TELEGRAM_EXAMPLE}.`);
  }
  const obj = v as Record<string, unknown>;
  const botToken = typeof obj.botToken === 'string' ? obj.botToken.trim() : '';
  let chatId = typeof obj.chatId === 'number' ? String(obj.chatId) : typeof obj.chatId === 'string' ? obj.chatId.trim() : '';
  let topicId: number | null = null;

  // «topicLink» — посилання на тему (або повідомлення в ній), з якого беремо і групу, і тему.
  if (typeof obj.topicLink === 'string' && obj.topicLink.trim()) {
    const parsed = parseTelegramLink(obj.topicLink.trim());
    if (!parsed) {
      throw new ConfigError(
        `«telegram.topicLink» має бути посиланням на тему чи повідомлення в ній, напр. "https://t.me/c/1234567890/5". ` +
          `Зараз там: «${obj.topicLink.trim().slice(0, 80)}».`,
      );
    }
    chatId ||= parsed.chatId;
    topicId = parsed.topicId;
  }
  if ('topicId' in obj && obj.topicId !== null && obj.topicId !== '') {
    const n = Number(obj.topicId);
    if (!Number.isInteger(n) || n <= 0) throw new ConfigError('«telegram.topicId» має бути числом — номером теми в групі.');
    topicId = n;
  }

  // Порожній блок — Telegram ще не налаштовано (зручно тримати заготовку в файлі).
  if (!botToken && !chatId) return null;
  if (!/^\d+:[\w-]{30,}$/.test(botToken)) {
    throw new ConfigError('«telegram.botToken» має бути токеном від @BotFather, наприклад "123456789:AAH…".');
  }
  if (!/^(@\w{4,}|-?\d+)$/.test(chatId)) {
    throw new ConfigError(
      '«telegram.chatId» має бути назвою "@назва" або числовим ID "-100…" (або задайте "topicLink" — посилання на тему).',
    );
  }
  return { botToken, chatId, topicId };
}

function parseRule(r: unknown, n: number, types: string[], warnings: string[]): ClassificationRule {
  if (typeof r !== 'object' || r === null || Array.isArray(r)) {
    throw new ConfigError(`Правило №${n} у «rules» має бути об’єктом { "type": …, … }.`);
  }
  const obj = r as Record<string, unknown>;
  if (typeof obj.type !== 'string' || !obj.type.trim()) {
    throw new ConfigError(`Правило №${n} у «rules» не має поля «type».`);
  }
  const rule: ClassificationRule = { type: obj.type.trim() };
  if (!types.includes(rule.type)) {
    warnings.push(`Правило №${n}: тип «${rule.type}» відсутній у documentTypes.`);
  }

  let hasCondition = false;
  for (const key of RULE_LIST_KEYS) {
    if (!(key in obj)) continue;
    const v = obj[key];
    const list = typeof v === 'string' ? [v] : v;
    if (!isStringArray(list)) {
      throw new ConfigError(`Правило №${n}: поле «${key}» має бути списком рядків.`);
    }
    const values = clean(list).map((s) => s.toLowerCase());
    if (values.length) {
      rule[key] = values;
      hasCondition = true;
    }
  }
  if (!hasCondition) warnings.push(`Правило №${n} (${rule.type}) не має жодної умови — воно не спрацює.`);
  return rule;
}
