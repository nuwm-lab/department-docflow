// Доступ до iDoc через content script у вкладці iDoc: запити до iDoc мають іти
// з сесією користувача, а вона є лише на сторінці iDoc.
import type { ContentRequest, IdocDocumentResponse, IdocFileResponse } from '../../shared/messages';
import { base64UrlToBytes } from '../../sources/gmail/parse';
import { parseIdocDocument } from '../../sources/idoc/parse';
import type { SourceDocument } from '../../sources/types';

const TAB_GONE =
  'Вкладка iDoc недоступна (закрита або оновлюється). Відкрийте документ у iDoc і натисніть на розширення ще раз.';

async function ask<T>(tabId: number, req: ContentRequest): Promise<T> {
  try {
    const res = (await chrome.tabs.sendMessage(tabId, req)) as T | undefined;
    if (!res) throw new Error(TAB_GONE);
    return res;
  } catch (err) {
    if (err instanceof Error && err.message === TAB_GONE) throw err;
    throw new Error(TAB_GONE);
  }
}

export async function getIdocDocument(tabId: number): Promise<SourceDocument> {
  const res = await ask<IdocDocumentResponse>(tabId, { type: 'IDOC_GET_DOCUMENT' });
  if (!res.ok) throw new Error(res.error);
  return parseIdocDocument(res.raw);
}

export async function getIdocFile(tabId: number, downloadId: string): Promise<Uint8Array> {
  const res = await ask<IdocFileResponse>(tabId, { type: 'IDOC_GET_FILE', id: downloadId });
  if (!res.ok) throw new Error(res.error);
  return base64UrlToBytes(res.data);
}
