// Popup: визначає відкритий лист Gmail або документ iDoc, входить у Google,
// читає документ повністю й показує форму збереження з автоматично заповненими реквізитами.
import { makeDraft, plainText } from '../classify/draft';
import { matchTopics } from '../classify/topics';
import {
  callBackground,
  type AuthStatus,
  type ContentRequest,
  type DocumentSource,
  type DuplicateInfo,
  type OpenedMessageInfo,
  type PreparedDocument,
  type SaveProgress,
  type SaveRequest,
  type SaveResult,
  type AiSuggestResult,
  type SaveFields,
  type TelegramOutcome,
} from '../shared/messages';
import { buildTelegramMessage } from '../storage/telegram';
import { getAiSettings, getLastEmail, getSettings } from '../shared/storage';
import type { AiInput } from '../storage/ai';
import { IDOC_ORIGIN, orderFromUrl } from '../sources/idoc/parse';
import { buildLetterMarkdown, markdownFileName } from '../storage/markdown';
import { buildFolderName, localIsoDate } from '../storage/naming';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const statusEl = $<HTMLParagraphElement>('status');
const pathEl = $<HTMLSpanElement>('save-path');
const accountEl = $<HTMLParagraphElement>('account');
const accountEmailEl = $<HTMLSpanElement>('account-email');
const signInBtn = $<HTMLButtonElement>('sign-in-btn');
const signOutLink = $<HTMLAnchorElement>('sign-out');
const form = $<HTMLFormElement>('form');

const f = {
  threadRow: $<HTMLLabelElement>('thread-row'),
  thread: $<HTMLSelectElement>('f-thread'),
  type: $<HTMLSelectElement>('f-type'),
  number: $<HTMLInputElement>('f-number'),
  date: $<HTMLInputElement>('f-date'),
  from: $<HTMLInputElement>('f-from'),
  fromHint: $<HTMLParagraphElement>('from-hint'),
  summary: $<HTMLTextAreaElement>('f-summary'),
  note: $<HTMLInputElement>('f-note'),
  folderName: $<HTMLElement>('folder-name'),
  attList: $<HTMLUListElement>('att-list'),
  attEmpty: $<HTMLParagraphElement>('att-empty'),
  mdPreview: $<HTMLDetailsElement>('md-preview'),
  mdTitle: $<HTMLElement>('md-title'),
  mdText: $<HTMLPreElement>('md-text'),
  aiRow: $<HTMLDivElement>('ai-row'),
  aiBtn: $<HTMLButtonElement>('ai-btn'),
  aiStatus: $<HTMLSpanElement>('ai-status'),
  tgRow: $<HTMLLabelElement>('tg-row'),
  tg: $<HTMLTextAreaElement>('f-tg'),
  topicsBox: $<HTMLFieldSetElement>('topics-box'),
  topicsList: $<HTMLUListElement>('topics-list'),
  topicsClear: $<HTMLButtonElement>('topics-clear'),
};

const saveBtn = $<HTMLButtonElement>('save-btn');
const saveTgBtn = $<HTMLButtonElement>('save-tg-btn');
const dup = {
  box: $<HTMLDivElement>('dup-box'),
  text: $<HTMLParagraphElement>('dup-text'),
  folder: $<HTMLAnchorElement>('dup-folder'),
  registry: $<HTMLAnchorElement>('dup-registry'),
  tg: $<HTMLDivElement>('dup-tg'),
  tgBtn: $<HTMLButtonElement>('dup-tg-btn'),
  tgStatus: $<HTMLParagraphElement>('dup-tg-status'),
  confirm: $<HTMLInputElement>('dup-confirm'),
};
const result = {
  box: $<HTMLDivElement>('result'),
  text: $<HTMLParagraphElement>('result-text'),
  failed: $<HTMLUListElement>('result-failed'),
  folder: $<HTMLAnchorElement>('result-folder'),
  registry: $<HTMLAnchorElement>('result-registry'),
  retry: $<HTMLButtonElement>('retry-btn'),
  tg: $<HTMLParagraphElement>('result-tg'),
  tgRetry: $<HTMLButtonElement>('tg-retry-btn'),
};
const progressBox = $<HTMLDivElement>('progress');
const progressBar = $<HTMLProgressElement>('progress-bar');
const progressText = $<HTMLParagraphElement>('progress-text');

