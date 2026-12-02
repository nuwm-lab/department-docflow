import { describe, expect, it } from 'vitest';
import type { SourceDocument } from '../sources/types';
import { parseConfig } from '../storage/config';
import { makeDraft } from './draft';

const { config } = parseConfig(
  JSON.stringify({ rules: [{ type: 'Вхідний лист', fromDomains: ['mon.gov.ua'] }, { type: 'Наказ', subjectContains: ['наказ'] }] }),
);

const base: SourceDocument = {
  source: 'gmail',
  sourceId: '1',
  threadId: '1',
  messageId: '<m@x>',
  receivedAt: '2026-11-11T10:00:00.000Z',
  from: { name: 'Радисюк, Вікторія', email: 'v@nuwm.edu.ua' },
  to: [],
  cc: [],
  subject: 'Наказ № 123-к від 05.11.2026 Про організацію навчального процесу',
  html: null,
  text: 'Текст',
  attachments: [],
};

describe('makeDraft', () => {
  it('лист-оголошення без вкладень: дата — дата листа, «№1» з тексту — не номер', () => {
    const d = makeDraft(
      {
        ...base,
        subject: 'Дебати кандидатів на посаду ректора НУВГП',
        text: 'Запрошуємо на дебати! Обрати гідне майбутнє НУВГП – на сьогодні пріоритет №1.',
      },
      config,
    );
    expect(d.number).toBe('');
    expect(d.documentDate).toBe('2026-11-11');
  });

  it('з вкладеннями дату листа не підставляємо', () => {
    const d = makeDraft(
      {
        ...base,
        subject: 'Матеріали',
        text: 'Надсилаємо',
        attachments: [{ id: 'a', filename: 'Положення.pdf', mimeType: 'application/pdf', size: 1, inline: false }],
      } as SourceDocument,
      config,
    );
    expect(d.documentDate).toBe('');
  });

  it('звичайний лист — відправник із заголовка', () => {
    const d = makeDraft(base, config);
    expect(d).toMatchObject({ type: 'Наказ', number: '123-к', documentDate: '2026-11-05', from: 'Радисюк, Вікторія', forwardedBy: null });
    expect(d.summary).toBe('Про організацію навчального процесу');
  });

  it('пересланий лист (Gmail HTML) — справжній відправник, тип за його доменом', () => {
    const html =
      '<div dir="ltr">Переслала<br><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">' +
      '---------- Forwarded message ---------<br>From: <strong class="gmail_sendername" dir="auto">МОН України</strong> ' +
      '<span dir="auto">&lt;<a href="mailto:info@mon.gov.ua">info@mon.gov.ua</a>&gt;</span><br>Date: Mon, 10 Nov 2026<br>' +
      'Subject: Щодо акредитації<br></div><br>Текст листа МОН</div></div>';
    const d = makeDraft({ ...base, subject: 'Fwd: Щодо акредитації', text: null, html }, config);
    expect(d.from).toBe('МОН України');
    expect(d.type).toBe('Вхідний лист');
    expect(d.forwardedBy).toBe('Радисюк, Вікторія <v@nuwm.edu.ua>');
    expect(d.summary).toBe('Щодо акредитації');
  });
});

describe('makeDraft — документ iDoc', () => {
  const idoc = (kind: string, template: string, subject = 'Про планування роботи'): SourceDocument => ({
    ...base,
    source: 'idoc',
    messageId: 'idoc:70-1',
    subject,
    known: { kind, template, number: '737', documentDate: '2026-11-11', from: 'Навчально-методичний відділ', note: '' },
  });

  it('реквізити беруться з iDoc, тип — за шаблоном процесу', () => {
    const d = makeDraft(idoc('Наказ', '_doc_template_nuwm_nakaz'), config);
    expect(d).toEqual({
      type: 'Наказ',
      number: '737',
      documentDate: '2026-11-11',
      from: 'Навчально-методичний відділ',
      forwardedBy: null,
      summary: 'Про планування роботи',
      note: '',
    });
  });

  it('різновиди наказів — тип «Наказ», вид у примітці', () => {
    const d = makeDraft(idoc('Наказ кадри', '_doc_template_nuwm_nakaz_kadry'), config);
    expect(d.type).toBe('Наказ');
    expect(d.note).toBe('Наказ кадри');
  });

  it('розпорядження, службова записка, вхідний з МОН', () => {
    expect(makeDraft(idoc('Розпорядження', '_doc_template_nuwm_rozporadzennja'), config).type).toBe('Розпорядження');
    expect(makeDraft(idoc('Службова записка', '_doc_template_nuwm_sz'), config).type).toBe('Службова записка');
    const mon = makeDraft(idoc('Вхідний документ з "МОН"', '_doc_template_nuwm_MON'), config);
    expect(mon.type).toBe('Вхідний лист');
    expect(mon.note).toBe('');
  });

  it('невідомий вид — «Інше» з видом у примітці', () => {
    const d = makeDraft(idoc('Заява', '_doc_template_nuwm_zayava', 'Про відпустку'), config);
    expect(d.type).toBe('Інше');
    expect(d.note).toBe('Заява');
  });
});
