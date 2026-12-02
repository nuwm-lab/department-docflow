// «Робоче місце» на Диску: коренева папка → _config.json → папка навчального року
// (→ підпапка вхідних, якщо задано incomingFolder) → документи й реєстр.
import type { AccessCheckItem, AccessReport, SaveLocation } from '../shared/messages';
import { getSettings } from '../shared/storage';
import { academicYearFor } from '../storage/academicYear';
import { CONFIG_FILE_NAME, ConfigError, DEFAULT_CONFIG, parseConfig, type DocflowConfig } from '../storage/config';
import {
  createFolder,
  downloadText,
  findChildren,
  folderLink,
  getFile,
  FOLDER_MIME,
  SPREADSHEET_MIME,
  type DriveFile,
} from './api/drive';
import { ApiError } from './api/http';
import { telegramChatTitle } from './api/telegram';

const REGISTRY_BASE = 'Реєстр вхідних документів';

/**
 * Назва нового реєстру. У підпапці року (incomingFolder) рік у назві зайвий — папка й так річна;
 * просто в папці року — «Реєстр вхідних документів 2026-2027», як раніше.
 */
export const registryName = (yearName: string, incomingFolder: string | null) =>
  incomingFolder ? REGISTRY_BASE : `${REGISTRY_BASE} ${yearName}`;

/** Реєстр у папці документів року: «Реєстр вхідних документів 2026-2027» або просто «Реєстр вхідних документів». */
export async function findRegistry(email: string, folderId: string, yearName: string): Promise<DriveFile | null> {
  for (const name of [`${REGISTRY_BASE} ${yearName}`, REGISTRY_BASE]) {
    const found = (await findChildren(email, folderId, name, SPREADSHEET_MIME))[0];
    if (found) return found;
  }
  return null;
}

export class WorkspaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceError';
  }
}

export interface Workspace {
  email: string;
  root: DriveFile;
  config: DocflowConfig;
  /** Звідки взято налаштування: файл на Диску чи значення за замовчуванням. */
  configSource: 'file' | 'default';
  configWarnings: string[];
  yearName: string;
  /** Папку року задано в _config.json (тоді її не створюємо автоматично). */
  yearFromConfig: boolean;
  /** Папка року в корені; null — її ще немає. */
  yearDir: DriveFile | null;
  /** Куди класти документи й реєстр: папка року або її підпапка incomingFolder; null — ще немає. */
  yearFolder: DriveFile | null;
}

/** Коренева папка з налаштувань; зрозумілі помилки, якщо її немає чи немає доступу. */
async function loadRoot(email: string): Promise<DriveFile> {
  const { rootFolderId } = await getSettings();
  if (!rootFolderId) {
    throw new WorkspaceError('Папку «Вхідна документація» не налаштовано. Відкрийте налаштування розширення.');
  }
  let root: DriveFile;
  try {
    root = await getFile(email, rootFolderId);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
      throw new WorkspaceError(
        `Папку «Вхідна документація» не знайдено або акаунт ${email} не має до неї доступу.`,
      );
    }
    throw err;
  }
  if (root.mimeType !== FOLDER_MIME) {
    throw new WorkspaceError('Посилання в налаштуваннях веде не на папку, а на файл.');
  }
  if (root.trashed) throw new WorkspaceError('Папка «Вхідна документація» у кошику.');
  return root;
}

async function loadConfig(
  email: string,
  root: DriveFile,
): Promise<Pick<Workspace, 'config' | 'configSource' | 'configWarnings'>> {
  const files = (await findChildren(email, root.id, CONFIG_FILE_NAME)).filter((f) => f.mimeType !== FOLDER_MIME);
  if (files.length === 0) {
    return {
      config: structuredClone(DEFAULT_CONFIG),
      configSource: 'default',
      configWarnings: [`Файл ${CONFIG_FILE_NAME} не знайдено — використано налаштування за замовчуванням.`],
    };
  }
  const text = await downloadText(email, files[0]);
  try {
    const { config, warnings } = parseConfig(text);
    if (files.length > 1) {
      warnings.unshift(`У папці кілька файлів ${CONFIG_FILE_NAME} — використано найновіший.`);
    }
    return { config, configSource: 'file', configWarnings: warnings };
  } catch (err) {
    if (err instanceof ConfigError) throw new WorkspaceError(err.message);
    throw err;
  }
}

/** Папка року в корені й папка документів у ній («<рік>» або «<рік> / <incomingFolder>»). */
export async function findYearFolders(
  email: string,
  root: DriveFile,
  yearName: string,
  incomingFolder: string | null,
): Promise<{ yearDir: DriveFile | null; yearFolder: DriveFile | null }> {
  const yearDir = (await findChildren(email, root.id, yearName, FOLDER_MIME))[0] ?? null;
  if (!yearDir || !incomingFolder) return { yearDir, yearFolder: yearDir };
  return { yearDir, yearFolder: (await findChildren(email, yearDir.id, incomingFolder, FOLDER_MIME))[0] ?? null };
}

/** Шлях до папки документів року від кореня — для повідомлень. */
const yearPath = (yearName: string, incomingFolder: string | null) =>
  incomingFolder ? `${yearName} / ${incomingFolder}` : yearName;

/** Чому папки року немає й створювати її самим не можна; null — створювати можна. */
function missingYearError(
  root: DriveFile,
  yearName: string,
  yearFromConfig: boolean,
  incomingFolder: string | null,
): string | null {
  if (yearFromConfig) {
    return `Папку «${yearName}», вказану в ${CONFIG_FILE_NAME} (currentYearFolder), не знайдено у «${root.name}».`;
  }
  if (incomingFolder) {
    return `Папки навчального року «${yearName}» у «${root.name}» ще немає. Створіть її (скопіюйте зразок року) — тоді збереження запрацює.`;
  }
  return null;
}

