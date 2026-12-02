/**
 * Крок після сортування (drive-sort.gs). Окремий файл у тому самому проєкті Apps Script.
 * Функція: nextSteps. Спершу NEXT_DRY_RUN = true (лише журнал), потім false.
 *
 * ЩО РОБИТЬ
 *  1. «Сертифікат.png» з кореня → «Освітні програми та силабуси», з повною назвою.
 *  2. Папка «Силабуси» в найновішій редакції кожної програми.
 *  3. Порівнює дубль НП_2025… (старий і в редакції) — однакові чи ні. Нічого не видаляє.
 *  4. Перелічує старі папки: порожні чи ні. Видаляєте ви вручну.
 */

const NEXT_ROOT_ID = '18rWYiFz3vjwob9hG2RhA6-u3kGQ1I4X4';
const NEXT_DRY_RUN = true;

const NEXT_OP = 'Освітні програми та силабуси';
const NEXT_CERT_FROM = 'Сертифікат.png';
const NEXT_CERT_TO = 'Сертифікат про акредитацію ОП Інтернет речей, бакалавр (дійсний до 2026).png';
const NEXT_SYLLABI = 'Силабуси';
const NEXT_SYLLABI_DESCRIPTION = 'Силабуси дисциплін цієї редакції ОП — по файлу на дисципліну. Нова редакція ОП — нова папка; незмінні силабуси копіюємо туди.';
const NEXT_EDITION_RE = /^(\d{4}) (\S+) (.+)$/; // рік, код, «назва, рівень»

const NEXT_DUPLICATES = [
  ['ОПП та навчальні плани', 'НП_2025_F2_ІПЗ_Інтернет_речей.pdf', `${NEXT_OP} / 2025 F2 Інтернет речей, бакалавр`],
];

const NEXT_OLD_FOLDERS = ['ОПП та навчальні плани', 'Сертифікати', 'Закордонні відрядження', 'Стипендії',
  'Контакти випускники', 'Профорієтація', 'Графічні матеріали', 'Відеоролики', 'Лабораторія 150',
  'Лабораторія 356', '2026-2027 / Протоколи засідання кафедри'];

const nextLog = [];

function nextSteps() {
  const root = DriveApp.getFolderById(NEXT_ROOT_ID);
  const op = nextFolder(root, NEXT_OP);
  nextNote(NEXT_DRY_RUN ? 'ПРОБНИЙ ЗАПУСК — нічого не змінюється' : 'Виконання');
  if (!op) return nextFlush();

  // 1. Сертифікат
  nextNote('— Сертифікат');
  const certs = root.getFilesByName(NEXT_CERT_FROM);
  if (!certs.hasNext()) {
    nextNote(op.getFilesByName(NEXT_CERT_TO).hasNext() ? `= «${NEXT_CERT_TO}» уже на місці` : `✗ немає «${NEXT_CERT_FROM}» у корені`);
  } else if (op.getFilesByName(NEXT_CERT_TO).hasNext()) {
    nextNote(`! у «${NEXT_OP}» уже є «${NEXT_CERT_TO}», не переношу`);
  } else {
    const cert = certs.next();
    nextNote(`→ (корінь) / ${NEXT_CERT_FROM}  ⇒  ${NEXT_OP} / ${NEXT_CERT_TO}`);
    if (!NEXT_DRY_RUN) { cert.moveTo(op); cert.setName(NEXT_CERT_TO); }
  }

  // 2. Силабуси в найновішій редакції кожної програми
  nextNote('— Силабуси');
  const latest = new Map(); // «назва, рівень» → найновіша редакція
  const editions = op.getFolders();
  while (editions.hasNext()) {
    const f = editions.next();
    const m = NEXT_EDITION_RE.exec(f.getName());
    if (!m) { nextNote(`? «${f.getName()}» — назва не за зразком «рік код назва, рівень», пропущено`); continue; }
    const prev = latest.get(m[3]);
    if (!prev || Number(m[1]) > prev.year) latest.set(m[3], { year: Number(m[1]), folder: f });
  }
  for (const { folder } of latest.values()) {
    if (folder.getFoldersByName(NEXT_SYLLABI).hasNext()) { nextNote(`= ${folder.getName()} / ${NEXT_SYLLABI} уже є`); continue; }
    nextNote(`+ ${folder.getName()} / ${NEXT_SYLLABI}`);
    if (!NEXT_DRY_RUN) folder.createFolder(NEXT_SYLLABI).setDescription(NEXT_SYLLABI_DESCRIPTION);
  }

  // 3. Дублі: однакові чи різні
  nextNote('— Дублі');
  for (const [fromPath, name, toPath] of NEXT_DUPLICATES) {
    const a = nextFile(root, fromPath, name);
    const b = nextFile(root, toPath, name);
    if (!a || !b) { nextNote(`= «${name}»: дубля вже немає`); continue; }
    const same = a.getSize() === b.getSize() && nextDigest(a) === nextDigest(b);
    nextNote(same
      ? `≡ «${name}» у «${fromPath}» — точна копія файлу в редакції, старий можна видалити`
      : `≠ «${name}» у «${fromPath}» відрізняється від файлу в редакції (${a.getSize()} і ${b.getSize()} байт, змінено ${a.getLastUpdated().toLocaleDateString()} і ${b.getLastUpdated().toLocaleDateString()}) — перегляньте обидва`);
  }

  // 4. Старі папки
  nextNote('— Старі папки');
  for (const path of NEXT_OLD_FOLDERS) {
    const f = nextFolder(root, path, true);
    if (!f) { nextNote(`= «${path}» уже немає`); continue; }
    const names = [];
    const files = f.getFiles(); while (files.hasNext()) names.push(files.next().getName());
    const folders = f.getFolders(); while (folders.hasNext()) names.push(folders.next().getName() + '/');
    nextNote(names.length ? `… «${path}»: ${names.join(', ')}` : `∅ «${path}» порожня — можна видалити`);
  }

  nextFlush();
}

