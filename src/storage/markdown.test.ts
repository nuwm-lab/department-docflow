import { describe, expect, it } from 'vitest';
import type { SourceDocument } from '../sources/types';
import { buildLetterMarkdown, htmlToMarkdown } from './markdown';

describe('htmlToMarkdown', () => {
  it('таблиця без <th> (як із Google Таблиць) → Markdown-таблиця', () => {
    const html =
      '<p>Список:</p><table><tbody>' +
      '<tr><td>ПІБ</td><td>Посада</td></tr>' +
      '<tr><td>Іваненко І.І.</td><td>доцент</td></tr>' +
      '<tr><td>Петренко | П.</td><td></td></tr>' +
      '</tbody></table>';
    expect(htmlToMarkdown(html)).toBe(
      ['Список:', '', '| ПІБ | Посада |', '| --- | --- |', '| Іваненко І.І. | доцент |', '| Петренко \\| П. |  |'].join(
        '\n',
      ),
    );
  });

  it('верстка листа таблицями не стає Markdown-таблицею', () => {
    const html = '<table><tr><td><table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table></td></tr></table>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('| A | B |'); // внутрішня таблиця з даними
    expect(md.match(/---/g)).toHaveLength(2); // лише один рядок-роздільник (2 колонки)
  });

  it('прибирає style, вбудовані зображення лишають підпис', () => {
    const html = '<style>p{color:red}</style><p>Текст</p><img src="cid:logo" alt="Логотип"><img src="cid:x">';
    expect(htmlToMarkdown(html)).toBe('Текст\n\n[зображення: Логотип]');
  });

  it('посилання й жирний текст', () => {
    expect(htmlToMarkdown('<p><b>Увага</b>: <a href="https://nuwm.edu.ua">сайт</a></p>')).toBe(
      '**Увага**: [сайт](https://nuwm.edu.ua)',
    );
  });
});

describe('buildLetterMarkdown', () => {
  const doc: SourceDocument = {
    source: 'gmail',
    sourceId: '1',
    threadId: '1',
    messageId: '<m@x>',
    receivedAt: '2026-11-10T12:00:00.000Z',
    from: { name: 'Деканат', email: 'dekanat@nuwm.edu.ua' },
    to: [{ name: '', email: 'kafedra@nuwm.edu.ua' }],
    cc: [],
    subject: 'Наказ № 123-к',
    html: '<p>Текст наказу</p>',
    text: null,
    attachments: [],
  };

  it('метадані на початку, далі тіло', () => {
    const md = buildLetterMarkdown(doc, ['a.pdf', 'b.pdf'], 'терміново');
    expect(md).toMatch(/^# Наказ № 123-к\n/);
    expect(md).toContain('- **Від кого:** Деканат <dekanat@nuwm.edu.ua>');
    expect(md).toContain('- **Кому:** kafedra@nuwm.edu.ua');
    expect(md).not.toContain('Копія');
    expect(md).toContain('- **Додатки:** a.pdf, b.pdf');
    expect(md).toContain('- **Примітка:** терміново');
    expect(md.trim().endsWith('Текст наказу')).toBe(true);
  });

  it('екранування лише там, де потрібно', () => {
    const md = buildLetterMarkdown({ ...doc, subject: 'План *важливо* [чернетка] _нотатка_' }, ['Звіт_2026_final.pdf']);
    expect(md).toContain('# План \\*важливо\\* \\[чернетка\\] \\_нотатка\\_');
    expect(md).toContain('- **Додатки:** Звіт_2026_final.pdf');
  });

  it('без додатків і без тексту', () => {
    const md = buildLetterMarkdown({ ...doc, html: null }, []);
    expect(md).toContain('- **Додатки:** немає');
    expect(md).toContain('_(лист без тексту)_');
  });
});

describe('buildLetterMarkdown — документ iDoc', () => {
  const doc: SourceDocument = {
    source: 'idoc',
    sourceId: '70-1',
    threadId: '',
    messageId: 'idoc:70-1',
    receivedAt: '2026-11-11T08:16:00.000Z',
    from: { name: 'Навчально-методичний відділ', email: '' },
    to: [],
    cc: [],
    subject: 'Про планування роботи',
    html: '<h2>НАКАЗУЮ</h2><ol><li>Забезпечити</li></ol>',
    text: null,
    attachments: [],
    url: 'https://idoc.nuwm.edu.ua/documents/sID_Order=70-1',
    meta: [
      { label: 'Вид документа', value: 'Наказ' },
      { label: 'Номер наказу', value: '№ 737' },
    ],
  };

  it('реквізити, посилання на iDoc і текст розділами', () => {
    const md = buildLetterMarkdown(doc, ['Instrukciia.docx'], '');
    expect(md).toContain('# Про планування роботи');
    expect(md).toContain('- **Вид документа:** Наказ');
    expect(md).toContain('- **Номер наказу:** № 737');
    expect(md).toContain('- **Від кого:** Навчально-методичний відділ');
    expect(md).toContain('- **Додатки:** Instrukciia.docx');
    expect(md).toContain('- **У iDoc:** <https://idoc.nuwm.edu.ua/documents/sID_Order=70-1>');
    expect(md).toContain('## НАКАЗУЮ');
    expect(md).toMatch(/1\.\s+Забезпечити/);
    expect(md).not.toContain('Кому');
    expect(md).not.toContain('Проходження документа');
  });

  it('проходження: короткі етапи списком, довгі — таблицею', () => {
    const people = Array.from({ length: 10 }, (_, i) => ({
      name: `Викладач ${i + 1}`,
      position: 'Доцент',
      done: i < 7,
      at: i < 7 ? '2026-11-12 12:56' : '',
    }));
    const md = buildLetterMarkdown(
      {
        ...doc,
        savedAt: '2026-12-02T10:00:00.000Z',
        workflow: [
          { title: 'Підписання', doneLabel: 'Підписано', people: [{ name: 'Ректор Р. Р.', position: 'Ректор', done: true, at: '2026-11-11 10:16' }] },
          { title: 'Погодження', doneLabel: 'Погоджено', people: [
            { name: 'Проректор', position: '', done: true, at: '2026-11-10 13:54' },
            { name: 'Юрист', position: 'Юридичний відділ', done: false, at: '' },
          ] },
          { title: 'Ознайомлення', doneLabel: 'Ознайомлено', people },
        ],
      },
      [],
      '',
    );
    expect(md).toContain('## Проходження документа');
    expect(md).toContain('### Підписання\n\n- ✓ Ректор Р. Р., Ректор — підписано 11.11.2026 10:16');
    expect(md).toContain('### Погодження — погоджено 1 з 2');
    expect(md).toContain('- ○ Юрист, Юридичний відділ — ще ні');
    expect(md).toContain('### Ознайомлення — ознайомлено 7 з 10');
    expect(md).toContain('| Викладач 1 | Доцент | 12.11.2026 12:56 |');
    expect(md).toContain('| Викладач 10 | Доцент | — |');
  });
});
