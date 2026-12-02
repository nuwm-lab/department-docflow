/**
 * Прибирання після сортування: старі порожні папки й точна копія НП — У КОШИК.
 * Окремий файл у проєкті Apps Script («+» → «Скрипт», назва trash). Функція: trashOld.
 * Спершу TRASH_DRY_RUN = true (лише журнал), потім false.
 *
 *  - папку видаляє, лише якщо вона зараз порожня; непорожню лишає й пише, що в ній;
 *  - файл-дубль видаляє, лише якщо вміст збігається з копією в редакції;
 *  - нічого не стирає назавжди: кошик Диска зберігає 30 днів, можна відновити.
 */

const TRASH_ROOT_ID = '18rWYiFz3vjwob9hG2RhA6-u3kGQ1I4X4';
const TRASH_DRY_RUN = true;

/** [де лежить дубль, назва файлу, де лежить оригінал] */
const TRASH_DUPLICATES = [
  ['ОПП та навчальні плани', 'НП_2025_F2_ІПЗ_Інтернет_речей.pdf',
    'Освітні програми та силабуси / 2025 F2 Інтернет речей, бакалавр'],
];

/** Старі папки (шлях від кореня) — у кошик, якщо порожні. */
const TRASH_FOLDERS = [
  'Сертифікати',
  'Закордонні відрядження',
  'Стипендії',
  'Контакти випускники',
  'Профорієтація',
  'Графічні матеріали',
  'Відеоролики',
  'Лабораторія 150',
  'Лабораторія 356',
  '2026-2027 / Протоколи засідання кафедри',
  'ОПП та навчальні плани', // видалиться, коли звідти перенесуть «Перелік_компонент…»
];

const trashLog = [];

function trashOld() {
  const root = DriveApp.getFolderById(TRASH_ROOT_ID);
  trashNote(TRASH_DRY_RUN ? 'ПРОБНИЙ ЗАПУСК — нічого не видаляється' : 'У кошик');

  // 1. Дублі (спершу — щоб їхня папка могла спорожніти).
  const trashedNames = new Set();
  for (const [fromPath, name, origPath] of TRASH_DUPLICATES) {
    const copy = trashFile(root, fromPath, name);
    const orig = trashFile(root, origPath, name);
    if (!copy) { trashNote(`= «${fromPath} / ${name}» уже немає`); continue; }
    if (!orig) { trashNote(`! немає оригіналу «${origPath} / ${name}» — копію лишаю`); continue; }
    if (copy.getSize() !== orig.getSize() || trashDigest(copy) !== trashDigest(orig)) {
      trashNote(`≠ «${fromPath} / ${name}» відрізняється від оригіналу — лишаю`);
      continue;
    }
    if (trashPut(copy, `${fromPath} / ${name} (точна копія)`)) trashedNames.add(`${fromPath}\n${name}`);
  }

  // 2. Порожні папки.
  for (const path of TRASH_FOLDERS) {
    const folder = trashFolder(root, path);
    if (!folder) { trashNote(`= «${path}» уже немає`); continue; }
    const left = [];
    const files = folder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      if (f.isTrashed() || trashedNames.has(`${path}\n${f.getName()}`)) continue;
      left.push(f.getName());
    }
    const subs = folder.getFolders();
    while (subs.hasNext()) {
      const s = subs.next();
      if (!s.isTrashed()) left.push(s.getName() + '/');
    }
    if (left.length) { trashNote(`… «${path}» не порожня (${left.join(', ')}) — лишаю`); continue; }
    trashPut(folder, path);
  }

  for (let i = 0; i < trashLog.length; i += 30) console.log(trashLog.slice(i, i + 30).join('\n'));
}

/**
 * У кошик. У «Моєму диску» це може лише власник елемента — інакше «У доступі відмовлено»;
 * тоді пишемо, хто власник, і йдемо далі.
 */
function trashPut(item, label) {
  if (TRASH_DRY_RUN) { trashNote(`🗑 ${label}`); return true; }
  try {
    item.setTrashed(true);
    trashNote(`🗑 ${label}`);
    return true;
  } catch (e) {
    let owner = '?';
    try { owner = item.getOwner() ? item.getOwner().getEmail() : 'Спільний диск'; } catch (_) { /* немає доступу */ }
    trashNote(`✗ ${label} — не можу видалити (власник: ${owner}); видаляє власник вручну`);
    return false;
  }
}

function trashDigest(file) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, file.getBlob().getBytes()));
}

function trashFile(root, path, name) {
  const folder = trashFolder(root, path);
  if (!folder) return null;
  const it = folder.getFilesByName(name);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}

/** Папка за шляхом «А / Б» від кореня (без тих, що вже в кошику). */
function trashFolder(root, path) {
  let cur = root;
  for (const part of path.split(' / ').filter(Boolean)) {
    const it = cur.getFoldersByName(part);
    let next = null;
    while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) { next = f; break; } }
    if (!next) return null;
    cur = next;
  }
  return cur;
}

function trashNote(line) { trashLog.push(line); }
