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

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 45_000;

/** Помилка HTTP від Gemini: статус потрібен, щоб вирішити, чи пробувати інший спосіб запиту. */
class GeminiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function describe(status: number, message: string): string {
  const detail = message ? ` (${message.slice(0, 200)})` : '';
  if (status === 400 && /api key/i.test(message)) return `ключ недійсний${detail}`;
  if (status === 401 || status === 403) return `ключ не має доступу до Gemini API${detail}`;
  if (status === 404) return `модель не знайдено — перевірте назву моделі в налаштуваннях${detail}`;
  if (status === 429) return `вичерпано ліміт запитів${detail}`;
  if (status >= 500) return `помилка на боці Google ${status}${detail}`;
  return `помилка ${status}${detail}`;
}

/** Текст відповіді: Interactions API (steps → model_output) або generateContent (candidates → parts). */
export function extractText(data: unknown): string {
  const d = data as {
    steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
    output_text?: string;
    outputs?: { text?: string }[];
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  };
  const fromSteps = (d.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .map((c) => c.text ?? '')
    .join('');
  const fromCandidates = (d.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('');
  return fromSteps || d.output_text || (d.outputs ?? []).map((o) => o.text ?? '').join('') || fromCandidates;
}

async function post(key: string, url: string, body: unknown): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new GeminiError(0, controller.signal.aborted ? 'Gemini не відповів вчасно' : 'немає зв’язку з Gemini');
  } finally {
    clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new GeminiError(res.status, describe(res.status, data.error?.message ?? res.statusText));
  const text = extractText(data);
  if (!text) throw new GeminiError(200, 'Gemini повернув порожню відповідь');
  return text;
}

/**
 * Спершу Interactions API (новий), а якщо він не прийняв запит (помилка, крім ключа й ліміту) —
 * класичний generateContent: структуру JSON там задає інструкція, відповідь однаково перевіряється.
 */
async function callGemini(key: string, model: string, system: string, input: string, schema: unknown): Promise<string> {
  try {
    return await post(key, `${BASE}/interactions`, {
      model,
      system_instruction: system,
      input,
      response_format: { type: 'text', mime_type: 'application/json', schema },
    });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 0;
    if (status === 401 || status === 403 || status === 429 || (status === 400 && /ключ/.test(String(err)))) throw err;
    try {
      return await post(key, `${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        systemInstruction: { parts: [{ text: `${system}
Схема відповіді (JSON Schema): ${JSON.stringify(schema)}` }] },
        contents: [{ role: 'user', parts: [{ text: input }] }],
        generationConfig: { responseMimeType: 'application/json' },
      });
    } catch (err2) {
      throw new Error(`${err instanceof Error ? err.message : String(err)}; запасний запит: ${err2 instanceof Error ? err2.message : String(err2)}`);
    }
  }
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
