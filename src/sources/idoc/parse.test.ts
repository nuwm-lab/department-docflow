import { describe, expect, it } from 'vitest';
import {
  contentFieldsToFetch,
  fileDownloadPath,
  fileRefFromId,
  idocDate,
  normalizeNumber,
  orderFromUrl,
  parseFileLink,
  parseIdocDocument,
  workflowOf,
  type IdocDocumentData,
  type IdocRawDocument,
} from './parse';

// Знеособлений зразок відповіді getProcessDocumentData (структура — як у iDoc НУВГП).
const link = (path: string, key: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ sKey_PathField: path, sID_StorageType: 'FileLink', sKey: key, ...extra });

const nakaz: IdocDocumentData = {
  sName: 'Наказ',
  sStage: 'Ознайомлення із наказом :: Про планування роботи № 737',
  sLogin_Creator: 'nuwm_a.b.author',
  sLogin_Author_Active: 'nuwm_a.b.author',
  sDateTime_StepActivate_Last: '2026-11-11 10:16:39.630',
  sDateTime_SortDefault: '2026-11-05 15:12:32.453',
  oProcessInstanceVO: { nID: 48169735, sID_BP: '_doc_template_nuwm_nakaz:173:45152030', sDateTime_Created: '2026-11-05 15:12:32.453' },
  oPrintformVO_General: { sName: 'Наказ', sID_FileLink: 'DocI:70-481697351/.sBody_1/IL:IP:1/2' },
  mSubjectHumanVO: {
    'nuwm_a.b.author': {
      sName: 'Автор А. Б.',
      oOrganStructurePositionVO_Major: { sName: 'Керівник', oOrganStructureVO: { sName: 'Навчально-методичний відділ' } },
    },
  },
  aFieldVO: [
    { nIndex: 0, sKey: 'sTitleDoc', sID_FieldEnum: 'Field_String', sName: 'Назва документа', oValue: 'Про планування роботи' },
    {
      nIndex: 1,
      sKey: 'sOrder',
      sID_FieldEnum: 'Field_StringFormated',
      sName: 'Констатуюча частина',
      oValue: link('DocI:70-481697351/sOrder', 'DocI:70-481697351/sOrder/O:IP:1/1', { sContentType: 'text/html' }),
    },
    {
      nIndex: 2,
      sKey: 'sOrderTarget',
      sID_FieldEnum: 'Field_StringFormated',
      sName: 'НАКАЗУЮ',
      oValue: link('DocI:70-481697351/sOrderTarget', 'DocI:70-481697351/sOrderTarget/O:IP:1/3'),
    },
    {
      nIndex: 3,
      sKey: 'sTableFile',
      sID_FieldEnum: 'Field_Table',
      sName: 'Додатки',
      oValue: link('DocI:70-481697351/sTableFile', 'DocI:70-481697351/sTableFile/O:IP:1/3'),
    },
    { nIndex: 4, sKey: 'sBody_1', sID_FieldEnum: 'Field_String', sName: 'Друк наказу', oValue: "{'sPathFile':'1abc', 'sSourceType':'GoogleDoc'}" },
    { nIndex: 5, sKey: 'sEmailSeen', sID_FieldEnum: 'Field_String', sName: 'Текст повідомлення', oValue: 'Шановний колего!' },
    { nIndex: 6, sKey: 'saNameList', sID_FieldEnum: 'Field_String', sName: 'saNameList', oValue: null },
    { nIndex: 7, sKey: 'sKey_Private', sID_FieldEnum: 'Field_String', sName: 'Номер наказу', oValue: '№ 737' },
    { nIndex: 8, sKey: 'oDateAgree', sID_FieldEnum: 'Field_Date', sName: 'Дата затвердження', oValue: '11/11/2026' },
    { nIndex: 9, sKey: 'sLoginAuthor', sID_FieldEnum: 'Field_String', sName: 'sLoginAuthor', oValue: 'nuwm_a.b.author' },
    { nIndex: 10, sKey: 'bDocumentApproved', sID_FieldEnum: 'Field_Boolean', sName: 'bDocumentApproved', oValue: true },
    {
      nIndex: 11,
      sKey: 'sKey_SubjectDecisionTarget_SelectedLastUT_System',
      sID_FieldEnum: 'Field_String',
      sName: 'Рішення',
      oValue: 'yellow',
    },
  ],
};

