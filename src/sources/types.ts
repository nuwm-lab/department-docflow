// Уніфікована модель вхідного документа: «джерело → модель → сховище».
// Джерела Gmail і iDoc (СЕД університету, етап 3) перетворюють свої дані саме в цю модель,
// тож збереження на Диск і реєстр від джерела не залежать.
// Лише JSON-сумісні типи — модель передається між popup і service worker.

export interface Address {
  name: string;
  email: string;
}

export interface SourceAttachment {
  /**
   * Стабільний ідентифікатор вкладення в межах листа (у Gmail — partId).
   * Не attachmentId: Gmail генерує його заново при кожному запиті листа.
   */
  id: string;
  /** Ідентифікатор для завантаження вмісту (у Gmail — attachmentId; дійсний лише для цього запиту). */
  downloadId?: string;
  filename: string;
  mimeType: string;
  /** Розмір у байтах (як повідомляє джерело). */
  size: number;
  /** Вбудоване зображення (логотип у підписі тощо) — за замовчуванням не зберігається. */
  inline: boolean;
  /** Вміст у base64url, якщо джерело віддало його одразу (дрібні частини Gmail). */
  data?: string;
  /** Текст посилання на сторінці (веб-сторінка): «Положення про конкурс». */
  linkText?: string;
}

export type SourceKind = 'gmail' | 'idoc' | 'web';

/** Реквізити, які джерело знає точно (iDoc), — замість евристик за темою листа. */
export interface KnownRequisites {
  /** Вид документа в джерелі («Наказ», «Наказ кадри», «Вхідний документ з "МОН"»). */
  kind: string;
  /** Шаблон процесу iDoc без версії (`_doc_template_nuwm_nakaz`). */
  template: string;
  number: string;
  /** РРРР-ММ-ДД або порожньо. */
  documentDate: string;
  from: string;
  note: string;
}

/** Рядок метаданих для .md: «Реєстраційний №» → «№ 737». */
export interface MetaField {
  label: string;
  value: string;
}

/** Учасник етапу документа iDoc (погодив, підписав, ознайомився). */
export interface WorkflowPerson {
  name: string;
  position: string;
  /** Дію виконано (підписано, ознайомлено). */
  done: boolean;
  /** «2026-11-10 13:54» (київський час, як в iDoc) або порожньо. */
  at: string;
}

/** Етап проходження документа: «Погодження», «Підписання», «Ознайомлення». */
export interface WorkflowStep {
  title: string;
  /** «Погоджено», «Підписано», «Ознайомлено». */
  doneLabel: string;
  people: WorkflowPerson[];
}

export interface SourceDocument {
  source: SourceKind;
  /** ID у джерелі (Gmail API message id; у iDoc — sID_Order, «70-481697351»). */
  sourceId: string;
  threadId: string;
  /** Ключ перевірки дублікатів: заголовок Message-ID (Gmail) або «idoc:70-…». */
  messageId: string;
  /** Час надходження, ISO 8601. */
  receivedAt: string;
  from: Address;
  to: Address[];
  cc: Address[];
  subject: string;
  html: string | null;
  text: string | null;
  attachments: SourceAttachment[];
  /** Посилання на документ у джерелі (iDoc, адреса веб-сторінки). */
  url?: string;
  /** Дата публікації веб-сторінки (ISO), якщо сайт її вказує. */
  publishedAt?: string;
  /** Підписаний оригінал документа (друкована форма iDoc, PDF). У Gmail оригінал — .eml. */
  original?: SourceAttachment;
  /** Реквізити з джерела (iDoc). */
  known?: KnownRequisites;
  /** Поля документа для .md (iDoc). */
  meta?: MetaField[];
  /** Коли сформовано знімок етапів (для тестів; за замовчуванням — зараз). */
  savedAt?: string;
  /** Хто створив, погодив, підписав, ознайомився (iDoc) — стан на момент збереження. */
  workflow?: WorkflowStep[];
}

/** Лист ланцюжка — для вибору, якщо в ланцюжку кілька листів. */
export interface ThreadMessage {
  id: string;
  from: string;
  date: string;
  subject: string;
}
