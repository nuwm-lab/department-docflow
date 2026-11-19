// Підготовка до збереження: документ із джерела (лист Gmail або документ iDoc) + налаштування,
// шлях на Диску і попередня перевірка дубліката (Message-ID або ID документа iDoc).
import type { DocumentSource, PreparedDocument } from '../shared/messages';
import { getThreadMessages } from './api/gmail';
import { dedupKey, findDuplicateInRegistries } from './save';
import { loadSourceDocument } from './source';
import { loadWorkspace, saveLocationOf } from './workspace';

export async function prepareDocument(email: string, source: DocumentSource, id: string): Promise<PreparedDocument> {
  const [doc, ws] = await Promise.all([loadSourceDocument(email, source, id), loadWorkspace(email)]);
  const [thread, duplicate] = await Promise.all([
    doc.source === 'gmail' ? getThreadMessages(email, doc.threadId) : Promise.resolve([]),
    // MD5 вкладень перевіряється під час збереження (потрібно завантажити файли).
    findDuplicateInRegistries(ws, dedupKey(doc), []),
  ]);
  return { doc, thread, config: ws.config, location: saveLocationOf(ws), duplicate };
}
