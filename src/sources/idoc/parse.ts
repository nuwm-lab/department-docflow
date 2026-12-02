// Перетворення даних iDoc (СЕД НУВГП, https://idoc.nuwm.edu.ua) в уніфіковану модель.
// Чисті функції без звернень до мережі — покриті тестами. Дані завантажує content script
// на сторінці iDoc (src/content/idoc.ts): там діє сесія користувача.
//
// Внутрішнє API iDoc (лише читання):
//   GET /api/tasks/getProcessDocumentData?sID_Order=70-…   → IdocDocumentData
//   GET /api/tasks/download/getProcessAttach?nID_Process=…&sID_Field=…&sID_StorageType=FileLink&sKey=…
//       → вміст файлу: HTML текстових полів, JSON таблиць, додатки, PDF друкованої форми.
// Поля документа — у aFieldVO; значення-файли записані як JSON-рядок «FileLink».
import type { MetaField, SourceAttachment, SourceDocument, WorkflowStep } from '../types';

export const IDOC_ORIGIN = 'https://idoc.nuwm.edu.ua';

export interface IdocFieldVO {
  nIndex?: number;
  sKey: string;
  /** Field_String, Field_StringFormated (HTML у файлі), Field_Table, Field_Date, Field_Boolean… */
  sID_FieldEnum: string;
  sName: string;
  oValue: unknown;
}

/** Посилання на файл у сховищі iDoc. */
export interface IdocFileLink {
  /** «DocI:70-481697351/sTableFile:sFile:1794302580481» — друга частина й є полем для завантаження. */
  sKey_PathField: string;
  sKey: string;
  sID_StorageType?: string;
  sContentType?: string;
  sFileNameAndExt?: string;
  sName?: string;
  nBytes?: number;
}

interface IdocSubjectHuman {
  sName?: string;
  oOrganStructurePositionVO_Major?: { sName?: string; oOrganStructureVO?: { sName?: string } };
}

/** Учасник етапу: oSignVO.sID заповнено, якщо дію виконано. */
interface IdocStepSubject {
  oSignVO?: { sID?: string; sName?: string; sLogin?: string; sDateTime?: string } | null;
}

/** Етапи документа за типом: Create, Accept (погодження), Agree (підписання), Seen (ознайомлення)… */
export interface IdocStepType {
  sName?: string;
  sName_Signed?: string;
  nOrder?: number;
  mDocumentStepSubjectsVO?: Record<string, { nOrder?: number; mDocumentStepSubjectVO?: Record<string, IdocStepSubject> }>;
}

export interface IdocDocumentData {
  /** Вид документа: «Наказ», «Службова записка», «Вхідний документ з "МОН"». */
  sName: string;
  /** «Ознайомлення із наказом :: Про … № 737». */
  sStage?: string;
  sID_Document_Internal?: string;
  sLogin_Creator?: string;
  sLogin_Author_Active?: string;
  sDateTime_StepActivate_Last?: string;
  sDateTime_SortDefault?: string;
  /** Завершення підписання — у наказах збігається з датою затвердження. */
  sDateTime_SignWrite_CompleteLast?: string;
  oProcessInstanceVO: { nID: number; sID_BP: string; sDateTime_Created?: string };
  /** Друкована форма (підписаний PDF). */
  oPrintformVO_General?: { sName?: string; sID_FileLink?: string } | null;
  aFieldVO: IdocFieldVO[];
  mSubjectHumanVO?: Record<string, IdocSubjectHuman>;
  mDocumentStepTypeSubjectTreeVO?: Record<string, IdocStepType>;
}

/** Що content script завантажує для відкритого документа. */
export interface IdocRawDocument {
  /** sID_Order, «70-481697351». */
  order: string;
  /** Посилання на документ в iDoc. */
  url: string;
  data: IdocDocumentData;
  /** Вміст полів-файлів: sKey поля → текст (HTML текстових полів, JSON таблиць). */
  contents: Record<string, string>;
}

/** Що завантажити, щоб отримати файл: процес, поле, ключ FileLink. */
export interface IdocFileRef {
  process: number;
  field: string;
  key: string;
}

// ---------- FileLink ----------

