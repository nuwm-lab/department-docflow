// Джерело «веб-сторінка»: оголошення про конкурс тощо з будь-якого сайту.
// extractPage і fetchFileInPage виконуються у вкладці через chrome.scripting (дозвіл activeTab —
// лише на вкладку, де натиснули іконку). Тому вони самодостатні: без імпортів і зовнішніх змінних.
import type { SourceDocument } from '../types';

/** Посилання на файл на сторінці (положення, форма заявки). */
export interface WebFileLink {
  href: string;
  /** Текст посилання. */
  text: string;
}

/** Те, що повертає extractPage. */
export interface WebRawPage {
  url: string;
  title: string;
  siteName: string;
  /** Основний вміст сторінки (HTML, адреси посилань абсолютні). */
  html: string;
  /** Дата публікації з метаданих сторінки (ISO або як є), порожньо — невідома. */
  publishedAt: string;
  files: WebFileLink[];
}

export type WebFileResponse = { ok: true; data: string; mime: string } | { ok: false; error: string };

/** Розширення файлів, посилання на які пропонуються як додатки. */
export const FILE_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|zip|rar|7z)$/i;

/** Виконується у вкладці. */
export function extractPage(): WebRawPage {
  const abs = (u: string | null) => {
    try {
      return u ? new URL(u, location.href).href : '';
    } catch {
      return '';
    }
  };
  const meta = (sel: string) => document.querySelector(sel)?.getAttribute('content')?.trim() ?? '';
  const textOf = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

  const title = meta('meta[property="og:title"]') || textOf(document.querySelector('h1')) || document.title.trim();
  const siteName = meta('meta[property="og:site_name"]') || location.hostname.replace(/^www\./, '');
  const publishedAt =
    meta('meta[property="article:published_time"]') ||
    meta('meta[itemprop="datePublished"]') ||
    document.querySelector('[itemprop="datePublished"]')?.getAttribute('datetime') ||
    document.querySelector('article time[datetime], main time[datetime], time[datetime]')?.getAttribute('datetime') ||
    '';

  // Основний вміст: перший «змістовний» контейнер, інакше вся сторінка.
  const selectors = ['article', 'main', '[role="main"]', '.entry-content', '.post-content', '.content', '#content'];
  let root: Element = document.body;
  for (const s of selectors) {
    const el = document.querySelector(s);
    if (el && textOf(el).length > 200) {
      root = el;
      break;
    }
  }

  const clone = root.cloneNode(true) as Element;
  clone
    .querySelectorAll('script, style, noscript, iframe, form, nav, header, footer, aside, button, svg, template, [hidden], [aria-hidden="true"]')
    .forEach((e) => e.remove());
  // Меню, «поділитися», банери — за класом чи id, якщо блок невеликий (щоб не зачепити сам текст).
  clone.querySelectorAll('[class], [id]').forEach((e) => {
    const key = `${e.getAttribute('class') ?? ''} ${e.id}`;
    if (/(^|[\s_-])(menu|sidebar|breadcrumbs?|share|social|cookie|banner|comments?|related|widget|pagination)([\s_-]|$)/i.test(key) && textOf(e).length < 1500) {
      e.remove();
    }
  });
  clone.querySelectorAll('a[href]').forEach((a) => a.setAttribute('href', abs(a.getAttribute('href'))));
  clone.querySelectorAll('img[src]').forEach((img) => img.setAttribute('src', abs(img.getAttribute('src'))));

  const files: WebFileLink[] = [];
  const seen = new Set<string>();
  for (const a of Array.from(root.querySelectorAll('a[href]'))) {
    const href = abs(a.getAttribute('href'));
    if (!href || seen.has(href)) continue;
    let path = '';
    try {
      path = new URL(href).pathname;
    } catch {
      continue;
    }
    if (!/\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|zip|rar|7z)$/i.test(path)) continue;
    seen.add(href);
    files.push({ href, text: textOf(a).slice(0, 150) });
    if (files.length >= 30) break;
  }

  return { url: location.href, title, siteName, html: clone.innerHTML.slice(0, 1_000_000), publishedAt, files };
}

/** Виконується у вкладці: файл з сесією й cookies сайту → base64. */
export async function fetchFileInPage(href: string): Promise<WebFileResponse> {
  try {
    const res = await fetch(href, { credentials: 'include' });
    if (!res.ok) return { ok: false, error: `сайт відповів ${res.status}` };
    const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim();
    if (mime === 'text/html') return { ok: false, error: 'замість файлу сайт віддав сторінку (можливо, потрібен вхід)' };
    const bytes = new Uint8Array(await res.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return { ok: true, data: btoa(bin), mime };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
};

/** Адреса сторінки без «#…» — ключ дубліката. */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return url;
  }
}

/** Назва файлу з адреси: «…/uploads/Polozhennia%20konkurs.pdf» → «Polozhennia konkurs.pdf». */
export function fileNameFromUrl(href: string): string {
  let last = '';
  try {
    last = new URL(href).pathname.split('/').filter(Boolean).pop() ?? '';
  } catch {
    last = href.split(/[?#]/)[0].split('/').pop() ?? '';
  }
  try {
    last = decodeURIComponent(last);
  } catch {
    // лишаємо як є
  }
  return last.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'файл';
}

/** Сторінка → єдина модель документа. sourceId — адреса вкладки (як її бачить popup). */
export function parseWebPage(raw: WebRawPage, now = new Date()): SourceDocument {
  const url = normalizeUrl(raw.url);
  const published = raw.publishedAt ? new Date(raw.publishedAt) : null;
  return {
    source: 'web',
    sourceId: raw.url,
    threadId: '',
    messageId: `web:${url}`,
    receivedAt: now.toISOString(),
    from: { name: raw.siteName, email: '' },
    to: [],
    cc: [],
    subject: raw.title,
    html: raw.html,
    text: null,
    url,
    publishedAt: published && !Number.isNaN(published.getTime()) ? published.toISOString() : undefined,
    attachments: raw.files.map((f, i) => {
      const ext = (fileNameFromUrl(f.href).match(FILE_EXT_RE)?.[1] ?? '').toLowerCase();
      return {
        id: `link${i}`,
        downloadId: f.href,
        filename: fileNameFromUrl(f.href),
        mimeType: MIME_BY_EXT[ext] ?? 'application/octet-stream',
        size: 0,
        inline: false,
        linkText: f.text || undefined,
      };
    }),
  };
}
