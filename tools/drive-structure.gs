/**
 * Каркас папки кафедри на Google Диску (гібридна модель: роки + розділи поза роками).
 *
 * ЯК ЗАПУСТИТИ
 *  1. Увійдіть в акаунт — ВЛАСНИК папки кафедри (усе, що створить скрипт, належатиме йому).
 *  2. https://script.google.com → «Новий проєкт» → вставте весь цей файл замість вмісту Code.gs → збережіть.
 *  3. Угорі виберіть функцію setup → «Виконати» → дозвольте доступ до Диска й Документів.
 *     Перший запуск — ПРОБНИЙ (DRY_RUN = true): нічого не створює, лише пише в журнал виконання,
 *     що буде створено. Перегляньте журнал.
 *  4. Поставте DRY_RUN = false → знову setup → «Виконати».
 *  5. Після того як папки редакцій ОП перенесено в «Освітні програми та силабуси» й перейменовано
 *     («2025 F2 Інтернет речей, бакалавр»): функція addSyllabusFolders — додає «Силабуси» в чинну
 *     (найновішу) редакцію кожної програми.
 *  6. Навесні новий рік = копія папки-зразка «2000-2001 (шаблон)» з новою назвою. У вебверсії Диска папку
 *     скопіювати не можна, тому: Google Диск для комп'ютера (копіювати й вставити папку в Провіднику)
 *     або тут функція copyYearTemplate (впишіть рік у NEW_YEAR).
 *
 * ЩО РОБИТЬ
 *  - створює лише те, чого ще немає; повторний запуск безпечний;
 *  - НІЧОГО не переміщує й не видаляє;
 *  - папки акредитацій не чіпає;
 *  - якщо в році вже є розділ з тим самим номером («30. Практика»), новий не створює, а
 *    перейменовує наявний за заготовкою (RENAME_NUMBERED = true) або лише пише про нього в журнал.
 */

const ROOT_FOLDER_ID = '18rWYiFz3vjwob9hG2RhA6-u3kGQ1I4X4'; // «Кафедра ІПЗтаШІ»
const DRY_RUN = true;
/** Перейменовувати наявні розділи року з тим самим номером («20. Співпраця» → «20. Співпраця і стейкхолдери»).
 *  Вміст, посилання й доступи при перейменуванні не змінюються. */
const RENAME_NUMBERED = true;
const YEARS = ['2025-2026', '2026-2027'];
/** Папка-зразок року: порожні розділи з описами. Не наповнюємо — лише копіюємо. */
const TEMPLATE_YEAR = '2000-2001 (шаблон)';
/** Для copyYearTemplate: назва нового року. */
const NEW_YEAR = '2027-2028';

/** Розділ освітніх програм: папка на кожну редакцію ОП — «рік код назва, рівень»
 *  («2025 F2 Інтернет речей, бакалавр»). Папки редакцій скрипт не створює: їх переносять
 *  і перейменовують із «ОПП та навчальні плани» за планом сортування. */
const PROGRAMS_SECTION = 'Освітні програми та силабуси';
const EDITION_RE = /^(\d{4}) (\S+) (.+)$/; // рік, код, «назва, рівень»

/** Єдина інструкція — у корені; у роках підказки є в описах розділів. */
const ROOT_GUIDE = '00. Як працювати з цією папкою';

/** Заготовка навчального року: номер і назва розділу, що туди класти. */
const YEAR_SECTIONS = [
  ['05. Вхідна документація', 'Вхідні накази, розпорядження, листи з iDoc і пошти. Зберігає розширення «Вхідна документація кафедри» разом із реєстром — вручну сюди не кладемо. Поки розширення не оновлено, воно зберігає у старе місце «Вхідна документація».'],
  ['10. Робочі плани', 'Робочі навчальні плани на рік, методичні вказівки. Силабуси — не тут, а в «Освітні програми та силабуси / <редакція ОП> / Силабуси».'],
  ['15. Навантаження, розклад і відпустки', 'Розподіл навантаження, індивідуальні плани, розклад консультацій, графік відпусток.'],
  ['20. Співпраця і стейкхолдери', 'Договори й листування з роботодавцями, зустрічі зі стейкхолдерами, гостьові лекції.'],
  ['25. Протоколи засідань кафедри', 'Протоколи й витяги з них — по файлу на засідання.'],
  ['30. Практика', 'Накази, бази практик, звіти, щоденники — по підпапці на вид практики й групу.'],
  ['40. Освітній процес', 'Списки студентів, вибіркові дисципліни (мейджори, майнори), академрізниця, перезарахування, заборгованості, стипендії.'],
  ['50. Якість освіти', 'Опитування здобувачів і випускників, звіти за результатами, рада з якості.'],
  ['60. Курсові роботи', 'Курсові роботи — по підпапці на дисципліну.'],
  ['70. Кваліфікаційні роботи і захист', 'Теми й накази про керівників, кваліфікаційні роботи, документи для захисту.'],
  ['80. Мобільність і відрядження', 'Академічна мобільність, закордонні відрядження, міжнародні проєкти.'],
  ['85. Вступ і профорієнтація', 'Програми вступних іспитів, олімпіади, профорієнтаційні заходи.'],
  ['90. Випускники', 'Інформація на дипломи, контакти випускників.'],
];