/** Значення поля як FileLink (JSON-рядок з sKey). Інше (текст, «{'sPathFile':…}» Google Doc) → null. */
export function parseFileLink(value: unknown): IdocFileLink | null {
  let v: unknown = value;
  if (typeof v === 'string') {
    if (!v.startsWith('{')) return null;
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  const link = v as Partial<IdocFileLink>;
  if (typeof link.sKey !== 'string' || typeof link.sKey_PathField !== 'string') return null;
  return link as IdocFileLink;
}

/** «DocI:70-…/sTableFile:sFile:123/TF:IP:1/1» → «sTableFile:sFile:123». */
export const fieldOfKey = (key: string) => key.split('/')[1] ?? '';

export const fileRefToId = (ref: IdocFileRef) => JSON.stringify(ref);

export function fileRefFromId(id: string): IdocFileRef {
  const ref = JSON.parse(id) as IdocFileRef;
  if (typeof ref.process !== 'number' || !ref.field || !ref.key) throw new Error('Некоректне посилання на файл iDoc');
  return ref;
}

/** Адреса завантаження файлу (відносна до IDOC_ORIGIN). */
export const fileDownloadPath = (ref: IdocFileRef) =>
  '/api/tasks/download/getProcessAttach?' +
  new URLSearchParams({
    nID_Process: String(ref.process),
    sID_Field: ref.field,
    sID_StorageType: 'FileLink',
    sKey: ref.key,
  }).toString();

export const documentDataPath = (order: string) =>
  '/api/tasks/getProcessDocumentData?' +
  new URLSearchParams({
    bHD_Test_Mode: 'false',
    bIncludeAttachments: 'true',
    bIncludeGroups: 'true',
    bIncludeMessages: 'true',
    bIncludeProcessVariables: 'true',
    bIncludeStartForm: 'true',
    sID_Order: order,
  }).toString();

/** sID_Order з адреси сторінки iDoc: «…/documents/sID_Order=70-481697351#observed». */
export function orderFromUrl(url: string): string | null {
  return url.match(/sID_Order=(\d+-\d+)/)?.[1] ?? null;
}

/** Поля, вміст яких треба завантажити для розбору: тексти (HTML) і таблиці (JSON). */
export function contentFieldsToFetch(data: IdocDocumentData): (IdocFileRef & { name: string })[] {
  return data.aFieldVO.flatMap((f) => {
    if (f.sID_FieldEnum !== 'Field_StringFormated' && f.sID_FieldEnum !== 'Field_Table') return [];
    const link = parseFileLink(f.oValue);
    if (!link) return [];
    return [{ name: f.sKey, process: data.oProcessInstanceVO.nID, field: f.sKey, key: link.sKey }];
  });
}

// ---------- Дати, номери ----------

/** «11/11/2026» або «11.11.2026» → «2026-11-11» (iDoc пише день першим). */
export function idocDate(value: unknown): string {
  const m = String(value ?? '').match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/** «2026-11-11 10:16:39.630» (київський час) → ISO 8601. */
export function idocDateTime(value: string | undefined): string | null {
  const m = value?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  return new Date(y, mo - 1, d, h, mi, s || 0).toISOString();
}

/**
 * Реєстраційний номер iDoc для назви папки: «№ 737» → «737», «СЗ №-5175» → «СЗ-5175»,
 * «№ -30» → «30», «MOH №-362» → «MOH-362».
 */
export function normalizeNumber(value: string): string {
  const s = value.replace(/\s+/g, ' ').trim();
  const m = s.match(/^(.*?)\s*№\s*-?\s*(.+)$/);
  if (!m) return s;
  const prefix = m[1].trim();
  const num = m[2].trim();
  return prefix ? `${prefix}-${num}` : num;
}

// ---------- Розбір ----------

const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  rtf: 'application/rtf',
  txt: 'text/plain',
  p7s: 'application/pkcs7-signature',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

/** MIME за розширенням: iDoc позначає .docx як application/msword тощо. */
function mimeOf(filename: string, declared?: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return EXT_MIME[ext] ?? (declared && declared !== 'application/octet-stream' ? declared : 'application/octet-stream');
}

/** Службові поля процесу, які не є реквізитами документа. */
const SYSTEM_FIELD = /System|^sEmail|^sLogin|^sKey_(?!Private)|^sas|^sa[A-Z]|^b[A-Z]|^n[A-Z]|^o?ProcessSubject|^sBody/;

function isMetaField(f: IdocFieldVO): boolean {
  if (!f.sName.trim() || f.sName === f.sKey || SYSTEM_FIELD.test(f.sKey)) return false;
  if (f.sID_FieldEnum !== 'Field_String' && f.sID_FieldEnum !== 'Field_Date') return false;
  if (typeof f.oValue !== 'string') return false;
  const v = f.oValue.trim();
  return !!v && !v.startsWith('{') && !v.startsWith('[');
}

const fieldValue = (data: IdocDocumentData, key: string): string => {
  const v = data.aFieldVO.find((f) => f.sKey === key)?.oValue;
  return typeof v === 'string' ? v.trim() : '';
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Вміст <body>, якщо iDoc зберіг поле як повний HTML-документ. */
const bodyOf = (html: string) => html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;

interface IdocTable {
  aaoRowValue?: unknown[][];
}

/** Файли з таблиці (зазвичай «Додатки»): кожна клітинка-FileLink — окремий файл. */
function tableFiles(data: IdocDocumentData, json: string | undefined): SourceAttachment[] {
  if (!json) return [];
  let table: IdocTable;
  try {
    table = JSON.parse(json) as IdocTable;
  } catch {
    return [];
  }
  return (table.aaoRowValue ?? []).flatMap((row) =>
    (row ?? []).flatMap((cell) => {
      const link = parseFileLink(cell);
      if (!link?.sFileNameAndExt) return [];
      return [fileAttachment(data, link)];
    }),
  );
}

function fileAttachment(data: IdocDocumentData, link: IdocFileLink): SourceAttachment {
  const filename = link.sFileNameAndExt || link.sName || 'додаток';
  return {
    // sKey_PathField стабільний для файлу (ключ ревізії в sKey може змінитися).
    id: link.sKey_PathField,
    downloadId: fileRefToId({ process: data.oProcessInstanceVO.nID, field: fieldOfKey(link.sKey_PathField), key: link.sKey }),
    filename,
    mimeType: mimeOf(filename, link.sContentType),
    size: link.nBytes ?? 0,
    inline: false,
  };
}

/** Відправник: організація для вхідних (МОН), інакше — підрозділ автора документа. */
function senderOf(data: IdocDocumentData): string {
  const org = fieldValue(data, 'sNameOrg');
  if (org) return org;
  const login = data.sLogin_Creator || data.sLogin_Author_Active || '';
  const human = data.mSubjectHumanVO?.[login];
  return human?.oOrganStructurePositionVO_Major?.oOrganStructureVO?.sName?.trim() || human?.sName?.trim() || '';
}

/** Назва документа: поле «Назва…», інакше остання частина sStage («… :: Про …»). */
function titleOf(data: IdocDocumentData): string {
  const title = fieldValue(data, 'sTitleDoc');
  if (title) return title;
  const stage = data.sStage?.split('::').pop()?.trim() ?? '';
  return stage || data.sName;
}

/** Дата документа: затвердження, реєстрації, вихідна; інакше — завершення підписання. */
function documentDateOf(data: IdocDocumentData): string {
  for (const key of ['oDateAgree', 'sDateRegistration', 'sDateApprove']) {
    const d = idocDate(fieldValue(data, key));
    if (d) return d;
  }
  return data.sDateTime_SignWrite_CompleteLast?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
}

/** Етапи, які не цікаві для історії документа (права редагування, спостерігачі без дій). */
const SKIP_STEP_TYPES = new Set(['Edit']);

/** «2026-11-10 13:54:53.542» → «2026-11-10 13:54». */
const shortDateTime = (s: string | undefined) => s?.match(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/)?.[0].replace('T', ' ') ?? '';

/** Хто створив, погодив, підписав, ознайомився — у порядку етапів iDoc. */
export function workflowOf(data: IdocDocumentData): WorkflowStep[] {
  const people = data.mSubjectHumanVO ?? {};
  const types = Object.entries(data.mDocumentStepTypeSubjectTreeVO ?? {})
    .filter(([id]) => !SKIP_STEP_TYPES.has(id))
    .sort(([, a], [, b]) => (a.nOrder ?? 0) - (b.nOrder ?? 0));
  const steps: WorkflowStep[] = [];
  for (const [id, type] of types) {
    const stepGroups = Object.values(type.mDocumentStepSubjectsVO ?? {}).sort((a, b) => (a.nOrder ?? 0) - (b.nOrder ?? 0));
    const list = stepGroups.flatMap((g) =>
      Object.entries(g.mDocumentStepSubjectVO ?? {}).map(([login, s]) => {
        const human = people[login];
        const position = [
          human?.oOrganStructurePositionVO_Major?.sName?.trim(),
          human?.oOrganStructurePositionVO_Major?.oOrganStructureVO?.sName?.trim(),
        ]
          .filter(Boolean)
          .join(', ');
        const done = Boolean(s.oSignVO?.sID);
        return {
          name: human?.sName?.trim() || login.replace(/^nuwm_/, ''),
          position,
          done,
          at: done ? shortDateTime(s.oSignVO?.sDateTime) : '',
        };
      }),
    );
    if (!list.length) continue;
    // Хто вже виконав — першими, за часом; решта — за прізвищем.
    list.sort((a, b) => Number(b.done) - Number(a.done) || a.at.localeCompare(b.at) || a.name.localeCompare(b.name, 'uk'));
    steps.push({ title: type.sName?.trim() || id, doneLabel: type.sName_Signed?.trim() || 'Виконано', people: list });
  }
  return steps;
}

export function parseIdocDocument(raw: IdocRawDocument): SourceDocument {
  const { data, contents } = raw;
  const fields = [...data.aFieldVO].sort((a, b) => (a.nIndex ?? 0) - (b.nIndex ?? 0));

  // Тексти документа (констатуюча частина, «НАКАЗУЮ», резолюція…) → один HTML з підзаголовками.
  const sections = fields
    .filter((f) => f.sID_FieldEnum === 'Field_StringFormated' && contents[f.sKey]?.trim())
    .map((f) => `<h2>${escapeHtml(f.sName.trim() || f.sKey)}</h2>\n${bodyOf(contents[f.sKey])}`);

  const attachments = fields.flatMap((f) => {
    if (f.sID_FieldEnum === 'Field_Table') return tableFiles(data, contents[f.sKey]);
    return [];
  });

  const printLink = data.oPrintformVO_General?.sID_FileLink;
  const original: SourceAttachment | undefined = printLink
    ? {
        id: printLink,
        downloadId: fileRefToId({ process: data.oProcessInstanceVO.nID, field: fieldOfKey(printLink), key: printLink }),
        filename: 'Оригінал.pdf',
        mimeType: 'application/pdf',
        size: 0,
        inline: false,
      }
    : undefined;

  const meta: MetaField[] = [
    { label: 'Вид документа', value: data.sName },
    ...fields.filter(isMetaField).map((f) => ({
      label: f.sName.trim(),
      value: f.sID_FieldEnum === 'Field_Date' ? idocDate(f.oValue) || String(f.oValue) : String(f.oValue).trim(),
    })),
  ];

  const numberRaw = fieldValue(data, 'sKey_Private');
  const outgoing = fieldValue(data, 'sDateDoc');
  const from = senderOf(data);
  const receivedAt =
    idocDateTime(data.sDateTime_StepActivate_Last) ??
    idocDateTime(data.sDateTime_SortDefault) ??
    idocDateTime(data.oProcessInstanceVO.sDateTime_Created) ??
    new Date().toISOString();

  return {
    source: 'idoc',
    sourceId: raw.order,
    threadId: '',
    messageId: `idoc:${raw.order}`,
    receivedAt,
    from: { name: from, email: '' },
    to: [],
    cc: [],
    subject: titleOf(data),
    html: sections.length ? sections.join('\n') : null,
    text: null,
    attachments,
    url: raw.url,
    original,
    known: {
      kind: data.sName,
      template: data.oProcessInstanceVO.sID_BP.split(':')[0],
      number: normalizeNumber(numberRaw),
      documentDate: documentDateOf(data),
      from,
      note: outgoing ? `Вих. ${outgoing}` : '',
    },
    meta,
    workflow: workflowOf(data),
  };
}
