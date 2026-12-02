/**
 * Сортування папки кафедри за планом (після того, як drive-structure.gs створив каркас).
 *
 * ЯК ЗАПУСТИТИ
 *  - Додайте цей файл у той самий проєкт Apps Script як новий файл («+» → «Скрипт», назва sort)
 *    або в окремий проєкт — імена тут не перетинаються з drive-structure.gs.
 *  - Функція sortAll, спершу SORT_DRY_RUN = true (лише журнал), потім false.
 *
 * ЩО РОБИТЬ
 *  - лише ПЕРЕМІЩУЄ й ПЕРЕЙМЕНОВУЄ: нічого не видаляє, нічого не копіює;
 *  - папки акредитацій, «Вхідна документація» (її веде розширення), Applied Health Informatics,
 *    «Сертифікат.png» і «Про повторне вивчення…» не чіпає — вони у відкритих питаннях;
 *  - якщо в місці призначення вже є елемент з такою самою назвою — не переносить, пише «дубль»;
 *  - старі папки, що спорожніли, лишаються — їх видаляєте ви після перевірки (журнал їх назве).
 *  - повторний запуск безпечний: уже перенесене просто не знайдеться на старому місці.
 */

const SORT_ROOT_ID = '18rWYiFz3vjwob9hG2RhA6-u3kGQ1I4X4';
const SORT_DRY_RUN = true;

const Y1 = '2025-2026';
const Y2 = '2026-2027';
const NORM = '00. Нормативна база';
const SAMPLES = '00. Нормативна база / Зразки';
const OP = 'Освітні програми та силабуси';
const MTB = 'Матеріально-технічна база';

/** Редакції ОП: стара папка → нова назва в «Освітні програми та силабуси». */
const EDITIONS = [
  ['ОПП та навчальні плани / 2017 121 Інтернет речей', '2017 121 Інтернет речей, бакалавр'],
  ['ОПП та навчальні плани / 2019 121 Інтернет речей', '2019 121 Інтернет речей, бакалавр'],
  ['ОПП та навчальні плани / 2021_121_ІнтернетРечей', '2021 121 Інтернет речей, бакалавр'],
  ['ОПП та навчальні плани / 2025 F2 Інтернет речей', '2025 F2 Інтернет речей, бакалавр'],
  ['ОПП та навчальні плани / 2026 F2 Інтернет речей з ОНС', '2026 F2 Інтернет речей з ОНС, бакалавр'],
  ['ОПП та навчальні плани / Магістратура 2025', '2025 F2 Інженерія програмного забезпечення, магістр'],
];

/**
 * Правила: [звідки (папка), що (regex назви або null = усе), куди (папка), тип]
 *   тип: 'files' — лише файли, 'folders' — лише папки, 'all' — усе.
 * Перевіряються згори донизу; елемент переноситься за першим правилом, що спрацювало.
 */
const RULES = [
  // Корінь
  ['', /^Наказ - Про створення кафедри|^Стандарт 121/, NORM, 'files'],
  ['', /Програма фахового іспиту/, `${Y1} / 85. Вступ і профорієнтація`, 'files'],
  ['', /^Мейджори та майнори$/, `${Y2} / 40. Освітній процес`, 'files'],

  // Дрібні розділи кореня
  ['Сертифікати', null, 'Викладачі', 'folders'],
  ['Викладачі', /досягнен/i, SAMPLES, 'files'],
  ['Закордонні відрядження', null, `${Y2} / 80. Мобільність і відрядження`, 'all'],
  ['Стипендії', /^Приклад/i, SAMPLES, 'all'],
  ['Стипендії', /^(?!Приклад)/i, `${Y1} / 40. Освітній процес`, 'all'],
  ['Контакти випускники', null, `${Y1} / 90. Випускники`, 'all'],
  ['Профорієтація', null, `${Y2} / 85. Вступ і профорієнтація`, 'all'],
  ['Графічні матеріали', null, 'Популяризація / Графіка', 'all'],
  ['Відеоролики', null, 'Популяризація / Відео', 'all'],
  ['Лабораторія 150', null, `${MTB} / Лабораторія 150 (Smart Systems Lab)`, 'all'],
  ['Лабораторія 356', null, `${MTB} / Лабораторія 356`, 'all'],

  // 2025-2026
  [Y1, /^Академзаборгованості|^Мейджори і мейнори$|^СПИСКИ/, `${Y1} / 40. Освітній процес`, 'files'],
  [Y1, /^Опитування здобувачів$/, `${Y1} / 50. Якість освіти`, 'folders'],
  [Y1, /^Захист бакалаврів 2026$/, `${Y1} / 70. Кваліфікаційні роботи і захист`, 'folders'],
  [`${Y1} / 70. Кваліфікаційні роботи і захист`, /^Приклад 2025/, SAMPLES, 'all'],

  // 2026-2027
  [Y2, /^Навантаження викладачів$|^Розклад консультацій$/, `${Y2} / 15. Навантаження, розклад і відпустки`, 'folders'],
  [Y2, /відпусток/i, `${Y2} / 15. Навантаження, розклад і відпустки`, 'files'],
  [`${Y2} / Протоколи засідання кафедри`, null, `${Y2} / 25. Протоколи засідань кафедри`, 'all'],
  [Y2, /^Списки студентів$|^Фахові бакалаври/, `${Y2} / 40. Освітній процес`, 'folders'],
  [Y2, /^Вибір мейджора/, `${Y2} / 40. Освітній процес`, 'files'],
  [Y2, /^Теми (бакалаврських|магістерських) робіт|^Наказ теми|^Додаток_1_Наказ_теми/, `${Y2} / 70. Кваліфікаційні роботи і захист`, 'files'],

  // ОПП та навчальні плани: файли з кореня розділу (після перенесення редакцій)
  ['ОПП та навчальні плани', /Методичні вказівки/i, `${Y2} / 10. Робочі плани`, 'files'],
];