/** Розділи поза роками: назва, опис, підпапки. */
const ROOT_SECTIONS = [
  ['00. Нормативна база', 'Установчі документи кафедри, стандарти вищої освіти, положення. У «Зразки» — приклади оформлення.', ['Зразки']],
  [PROGRAMS_SECTION, 'По папці на редакцію освітньої програми: «рік код назва, рівень» («2025 F2 Інтернет речей, бакалавр»). У папці — ОПП, навчальні плани наборів за цією редакцією, рецензії; у підпапці «Силабуси» — силабуси редакції. Таблиця «Реєстр ОП» — сертифікати й строки акредитацій.', []],
  ['Викладачі', 'Папка на кожного викладача: підвищення кваліфікації, публікації, резюме, контракт. Доступ обмежений — тут персональні дані.', []],
  ['Матеріально-технічна база', 'Лабораторії: описи, договори, закупівлі, фото.', ['Лабораторія 150 (Smart Systems Lab)', 'Лабораторія 356']],
  ['Популяризація', 'Відео, графіка, дописи в соцмережах.', ['Відео', 'Графіка', 'Соцмережі']],
  ['Архів', 'Закриті роки, старі редакції, чернетки.', []],
];

/** Папка редакції ОП: файли прямо в ній, підпапка лише для силабусів (їх десятки). */
const EDITION_DESCRIPTION = 'Редакція освітньої програми. Тут — ОПП, навчальні плани наборів за цією редакцією («НП набір 2025»), рецензії, перелік компонент. Силабуси — у підпапці «Силабуси». Нова редакція ОП — нова папка поруч.';
const SYLLABI_FOLDER = 'Силабуси';
const SYLLABI_DESCRIPTION = 'Силабуси дисциплін цієї редакції ОП — по файлу на дисципліну. Нова редакція ОП — нова папка; незмінні силабуси копіюємо туди.';

const REGISTRY_NAME = 'Реєстр ОП';
const REGISTRY_HEADERS = ['Програма', 'Рівень', 'Шифр і спеціальність', 'Сертифікат №', 'Дійсний до', 'Наступна акредитація', 'Гарант', 'Примітка'];

const log = [];

// ───────────────────────── точки входу ─────────────────────────

function setup() {
  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  note(`${DRY_RUN ? 'ПРОБНИЙ ЗАПУСК — нічого не створюється' : 'Створення'} у «${root.getName()}»`);

  for (const [name, description, subfolders] of ROOT_SECTIONS) {
    const section = ensureFolder(root, name, description);
    for (const sub of subfolders) ensureFolder(section, sub, '');
    if (name === PROGRAMS_SECTION) setupPrograms(section);
  }
  for (const year of [TEMPLATE_YEAR, ...YEARS]) setupYear(root, year);
  ensureRootGuide(root);
  finish();
}

/** Новий рік = копія зразка «2000-2001 (шаблон)» (підпапки та їхні описи) під назвою NEW_YEAR. */
function copyYearTemplate() {
  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const template = findYearFolder(root, TEMPLATE_YEAR);
  if (!template) throw new Error(`Немає папки-зразка «${TEMPLATE_YEAR}» — спершу запустіть setup.`);
  if (findYearFolder(root, NEW_YEAR)) throw new Error(`Папка «${NEW_YEAR}» уже є.`);
  note(`${DRY_RUN ? 'ПРОБНИЙ ЗАПУСК' : 'Копіювання'}: «${TEMPLATE_YEAR}» → «${NEW_YEAR}»`);
  if (!DRY_RUN) {
    const target = root.createFolder(NEW_YEAR);
    target.setDescription(yearDescription(NEW_YEAR));
    copyContents(template, target);
  }
  finish();
}

