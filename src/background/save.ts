// Збереження документа на Диск і в реєстр (п. 5.4–5.6 ТЗ).
//
// Порядок: документ, оригінал (.eml з Gmail або PDF з iDoc) і вкладення → MD5 → перевірка дублікатів → папка року →
// папка документа → файли → реєстр. Рядок у реєстр додається лише після успішного
// завантаження всіх файлів. Якщо частина файлів не завантажилась, стан запам’ятовується
// (chrome.storage.session), і повторна спроба використовує ту саму папку й докачує решту.
import SparkMD5 from 'spark-md5';
import type {
  DuplicateInfo,
  SaveProgress,
  SaveRequest,
  SaveResult,
  TelegramOutcome,
} from '../shared/messages';
import type { SourceDocument } from '../sources/types';
import { previousAcademicYear } from '../storage/academicYear';
import { markdownFileName } from '../storage/markdown';
import { uniqueName, localIsoDate } from '../storage/naming';
import { ADDED_COLUMNS, buildRow, columnLetter, findDuplicate } from '../storage/registry';
import {
  createFolder,
  findChildren,
  folderLink,
  getFile,
  FOLDER_MIME,
  type DriveFile,
} from './api/drive';
import { ApiError } from './api/http';
import {
  appendRow,
  createRegistry,
  insertColumn,
  readCellLink,
  readHeader,
  readRegistry,
  setCellLink,
} from './api/sheets';
import { sendTelegramMessage } from './api/telegram';
import { uploadFile } from './api/upload';
import { buildTelegramMessage, telegramBody, type TelegramNotice } from '../storage/telegram';
import { plainText } from '../classify/draft';
import { attachmentBytes, loadSourceDocument, originalFile, type FileToSave } from './source';
import {
  ensureYearFolder,
  findRegistry,
  findYearFolders,
  loadWorkspace,
  registryName,
  WorkspaceError,
  type Workspace,
} from './workspace';

/** Скільки файлів завантажувати одночасно. */
const PARALLEL_UPLOADS = 3;

// ---------- Дублікати ----------

/** Реєстри, де шукати дублікати: поточного року й (опційно) попереднього. */
async function registriesToCheck(ws: Workspace): Promise<{ year: string; file: DriveFile }[]> {
  const out: { year: string; file: DriveFile }[] = [];
  if (ws.yearFolder) {
    const reg = await findRegistry(ws.email, ws.yearFolder.id, ws.yearName);
    if (reg) out.push({ year: ws.yearName, file: reg });
  }
  const prevName = ws.config.checkPreviousYear ? previousAcademicYear(ws.yearName) : null;
  if (prevName) {
    const { yearFolder: prevFolder } = await findYearFolders(ws.email, ws.root, prevName, ws.config.incomingFolder);
    const reg = prevFolder && (await findRegistry(ws.email, prevFolder.id, prevName));
    if (reg) out.push({ year: prevName, file: reg });
  }
  return out;
}

export async function findDuplicateInRegistries(
  ws: Workspace,
  messageId: string,
  md5: string[],
): Promise<DuplicateInfo | null> {
  for (const { year, file } of await registriesToCheck(ws)) {
    const values = await readRegistry(ws.email, file.id);
    const match = findDuplicate(values, messageId, md5);
    if (!match) continue;
    const folderCol = values[0].indexOf('Папка');
    const folderUrl =
      folderCol >= 0 ? await readCellLink(ws.email, file.id, `${columnLetter(folderCol)}${match.row}`) : null;
    return {
      by: match.by,
      year,
      savedAt: match.savedAt,
      savedBy: match.savedBy,
      folderName: match.folderName,
      folderUrl,
      registryUrl: file.webViewLink ?? null,
    };
  }
  return null;
}

/** Ключ дубліката: Message-ID листа (без нього — ID листа в Gmail) або «idoc:70-…». */
export const dedupKey = (doc: SourceDocument) => doc.messageId || `${doc.source}:${doc.sourceId}`;

// ---------- Незавершені збереження ----------

interface PendingSave {
  folderId: string;
  folderName: string;
  /** Уже завантажені файли: назва → ID на Диску. */
  uploaded: Record<string, string>;
}

const pendingKey = (email: string, messageId: string) => `pending:${email}:${messageId}`;

async function readPending(email: string, messageId: string): Promise<PendingSave | null> {
  const key = pendingKey(email, messageId);
  return ((await chrome.storage.session.get(key))[key] as PendingSave | undefined) ?? null;
}

