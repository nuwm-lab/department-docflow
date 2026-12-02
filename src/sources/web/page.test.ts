import { describe, expect, it } from 'vitest';
import { makeDraft } from '../../classify/draft';
import { DEFAULT_CONFIG } from '../../storage/config';
import { buildLetterMarkdown, markdownFileName } from '../../storage/markdown';
import { buildTelegramMessage } from '../../storage/telegram';
import { fileNameFromUrl, normalizeUrl, parseWebPage, type WebRawPage } from './page';

const raw: WebRawPage = {
  url: 'https://mon.gov.ua/news/konkurs-2027#top',
  title: 'Оголошено конкурс наукових проєктів молодих вчених',
  siteName: 'Міністерство освіти і науки України',
  html: '<p>Прийом заявок триває <b>до 15 січня 2027 року</b>.</p>',
  publishedAt: '2026-11-28T10:15:00+02:00',
  files: [
    { href: 'https://mon.gov.ua/storage/app/media/%D0%9F%D0%BE%D0%BB%D0%BE%D0%B6%D0%B5%D0%BD%D0%BD%D1%8F.pdf', text: 'Положення' },
    { href: 'https://mon.gov.ua/files/zaiavka.docx?v=2', text: 'Форма заявки' },
  ],
};
const now = new Date('2026-12-02T09:00:00Z');

describe('parseWebPage', () => {
  const doc = parseWebPage(raw, now);

  it('ключ дубліката — адреса без «#»', () => {
    expect(doc.source).toBe('web');
    expect(doc.sourceId).toBe(raw.url);
    expect(doc.messageId).toBe('web:https://mon.gov.ua/news/konkurs-2027');
    expect(doc.from.name).toBe('Міністерство освіти і науки України');
    expect(doc.publishedAt).toBe('2026-11-28T08:15:00.000Z');
  });

  it('посилання на файли — додатки', () => {
    expect(doc.attachments.map((a) => [a.filename, a.mimeType, a.linkText])).toEqual([
      ['Положення.pdf', 'application/pdf', 'Положення'],
      [
        'zaiavka.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Форма заявки',
      ],
    ]);
    expect(doc.attachments[1].downloadId).toBe(raw.files[1].href);
  });

  it('незрозуміла дата публікації — пропускається', () => {
    expect(parseWebPage({ ...raw, publishedAt: 'вчора' }, now).publishedAt).toBeUndefined();
  });
});

describe('веб-сторінка у вікні збереження', () => {
  const doc = parseWebPage(raw, now);

  it('чернетка: «Оголошення», сайт, дата публікації', () => {
    const config = { ...DEFAULT_CONFIG, documentTypes: [...DEFAULT_CONFIG.documentTypes, 'Оголошення'] };
    const d = makeDraft(doc, config);
    expect(d.type).toBe('Оголошення');
    expect(d.from).toBe('Міністерство освіти і науки України');
    expect(d.documentDate).toBe('2026-11-28');
    expect(d.summary).toContain('конкурс наукових проєктів');
  });

  it('без типу «Оголошення» і без дати публікації — «Інше» і сьогодні', () => {
    const d = makeDraft(parseWebPage({ ...raw, publishedAt: '' }, now), DEFAULT_CONFIG);
    expect(d.type).toBe('Інше');
    expect(d.documentDate).toBe('2026-12-02');
  });

  it('Сторінка.md з адресою джерела', () => {
    expect(markdownFileName(doc)).toBe('Сторінка.md');
    const md = buildLetterMarkdown(doc, ['Положення.pdf']);
    expect(md).toContain('# Оголошено конкурс');
    expect(md).toContain('- **Адреса:** <https://mon.gov.ua/news/konkurs-2027>');
    expect(md).toContain('**до 15 січня 2027 року**');
  });

  it('Telegram: посилання на сторінку', () => {
    const msg = buildTelegramMessage({
      fields: { type: 'Оголошення', number: '', documentDate: '2026-11-28', from: 'МОН', summary: 'Конкурс', note: '' },
      text: 'Прийом заявок триває до 15 січня.',
      folderUrl: 'https://drive.google.com/x',
      attachmentCount: 1,
      sourceUrl: doc.url,
    });
    expect(msg).toContain('<a href="https://mon.gov.ua/news/konkurs-2027">Сторінка оголошення</a>');
  });
});

describe('допоміжне', () => {
  it('fileNameFromUrl', () => {
    expect(fileNameFromUrl('https://x.ua/a/Polozhennia%20konkurs.pdf?x=1')).toBe('Polozhennia konkurs.pdf');
    expect(fileNameFromUrl('https://x.ua/a/b%3Ac.pdf')).toBe('b_c.pdf');
  });
  it('normalizeUrl', () => {
    expect(normalizeUrl('https://x.ua/a?b=1#c')).toBe('https://x.ua/a?b=1');
  });
});
