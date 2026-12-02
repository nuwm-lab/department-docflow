import { describe, expect, it } from 'vitest';
import { buildTelegramMessage, excerpt } from './telegram';

const fields = {
  type: 'Оголошення',
  number: '',
  documentDate: '2026-11-11',
  from: 'Відділ зв’язків з громадськістю',
  summary: 'Дебати кандидатів на посаду ректора НУВГП',
  note: '',
};

describe('buildTelegramMessage', () => {
  it('тип, дата, від кого, зміст, текст і посилання', () => {
    const msg = buildTelegramMessage({
      fields,
      text: 'Запрошуємо на дебати <12 листопада> & обговорення.',
      folderUrl: 'https://drive.google.com/drive/folders/abc',
      attachmentCount: 0,
    });
    expect(msg).toContain('📄 <b>Оголошення від 11.11.2026</b>');
    expect(msg).toContain('Від: Відділ зв’язків з громадськістю');
    expect(msg).toContain('<b>Дебати кандидатів на посаду ректора НУВГП</b>');
    expect(msg).toContain('Запрошуємо на дебати &lt;12 листопада&gt; &amp; обговорення.');
    expect(msg).toContain('<a href="https://drive.google.com/drive/folders/abc">Відкрити документ на Диску</a>');
    expect(msg).not.toContain('додатків');
  });

  it('номер і кількість додатків; без тексту', () => {
    const msg = buildTelegramMessage({
      fields: { ...fields, type: 'Наказ', number: '15-к', note: 'до відома' },
      text: '',
      folderUrl: 'https://x',
      attachmentCount: 2,
    });
    expect(msg).toContain('<b>Наказ № 15-к від 11.11.2026</b>');
    // Примітка (напр. «Вих. 27.11.2026 № 38-602/1166») — для реєстру, не для каналу.
    expect(msg).not.toContain('Примітка');
    expect(msg).not.toContain('до відома');
    expect(msg).toContain('(додатків: 2)');
  });
});

describe('excerpt', () => {
  it('стискає порожні рядки й обрізає по слову', () => {
    expect(excerpt('а\n\n\n\nб')).toBe('а\n\nб');
    const long = 'слово '.repeat(300);
    const e = excerpt(long, 100);
    expect(e.length).toBeLessThanOrEqual(101);
    expect(e.endsWith('слово…')).toBe(true);
  });
});
