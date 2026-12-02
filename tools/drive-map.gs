/**
 * Схема папки кафедри в документі «00. Як працювати з цією папкою».
 * Окремий файл у проєкті Apps Script («+» → «Скрипт», назва map). Функція: updateMap.
 *
 *  - будує дерево ПАПОК (без файлів) з того, що зараз є на Диску;
 *  - вставляє його в документ розділом «Схема папки» (перед «Що де лежить»);
 *  - повторний запуск замінює стару схему новою — запускайте, коли змінилась структура;
 *  - більше нічого в документі й на Диску не змінює. Дерево також пише в журнал.
 */

const MAP_ROOT_ID = '18rWYiFz3vjwob9hG2RhA6-u3kGQ1I4X4';
const MAP_GUIDE = '00. Як працювати з цією папкою';
const MAP_HEADING = 'Схема папки';
const MAP_BEFORE = 'Що де лежить';
const MAP_TEMPLATE_YEAR = '2000-2001 (шаблон)';

/** Наскільки глибоко розгортати папку кореня і що дописати до її назви. */
function mapRule(name) {
  if (/^Акредитація/.test(name)) return { depth: 0, note: '  — комплект для експертів, не змінюємо' };
  if (name === MAP_TEMPLATE_YEAR) return { depth: 1, note: '  — зразок року, копіюємо навесні' };
  if (/^\d{4}-\d{4}$/.test(name)) return { depth: 0, note: `  — розділи як у ${MAP_TEMPLATE_YEAR}` };
  if (name === 'Освітні програми та силабуси') return { depth: 2, note: '' };
  if (name === 'Архів') return { depth: 0, note: '  — закриті роки цілими папками' };
  return { depth: 1, note: '' };
}

function updateMap() {
  const root = DriveApp.getFolderById(MAP_ROOT_ID);
  const files = root.getFilesByName(MAP_GUIDE);
  if (!files.hasNext()) throw new Error(`У корені немає документа «${MAP_GUIDE}».`);

  // 1. Дерево.
  const lines = [root.getName() + '/'];
  const top = mapSubfolders(root);
  top.forEach((f, i) => {
    const last = i === top.length - 1;
    const { depth, note } = mapRule(f.getName());
    lines.push(`${last ? '└── ' : '├── '}${f.getName()}/${note}`);
    mapTree(f, last ? '    ' : '│   ', depth, lines);
  });

  // 2. Документ: прибрати стару схему, вставити нову.
  const doc = DocumentApp.openById(files.next().getId());
  const body = doc.getBody();
  const H = DocumentApp.ParagraphHeading;
  let at = mapRemoveSection(body);
  if (at < 0) at = mapFindHeading(body, MAP_BEFORE);
  if (at < 0) at = body.getNumChildren();

  body.insertParagraph(at++, MAP_HEADING).setHeading(H.HEADING1);
  const date = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  body.insertParagraph(at++, `Лише папки, без файлів. Стан на ${date}. Якщо структура змінилась — схему оновлює функція updateMap у скрипті (файл map).`)
    .setHeading(H.NORMAL).editAsText().setItalic(true);
  for (const line of lines) {
    const p = body.insertParagraph(at++, line).setHeading(H.NORMAL);
    p.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1);
    p.editAsText().setFontFamily('Roboto Mono').setFontSize(9).setItalic(false).setBold(false);
  }
  body.insertParagraph(at++, '').setHeading(H.NORMAL);
  doc.saveAndClose();

  for (let i = 0; i < lines.length; i += 40) console.log(lines.slice(i, i + 40).join('\n'));
}

function mapTree(folder, prefix, depth, lines) {
  const subs = mapSubfolders(folder);
  if (!subs.length) return;
  if (depth <= 0) return;
  subs.forEach((f, i) => {
    const last = i === subs.length - 1;
    const inner = depth > 1 ? 0 : mapSubfolders(f).length;
    lines.push(`${prefix}${last ? '└── ' : '├── '}${f.getName()}/${inner ? `  (+${inner} папок)` : ''}`);
    mapTree(f, prefix + (last ? '    ' : '│   '), depth - 1, lines);
  });
}

function mapSubfolders(folder) {
  const out = [];
  const it = folder.getFolders();
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) out.push(f); }
  return out.sort((a, b) => a.getName().localeCompare(b.getName(), 'uk', { numeric: true }));
}

/** Індекс заголовка першого рівня з таким текстом або -1. */
function mapFindHeading(body, text) {
  for (let i = 0; i < body.getNumChildren(); i++) {
    const el = body.getChild(i);
    if (el.getType() === DocumentApp.ElementType.PARAGRAPH
      && el.asParagraph().getHeading() === DocumentApp.ParagraphHeading.HEADING1
      && el.asParagraph().getText().trim() === text) return i;
  }
  return -1;
}

/** Видаляє розділ «Схема папки» (до наступного заголовка першого рівня). Повертає, де він був, або -1. */
function mapRemoveSection(body) {
  const start = mapFindHeading(body, MAP_HEADING);
  if (start < 0) return -1;
  const H = DocumentApp.ParagraphHeading;
  let end = start + 1;
  while (end < body.getNumChildren()) {
    const el = body.getChild(end);
    if (el.getType() === DocumentApp.ElementType.PARAGRAPH
      && [H.HEADING1, H.TITLE].includes(el.asParagraph().getHeading())) break;
    end++;
  }
  // Останній елемент документа видалити не можна — додаємо порожній абзац у кінець.
  if (end === body.getNumChildren()) body.appendParagraph('');
  for (let i = end - 1; i >= start; i--) body.getChild(i).removeFromParent();
  return start;
}
