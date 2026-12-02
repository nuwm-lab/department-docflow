// Джерела документів для service worker: документ, його оригінал і вкладення
// з Gmail (Gmail API) або з iDoc (через content script у вкладці iDoc).
import type { DocumentSource } from '../shared/messages';
import { base64UrlToBytes, parseGmailMessage } from '../sources/gmail/parse';
import type { SourceAttachment, SourceDocument } from '../sources/types';
import { getAttachmentData, getMessageFull, getRawMessage } from './api/gmail';
import { getIdocDocument, getIdocFile } from './api/idoc';
import { getWebDocument, getWebFile } from './api/web';

export interface FileToSave {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export async function loadSourceDocument(email: string, source: DocumentSource, id: string): Promise<SourceDocument> {
  const doc =
    source.kind === 'idoc'
      ? await getIdocDocument(source.tabId)
      : source.kind === 'web'
        ? await getWebDocument(source.tabId)
        : parseGmailMessage(await getMessageFull(email, id));
  if (doc.sourceId !== id) {
    throw new Error(
      source.kind === 'web'
        ? 'У вкладці вже відкрито іншу сторінку. Натисніть на розширення ще раз.'
        : 'У вкладці iDoc уже відкрито інший документ. Натисніть на розширення ще раз.',
    );
  }
  return doc;
}

/** Вміст вкладення. */
export async function attachmentBytes(
  email: string,
  source: DocumentSource,
  doc: SourceDocument,
  a: SourceAttachment,
): Promise<Uint8Array> {
  if (source.kind === 'web') return getWebFile(source.tabId, a.downloadId ?? '', a.filename);
  if (source.kind === 'idoc') {
    if (!a.downloadId) throw new Error(`Немає посилання на файл «${a.filename}» в iDoc`);
    return getIdocFile(source.tabId, a.downloadId);
  }
  const data = a.data ?? (a.downloadId ? await getAttachmentData(email, doc.sourceId, a.downloadId) : '');
  return base64UrlToBytes(data);
}

/** Оригінал документа: повна копія листа (.eml) або підписаний PDF з iDoc. null — оригіналу немає. */
export async function originalFile(
  email: string,
  source: DocumentSource,
  doc: SourceDocument,
): Promise<FileToSave | null> {
  if (source.kind === 'gmail') {
    const raw = await getRawMessage(email, doc.sourceId);
    return { name: 'Оригінал.eml', mimeType: 'message/rfc822', bytes: base64UrlToBytes(raw) };
  }
  if (source.kind === 'web' || !doc.original) return null;
  const bytes = await attachmentBytes(email, source, doc, doc.original);
  return { name: doc.original.filename, mimeType: doc.original.mimeType, bytes };
}