const writePending = (email: string, messageId: string, p: PendingSave) =>
  chrome.storage.session.set({ [pendingKey(email, messageId)]: p });

const clearPending = (email: string, messageId: string) => chrome.storage.session.remove(pendingKey(email, messageId));

// ---------- Допоміжне ----------

function progress(req: SaveRequest, text: string, done = 0, total = 0) {
  const msg: SaveProgress = { type: 'SAVE_PROGRESS', messageId: req.messageId, text, done, total };
  chrome.runtime.sendMessage(msg).catch(() => undefined); // popup міг закритися — не страшно
}

/** «Додаток.pdf» → «Додаток_2.pdf», якщо назва вже зайнята в папці. */
function uniqueFileName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 2; ; n++) {
    const candidate = `${stem}_${n}${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Виконує завдання не більше ніж limit одночасно; помилки не зупиняють решту. */
async function runLimited<T>(tasks: (() => Promise<T>)[], limit: number): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await tasks[i]() };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

const md5Of = (bytes: Uint8Array) => SparkMD5.ArrayBuffer.hash(bytes.slice().buffer as ArrayBuffer);

/** Папка документа: з незавершеного збереження (якщо ще існує) або нова з унікальною назвою. */
async function documentFolder(
  ws: Workspace,
  yearFolder: DriveFile,
  req: SaveRequest,
  pending: PendingSave | null,
): Promise<{ folder: DriveFile; pending: PendingSave }> {
  if (pending) {
    try {
      const folder = await getFile(ws.email, pending.folderId);
      if (!folder.trashed) return { folder, pending };
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
    }
  }
  const taken: string[] = [];
  let name = req.folderName;
  // Інший документ того ж дня з тією ж назвою → «_2», «_3» (п. 5.4 ТЗ).
  while ((await findChildren(ws.email, yearFolder.id, name, FOLDER_MIME)).length) {
    taken.push(name);
    name = uniqueName(req.folderName, taken);
  }
  const folder = await createFolder(ws.email, yearFolder.id, name);
  return { folder, pending: { folderId: folder.id, folderName: folder.name, uploaded: {} } };
}

// ---------- Збереження ----------

export async function saveDocument(req: SaveRequest): Promise<SaveResult> {
  const { email } = req;
  progress(req, 'Перевіряю папку на Диску…');
  const ws = await loadWorkspace(email);
  if (!ws.root.capabilities?.canAddChildren) {
    throw new WorkspaceError(
      `Акаунт ${email} має лише перегляд папки «${ws.root.name}» — зберігати документи не вийде. ` +
        'Попросіть завкафедри надати права редагування.',
    );
  }

  // 1. Документ, оригінал і вкладення з джерела.
  const { source } = req;
  progress(
    req,
    source.kind === 'idoc'
      ? 'Завантажую документ і додатки з iDoc…'
      : source.kind === 'web'
        ? 'Завантажую файли зі сторінки…'
        : 'Завантажую лист і вкладення з Gmail…',
  );
  const doc = await loadSourceDocument(email, source, req.messageId);
  const selected = doc.attachments.filter((a) => req.attachmentIds.includes(a.id));
  if (selected.length !== req.attachmentIds.length) {
    // Ніколи не зберігаємо мовчки без частини вкладень.
    throw new WorkspaceError('Не вдалося знайти в документі всі вибрані вкладення. Відкрийте розширення ще раз і повторіть.');
  }
  const [original, ...attachmentData] = await Promise.all([
    originalFile(email, source, doc),
    ...selected.map((a) => attachmentBytes(email, source, doc, a)),
  ]);
  const md5 = attachmentData.map(md5Of);

  // 2. Дублікати (Message-ID і MD5 вкладень), якщо користувач ще не підтвердив повторне збереження.
  const key = dedupKey(doc);
  if (!req.confirmDuplicate) {
    progress(req, 'Перевіряю реєстр на дублікати…');
    const duplicate = await findDuplicateInRegistries(ws, key, md5);
    if (duplicate) return { status: 'duplicate', duplicate };
  }

  // 3. Папки.
  progress(req, 'Створюю папку документа…');
  const yearFolder = await ensureYearFolder(ws);
  const { folder, pending } = await documentFolder(ws, yearFolder, req, await readPending(email, req.messageId));
  await writePending(email, req.messageId, pending);

  // 4. Файли (уже завантажені при попередній спробі пропускаються).
  const mdName = markdownFileName(doc);
  const taken = new Set([mdName, ...(original ? [original.name] : [])]);
  const files: FileToSave[] = [
    { name: mdName, mimeType: 'text/markdown', bytes: new TextEncoder().encode(req.letterMarkdown) },
    ...(original ? [original] : []),
    ...selected.map((a, i) => {
      const name = uniqueFileName(a.filename, taken);
      taken.add(name);
      return { name, mimeType: a.mimeType, bytes: attachmentData[i] };
    }),
  ];
  const todo = files.filter((f) => !pending.uploaded[f.name]);
  let done = files.length - todo.length;
  progress(req, 'Завантажую файли на Диск…', done, files.length);

  const results = await runLimited(
    todo.map((f) => async () => {
      const uploaded = await uploadFile(email, { parentId: folder.id, name: f.name, mimeType: f.mimeType, bytes: f.bytes });
      pending.uploaded[f.name] = uploaded.id;
      await writePending(email, req.messageId, pending);
      progress(req, 'Завантажую файли на Диск…', ++done, files.length);
      return uploaded;
    }),
    PARALLEL_UPLOADS,
  );

  const failed = results.flatMap((r, i) =>
    r.status === 'rejected'
      ? [{ name: todo[i].name, error: r.reason instanceof Error ? r.reason.message : String(r.reason) }]
      : [],
  );
  if (failed.length) {
    return { status: 'partial', failed, folderUrl: folderLink(folder.id), folderName: folder.name };
  }

  // 5. Реєстр — лише після успішного завантаження всіх файлів.
  progress(req, 'Додаю запис у реєстр…', files.length, files.length);
  const registry =
    (await findRegistry(email, yearFolder.id, ws.yearName)) ??
    (await createRegistry(email, yearFolder.id, registryName(ws.yearName, ws.config.incomingFolder)));
  // Реєстр, створений до появи колонок «Теми» / «Telegram», — додаємо їх на свої місця.
  const header = await readHeader(email, registry.id);
  for (const [name, after] of header.length ? ADDED_COLUMNS : []) {
    if (header.includes(name)) continue;
    const at = header.includes(after) ? header.indexOf(after) + 1 : header.length;
    await insertColumn(email, registry.id, at, name);
    header.splice(at, 0, name);
  }

  // Повідомлення для Telegram готуємо до запису в реєстр, щоб зберегти саме той текст, що піде в канал.
  const telegramNotice: TelegramNotice | null =
    req.notifyTelegram && ws.config.telegram
      ? {
          fields: req.fields,
          text: plainText(doc),
          sourceUrl: doc.source === 'web' ? doc.url : undefined,
          body: req.telegramText,
          folderUrl: folderLink(folder.id),
          attachmentCount: selected.length,
        }
      : null;
  const row = await appendRow(
    email,
    registry.id,
    buildRow({
      receivedDate: localIsoDate(new Date(doc.receivedAt)),
      type: req.fields.type,
      number: req.fields.number,
      documentDate: req.fields.documentDate,
      from: req.fields.from,
      summary: req.fields.summary,
      note: req.fields.note,
      topics: req.topics,
      telegram: telegramNotice ? telegramBody(telegramNotice) : '',
      attachmentCount: selected.length,
      folderUrl: folderLink(folder.id),
      folderName: folder.name,
      savedBy: email,
      savedAt: new Date(),
      messageId: key,
      md5,
    }, header.length ? header : undefined),
  );
  await clearPending(email, req.messageId);

  // Назва папки з посиланням замість адреси. Не критично: якщо не вдасться, лишиться адреса-посилання.
  if (row) {
    await setCellLink(email, registry.id, row, (header.length ? header : ['Папка']).indexOf('Папка'), folder.name, folderLink(folder.id)).catch(
      (err: unknown) => console.warn('[docflow] не вдалося оформити посилання на папку', err),
    );
  }

  // 6. Telegram — після реєстру; помилка тут не скасовує збереження.
  let telegram: TelegramOutcome | undefined;
  if (telegramNotice && ws.config.telegram) {
    progress(req, 'Надсилаю повідомлення в Telegram…');
    const text = buildTelegramMessage(telegramNotice);
    try {
      await sendTelegramMessage(ws.config.telegram, text);
      telegram = { sent: true };
    } catch (err) {
      telegram = { sent: false, error: err instanceof Error ? err.message : String(err), text };
    }
  }

  return {
    status: 'saved',
    folderUrl: folderLink(folder.id),
    folderName: folder.name,
    registryUrl: registry.webViewLink ?? `https://docs.google.com/spreadsheets/d/${registry.id}/edit`,
    telegram,
  };
}
