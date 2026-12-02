// Типи повідомлень між частинами розширення (popup ↔ content script ↔ service worker).
import type { IdocRawDocument } from '../sources/idoc/parse';
import type { SourceDocument, ThreadMessage } from '../sources/types';
import type { DocflowConfig } from '../storage/config';
import type { AiInput, AiSuggestion } from '../storage/ai';

/** Лист, знайдений у відкритому ланцюжку Gmail. */
export interface OpenedMessage {
  /** ID листа у форматі Gmail API (hex), з атрибута data-legacy-message-id. */
  id: string;
  /** Чи розгорнутий лист (видно тіло). */
  expanded: boolean;
}

/** Відповідь content script про стан відкритої вкладки Gmail. */
export interface OpenedMessageInfo {
  /** Пошта, відкрита у вкладці Gmail (null, якщо не вдалося визначити). */
  accountEmail: string | null;
  /** Номер акаунта Gmail з URL (/mail/u/N/) — запасний спосіб, якщо пошту не визначено. */
  accountIndex: number;
  /** Усі листи відкритого ланцюжка (порожньо, якщо лист не відкрито). */
  messages: OpenedMessage[];
  /** ID листа за замовчуванням — останній розгорнутий. */
  selectedId: string | null;
}

/** Усе для вікна збереження: лист у єдиній моделі, листи ланцюжка, налаштування, шлях. */
export interface PreparedDocument {
  doc: SourceDocument;
  thread: ThreadMessage[];
  config: DocflowConfig;
  location: SaveLocation;
  /** Лист уже є в реєстрі (за Message-ID). */
  duplicate: DuplicateInfo | null;
}

/** Документ уже збережено раніше. */
export interface DuplicateInfo {
  by: 'message-id' | 'md5';
  /** Навчальний рік реєстру, де знайдено запис. */
  year: string;
  savedAt: string;
  savedBy: string;
  folderName: string;
  folderUrl: string | null;
  registryUrl: string | null;
}

/** Реквізити з форми popup. */
export interface SaveFields {
  type: string;
  number: string;
  documentDate: string;
  from: string;
  summary: string;
  note: string;
}

/** Звідки документ: лист Gmail, документ iDoc або веб-сторінка у вкладці tabId. */
export type DocumentSource = { kind: 'gmail' } | { kind: 'idoc'; tabId: number } | { kind: 'web'; tabId: number };

export interface SaveRequest {
  email: string;
  source: DocumentSource;
  /** ID документа в джерелі: ID листа в Gmail або sID_Order в iDoc. */
  messageId: string;
  fields: SaveFields;
  /** Назва папки з форми (унікальність перевіряє service worker). */
  folderName: string;
  /** ID вкладень, які треба зберегти. */
  attachmentIds: string[];
  /** Лист.md / Документ.md (будується в popup — там є DOM для Turndown). */
  letterMarkdown: string;
  /** Користувач підтвердив повторне збереження дубліката. */
  confirmDuplicate: boolean;
  /** Після збереження повідомити в Telegram-канал (кнопка «Зберегти й повідомити»). */
  notifyTelegram: boolean;
  /** Теми для колонки «Теми» реєстру. */
  topics: string[];
  /** Текст повідомлення для Telegram з форми (порожньо — початок тексту документа). */
  telegramText: string;
}

/** Підказки ШІ для вікна збереження; usedKey — замаскований ключ, що спрацював. */
export interface AiSuggestResult {
  suggestion: AiSuggestion;
  usedKey: string;
}

export interface AiKeyCheck {
  key: string;
  ok: boolean;
  detail: string;
}

/** Результат повідомлення в Telegram; text — готове повідомлення для повторної спроби. */
export type TelegramOutcome = { sent: true } | { sent: false; error: string; text: string };

export type SaveResult =
  | { status: 'saved'; folderUrl: string; folderName: string; registryUrl: string; telegram?: TelegramOutcome }
  | { status: 'duplicate'; duplicate: DuplicateInfo }
  | { status: 'partial'; failed: { name: string; error: string }[]; folderUrl: string; folderName: string };

/** Повідомлення service worker → popup про хід збереження. */
export interface SaveProgress {
  type: 'SAVE_PROGRESS';
  messageId: string;
  text: string;
  done: number;
  total: number;
}

export interface AuthStatus {
  signedIn: boolean;
  email: string;
}

/** Куди буде збережено документ (для показу в popup). */
export interface SaveLocation {
  /** «Вхідна документація / 2026-2027». */
  path: string;
  rootLink: string;
  /** false — папку року буде створено під час першого збереження. */
  yearExists: boolean;
}

/** Один пункт звіту «Перевірити доступ». */
export interface AccessCheckItem {
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
  link?: string;
}

export interface AccessReport {
  items: AccessCheckItem[];
  /** true — помилок немає (попередження допустимі). */
  ok: boolean;
}

/** Запити до content script. */
export type ContentRequest =
  /** Gmail: відкритий лист. */
  | { type: 'GET_OPENED_MESSAGE' }
  /** iDoc: чи підключився content script. Відповідь — { ok: true }. */
  | { type: 'PING' }
  /** iDoc: дані відкритого документа. Відповідь — IdocDocumentResponse. */
  | { type: 'IDOC_GET_DOCUMENT' }
  /** iDoc: вміст файлу (id — downloadId вкладення). Відповідь — IdocFileResponse. */
  | { type: 'IDOC_GET_FILE'; id: string };

export type IdocDocumentResponse = { ok: true; raw: IdocRawDocument } | { ok: false; error: string };
/** data — вміст файлу в base64. */
export type IdocFileResponse = { ok: true; data: string } | { ok: false; error: string };

/** Запити до service worker. */
export type BackgroundRequest =
  /** Визначити пошту за номером акаунта Gmail (коли з DOM не вдалося). Відповідь — AuthStatus. */
  | { type: 'RESOLVE_ACCOUNT'; accountIndex: number; interactive: boolean }
  | { type: 'AUTH_STATUS'; email: string }
  | { type: 'SIGN_IN'; email: string }
  | { type: 'SIGN_OUT'; email: string }
  | { type: 'PREPARE_DOCUMENT'; email: string; source: DocumentSource; messageId: string }
  | { type: 'SAVE_DOCUMENT'; request: SaveRequest }
  | { type: 'GET_SAVE_LOCATION'; email: string }
  | { type: 'CHECK_ACCESS'; email: string }
  /** Повторно надіслати повідомлення в Telegram (налаштування — з _config.json). */
  | { type: 'SEND_TELEGRAM'; email: string; text: string }
  /** Підказки Gemini для документа. Відповідь — AiSuggestResult. */
  | { type: 'AI_SUGGEST'; input: AiInput }
  /** Перевірити ключі Gemini з налаштувань. Відповідь — AiKeyCheck[]. */
  | { type: 'AI_TEST' };

/** Уніфікована відповідь service worker. */
export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

/** Надіслати запит service worker і отримати типізовану відповідь. */
export async function callBackground<T>(req: BackgroundRequest): Promise<Result<T>> {
  try {
    const res = (await chrome.runtime.sendMessage(req)) as Result<T> | undefined;
    // undefined — фонова частина не обробила запит (зазвичай стара версія після оновлення).
    if (!res) {
      return {
        ok: false,
        error:
          'Фонова частина розширення не відповіла. Перезапустіть розширення на chrome://extensions ' +
          '(вимкнути й увімкнути) та оновіть вкладку Gmail.',
      };
    }
    return res;
  } catch (err) {
    return { ok: false, error: `Розширення не відповідає: ${String(err)}` };
  }
}
