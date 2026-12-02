// Gemini API (Interactions API) — напряму з розширення, без сервера.
// Ключів може бути кілька: якщо один не спрацював (ліміт, недійсний, збій) — пробуємо наступний.
import {
  AI_SYSTEM,
  aiSchema,
  buildAiPrompt,
  maskKey,
  parseAiSuggestion,
  type AiInput,
  type AiSuggestion,
} from '../../storage/ai';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TIMEOUT_MS = 45_000;

function describe(status: number, message: string): string {
  if (status === 400 && /api key/i.test(message)) return 'ключ недійсний';
  if (status === 401 || status === 403) return 'ключ не має доступу до Gemini API';
  if (status === 404) return 'модель не знайдено (перевірте назву моделі в налаштуваннях)';
  if (status === 429) return 'вичерпано ліміт запитів';
  if (status >= 500) return 'тимчасова помилка Google';
  return `помилка ${status}: ${message}`;
}

/** Текст відповіді: кроки model_output → content[].text (інші форми — про всяк випадок). */
export function extractText(data: unknown): string {
  const d = data as {
    steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
    output_text?: string;
    outputs?: { text?: string }[];
  };
  const fromSteps = (d.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .map((c) => c.text ?? '')
    .join('');
  return fromSteps || d.output_text || (d.outputs ?? []).map((o) => o.text ?? '').join('');
}

async function callGemini(key: string, model: string, system: string, input: string, schema: unknown): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        model,
        system_instruction: system,
        input,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    throw new Error(controller.signal.aborted ? 'Gemini не відповів вчасно' : 'немає зв’язку з Gemini');
  } finally {
    clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new Error(describe(res.status, data.error?.message ?? res.statusText));
  const text = extractText(data);
  if (!text) throw new Error('Gemini повернув порожню відповідь');
  return text;
}

export interface AiResult {
  suggestion: AiSuggestion;
  /** Який ключ спрацював (замаскований) — для підказки у вікні. */
  usedKey: string;
}

/** Підказки для документа: ключі по черзі, доки один не спрацює. */
export async function suggestWithGemini(keys: string[], model: string, input: AiInput): Promise<AiResult> {
  if (!keys.length) throw new Error('Ключі Gemini не задано в налаштуваннях розширення.');
  const errors: string[] = [];
  for (const key of keys) {
    try {
      const raw = await callGemini(key, model, AI_SYSTEM, buildAiPrompt(input), aiSchema(input));
      return { suggestion: parseAiSuggestion(raw, input), usedKey: maskKey(key) };
    } catch (err) {
      errors.push(`${maskKey(key)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`Жоден ключ Gemini не спрацював — ${errors.join('; ')}`);
}

/** «Перевірити ключі» на сторінці налаштувань: короткий запит кожним ключем. */
export async function testGeminiKeys(keys: string[], model: string): Promise<{ key: string; ok: boolean; detail: string }[]> {
  const schema = { type: 'object', properties: { ok: { type: 'string' } }, required: ['ok'] };
  return Promise.all(
    keys.map(async (key) => {
      try {
        await callGemini(key, model, 'Відповідай JSON.', 'Поверни {"ok": "так"}', schema);
        return { key: maskKey(key), ok: true, detail: `працює (${model})` };
      } catch (err) {
        return { key: maskKey(key), ok: false, detail: err instanceof Error ? err.message : String(err) };
      }
    }),
  );
}