/** Поточний підготовлений документ і пошта, під якою працюємо. */
let prepared: PreparedDocument | null = null;
let currentEmail: string | null = null;
/** Джерело документа у відкритій вкладці. */
let currentSource: DocumentSource = { kind: 'gmail' };
let saving = false;

function setStatus(text: string, kind: 'hint' | 'ok' | 'error' = 'hint') {
  statusEl.textContent = text;
  statusEl.className = kind;
  statusEl.hidden = !text;
}

/** Вкладку відкрили до встановлення чи оновлення розширення: червона плашка й кнопка «Оновити вкладку». */
function askReload(tabId: number, name: string) {
  setStatus(`⚠ Оновіть вкладку ${name} (F5) — розширення її ще не бачить.`, 'error');
  const btn = $<HTMLButtonElement>('reload-btn');
  btn.hidden = false;
  btn.onclick = async () => {
    await chrome.tabs.reload(tabId);
    window.close();
  };
}

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`
    : `${Math.max(1, Math.round(bytes / 1024))} КБ`;

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// ---------- Вкладка Gmail ----------

type OpenedTab =
  | { kind: 'gmail'; info: OpenedMessageInfo }
  | { kind: 'idoc'; tabId: number; order: string | null }
  | { kind: 'web'; tabId: number; url: string }
  | { kind: 'other' }
  | { kind: 'no-script'; tabId: number };

async function getOpenedTab(): Promise<OpenedTab> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && tab.url?.startsWith(`${IDOC_ORIGIN}/`)) {
    return { kind: 'idoc', tabId: tab.id, order: orderFromUrl(tab.url) };
  }
  if (tab?.id && tab.url && /^https?:\/\//.test(tab.url) && !tab.url.startsWith('https://mail.google.com/')) {
    return { kind: 'web', tabId: tab.id, url: tab.url };
  }
  if (!tab?.id || !tab.url?.startsWith('https://mail.google.com/')) return { kind: 'other' };
  try {
    const req: ContentRequest = { type: 'GET_OPENED_MESSAGE' };
    return { kind: 'gmail', info: (await chrome.tabs.sendMessage(tab.id, req)) as OpenedMessageInfo };
  } catch {
    // Вкладку відкрили до встановлення розширення — content script ще не підключився.
    return { kind: 'no-script', tabId: tab.id };
  }
}

/** Чи підключився content script iDoc (вкладку могли відкрити до встановлення розширення). */
async function idocScriptReady(tabId: number): Promise<boolean> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'PING' });
    return true;
  } catch {
    return false;
  }
}

// ---------- Вхід у Google ----------

function offerSignIn(text: string, buttonText: string, signIn: () => Promise<void>) {
  setStatus(text);
  signInBtn.textContent = buttonText;
  signInBtn.hidden = false;
  signInBtn.onclick = async () => {
    signInBtn.disabled = true;
    setStatus('Відкриваю вікно входу Google… Після входу відкрийте розширення ще раз.');
    try {
      await signIn();
    } finally {
      signInBtn.disabled = false;
    }
  };
}

async function connect(email: string, messageId: string) {
  accountEmailEl.textContent = email;
  accountEl.hidden = false;
  setStatus('Перевіряю вхід у Google…');

  const status = await callBackground<AuthStatus>({ type: 'AUTH_STATUS', email });
  if (!status.ok) return setStatus(status.error, 'error');

  if (!status.data.signedIn) {
    return offerSignIn(`Щоб зберігати документи, увійдіть у Google як ${email}.`, `Увійти як ${email}`, async () => {
      const res = await callBackground<AuthStatus>({ type: 'SIGN_IN', email });
      if (!res.ok) return setStatus(res.error, 'error');
      signInBtn.hidden = true;
      await connect(email, messageId);
    });
  }

  signOutLink.hidden = false;
  signOutLink.onclick = async (e) => {
    e.preventDefault();
    await callBackground<AuthStatus>({ type: 'SIGN_OUT', email });
    window.close();
  };
  await loadDocument(email, messageId);
}

/** Пошту на сторінці не видно — визначаємо через Google за номером акаунта з URL (/mail/u/N/). */
async function connectByIndex(accountIndex: number, messageId: string, text?: string) {
  setStatus('Перевіряю вхід у Google…');
  const res = await callBackground<AuthStatus>({ type: 'RESOLVE_ACCOUNT', accountIndex, interactive: false });
  if (!res.ok) return setStatus(res.error, 'error');
  if (res.data.signedIn) return connect(res.data.email, messageId);

  offerSignIn(text ?? 'Щоб працювати з листами, увійдіть у Google під поштою, відкритою у цій вкладці.', 'Увійти в Google', async () => {
    const signed = await callBackground<AuthStatus>({ type: 'RESOLVE_ACCOUNT', accountIndex, interactive: true });
    if (!signed.ok) return setStatus(signed.error, 'error');
    signInBtn.hidden = true;
    await connect(signed.data.email, messageId);
  });
}

// ---------- Форма збереження ----------

async function loadDocument(email: string, messageId: string) {
  setStatus(
    currentSource.kind === 'idoc' ? 'Читаю документ з iDoc…' : currentSource.kind === 'web' ? 'Читаю сторінку…' : 'Читаю лист…',
  );
  form.hidden = true;
  dup.box.hidden = true;
  result.box.hidden = true;
  const res = await callBackground<PreparedDocument>({
    type: 'PREPARE_DOCUMENT',
    email,
    source: currentSource,
    messageId,
  });
  if (!res.ok) return setStatus(res.error, 'error');
  prepared = res.data;
  currentEmail = email;
  renderForm(email, res.data);
  setStatus('');
}

function renderForm(email: string, p: PreparedDocument) {
  const { doc, config, location, thread } = p;
  pathEl.textContent = location.path + (location.yearExists ? '' : ' (буде створено)');

  // Ланцюжок: вибір листа, якщо їх кілька.
  f.threadRow.hidden = thread.length < 2;
  f.thread.replaceChildren(
    ...thread.map((m) => {
      const from = m.from.replace(/\s*<[^>]+>/, '') || m.from;
      return new Option(`${formatDateTime(m.date)} — ${from}`, m.id, false, m.id === doc.sourceId);
    }),
  );
  f.thread.onchange = () => loadDocument(email, f.thread.value);

  const draft = makeDraft(doc, config);
  const types = config.documentTypes.includes(draft.type) ? config.documentTypes : [...config.documentTypes, draft.type];
  f.type.replaceChildren(...types.map((t) => new Option(t, t, false, t === draft.type)));
  f.number.value = draft.number;
  f.date.value = draft.documentDate;
  f.from.value = draft.from;
  f.fromHint.hidden = !draft.forwardedBy;
  f.fromHint.textContent = draft.forwardedBy
    ? `Відправника взято з пересланого листа. Переслано з: ${draft.forwardedBy}`
    : '';
  f.summary.value = draft.summary;
  f.note.value = draft.note;

  // Вкладення: звичайні обрано, вбудовані зображення (логотипи підписів) — ні.
  f.attList.replaceChildren(
    ...doc.attachments.map((a, i) => {
      const li = document.createElement('li');
      const label = document.createElement('label');
      const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !a.inline });
      cb.dataset.index = String(i);
      const name = Object.assign(document.createElement('span'), { className: 'name', textContent: a.filename });
      const size = Object.assign(document.createElement('span'), {
        className: 'size',
        // Посилання зі сторінки: розмір невідомий до завантаження — показуємо текст посилання.
        textContent: a.size ? formatSize(a.size) + (a.inline ? ', вбудоване' : '') : 'посилання',
        title: a.linkText ?? '',
      });
      label.append(cb, name, size);
      li.append(label);
      return li;
    }),
  );
  f.attEmpty.hidden = doc.attachments.length > 0;
  renderTopics(p, draft.summary);
  updateTopicsClear();
  f.tgRow.hidden = !config.telegram;
  f.tg.value = '';
  for (const el of [f.type, f.summary, f.tg]) delete el.dataset.touched;
  void setupAi(p);
  f.mdTitle.textContent = `${markdownFileName(doc)} — попередній перегляд`;

  updateFolderName();
  if (f.mdPreview.open) updateMarkdownPreview();
  if (p.duplicate) showDuplicate(p.duplicate);
  form.hidden = false;
  updateSaveButton();
}

/** Теми з _config.json: знайдені за ключовими словами — з галочкою і першими. */
function renderTopics(p: PreparedDocument, summary: string) {
  const all = p.config.topics;
  f.topicsBox.hidden = all.length === 0;
  const text = [p.doc.subject, summary, plainText(p.doc), ...p.doc.attachments.map((a) => a.filename)].join('\n');
  const matched = new Set(matchTopics(text, all));
  const ordered = [...all.filter((t) => matched.has(t.name)), ...all.filter((t) => !matched.has(t.name))];
  f.topicsList.replaceChildren(
    ...ordered.map((t) => {
      const label = document.createElement('label');
      const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: matched.has(t.name) });
      cb.dataset.topic = t.name;
      label.append(cb, Object.assign(document.createElement('span'), { textContent: t.name }));
      const li = document.createElement('li');
      li.append(label);
      return li;
    }),
  );
}

// ---------- Підказки ШІ (Gemini) ----------

/** Поля, які користувач уже змінив, ШІ не перезаписує. */
for (const el of [f.type, f.summary, f.tg]) {
  el.addEventListener('input', () => (el.dataset.touched = '1'));
  el.addEventListener('change', () => (el.dataset.touched = '1'));
}

async function setupAi(p: PreparedDocument) {
  const ai = await getAiSettings();
  f.aiRow.hidden = ai.geminiKeys.length === 0;
  f.aiStatus.textContent = '';
  if (f.aiRow.hidden) return;
  f.aiBtn.onclick = () => runAi(p);
  f.aiBtn.hidden = ai.aiAuto;
  if (ai.aiAuto) await runAi(p);
}

async function runAi(p: PreparedDocument) {
  const input: AiInput = {
    subject: p.doc.subject,
    from: f.from.value.trim(),
    text: plainText(p.doc),
    attachmentNames: p.doc.attachments.filter((a) => !a.inline).map((a) => a.filename),
    documentTypes: p.config.documentTypes,
    topics: p.config.topics,
    wantTelegram: Boolean(p.config.telegram),
  };
  f.aiBtn.disabled = true;
  f.aiStatus.textContent = '✨ ШІ аналізує документ…';
  const res = await callBackground<AiSuggestResult>({ type: 'AI_SUGGEST', input });
  f.aiBtn.disabled = false;
  if (prepared !== p) return; // за цей час відкрили інший лист
  if (!res.ok) {
    f.aiStatus.textContent = `ШІ недоступний: ${res.error} Працюють ключові слова.`;
    f.aiBtn.hidden = false;
    f.aiBtn.textContent = '✨ Спробувати ще раз';
    return;
  }
  const s = res.data.suggestion;
  if (s.type && !f.type.dataset.touched) f.type.value = s.type;
  if (s.summary && !f.summary.dataset.touched) f.summary.value = s.summary;
  if (s.telegram && !f.tg.dataset.touched) f.tg.value = s.telegram;
  const chosen = new Set(s.topics);
  for (const cb of f.topicsList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
    cb.checked = chosen.has(cb.dataset.topic ?? '');
  }
  updateTopicsClear();
  f.aiStatus.textContent = '✨ Заповнено ШІ — перевірте перед збереженням.';
  f.aiBtn.hidden = true;
  updateFolderName();
}

/** «Зняти всі» — активна, лише коли щось позначено. */
function updateTopicsClear() {
  f.topicsClear.disabled = selectedTopics().length === 0;
}
f.topicsClear.addEventListener('click', () => {
  for (const cb of f.topicsList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) cb.checked = false;
  updateTopicsClear();
});
f.topicsList.addEventListener('change', updateTopicsClear);

const selectedTopics = () =>
  Array.from(f.topicsList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    .filter((cb) => cb.checked)
    .map((cb) => cb.dataset.topic ?? '');

// ---------- Дублікати, збереження, результат ----------

function showDuplicate(d: DuplicateInfo) {
  const when = [d.savedAt, d.savedBy].filter(Boolean).join(', ');
  // Шлях — «Корінь / 2026-2027» або «Корінь / 2026-2027 / 05. Вхідна документація».
  const where = prepared && !prepared.location.path.split(' / ').includes(d.year) ? ` (реєстр ${d.year})` : '';
  dup.text.textContent =
    d.by === 'message-id'
      ? `Вже збережено${when ? `: ${when}` : ''}${where}.`
      : `Ці вкладення вже є в реєстрі — «${d.folderName}»${when ? `, ${when}` : ''}${where}. ` +
        'Можливо, той самий документ прийшов іншим листом.';
  dup.folder.hidden = !d.folderUrl;
  if (d.folderUrl) dup.folder.href = d.folderUrl;
  dup.registry.hidden = !d.registryUrl;
  if (d.registryUrl) dup.registry.href = d.registryUrl;
  dup.confirm.checked = false;
  // Документ уже є — можна лише повідомити колег, не зберігаючи вдруге.
  dup.tg.hidden = !prepared?.config.telegram;
  dup.tgBtn.disabled = false;
  dup.tgStatus.hidden = true;
  dup.tgBtn.onclick = () => sendExistingToTelegram(d);
  dup.box.hidden = false;
  updateSaveButton();
}

/** Повідомлення в Telegram про вже збережений документ: реквізити з форми, посилання — на наявну папку. */
async function sendExistingToTelegram(d: DuplicateInfo) {
  if (!prepared || !currentEmail) return;
  const text = buildTelegramMessage({
    fields: readFields(),
    text: plainText(prepared.doc),
    sourceUrl: prepared.doc.source === 'web' ? prepared.doc.url : undefined,
    body: f.tg.value.trim(),
    folderUrl: d.folderUrl,
    attachmentCount: selectedAttachmentNames().length,
  });
  dup.tgBtn.disabled = true;
  dup.tgStatus.hidden = false;
  dup.tgStatus.className = 'small muted';
  dup.tgStatus.textContent = 'Надсилаю…';
  const res = await callBackground<{ sent: true }>({ type: 'SEND_TELEGRAM', email: currentEmail, text });
  dup.tgStatus.className = `small ${res.ok ? 'tg-ok' : 'tg-error'}`;
  dup.tgStatus.textContent = res.ok ? '✓ Повідомлення надіслано в Telegram' : `Не надіслано: ${res.error}`;
  dup.tgBtn.disabled = res.ok;
}

function readFields(): SaveFields {
  return {
    type: f.type.value,
    number: f.number.value.trim(),
    documentDate: f.date.value,
    from: f.from.value.trim(),
    summary: f.summary.value.trim(),
    note: f.note.value.trim(),
  };
}

function updateSaveButton() {
  const again = !dup.box.hidden;
  saveBtn.disabled = saveTgBtn.disabled = saving || (again && !dup.confirm.checked);
  saveBtn.textContent = again ? 'Зберегти ще раз' : 'Зберегти';
  // Друга кнопка — лише якщо в _config.json налаштовано бота й канал.
  saveTgBtn.hidden = !prepared?.config.telegram;
  saveTgBtn.textContent = again ? 'Зберегти ще раз і повідомити в Telegram' : 'Зберегти й повідомити в Telegram';
}

function showTelegram(t: TelegramOutcome | undefined) {
  result.tgRetry.hidden = true;
  result.tg.hidden = !t;
  if (!t) return;
  if (t.sent) {
    result.tg.className = 'tg-ok';
    result.tg.textContent = '✓ Повідомлення надіслано в Telegram';
    return;
  }
  result.tg.className = 'tg-error';
  result.tg.textContent = `Документ збережено, але повідомлення в Telegram не надіслано: ${t.error}`;
  result.tgRetry.hidden = false;
  result.tgRetry.onclick = async () => {
    if (!currentEmail) return;
    result.tgRetry.disabled = true;
    const res = await callBackground<{ sent: true }>({ type: 'SEND_TELEGRAM', email: currentEmail, text: t.text });
    result.tgRetry.disabled = false;
    showTelegram(res.ok ? { sent: true } : { ...t, error: res.error });
  };
}

function setLink(a: HTMLAnchorElement, url: string | null | undefined) {
  a.hidden = !url;
  if (url) a.href = url;
}

function showResult(kind: 'ok' | 'error', text: string) {
  result.box.className = `box ${kind}-box`;
  result.text.textContent = text;
  result.failed.replaceChildren();
  result.retry.hidden = true;
  showTelegram(undefined);
  result.box.hidden = false;
}

function buildRequest(notifyTelegram: boolean): SaveRequest | null {
  if (!prepared || !currentEmail) return null;
  const doc = prepared.doc;
  const checked = Array.from(f.attList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).filter(
    (cb) => cb.checked,
  );
  return {
    email: currentEmail,
    source: currentSource,
    messageId: doc.sourceId,
    fields: readFields(),
    folderName: f.folderName.textContent ?? '',
    attachmentIds: checked.map((cb) => doc.attachments[Number(cb.dataset.index)].id),
    letterMarkdown: buildLetterMarkdown(doc, selectedAttachmentNames(), f.note.value),
    confirmDuplicate: !dup.box.hidden && dup.confirm.checked,
    notifyTelegram,
    topics: selectedTopics(),
    telegramText: f.tg.value.trim(),
  };
}

async function runSave(request: SaveRequest) {
  saving = true;
  form.inert = true;
  result.box.hidden = true;
  progressBox.hidden = false;
  progressBar.removeAttribute('value');
  progressText.textContent = 'Починаю…';
  setStatus('');
  updateSaveButton();

  const res = await callBackground<SaveResult>({ type: 'SAVE_DOCUMENT', request });

  saving = false;
  form.inert = false;
  progressBox.hidden = true;
  updateSaveButton();

  if (!res.ok) {
    showResult('error', res.error);
    return;
  }
  const r = res.data;
  switch (r.status) {
    case 'saved':
      form.hidden = true;
      dup.box.hidden = true;
      showResult('ok', `✓ Збережено: «${r.folderName}»`);
      setLink(result.folder, r.folderUrl);
      setLink(result.registry, r.registryUrl);
      showTelegram(r.telegram);
      break;
    case 'duplicate':
      showDuplicate(r.duplicate);
      dup.box.scrollIntoView({ behavior: 'smooth' });
      break;
    case 'partial':
      showResult(
        'error',
        'Не всі файли вдалося завантажити, тому запис у реєстр не додано. ' +
          'Натисніть «Повторити» — папку буде використано ту саму, завантажаться лише відсутні файли.',
      );
      result.failed.replaceChildren(
        ...r.failed.map((x) => Object.assign(document.createElement('li'), { textContent: `${x.name}: ${x.error}` })),
      );
      setLink(result.folder, r.folderUrl);
      setLink(result.registry, null);
      result.retry.hidden = false;
      result.retry.onclick = () => runSave(request);
      break;
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const request = buildRequest((e as SubmitEvent).submitter === saveTgBtn);
  if (request && !saving) await runSave(request);
});
dup.confirm.addEventListener('change', updateSaveButton);

chrome.runtime.onMessage.addListener((msg: SaveProgress) => {
  if (msg?.type !== 'SAVE_PROGRESS' || !saving || msg.messageId !== prepared?.doc.sourceId) return;
  progressText.textContent = msg.total ? `${msg.text} ${msg.done} з ${msg.total}` : msg.text;
  if (msg.total) {
    progressBar.max = msg.total;
    progressBar.value = msg.done;
  } else {
    progressBar.removeAttribute('value');
  }
});

function selectedAttachmentNames(): string[] {
  if (!prepared) return [];
  const doc = prepared.doc;
  return Array.from(f.attList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    .filter((cb) => cb.checked)
    .map((cb) => doc.attachments[Number(cb.dataset.index)].filename);
}

function updateFolderName() {
  if (!prepared) return;
  f.folderName.textContent = buildFolderName(
    {
      date: localIsoDate(new Date(prepared.doc.receivedAt)),
      type: f.type.value,
      number: f.number.value,
      summary: f.summary.value,
    },
    prepared.config.folderNameTemplate,
  );
}

function updateMarkdownPreview() {
  if (!prepared) return;
  f.mdText.textContent = buildLetterMarkdown(prepared.doc, selectedAttachmentNames(), f.note.value);
}

form.addEventListener('input', () => {
  updateFolderName();
  if (f.mdPreview.open) updateMarkdownPreview();
});
f.mdPreview.addEventListener('toggle', () => {
  if (f.mdPreview.open) updateMarkdownPreview();
});

// ---------- Старт ----------

async function init() {
  $<HTMLAnchorElement>('open-options').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  const { rootFolderId } = await getSettings();
  pathEl.textContent = rootFolderId ? '…' : 'папку не налаштовано';

  const opened = await getOpenedTab();
  if (opened.kind === 'idoc') return initIdoc(opened.tabId, opened.order);
  if (opened.kind === 'no-script') return askReload(opened.tabId, 'Gmail');
  if (opened.kind === 'web') return initWeb(opened.tabId, opened.url);
  if (opened.kind === 'other' || !opened.info.selectedId) {
    return setStatus('Відкрийте лист у Gmail, документ в iDoc або сторінку з оголошенням');
  }

  const { info } = opened;
  if (info.accountEmail) await connect(info.accountEmail, info.selectedId!);
  else await connectByIndex(info.accountIndex, info.selectedId!);
}

/**
 * Документ iDoc. Google-акаунт на сторінці iDoc не видно, тож беремо той,
 * під яким востаннє зберігали; якщо такого немає — вхід у Google з вибором акаунта.
 */
async function initIdoc(tabId: number, order: string | null) {
  if (!order) return setStatus('Відкрийте документ в iDoc (сам документ, а не список)');
  if (!(await idocScriptReady(tabId))) return askReload(tabId, 'iDoc');
  currentSource = { kind: 'idoc', tabId };

  const email = await getLastEmail();
  if (email) await connect(email, order);
  else await connectByIndex(0, order, 'Щоб зберігати документи на Диск кафедри, увійдіть у Google під університетською поштою.');
}

/** Веб-сторінка (оголошення про конкурс тощо). Акаунт — як для iDoc. */
async function initWeb(tabId: number, url: string) {
  currentSource = { kind: 'web', tabId };
  const email = await getLastEmail();
  if (email) await connect(email, url);
  else await connectByIndex(0, url, 'Щоб зберігати сторінки на Диск кафедри, увійдіть у Google під університетською поштою.');
}

init().catch((err) => setStatus(`Помилка: ${String(err)}`, 'error'));
