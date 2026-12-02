// Веб-сторінка у вкладці: вміст і файли беремо через chrome.scripting (дозвіл activeTab).
import { base64UrlToBytes } from '../../sources/gmail/parse';
import { extractPage, fetchFileInPage, parseWebPage, type WebFileResponse, type WebRawPage } from '../../sources/web/page';
import type { SourceDocument } from '../../sources/types';

const NO_ACCESS =
  'Немає доступу до цієї вкладки. Натисніть на іконку розширення ще раз саме на сторінці, яку треба зберегти ' +
  '(службові сторінки Chrome і магазин розширень зберегти не можна).';

async function run<T>(tabId: number, func: (...args: never[]) => T | Promise<T>, args: unknown[] = []): Promise<T> {
  let results: chrome.scripting.InjectionResult<Awaited<T>>[];
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId },
      func: func as () => T,
      args: args as [],
    });
  } catch {
    throw new Error(NO_ACCESS);
  }
  const value = results[0]?.result;
  if (value === undefined) throw new Error(NO_ACCESS);
  return value as T;
}

export async function getWebDocument(tabId: number): Promise<SourceDocument> {
  const raw = await run<WebRawPage>(tabId, extractPage);
  return parseWebPage(raw);
}

/** Файл за посиланням зі сторінки: спершу з самої сторінки (cookies сайту), інакше напряму. */
export async function getWebFile(tabId: number, href: string, name: string): Promise<Uint8Array> {
  const res = await run<WebFileResponse>(tabId, fetchFileInPage as (...a: never[]) => Promise<WebFileResponse>, [href]);
  if (res.ok) return base64UrlToBytes(res.data);
  try {
    const direct = await fetch(href);
    if (direct.ok && !(direct.headers.get('content-type') ?? '').startsWith('text/html')) {
      return new Uint8Array(await direct.arrayBuffer());
    }
  } catch {
    // нижче — зрозуміла помилка
  }
  throw new Error(`Не вдалося завантажити «${name}» (${res.error}). Зніміть з нього галочку або завантажте вручну.`);
}