const table = JSON.stringify({
  oTableColumnFieldVOs: [{ sID: 'sNumber' }, { sID: 'sNameFile' }, { sID: 'sFile' }],
  aaoRowValue: [
    [
      null,
      'Instrukciia_2026',
      {
        sKey_PathField: 'DocI:70-481697351/sTableFile:sFile:1794302580481',
        sID_StorageType: 'FileLink',
        sKey: 'DocI:70-481697351/sTableFile:sFile:1794302580481/TF:IP:1/1',
        sContentType: 'application/msword',
        sFileNameAndExt: 'Instrukciia_2026.docx',
        nBytes: 2646635,
      },
    ],
  ],
});

const raw: IdocRawDocument = {
  order: '70-481697351',
  url: 'https://idoc.nuwm.edu.ua/documents/sID_Order=70-481697351',
  data: nakaz,
  contents: {
    sOrder: '<html><head><meta charset="utf-8"></head><body><p>Відповідно до наказу ректора</p></body></html>',
    sOrderTarget: '<html><body><ol><li>Завідувачам кафедр забезпечити…</li><li>Контроль покласти…</li></ol></body></html>',
    sTableFile: table,
  },
};

describe('workflowOf — хто погодив, підписав, ознайомився', () => {
  const signed = (login: string, at: string, sID = 'sign', sName = 'Підписано') => ({ oSignVO: { sID, sName, sLogin: login, sDateTime: at } });
  const data: IdocDocumentData = {
    ...nakaz,
    mSubjectHumanVO: {
      ...nakaz.mSubjectHumanVO,
      'nuwm_r.rector': { sName: 'Ректор Р. Р.', oOrganStructurePositionVO_Major: { sName: 'Ректор', oOrganStructureVO: { sName: 'Ректорат' } } },
      'nuwm_t.one': { sName: 'Викладач Перший' },
      'nuwm_t.two': { sName: 'Викладач Другий' },
    },
    mDocumentStepTypeSubjectTreeVO: {
      Seen: {
        sName: 'Ознайомлення', sName_Signed: 'Ознайомлено', nOrder: 12,
        mDocumentStepSubjectsVO: {
          step_seen: {
            mDocumentStepSubjectVO: {
              'nuwm_t.two': { oSignVO: { sLogin: 'nuwm_t.two' } },
              'nuwm_t.one': signed('nuwm_t.one', '2026-11-12 12:56:21.792', 'seen', 'Ознайомлено'),
            },
          },
        },
      },
      Edit: { sName: 'Редагування', nOrder: 2, mDocumentStepSubjectsVO: { step_edit: { mDocumentStepSubjectVO: { 'nuwm_a.b.author': { oSignVO: {} } } } } },
      Create: { sName: 'Створення', sName_Signed: 'Створено', nOrder: 1, mDocumentStepSubjectsVO: { step_create: { mDocumentStepSubjectVO: { 'nuwm_a.b.author': signed('nuwm_a.b.author', '2026-11-10 11:25:00.349') } } } },
      Agree: { sName: 'Підписання', sName_Signed: 'Підписано', nOrder: 9, mDocumentStepSubjectsVO: { step_agree: { mDocumentStepSubjectVO: { 'nuwm_r.rector': signed('nuwm_r.rector', '2026-11-11 10:16:39.530') } } } },
      Watch: { sName: 'Контроль', nOrder: 10, mDocumentStepSubjectsVO: {} },
    },
  };

  it('етапи за порядком, без редагування й порожніх; ПІБ і посада з довідника', () => {
    const w = workflowOf(data);
    expect(w.map((s) => s.title)).toEqual(['Створення', 'Підписання', 'Ознайомлення']);
    expect(w[1].people).toEqual([{ name: 'Ректор Р. Р.', position: 'Ректор, Ректорат', done: true, at: '2026-11-11 10:16' }]);
  });

  it('ознайомлення: хто ознайомився — першими, решта — «ще ні»', () => {
    const seen = workflowOf(data)[2];
    expect(seen.doneLabel).toBe('Ознайомлено');
    expect(seen.people.map((p) => [p.name, p.done, p.at])).toEqual([
      ['Викладач Перший', true, '2026-11-12 12:56'],
      ['Викладач Другий', false, ''],
    ]);
  });

  it('без даних про етапи — порожньо', () => {
    expect(workflowOf(nakaz)).toEqual([]);
  });
});

