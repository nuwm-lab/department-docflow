// Content script для idoc.nuwm.edu.ua (СЕД університету).
// Завантажує дані відкритого документа й файли з внутрішнього API iDoc від імені
// сесії користувача (cookie сайту) — тому запити роблять саме тут, а не service worker.
//
// Лише читання (GET). Жодних дій у iDoc: не відкриваємо документ «на перегляд»
// (це ставить блокування), не ознайомлюємося, не підписуємо.
import type { ContentRequest, IdocFileResponse, IdocDocumentResponse } from '../shared/messages';
import {
  contentFieldsToFetch,
  documentDataPath,
  fileDownloadPath,
  fileRefFromId,
  orderFromUrl,
  type IdocDocumentData,
  type IdocFileRef,
  type IdocRawDocument,
} from '../sources/idoc/parse';

const SESSION_HINT = 'Можливо, сесія iDoc завершилась — оновіть сторінку iDoc (F5) і за потреби увійдіть знову.';

async function request(path: string): Promise<Response> {
  const res = await fetch(location.origin + path, { credentials: 'include' });
  if (!res.ok) throw new Error(`iDoc відповів помилкою HTTP ${res.status}. ${SESSION_HINT}`);
  return res;
}

async function requestText(path: string): Promise<string> {
  return (await request(path)).text();
}

async function requestJson<T>(path: string): Promise<T> {
  const text = await requestText(path);
  try {
    return JSON.parse(text) as T;
  } catch {
    // Замість даних прийшла HTML-сторінка (зазвичай вхід).
    throw new Error(`iDoc повернув не дані документа. ${SESSION_HINT}`);
  }
}

const fetchFileText = (ref: IdocFileRef) => requestText(fileDownloadPath(ref));

async function getDocument(): Promise<IdocRawDocument> {
  const order = orderFromUrl(location.href);
  if (!order) throw new Error('Відкрийте документ у iDoc (адреса має містити sID_Order=…).');

  const data = await requestJson<IdocDocumentData>(documentDataPath(order));
  if (!Array.isArray(data?.aFieldVO) || !data.oProcessInstanceVO) {
    throw new Error(`iDoc повернув неочікувані дані документа ${order}.`);
  }

  // Тексти й таблиці зберігаються окремими файлами — завантажуємо їх паралельно.
  const contents: Record<string, string> = {};
  await Promise.all(
    contentFieldsToFetch(data).map(async (f) => {
      contents[f.name] = await fetchFileText(f);
    }),
  );

  return { order, url: `${location.origin}/documents/sID_Order=${order}`, data, contents };
}

/** Байти → base64 (частинами, щоб не переповнити стек на великих файлах). */
function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

async function getFile(id: string): Promise<string> {
  const res = await request(fileDownloadPath(fileRefFromId(id)));
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Сторінка входу замість файлу.
  if (/^text\/html/i.test(res.headers.get('content-type') ?? '')) {
    throw new Error(`iDoc повернув сторінку замість файлу. ${SESSION_HINT}`);
  }
  return toBase64(bytes);
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

chrome.runtime.onMessage.addListener((msg: ContentRequest, _sender, sendResponse) => {
  if (msg.type === 'PING') {
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === 'IDOC_GET_DOCUMENT') {
    getDocument()
      .then((raw) => sendResponse({ ok: true, raw } satisfies IdocDocumentResponse))
      .catch((err: unknown) => sendResponse({ ok: false, error: errorText(err) } satisfies IdocDocumentResponse));
    return true; // відповідь асинхронна
  }
  if (msg.type === 'IDOC_GET_FILE') {
    getFile(msg.id)
      .then((data) => sendResponse({ ok: true, data } satisfies IdocFileResponse))
      .catch((err: unknown) => sendResponse({ ok: false, error: errorText(err) } satisfies IdocFileResponse));
    return true;
  }
  return false;
});
