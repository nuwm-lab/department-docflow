import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_CONFIG, FALLBACK_TYPE, parseConfig } from './config';

describe('topics', () => {
  it('теми з ключовими словами', () => {
    const { config, warnings } = parseConfig(
      JSON.stringify({
        topics: [
          { name: ' Олімпіади ', keywords: ['Олімпіад', ' конкурс', ''] },
          { name: 'Кадри', keywords: [] },
        ],
      }),
    );
    expect(config.topics).toEqual([
      { name: 'Олімпіади', keywords: ['олімпіад', 'конкурс'] },
      { name: 'Кадри', keywords: [] },
    ]);
    expect(warnings.join(' ')).toMatch(/Кадри/);
    expect(parseConfig('{}').config.topics).toEqual([]);
  });
  it('помилки', () => {
    expect(() => parseConfig('{"topics": {}}')).toThrow(ConfigError);
    expect(() => parseConfig('{"topics": [{"keywords": ["x"]}]}')).toThrow(/name/);
    expect(() => parseConfig('{"topics": [{"name": "x", "keywords": [1]}]}')).toThrow(/keywords/);
  });
});

describe('telegram', () => {
  const token = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';
  it('за замовчуванням вимкнено, порожня заготовка — теж', () => {
    expect(parseConfig('{}').config.telegram).toBeNull();
    expect(parseConfig('{"telegram": {"botToken": "", "chatId": ""}}').config.telegram).toBeNull();
  });
  it('бот і канал', () => {
    const t = parseConfig(JSON.stringify({ telegram: { botToken: ` ${token} `, chatId: '@ipz_news' } })).config.telegram;
    expect(t).toEqual({ botToken: token, chatId: '@ipz_news', topicId: null });
    expect(parseConfig(JSON.stringify({ telegram: { botToken: token, chatId: -1001234567890 } })).config.telegram?.chatId).toBe(
      '-1001234567890',
    );
  });
  it('група з темами: посилання на тему або повідомлення в ній', () => {
    const tg = (extra: Record<string, unknown>) => parseConfig(JSON.stringify({ telegram: { botToken: token, ...extra } })).config.telegram;
    expect(tg({ topicLink: 'https://t.me/c/1234567890/5' })).toEqual({ botToken: token, chatId: '-1001234567890', topicId: 5 });
    expect(tg({ topicLink: 'https://t.me/c/1234567890/5/123' })?.topicId).toBe(5);
    expect(tg({ topicLink: 'https://t.me/c/4347184265/9/12' })).toMatchObject({ chatId: '-1004347184265', topicId: 9 });
    expect(tg({ topicLink: 'https://t.me/c/4347184265/12?thread=9' })?.topicId).toBe(9);
    expect(tg({ topicLink: ' <https://t.me/c/4347184265/9/12> ' })?.topicId).toBe(9);
    expect(tg({ topicLink: 'tg://privatepost?channel=4347184265&post=12&thread=9' })).toMatchObject({ chatId: '-1004347184265', topicId: 9 });
    expect(tg({ topicLink: 'https://t.me/kafedra_ipz/7/42' })).toMatchObject({ chatId: '@kafedra_ipz', topicId: 7 });
    expect(tg({ chatId: '-1001234567890', topicId: 5 })?.topicId).toBe(5);
    const warn = (extra: Record<string, unknown>) =>
      parseConfig(JSON.stringify({ telegram: { botToken: token, ...extra } })).warnings.join(' ');
    expect(tg({ topicLink: 'https://example.com' })).toBeNull();
    expect(warn({ topicLink: 'https://example.com' })).toMatch(/topicLink.*Зараз там: «https:\/\/example\.com».*вимкнено/);
    expect(warn({ chatId: '-100123', topicId: 'News' })).toMatch(/topicId/);
  });

  it('помилки', () => {
    // Помилки Telegram — попередження, а не зупинка: решта налаштувань працює.
    const bad = (telegram: unknown) => parseConfig(JSON.stringify({ telegram, incomingFolder: '05. Вхідна' }));
    expect(bad('x').config.telegram).toBeNull();
    expect(bad('x').config.incomingFolder).toBe('05. Вхідна');
    expect(bad({ botToken: 'abc', chatId: '@ipz_news' }).warnings.join(' ')).toMatch(/botToken/);
    expect(bad({ botToken: token, chatId: 'ipz' }).warnings.join(' ')).toMatch(/chatId/);
  });
});