describe('parseFileLink', () => {
  it('розбирає JSON-рядок FileLink', () => {
    expect(parseFileLink(link('DocI:1/sOrder', 'DocI:1/sOrder/O:IP:1/1'))?.sKey).toBe('DocI:1/sOrder/O:IP:1/1');
  });
  it('ігнорує текст і посилання на Google Doc', () => {
    expect(parseFileLink('№ 737')).toBeNull();
    expect(parseFileLink("{'sPathFile':'1abc', 'sSourceType':'GoogleDoc'}")).toBeNull();
    expect(parseFileLink(null)).toBeNull();
  });
});

describe('допоміжні', () => {
  it('orderFromUrl', () => {
    expect(orderFromUrl('https://idoc.nuwm.edu.ua/documents/sID_Order=70-481697351#observed')).toBe('70-481697351');
    expect(orderFromUrl('https://idoc.nuwm.edu.ua/documents?type=_Documents_WaitMe_FilterSystem')).toBeNull();
  });

  it('idocDate: день першим', () => {
    expect(idocDate('11/09/2026')).toBe('2026-09-11');
    expect(idocDate('1.9.2026')).toBe('2026-09-01');
    expect(idocDate('')).toBe('');
  });

  it('normalizeNumber', () => {
    expect(normalizeNumber('№ 737')).toBe('737');
    expect(normalizeNumber('СЗ №-5175')).toBe('СЗ-5175');
    expect(normalizeNumber('№ -30')).toBe('30');
    expect(normalizeNumber('З № 2915')).toBe('З-2915');
    expect(normalizeNumber('MOH №-362')).toBe('MOH-362');
    expect(normalizeNumber('')).toBe('');
  });

  it('contentFieldsToFetch: лише тексти й таблиці з FileLink', () => {
    expect(contentFieldsToFetch(nakaz).map((f) => f.name)).toEqual(['sOrder', 'sOrderTarget', 'sTableFile']);
  });

  it('fileDownloadPath кодує параметри', () => {
    const path = fileDownloadPath({ process: 1, field: 'sTableFile:sFile:1', key: 'DocI:70-1/sTableFile:sFile:1/TF:IP:1/1' });
    const q = new URLSearchParams(path.split('?')[1]);
    expect(path.startsWith('/api/tasks/download/getProcessAttach?')).toBe(true);
    expect(q.get('sKey')).toBe('DocI:70-1/sTableFile:sFile:1/TF:IP:1/1');
    expect(q.get('sID_Field')).toBe('sTableFile:sFile:1');
  });
});

