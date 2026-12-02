// Чернетка реквізитів документа для вікна збереження: усе визначено автоматично,
// користувач може змінити будь-яке поле.
import type { SourceDocument } from '../sources/types';
import type { DocflowConfig } from '../storage/config';
import { classify } from './classify';
import { formatAddress } from '../sources/gmail/parse';
import { buildSummary, cleanSubject, findBodyNumber, findDocumentDate, findNumber } from './extract';
import { localIsoDate } from '../storage/naming';
import { findForwardedSender } from './forwarded';

export interface DocumentDraft {
  type: string;
  /** № документа (порожньо, якщо не знайдено). */
  number: string;
  /** Дата документа, РРРР-ММ-ДД (порожньо, якщо не знайдено). */
  documentDate: string;
  /** Від кого: ім’я відправника або адреса (для пересланого листа — справжній відправник). */
  from: string;
  /** Хто переслав лист («Ім’я <адреса>»), якщо відправника взято з блоку пересилання. */
  forwardedBy: string | null;
  summary: string;
  note: string;
}

/** Текст листа без HTML (для правил і пошуку реквізитів). */
export function plainText(doc: SourceDocument): string {
  if (doc.text) return doc.text;
  if (!doc.html) return '';
  return doc.html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ');
}

/** Скільки символів тіла листа переглядати для пошуку номера й дати. */
const BODY_SCAN_LIMIT = 5000;

/** Шаблон процесу iDoc → тип документа кафедри (перевіряються згори донизу). */
const IDOC_TEMPLATE_TYPES: [RegExp, string][] = [
  [/rozporad/i, 'Розпорядження'],
  [/nakaz/i, 'Наказ'],
  [/_sz(?:_|$)|sluzhb/i, 'Службова записка'],
  [/protokol/i, 'Протокол'],
  [/_MON(?:_|$)|vhid|incoming/i, 'Вхідний лист'],
];

/** Тип документа iDoc: за шаблоном процесу, за видом документа, за правилами _config.json. */
export function idocType(kind: string, template: string, title: string, config: DocflowConfig): string {
  const types = config.documentTypes;
  const byTemplate = IDOC_TEMPLATE_TYPES.find(([re]) => re.test(template))?.[1];
  if (byTemplate && types.includes(byTemplate)) return byTemplate;
  if (types.includes(kind)) return kind;
  if (/^вхідний/i.test(kind) && types.includes('Вхідний лист')) return 'Вхідний лист';
  return classify({ subject: `${kind} ${title}`, body: '', fromEmail: '' }, config.rules, types);
}

/** Тип для веб-сторінок: «Оголошення», якщо він є в documentTypes. */
export const WEB_TYPE = 'Оголошення';

/** Веб-сторінка: тип «Оголошення», від кого — сайт, дата — публікації (інакше з тексту або сьогодні). */
function makeWebDraft(doc: SourceDocument, config: DocflowConfig): DocumentDraft {
  const body = plainText(doc).slice(0, BODY_SCAN_LIMIT);
  const title = doc.subject;
  const type = config.documentTypes.includes(WEB_TYPE)
    ? WEB_TYPE
    : classify({ subject: title, body, fromEmail: '' }, config.rules, config.documentTypes);
  return {
    type,
    number: findNumber([title]) ?? '',
    documentDate:
      (doc.publishedAt ? localIsoDate(new Date(doc.publishedAt)) : null) ??
      findDocumentDate(title, [body]) ??
      localIsoDate(new Date(doc.receivedAt)),
    from: doc.from.name,
    forwardedBy: null,
    summary: buildSummary(title, type),
    note: '',
  };
}

export function makeDraft(doc: SourceDocument, config: DocflowConfig): DocumentDraft {
  if (doc.source === 'web') return makeWebDraft(doc, config);
  if (doc.known) {
    const k = doc.known;
    const type = idocType(k.kind, k.template, doc.subject, config);
    return {
      type,
      number: k.number,
      documentDate: k.documentDate,
      from: k.from,
      forwardedBy: null,
      summary: buildSummary(doc.subject, type),
      // Вид документа, якщо він не збігся з типом («Наказ кадри», «Заява»); вхідні — без «Вхідний документ з …».
      note: [k.kind !== type && !/^вхідний/i.test(k.kind) ? k.kind : '', k.note].filter(Boolean).join('; '),
    };
  }

  const body = plainText(doc);
  const subject = cleanSubject(doc.subject);
  const filenames = doc.attachments.filter((a) => !a.inline).map((a) => a.filename);
  const bodyHead = body.slice(0, BODY_SCAN_LIMIT);

  // Пересланий лист: відправник документа — у блоці пересилання, а не в заголовку From.
  const forwarded = findForwardedSender(body, doc.subject);
  const sender = forwarded ?? doc.from;
  const fromEmail = sender.email || doc.from.email;

  const type = classify({ subject, body, fromEmail }, config.rules, config.documentTypes);

  // Лист без вкладень сам є документом: якщо дати в ньому не знайдено — дата листа.
  // З вкладеннями дата листа може не збігатися з датою документа — тоді лишаємо порожнім.
  const letterDate = filenames.length === 0 ? localIsoDate(new Date(doc.receivedAt)) : null;

  return {
    type,
    number: findNumber([subject, ...filenames]) ?? findBodyNumber(bodyHead) ?? '',
    documentDate: findDocumentDate(subject, [...filenames, bodyHead]) ?? letterDate ?? '',
    from: sender.name || sender.email,
    forwardedBy: forwarded ? formatAddress(doc.from) : null,
    summary: buildSummary(doc.subject, type),
    note: '',
  };
}
