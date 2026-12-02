// Повідомлення в Telegram-канал про збережений документ (чисті функції, покриті тестами).
import type { SaveFields } from '../shared/messages';

/** Скільки символів тексту документа показувати в повідомленні. */
export const EXCERPT_LENGTH = 800;
/** Ліміт Telegram на довжину повідомлення. */
const TELEGRAM_LIMIT = 4096;

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** «2026-11-11» → «11.11.2026». */
const uaDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : iso);

/** Початок тексту документа: без зайвих порожніх рядків, обрізаний по слову. */
export function excerpt(text: string, max = EXCERPT_LENGTH): string {
  const clean = text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.search(/\s\S*$/);
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export interface TelegramNotice {
  fields: SaveFields;
  /** Текст листа / документа (може бути порожнім). */
  text: string;
  /** null — посилання на папку невідоме (старий запис реєстру без посилання). */
  folderUrl: string | null;
  /** Скільки додатків збережено. */
  attachmentCount: number;
  /** Адреса веб-сторінки, з якої збережено оголошення. */
  sourceUrl?: string;
  /** Власний текст повідомлення (з форми / від ШІ) замість початку тексту документа. */
  body?: string;
}

/** Основний текст повідомлення без розмітки: власний (з форми / від ШІ) або початок документа. Для реєстру. */
export function telegramBody({ text, body }: Pick<TelegramNotice, 'text' | 'body'>): string {
  return excerpt(body?.trim() || text, body?.trim() ? 1500 : EXCERPT_LENGTH);
}

/** Текст повідомлення (parse_mode HTML). */
export function buildTelegramMessage({ fields, text, folderUrl, attachmentCount, sourceUrl, body: custom }: TelegramNotice): string {
  const head = [fields.type, fields.number && `№ ${fields.number}`, fields.documentDate && `від ${uaDate(fields.documentDate)}`]
    .filter(Boolean)
    .join(' ');
  const lines = [`📄 <b>${escapeHtml(head)}</b>`];
  if (fields.from) lines.push(`Від: ${escapeHtml(fields.from)}`);
  if (fields.summary) lines.push('', `<b>${escapeHtml(fields.summary)}</b>`);

  const tail = [
    '',
    ...(sourceUrl ? [`🔗 <a href="${escapeHtml(sourceUrl)}">Сторінка оголошення</a>`] : []),
    ...(folderUrl
      ? [
          `📁 <a href="${escapeHtml(folderUrl)}">Відкрити документ на Диску</a>` +
            (attachmentCount ? ` (додатків: ${attachmentCount})` : ''),
        ]
      : []),
  ].join('\n');

  const fixed = lines.join('\n').length + tail.length + 4;
  const limit = Math.min(custom?.trim() ? 1500 : EXCERPT_LENGTH, TELEGRAM_LIMIT - fixed - 200);
  const body = excerpt(custom?.trim() || text, limit);
  // Текст, що лише повторює короткий зміст, не дублюємо.
  if (body && body !== fields.summary) lines.push('', escapeHtml(body));
  return lines.join('\n') + '\n' + tail;
}
