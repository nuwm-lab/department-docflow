import { describe, expect, it } from 'vitest';
import { extractText } from '../background/api/gemini';
import { aiSchema, buildAiPrompt, maskKey, parseAiSuggestion, parseKeyList, type AiInput } from './ai';
import { buildTelegramMessage } from './telegram';

const input: AiInput = {
  subject: 'Запрошення на Всеукраїнський етап студентських змагань з програмування',
  from: 'МОН України',
  text: 'Просимо забезпечити участь команд до 20 грудня 2026 року.',
  attachmentNames: ['Положення.pdf'],
  documentTypes: ['Наказ', 'Вхідний лист', 'Оголошення', 'Інше'],
  topics: [
    { name: 'Олімпіади й конкурси (К4)', keywords: ['олімпіад', 'конкурс'] },
    { name: 'Відрядження', keywords: ['відрядженн'] },
  ],
  wantTelegram: true,
};

describe('запит до Gemini', () => {
  it('схема обмежує тип і теми списками з _config.json', () => {
    const s = aiSchema(input) as { properties: Record<string, { enum?: string[]; items?: { enum?: string[] } }> };
    expect(s.properties.type.enum).toEqual(input.documentTypes);
    expect(s.properties.topics.items?.enum).toEqual(['Олімпіади й конкурси (К4)', 'Відрядження']);
  });

  it('у запиті є типи, теми, документ; без Telegram — порожній рядок', () => {
    const p = buildAiPrompt(input);
    expect(p).toContain('Наказ; Вхідний лист; Оголошення; Інше');
    expect(p).toContain('- Олімпіади й конкурси (К4) (наприклад: олімпіад, конкурс)');
    expect(p).toContain('Вкладення: Положення.pdf');
    expect(p).toContain('Просимо забезпечити участь');
    expect(buildAiPrompt({ ...input, wantTelegram: false })).toContain('4. telegram — порожній рядок.');
  });

  it('довгий текст обрізається з поміткою', () => {
    expect(buildAiPrompt({ ...input, text: 'а'.repeat(25_000) })).toContain('текст обрізано');
  });
});

describe('parseAiSuggestion', () => {
  it('відкидає невідомі тип і теми', () => {
    const s = parseAiSuggestion(
      JSON.stringify({
        type: 'Запрошення',
        topics: ['Олімпіади й конкурси (К4)', 'Вигадана тема', 'Олімпіади й конкурси (К4)'],
        summary: '  Всеукраїнський етап   змагань з програмування ',
        telegram: 'До 20 грудня треба подати команди.',
      }),
      input,
    );
    expect(s).toEqual({
      type: '',
      topics: ['Олімпіади й конкурси (К4)'],
      summary: 'Всеукраїнський етап змагань з програмування',
      telegram: 'До 20 грудня треба подати команди.',
    });
  });

  it('JSON у блоці ```json', () => {
    expect(parseAiSuggestion('```json\n{"type":"Оголошення","topics":[],"summary":"x","telegram":""}\n```', input).type).toBe(
      'Оголошення',
    );
  });

  it('не JSON — зрозуміла помилка', () => {
    expect(() => parseAiSuggestion('Ось відповідь:', input)).toThrow(/JSON/);
  });
});

describe('відповідь Interactions API', () => {
  it('текст із кроків model_output', () => {
    expect(
      extractText({
        steps: [
          { type: 'user_input', content: [{ type: 'text', text: 'питання' }] },
          { type: 'model_output', content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] },
        ],
      }),
    ).toBe('{"a":1}');
    expect(extractText({ output_text: '{}' })).toBe('{}');
    expect(
      extractText({ candidates: [{ content: { parts: [{ text: 'думаю…', thought: true }, { text: '{"b":2}' }] } }] }),
    ).toBe('{"b":2}');
  });
});

describe('допоміжне', () => {
  it('ключі з поля налаштувань', () => {
    expect(parseKeyList(' AIzaA \n\nAIzaB, AIzaA\n')).toEqual(['AIzaA', 'AIzaB']);
  });
  it('маскування ключа', () => {
    expect(maskKey('AIzaSyD-1234567890abcdQk7x')).toBe('AIzaSy…Qk7x');
  });
  it('Telegram: власний текст замість початку листа', () => {
    const msg = buildTelegramMessage({
      fields: { type: 'Вхідний лист', number: '', documentDate: '2026-12-01', from: 'МОН', summary: 'Змагання', note: '' },
      text: 'Довгий офіційний текст листа…',
      folderUrl: 'https://drive.google.com/x',
      attachmentCount: 1,
      body: 'До 20 грудня треба подати команди.',
    });
    expect(msg).toContain('До 20 грудня треба подати команди.');
    expect(msg).not.toContain('Довгий офіційний');
  });
});