const sortLog = [];

function sortAll() {
  const root = DriveApp.getFolderById(SORT_ROOT_ID);
  sortNote(SORT_DRY_RUN ? 'ПРОБНИЙ ЗАПУСК — нічого не переноситься' : 'Сортування');

  // 1. Редакції ОП: перенести папку цілою й перейменувати.
  const op = sortFolder(root, OP);
  for (const [from, newName] of EDITIONS) {
    const src = sortFolder(root, from, true);
    if (!src || !op) continue;
    if (op.getFoldersByName(newName).hasNext()) { sortNote(`= «${newName}» уже на місці`); continue; }
    sortNote(`→ ${from}  ⇒  ${OP} / ${newName}`);
    if (!SORT_DRY_RUN) { src.moveTo(op); src.setName(newName); }
  }

  // 2. Файли з кореня «ОПП та навчальні плани» — у редакцію за роком у назві.
  sortProgramFiles(root, op);

  // 3. Решта правил.
  for (const [from, re, to, kind] of RULES) applyRule(root, from, re, to, kind);

  // 4. Що лишилося у старих розділах.
  for (const name of ['ОПП та навчальні плани', 'Сертифікати', 'Закордонні відрядження', 'Стипендії',
    'Контакти випускники', 'Профорієтація', 'Графічні матеріали', 'Відеоролики', 'Лабораторія 150',
    'Лабораторія 356', `${Y2} / Протоколи засідання кафедри`]) reportLeftovers(root, name);

  // Журнал частинами: один великий console.log Apps Script обрізає.
  for (let i = 0; i < sortLog.length; i += 30) console.log(sortLog.slice(i, i + 30).join('\n'));
}

function sortProgramFiles(root, op) {
  const src = sortFolder(root, 'ОПП та навчальні плани', true);
  if (!src || !op) return;
  const files = src.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    if (/Методичні вказівки/i.test(name)) continue; // правило нижче
    const year = (name.match(/20[12]\d/) || [])[0] || null;
    const master = /магістр/i.test(name);
    // Без року — лише якщо підходить рівно одна редакція (напр., єдина магістерська).
    const target = findEdition(op, year, master);
    if (!target) {
      const why = year ? `немає редакції ${year}` : 'рік у назві не знайдено, редакцій кілька';
      sortNote(`? ОПП та навчальні плани / ${name} — ${why}${master ? ' (магістр)' : ''}, лишається`);
      continue;
    }
    moveItem(f, target, `ОПП та навчальні плани / ${name}`, `${OP} / ${target.getName()}`);
  }
}

/** Папка редакції за роком (за назвою після перенесення або за старою назвою — у пробному запуску). */
function findEdition(op, year, master) {
  const fits = (n) => (!year || n.startsWith(year + ' ')) && /магістр/.test(n) === master;
  const found = [];
  const it = op.getFolders();
  while (it.hasNext()) { const f = it.next(); if (fits(f.getName())) found.push(f); }
  if (!found.length && SORT_DRY_RUN) {
    for (const [, n] of EDITIONS) if (fits(n)) found.push({ getName: () => n, isStub: true });
  }
  return found.length === 1 ? found[0] : null;
}

function applyRule(root, from, re, to, kind) {
  const src = from ? sortFolder(root, from, true) : root;
  const dst = sortFolder(root, to);
  if (!src || !dst) return;
  const items = [];
  if (kind !== 'folders') { const it = src.getFiles(); while (it.hasNext()) items.push(it.next()); }
  if (kind !== 'files') { const it = src.getFolders(); while (it.hasNext()) items.push(it.next()); }
  for (const item of items) {
    if (re && !re.test(item.getName())) continue;
    moveItem(item, dst, `${from || '(корінь)'} / ${item.getName()}`, to);
  }
}

function moveItem(item, dst, fromLabel, toLabel) {
  const name = item.getName();
  const exists = dst.isStub ? false
    : dst.getFilesByName(name).hasNext() || dst.getFoldersByName(name).hasNext();
  if (exists) { sortNote(`! дубль: ${fromLabel} — у «${toLabel}» вже є «${name}», не переношу`); return; }
  sortNote(`→ ${fromLabel}  ⇒  ${toLabel}`);
  if (!SORT_DRY_RUN) item.moveTo(dst);
}

function reportLeftovers(root, path) {
  const f = sortFolder(root, path, true);
  if (!f) return;
  const names = [];
  const files = f.getFiles(); while (files.hasNext()) names.push(files.next().getName());
  const folders = f.getFolders(); while (folders.hasNext()) names.push(folders.next().getName() + '/');
  if (SORT_DRY_RUN) return; // у пробному запуску нічого ще не перенесено
  sortNote(names.length ? `… у «${path}» лишилось: ${names.join(', ')}` : `∅ «${path}» порожня — можна видалити`);
}

/** Папка за шляхом «А / Б / В» від кореня. quiet — не писати, якщо її немає. */
function sortFolder(root, path, quiet) {
  let cur = root;
  for (const part of path.split(' / ').filter(Boolean)) {
    const it = cur.getFoldersByName(part);
    if (!it.hasNext()) { if (!quiet) sortNote(`✗ немає папки «${path}»`); return null; }
    cur = it.next();
    if (it.hasNext()) { sortNote(`✗ «${path}»: кілька папок «${part}», пропущено`); return null; }
  }
  return cur;
}

function sortNote(line) {
  sortLog.push(line);
}