describe('parseConfig', () => {
  it('приклад із ТЗ розбирається без зауважень', () => {
    const text = JSON.stringify({
      currentYearFolder: '2026-2027',
      documentTypes: ['Наказ', 'Розпорядження', 'Вхідний лист', 'Службова записка', 'Протокол', 'Інше'],
      rules: [
        { type: 'Наказ', subjectContains: ['наказ'] },
        { type: 'Розпорядження', subjectContains: ['розпорядження'] },
        { type: 'Вхідний лист', fromDomains: ['mon.gov.ua'] },
      ],
      folderNameTemplate: '{date}_{type}_№{number}_{summary}',
      bodyFormat: 'markdown',
      alsoSavePdf: false,
    });
    const { config, warnings } = parseConfig(text);
    expect(warnings).toEqual([]);
    expect(config.currentYearFolder).toBe('2026-2027');
    expect(config.rules).toHaveLength(3);
    expect(config.rules[2]).toEqual({ type: 'Вхідний лист', fromDomains: ['mon.gov.ua'] });
  });

  it('порожній об’єкт — значення за замовчуванням', () => {
    const { config } = parseConfig('{}');
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it('прибирає BOM на початку файлу', () => {
    expect(parseConfig('﻿{"currentYearFolder":"2025-2026"}').config.currentYearFolder).toBe('2025-2026');
  });

  it('порожній currentYearFolder — визначати за датою', () => {
    expect(parseConfig('{"currentYearFolder":""}').config.currentYearFolder).toBeNull();
  });

  it('incomingFolder — назва підпапки року; порожній — null', () => {
    expect(parseConfig('{"incomingFolder":" 05. Вхідна документація "}').config.incomingFolder).toBe(
      '05. Вхідна документація',
    );
    expect(parseConfig('{"incomingFolder":""}').config.incomingFolder).toBeNull();
    expect(parseConfig('{}').config.incomingFolder).toBeNull();
    expect(() => parseConfig('{"incomingFolder":5}')).toThrow(/incomingFolder/);
  });

  it('завжди додає тип «Інше»', () => {
    const { config } = parseConfig('{"documentTypes":["Наказ"]}');
    expect(config.documentTypes).toEqual(['Наказ', FALLBACK_TYPE]);
  });

  it('ключові слова правил — у нижньому регістрі, рядок замість списку допускається', () => {
    const { config } = parseConfig('{"rules":[{"type":"Наказ","subjectContains":"НАКАЗ"}]}');
    expect(config.rules[0].subjectContains).toEqual(['наказ']);
  });

  it('невідомі поля й правила без умов — зауваження, не помилка', () => {
    const { warnings } = parseConfig('{"foo":1,"rules":[{"type":"Наказ"}]}');
    expect(warnings).toHaveLength(2);
  });

  it('пошкоджений JSON — ConfigError з поясненням', () => {
    expect(() => parseConfig('{"currentYearFolder": "2026-2027",}')).toThrow(ConfigError);
    expect(() => parseConfig('{"currentYearFolder": ')).toThrow(/пошкоджено/);
  });

  it('неправильні типи полів — ConfigError', () => {
    expect(() => parseConfig('[]')).toThrow(ConfigError);
    expect(() => parseConfig('{"currentYearFolder":2026}')).toThrow(/currentYearFolder/);
    expect(() => parseConfig('{"documentTypes":[]}')).toThrow(/documentTypes/);
    expect(() => parseConfig('{"rules":[{"subjectContains":["x"]}]}')).toThrow(/type/);
    expect(() => parseConfig('{"alsoSavePdf":"так"}')).toThrow(/alsoSavePdf/);
    expect(() => parseConfig('{"folderNameTemplate":"без полів"}')).toThrow(/folderNameTemplate/);
  });
});