function copyContents(source, target) {
  const folders = source.getFolders();
  while (folders.hasNext()) {
    const f = folders.next();
    const copy = target.createFolder(f.getName());
    copy.setDescription(f.getDescription() || '');
    copyContents(f, copy);
  }
  const files = source.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    file.makeCopy(file.getName(), target);
  }
}

/** «Силабуси» в найновішій редакції кожної програми розділу «Освітні програми та силабуси». */
function addSyllabusFolders() {
  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const it = root.getFoldersByName(PROGRAMS_SECTION);
  if (!it.hasNext()) throw new Error(`Немає розділу «${PROGRAMS_SECTION}» — спершу запустіть setup.`);
  const section = it.next();
  note(`${DRY_RUN ? 'ПРОБНИЙ ЗАПУСК' : 'Силабуси'} у «${PROGRAMS_SECTION}»`);

  const latest = new Map(); // «назва, рівень» → найновіша папка редакції
  const editions = section.getFolders();
  while (editions.hasNext()) {
    const f = editions.next();
    const m = EDITION_RE.exec(f.getName());
    if (!m) {
      note(`? «${f.getName()}» — назва не за зразком «рік код назва, рівень», пропущено`);
      continue;
    }
    const prev = latest.get(m[3]);
    if (!prev || Number(m[1]) > prev.year) latest.set(m[3], { year: Number(m[1]), folder: f });
  }
  for (const { folder } of latest.values()) {
    if (!DRY_RUN && !folder.getDescription()) folder.setDescription(EDITION_DESCRIPTION);
    ensureFolder(folder, SYLLABI_FOLDER, SYLLABI_DESCRIPTION);
  }
  finish();
}

function yearDescription(year) {
  return year === TEMPLATE_YEAR
    ? 'ЗРАЗОК РОКУ — не наповнювати. Новий рік: копія цієї папки з новою назвою.'
    : `Навчальний рік ${year}. Що куди — в описі кожного розділу та в «${ROOT_GUIDE}» у корені.`;
}

// ───────────────────────── структура ─────────────────────────

function setupPrograms(section) {
  if (!hasFile(section, REGISTRY_NAME)) {
    note(`+ таблиця «${REGISTRY_NAME}»`);
    if (!DRY_RUN) {
      const ss = SpreadsheetApp.create(REGISTRY_NAME);
      const sheet = ss.getSheets()[0];
      sheet.getRange(1, 1, 1, REGISTRY_HEADERS.length).setValues([REGISTRY_HEADERS]).setFontWeight('bold');
      sheet.setFrozenRows(1);
      DriveApp.getFileById(ss.getId()).moveTo(section);
    }
  }
}

function setupYear(root, year) {
  const yearFolder = findYearFolder(root, year) || ensureFolder(root, year, yearDescription(year));
  for (const [name, description] of YEAR_SECTIONS) {
    const number = name.split(' ')[0];
    const existing = yearFolder && findByNumber(yearFolder, number);
    if (existing && existing.getName() !== name) {
      if (RENAME_NUMBERED) {
        note(`~ ${year}: «${existing.getName()}» → «${name}»`);
        if (!DRY_RUN) {
          existing.setName(name);
          if (!existing.getDescription()) existing.setDescription(description);
        }
      } else {
        note(`! ${year}: розділ ${number} уже є як «${existing.getName()}» — перейменуйте на «${name}» вручну`);
      }
      continue;
    }
    ensureFolder(yearFolder, name, description);
  }
}

/** Папка року в корені: точна назва або назва, що містить рік («2025-2026 н.р.»). */
function findYearFolder(root, year) {
  const it = root.getFolders();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName() === year || f.getName().startsWith(year)) return f;
  }
  return null;
}

/** Розділ з тим самим номером: «30 Практика», «30. Практика», «30 - Практика». */
function findByNumber(folder, number) {
  const re = new RegExp(`^${number}(?:[.\\s_-]|$)`);
  const it = folder.getFolders();
  while (it.hasNext()) {
    const f = it.next();
    if (re.test(f.getName())) return f;
  }
  return null;
}

/** Знаходить підпапку за назвою або створює її. У пробному запуску повертає null для нових. */
function ensureFolder(parent, name, description) {
  if (parent) {
    const it = parent.getFoldersByName(name);
    if (it.hasNext()) return it.next();
  }
  note(`+ ${parent ? pathOf(parent) + ' / ' : '… / '}${name}`);
  if (DRY_RUN || !parent) return null;
  const folder = parent.createFolder(name);
  if (description) folder.setDescription(description);
  return folder;
}

function hasFile(folder, name) {
  return folder ? folder.getFilesByName(name).hasNext() : false;
}