/**
 * У КОШИК: старі папки зі списку NEXT_OLD_FOLDERS — лише ті, що зараз порожні,
 * і дублі з NEXT_DUPLICATES — лише точні копії (той самий вміст).
 * Кошик Диска зберігає їх 30 днів — можна відновити. Залежить від NEXT_DRY_RUN.
 */
function nextTrash() {
  const root = DriveApp.getFolderById(NEXT_ROOT_ID);
  nextNote(NEXT_DRY_RUN ? 'ПРОБНИЙ ЗАПУСК — нічого не видаляється' : 'У кошик');

  // Спершу дублі: після цього «ОПП та навчальні плани» може спорожніти.
  for (const [fromPath, name, toPath] of NEXT_DUPLICATES) {
    const a = nextFile(root, fromPath, name);
    const b = nextFile(root, toPath, name);
    if (!a || !b) { nextNote(`= «${name}»: дубля вже немає`); continue; }
    if (a.getSize() !== b.getSize() || nextDigest(a) !== nextDigest(b)) {
      nextNote(`≠ «${fromPath} / ${name}» відрізняється від копії в редакції — лишаю`);
      continue;
    }
    nextNote(`🗑 ${fromPath} / ${name} (точна копія)`);
    if (!NEXT_DRY_RUN) a.setTrashed(true);
  }

  for (const path of NEXT_OLD_FOLDERS) {
    const f = nextFolder(root, path, true);
    if (!f) { nextNote(`= «${path}» уже немає`); continue; }
    const files = f.getFiles();
    const folders = f.getFolders();
    const leftovers = [];
    while (files.hasNext()) {
      const file = files.next();
      const name = file.getName();
      if (file.isTrashed()) continue; // уже в кошику (напр., дубль із цього запуску)
      // У пробному запуску дубль ще на місці, але його теж буде видалено.
      if (NEXT_DRY_RUN && NEXT_DUPLICATES.some(([p, n]) => p === path && n === name)) continue;
      leftovers.push(name);
    }
    while (folders.hasNext()) { const sub = folders.next(); if (!sub.isTrashed()) leftovers.push(sub.getName() + '/'); }
    if (leftovers.length) { nextNote(`… «${path}» не порожня (${leftovers.join(', ')}) — лишаю`); continue; }
    nextNote(`🗑 ${path}`);
    if (!NEXT_DRY_RUN) f.setTrashed(true);
  }

  nextFlush();
}

function nextDigest(file) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, file.getBlob().getBytes()));
}

function nextFile(root, path, name) {
  const folder = nextFolder(root, path, true);
  if (!folder) return null;
  const it = folder.getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}

/** Папка за шляхом «А / Б» від кореня. */
function nextFolder(root, path, quiet) {
  let cur = root;
  for (const part of path.split(' / ').filter(Boolean)) {
    const it = cur.getFoldersByName(part);
    if (!it.hasNext()) { if (!quiet) nextNote(`✗ немає папки «${path}»`); return null; }
    cur = it.next();
  }
  return cur;
}

function nextNote(line) { nextLog.push(line); }

function nextFlush() {
  for (let i = 0; i < nextLog.length; i += 30) console.log(nextLog.slice(i, i + 30).join('\n'));
}
