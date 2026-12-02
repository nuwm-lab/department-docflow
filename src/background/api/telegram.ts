// Надсилання повідомлень у Telegram через Bot API — прямо з розширення, без сервера.
import type { TelegramSettings } from '../../storage/config';

export class TelegramError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TelegramError';
  }
}

/** Зрозуміле пояснення типових відповідей Telegram. */
function describe(status: number, description: string): string {
  if (status === 401 || status === 404) return 'Невірний botToken у _config.json (Telegram не впізнав бота).';
  if (/chat not found/i.test(description)) {
    return 'Канал не знайдено: перевірте chatId у _config.json (напр. "@назва_каналу" або "-100…").';
  }
  if (status === 403 || /not enough rights|not a member|administrator/i.test(description)) {
    return 'Бот не може писати в канал — додайте його адміністратором каналу з правом публікувати повідомлення.';
  }
  if (status === 429) return 'Telegram просить зачекати — спробуйте за хвилину.';
  return `Помилка Telegram (${status}): ${description}`;
}

async function call<T>(tg: TelegramSettings, method: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${tg.botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new TelegramError('Немає зв’язку з Telegram (api.telegram.org). Перевірте інтернет.');
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!res.ok || !data.ok) throw new TelegramError(describe(res.status, data.description ?? res.statusText));
  return data.result as T;
}

export async function sendTelegramMessage(tg: TelegramSettings, html: string): Promise<void> {
  await call(tg, 'sendMessage', {
    chat_id: tg.chatId,
    // Тема групи («News»); без неї — у загальний чат групи чи в канал.
    ...(tg.topicId ? { message_thread_id: tg.topicId } : {}),
    text: html,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
}

/** Назва каналу — для «Перевірити доступ» (заодно перевіряє токен і chatId). */
export async function telegramChatTitle(tg: TelegramSettings): Promise<string> {
  const chat = await call<{ title?: string; username?: string }>(tg, 'getChat', { chat_id: tg.chatId });
  return chat.title ?? chat.username ?? String(tg.chatId);
}