export async function loadWorkspace(email: string): Promise<Workspace> {
  const root = await loadRoot(email);
  const cfg = await loadConfig(email, root);
  const yearFromConfig = cfg.config.currentYearFolder !== null;
  const yearName = cfg.config.currentYearFolder ?? academicYearFor(new Date());
  const folders = await findYearFolders(email, root, yearName, cfg.config.incomingFolder);
  return { email, root, ...cfg, yearName, yearFromConfig, ...folders };
}

/**
 * Папка документів року для збереження.
 *  - Папки року немає: створює її, лише якщо рік визначено за датою й incomingFolder не задано;
 *    інакше помилка (назву в _config.json задано неправильно або рік ще не скопіювали зі зразка).
 *  - Папка року є, а підпапки incomingFolder у ній немає — створює підпапку.
 */
export async function ensureYearFolder(ws: Workspace): Promise<DriveFile> {
  if (ws.yearFolder) return ws.yearFolder;
  const incoming = ws.config.incomingFolder;
  let yearDir = ws.yearDir;
  if (!yearDir) {
    const error = missingYearError(ws.root, ws.yearName, ws.yearFromConfig, incoming);
    if (error) throw new WorkspaceError(error);
    yearDir = ws.yearDir = await createFolder(ws.email, ws.root.id, ws.yearName);
  }
  ws.yearFolder = incoming ? await createFolder(ws.email, yearDir.id, incoming) : yearDir;
  return ws.yearFolder;
}

/** Шлях для показу в popup, без змін на Диску. */
export function saveLocationOf(ws: Workspace): SaveLocation {
  const error = ws.yearDir ? null : missingYearError(ws.root, ws.yearName, ws.yearFromConfig, ws.config.incomingFolder);
  if (error) throw new WorkspaceError(error);
  return {
    path: `${ws.root.name} / ${yearPath(ws.yearName, ws.config.incomingFolder)}`,
    rootLink: folderLink(ws.root.id),
    yearExists: ws.yearFolder !== null,
  };
}

export async function getSaveLocation(email: string): Promise<SaveLocation> {
  return saveLocationOf(await loadWorkspace(email));
}

/** «Перевірити доступ» на сторінці налаштувань: покроковий звіт. */
export async function checkAccess(email: string): Promise<AccessReport> {
  const items: AccessCheckItem[] = [{ label: 'Акаунт Google', status: 'ok', detail: email }];
  const report = (): AccessReport => ({ items, ok: items.every((i) => i.status !== 'error') });
  const fail = (label: string, err: unknown) => {
    items.push({ label, status: 'error', detail: err instanceof Error ? err.message : String(err) });
    return report();
  };

  let root: DriveFile;
  try {
    root = await loadRoot(email);
    items.push({ label: 'Папка', status: 'ok', detail: root.name, link: folderLink(root.id) });
  } catch (err) {
    return fail('Папка', err);
  }

  if (root.capabilities?.canAddChildren) {
    items.push({ label: 'Право запису', status: 'ok', detail: 'Є' });
  } else {
    items.push({
      label: 'Право запису',
      status: 'error',
      detail: 'Лише перегляд — зберігати документи не вийде. Попросіть завкафедри надати права редагування.',
    });
  }

  let cfg: Awaited<ReturnType<typeof loadConfig>>;
  try {
    cfg = await loadConfig(email, root);
    if (cfg.configSource === 'file') {
      items.push({ label: 'Налаштування', status: 'ok', detail: `${CONFIG_FILE_NAME} прочитано` });
    }
    // Для налаштувань за замовчуванням єдине зауваження вже пояснює ситуацію.
    for (const w of cfg.configWarnings) items.push({ label: 'Налаштування', status: 'warn', detail: w });
  } catch (err) {
    return fail('Налаштування', err);
  }

  const yearFromConfig = cfg.config.currentYearFolder !== null;
  const yearName = cfg.config.currentYearFolder ?? academicYearFor(new Date());
  const incoming = cfg.config.incomingFolder;
  const source = yearFromConfig ? `з ${CONFIG_FILE_NAME}` : 'за поточною датою';
  const path = yearPath(yearName, incoming);
  const { yearDir, yearFolder } = await findYearFolders(email, root, yearName, incoming);
  const missing = yearDir ? null : missingYearError(root, yearName, yearFromConfig, incoming);
  if (yearFolder) {
    items.push({ label: 'Папка року', status: 'ok', detail: `${path} (${source})`, link: folderLink(yearFolder.id) });
  } else if (missing) {
    items.push({ label: 'Папка року', status: 'error', detail: missing });
    return report();
  } else {
    items.push({
      label: 'Папка року',
      status: 'warn',
      detail: `«${path}» (${source}) ще немає — буде створена під час першого збереження.`,
    });
  }

  const registry = yearFolder
    ? await findRegistry(email, yearFolder.id, yearName)
    : null;
  items.push(
    registry
      ? { label: 'Реєстр', status: 'ok', detail: registry.name, link: registry.webViewLink }
      : { label: 'Реєстр', status: 'warn', detail: 'Ще немає — буде створений під час першого збереження.' },
  );

  if (cfg.config.telegram) {
    try {
      const tg = cfg.config.telegram;
      const title = await telegramChatTitle(tg);
      items.push({ label: 'Telegram', status: 'ok', detail: `«${title}»${tg.topicId ? `, тема №${tg.topicId}` : ''}` });
    } catch (err) {
      items.push({ label: 'Telegram', status: 'warn', detail: err instanceof Error ? err.message : String(err) });
    }
  }

  return report();
}