describe('parseIdocDocument', () => {
  const doc = parseIdocDocument(raw);

  it('ідентифікатори й ключ дубліката', () => {
    expect(doc.source).toBe('idoc');
    expect(doc.sourceId).toBe('70-481697351');
    expect(doc.messageId).toBe('idoc:70-481697351');
    expect(doc.url).toBe(raw.url);
  });

  it('реквізити', () => {
    expect(doc.subject).toBe('Про планування роботи');
    expect(doc.known).toEqual({
      kind: 'Наказ',
      template: '_doc_template_nuwm_nakaz',
      number: '737',
      documentDate: '2026-11-11',
      from: 'Навчально-методичний відділ',
      note: '',
    });
    expect(doc.from.name).toBe('Навчально-методичний відділ');
    // Київський час без зони → локальний час.
    expect(new Date(doc.receivedAt).getDate()).toBe(11);
  });

  it('тексти розділами з підзаголовками в порядку полів', () => {
    expect(doc.html).toContain('<h2>Констатуюча частина</h2>');
    expect(doc.html).toContain('<h2>НАКАЗУЮ</h2>');
    expect(doc.html!.indexOf('Констатуюча')).toBeLessThan(doc.html!.indexOf('НАКАЗУЮ'));
    expect(doc.html).not.toContain('<head>');
  });

  it('додатки з таблиці: правильний MIME і посилання на завантаження', () => {
    expect(doc.attachments).toHaveLength(1);
    const a = doc.attachments[0];
    expect(a.filename).toBe('Instrukciia_2026.docx');
    expect(a.mimeType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(a.size).toBe(2646635);
    expect(a.id).toBe('DocI:70-481697351/sTableFile:sFile:1794302580481');
    expect(fileRefFromId(a.downloadId!)).toEqual({
      process: 48169735,
      field: 'sTableFile:sFile:1794302580481',
      key: 'DocI:70-481697351/sTableFile:sFile:1794302580481/TF:IP:1/1',
    });
  });

  it('оригінал — підписана друкована форма PDF', () => {
    expect(doc.original?.filename).toBe('Оригінал.pdf');
    expect(fileRefFromId(doc.original!.downloadId!)).toEqual({
      process: 48169735,
      field: '.sBody_1',
      key: 'DocI:70-481697351/.sBody_1/IL:IP:1/2',
    });
  });

  it('метадані: видимі поля без службових', () => {
    expect(doc.meta).toEqual([
      { label: 'Вид документа', value: 'Наказ' },
      { label: 'Назва документа', value: 'Про планування роботи' },
      { label: 'Номер наказу', value: '№ 737' },
      { label: 'Дата затвердження', value: '2026-11-11' },
    ]);
  });

  it('без дати затвердження — дата завершення підписання', () => {
    const sz = parseIdocDocument({
      ...raw,
      data: {
        ...nakaz,
        sDateTime_SignWrite_CompleteLast: '2026-10-27 14:33:10.000',
        aFieldVO: nakaz.aFieldVO.filter((f) => f.sKey !== 'oDateAgree'),
      },
    });
    expect(sz.known?.documentDate).toBe('2026-10-27');
  });

  it('вхідний документ МОН: відправник-організація, дата реєстрації, вихідний номер', () => {
    const mon = parseIdocDocument({
      order: '70-469541600',
      url: 'https://idoc.nuwm.edu.ua/documents/sID_Order=70-469541600',
      contents: {},
      data: {
        sName: 'Вхідний документ з "МОН"',
        oProcessInstanceVO: { nID: 46954160, sID_BP: '_doc_template_nuwm_MON:99:22269100' },
        oPrintformVO_General: { sID_FileLink: 'DocI:70-469541600/./IL:IP:1/1' },
        aFieldVO: [
          { sKey: 'sKey_Private', sID_FieldEnum: 'Field_String', sName: 'Реєстраційний № вхідного документа', oValue: 'MOH №-362' },
          { sKey: 'sDateRegistration', sID_FieldEnum: 'Field_Date', sName: 'Дата реєстрації в НУВГП', oValue: '11/09/2026' },
          { sKey: 'sDateDoc', sID_FieldEnum: 'Field_String', sName: 'Дата та № отриманого документа', oValue: '№ 25/90-26 від 10.09.2026' },
          { sKey: 'sTitleDoc', sID_FieldEnum: 'Field_String', sName: 'Назва отриманого документа', oValue: 'Про участь у заході' },
          { sKey: 'sNameOrg', sID_FieldEnum: 'Field_String', sName: 'Організація, звідки надійшов документ', oValue: 'МОН України' },
          { sKey: 'sTableAdresat1', sID_FieldEnum: 'Field_String', sName: '', oValue: '{"a":1}' },
        ],
      },
    });
    expect(mon.known).toMatchObject({
      number: 'MOH-362',
      documentDate: '2026-09-11',
      from: 'МОН України',
      note: 'Вих. № 25/90-26 від 10.09.2026',
    });
    expect(mon.subject).toBe('Про участь у заході');
    expect(mon.known?.kind).toBe('Вхідний документ з "МОН"');
    expect(mon.html).toBeNull();
    expect(mon.attachments).toEqual([]);
    expect(fileRefFromId(mon.original!.downloadId!).field).toBe('.');
  });
});