function pathOf(folder) {
  return folder.getId() === ROOT_FOLDER_ID ? '' : folder.getName();
}

// ───────────────────────── інструкції ─────────────────────────

function ensureRootGuide(root) {
  if (hasFile(root, ROOT_GUIDE)) return;
  note(`+ ${ROOT_GUIDE}`);
  if (DRY_RUN) return;

  const doc = DocumentApp.create(ROOT_GUIDE);
  const body = doc.getBody();
  const H = DocumentApp.ParagraphHeading;
  body.appendParagraph('Як працювати з папкою кафедри').setHeading(H.TITLE);

  body.appendParagraph('Головне правило').setHeading(H.HEADING1);
  body.appendParagraph('Документ одного навчального року — у папку цього року. Документ, що діє довше (програма, акредитація, документи викладача, лабораторія), — у розділ поза роками. У кожного документа одне місце.');

  body.appendParagraph('Що де лежить').setHeading(H.HEADING1);
  const rows = [['Папка', 'Що туди класти']];
  rows.push(['2025-2026, 2026-2027, …', 'Річні справи. В усіх роках однакові розділи — таблиця нижче.']);
  rows.push([TEMPLATE_YEAR, 'Зразок року: порожні розділи. Не наповнюємо — лише копіюємо для нового року.']);
  for (const [name, description] of ROOT_SECTIONS) rows.push([name, description]);
  rows.push(['Акредитація 2021…, Акредитація 2026…', 'Комплекти, подані експертам. Не переносимо, не перейменовуємо, не видаляємо. Потрібен документ звідти — робимо копію.']);
  styleTable(body.appendTable(rows));

  body.appendParagraph('Розділи папки року').setHeading(H.HEADING1);
  body.appendParagraph('Розділи однакові в кожному році. Номери не змінюємо. Новий розділ — з вільним номером між наявними (наприклад, 35.); якщо він потрібен щороку — додайте його й у зразок.');
  const yearRows = [['Розділ', 'Що туди класти']];
  for (const [name, description] of YEAR_SECTIONS) yearRows.push([name, description]);
  styleTable(body.appendTable(yearRows));
  body.appendParagraph('Не належить року — не в рік: ОПП, навчальні плани й силабуси → «Освітні програми та силабуси»; документи викладача → «Викладачі»; лабораторії → «Матеріально-технічна база»; фото й відео → «Популяризація».');

  body.appendParagraph('Правила').setHeading(H.HEADING1);
  [
    'Переміщуйте, а не копіюйте: переміщений файл зберігає посилання й доступи. Якщо файл потрібен у двох місцях — у другому ставимо ярлик (правою кнопкою → «Упорядкувати» → «Додати ярлик»).',
    'У корені — лише папки, цей документ і покажчик. Папки «Різне» не заводимо.',
    'Назва файлу має бути зрозумілою без відкриття: що це, для кого, дата або рік. Наприклад: «Протокол №3 від 2026-10-15», «Наказ про практику ІПЗ-41 2026».',
    'Вхідні документи (з пошти й iDoc) зберігаємо розширенням «Вхідна документація кафедри» — воно саме кладе їх у потрібну папку й веде реєстр.',
    `Наступний навчальний рік відкриваємо навесні: копіюємо папку «${TEMPLATE_YEAR}» і перейменовуємо копію на новий рік (наприклад, «2027-2028»). У вебверсії Диска папку скопіювати не можна — копіюємо через Google Диск для комп'ютера (у Провіднику: копіювати → вставити → перейменувати) або функцією copyYearTemplate у скрипті каркаса. Зразок сам не наповнюємо; новий розділ, потрібний щороку, додаємо і в зразок.`,
    'Закритий рік через кілька років переносимо в «Архів» цілою папкою.',
    'Нові файли й папки створюйте з того акаунта, який буде з кафедрою й надалі: власник файлу — той, хто його створив.',
  ].forEach((t) => body.appendListItem(t).setGlyphType(DocumentApp.GlyphType.BULLET));

  doc.saveAndClose();
  DriveApp.getFileById(doc.getId()).moveTo(root);
}

function styleTable(table) {
  const header = table.getRow(0);
  for (let i = 0; i < header.getNumCells(); i++) header.getCell(i).editAsText().setBold(true);
  table.setColumnWidth(0, 190);
}

function note(line) {
  log.push(line);
}

function finish() {
  if (log.length === 1) log.push('Усе вже на місці — нічого створювати не треба.');
  if (DRY_RUN) log.push('Щоб створити — поставте DRY_RUN = false і запустіть ще раз.');
  console.log(log.join('\n'));
}
