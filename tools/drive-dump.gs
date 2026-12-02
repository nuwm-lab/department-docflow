/**
 * Знімок структури папки кафедри — лише ЧИТАЄ, нічого не змінює.
 * Окремий файл у проєкті Apps Script («+» → «Скрипт», назва dump). Функція: dumpTree.
 * Результат — у журналі виконання: скопіюйте його повністю.
 *
 * Налаштування нижче: з якої папки почати, наскільки глибоко, скільки файлів показувати в папці.
 */

const DUMP_ROOT_ID = '18rWYiFz3vjwob9hG2RhA6-u3kGQ1I4X4';
/** Шлях від кореня, з якого почати ('' — увесь корінь), напр. '2026-2027 / 05. Вхідна документація'. */
const DUMP_START = '';
const DUMP_MAX_DEPTH = 3;
const DUMP_MAX_FILES = 12;
/** Ці папки показуємо одним рядком, без вмісту. */
const DUMP_COLLAPSE = [/^Акредитація/];

const dumpLog = [];

function dumpTree() {
  let start = DriveApp.getFolderById(DUMP_ROOT_ID);
  for (const part of DUMP_START.split(' / ').filter(Boolean)) {
    const it = start.getFoldersByName(part);
    if (!it.hasNext()) { console.log(`Немає папки «${DUMP_START}»`); return; }
    start = it.next();
  }
  dumpLog.push(`${start.getName()}/`);
  dumpFolder(start, '', 1);
  for (let i = 0; i < dumpLog.length; i += 40) console.log(dumpLog.slice(i, i + 40).join('\n'));
}

function dumpFolder(folder, prefix, depth) {
  const folders = [];
  const fit = folder.getFolders();
  while (fit.hasNext()) { const f = fit.next(); if (!f.isTrashed()) folders.push(f); }
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) files.push(f); }
  const byName = (a, b) => a.getName().localeCompare(b.getName(), 'uk', { numeric: true });
  folders.sort(byName);
  files.sort(byName);

  const shownFiles = files.slice(0, DUMP_MAX_FILES);
  const hiddenFiles = files.length - shownFiles.length;
  const rows = [
    ...folders.map((f) => ({ folder: f })),
    ...shownFiles.map((f) => ({ file: f })),
    ...(hiddenFiles ? [{ more: hiddenFiles }] : []),
  ];

  rows.forEach((row, i) => {
    const last = i === rows.length - 1;
    const branch = prefix + (last ? '└── ' : '├── ');
    const next = prefix + (last ? '    ' : '│   ');
    if (row.more) { dumpLog.push(`${branch}… ще ${row.more} файлів`); return; }
    if (row.file) { dumpLog.push(`${branch}${row.file.getName()}${dumpKind(row.file)}`); return; }

    const f = row.folder;
    const name = f.getName();
    if (DUMP_COLLAPSE.some((re) => re.test(name)) || depth >= DUMP_MAX_DEPTH) {
      dumpLog.push(`${branch}${name}/  ${dumpCount(f)}`);
      return;
    }
    dumpLog.push(`${branch}${name}/`);
    dumpFolder(f, next, depth + 1);
  });
}

/** Тип для таблиць, документів і ярликів (у звичайних файлів він видний з розширення). */
function dumpKind(file) {
  const mime = file.getMimeType();
  if (mime === MimeType.GOOGLE_SHEETS) return '  [таблиця]';
  if (mime === MimeType.GOOGLE_DOCS) return '  [документ]';
  if (mime === MimeType.GOOGLE_FORMS) return '  [форма]';
  if (mime === MimeType.SHORTCUT) return '  [ярлик]';
  return '';
}

/** «(3 папки, 12 файлів)» — без заходу глибше. */
function dumpCount(folder) {
  let nf = 0;
  let nd = 0;
  const a = folder.getFolders(); while (a.hasNext()) { if (!a.next().isTrashed()) nd++; }
  const b = folder.getFiles(); while (b.hasNext()) { if (!b.next().isTrashed()) nf++; }
  return nd || nf ? `(${nd} папок, ${nf} файлів)` : '(порожня)';
}
