// Теми документа для колонки «Теми» реєстру («Стажування», «Олімпіади»): за ключовими словами
// з _config.json. Потрібні документи (напр. під акредитацію) знаходяться фільтром у реєстрі.
import type { TopicRule } from '../storage/config';

/** Нижній регістр і єдиний апостроф. */
const norm = (s: string) => s.toLowerCase().replace(/[’ʼ`']/g, "'").replace(/\s+/g, ' ');

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Ключове слово — початок слова: «мобільн» знайде «мобільності», але не «автомобільних»;
 * «сесі» — «сесії», але не «процесі».
 */
const keywordRe = (k: string) => new RegExp(`(?<![\\p{L}\\p{N}'])${escapeRe(norm(k))}`, 'u');

/** Теми, для яких знайшлося хоч одне ключове слово, — у порядку з _config.json. */
export function matchTopics(text: string, topics: TopicRule[]): string[] {
  const t = norm(text);
  return topics.filter((x) => x.keywords.some((k) => keywordRe(k).test(t))).map((x) => x.name);
}
