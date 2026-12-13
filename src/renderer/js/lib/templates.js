/**
 * Built-in note templates: one click to a structured page.
 * Every template returns an empty full-page draft.
 */

const now = () => new Date();

function projectTree(lines) {
  return {
    type: 'tree',
    attrs: { data: encodeURIComponent(JSON.stringify(lines || [])) }
  };
}

function boardTask(title, estimate = '', tags = []) {
  return { title, estimate, tags };
}

export const BUILTIN_TEMPLATES = [
  {
    id: 'project',
    name: 'Проект',
    icon: 'layers',
    hint: 'Цели, задачи, сроки',
    build: () => [
      h1('Название проекта'),
      p('Одной строкой: какую проблему решает проект и для кого.'),
      callout('info', 'Коротко', 'Опишите цель и главный результат. Дальше разложите работу по этапам.'),
      h2('Цель и метрики'),
      ul(['Результат:', 'Метрика успеха:', 'Дедлайн:']),
      h2('Задачи'),
      taskList([
        { text: 'Собрать требования', checked: true },
        { text: 'Согласовать объём работ' },
        { text: 'Сделать прототип' },
        { text: 'Проверить на реальных данных' }
      ]),
      h2('Риски'),
      table([['Риск', 'Вероятность', 'План']], [['', '', '']]),
      hr(),
      p('Связанные заметки: [[Идеи]] · [[Материалы]]')
    ]
  },
  {
    id: 'game',
    name: 'Геймдизайн',
    icon: 'puzzle',
    hint: 'Мир, механики, лут',
    build: () => [
      h1('Концепт игры'),
      p('Жанр · платформа · настроение в одну строку.'),
      table(
        [['Поле', 'Значение']],
        [['Жанр', ''], ['Платформы', ''], ['Кор-луп', ''], ['Визуальный стиль', ''], ['Целевая сессия', '']]
      ),
      h2('Кор-механика'),
      draw(),
      p('Схема цикла: действие → награда → прогресс.'),
      h2('Игрок'),
      ul(['Что игрок делает каждые 10 секунд?', 'Что решает каждую минуту?', 'Ради чего вернётся завтра?']),
      h2('Прогрессия'),
      taskList([
        { text: 'Инвентарь и ресурсы' },
        { text: 'Апгрейды' },
        { text: 'Разблокировка способностей' }
      ]),
      h2('Референсы'),
      board(),
      codeBlock('lua', '-- прототип: награда за действие\nfunction on_hit(enemy)\n  local drop = roll_loot(enemy.tier)\n  player:add(drop)\nend'),
      h2('Баланс'),
      table([['Параметр', 'Старт', 'Цель']], [['HP', '', ''], ['Урон', '', ''], ['Время до награды', '', '']]),
      quote('Сначала весело и голо, потом красиво и детально.')
    ]
  },
  {
    id: 'weekly',
    name: 'Неделя',
    icon: 'calendar',
    hint: 'Ритм, фокус, итоги',
    build: () => {
      const monday = startOfWeek(now());
      const days = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
      const content = [
        h1(`Неделя ${monday.getDate()}.${String(monday.getMonth() + 1).padStart(2, '0')} — ${addDays(monday, 6).getDate()}.${String(addDays(monday, 6).getMonth() + 1).padStart(2, '0')}`),
        callout('focus', 'Фокус недели', 'Одна вещь, которую нужно сделать обязательно.'),
        h2('Главное'),
        taskList([{ text: 'Главная задача недели' }, { text: 'Второстепенное' }]),
        h2('Дни')
      ];
      for (const d of days) {
        content.push(h3(`${d}`), taskList([{ text: '' }, { text: '' }]));
      }
      content.push(h2('Итоги'), p('Что сработало, что убрать, что попробовать на следующей неделе.'), tree([]));
      return content;
    }
  },
  {
    id: 'meeting',
    name: 'Встреча',
    icon: 'users',
    hint: 'Участники, решения, действия',
    build: () => [
      h1('Встреча'),
      table([['Поле', 'Значение']], [['Дата', now().toLocaleDateString('ru-RU')], ['Участники', ''], ['Тема', '']]),
      h2('Повестка'),
      ol(['', '', '']),
      h2('Обсуждение'),
      p(''),
      h2('Решения'),
      ul(['']),
      h2('Действия'),
      taskList([{ text: 'Ответственный · до ' }]),
      callout('warning', 'Вопросы без ответа', 'Что переведём в следующие шаги?')
    ]
  },
  {
    id: 'research',
    name: 'Исследование',
    icon: 'scan',
    hint: 'Вопросы, источники, выводы',
    build: () => [
      h1('Исследование'),
      callout('focus', 'Вопрос', 'Что именно мы хотим понять?'),
      h2('Гипотеза'),
      p(''),
      h2('Данные'),
      tree(['Источники', 'Цитаты', 'Заметки']),
      h2('Факты'),
      table([['Факт', 'Источник', 'Надёжность']], [['', '', '']]),
      h2('Вывод'),
      p(''),
      h2('Следующие шаги'),
      taskList([{ text: '' }])
    ]
  },
  {
    id: 'journal',
    name: 'Дневник',
    icon: 'journal',
    hint: 'Утро, день, вечер',
    build: () => [
      h1(now().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })),
      callout('energy', 'Настрой', 'Одно слово про это утро.'),
      h2('Утро'),
      taskList([{ text: 'Три главных дела' }, { text: '' }, { text: '' }]),
      h2('Заметки дня'),
      p(''),
      h2('Благодарность'),
      ul(['']),
      h2('Вечер'),
      quote('Наблюдение дня.')
    ]
  },
  {
    id: 'code',
    name: 'Техническая заметка',
    icon: 'file-code',
    hint: 'Код, схема, разбор',
    build: () => [
      h1('Техническая заметка'),
      p('Контекст: проблема, стек, окружение.'),
      h2('Проблема'),
      p(''),
      h2('Решение'),
      codeBlock('js', '// минимальный пример\n'),
      h2('Схема'),
      draw(),
      h2('Подводные камни'),
      callout('warning', 'Внимание', 'Что легко сломать, что проверить перед деплоем.'),
      h2('Ссылки'),
      ul([''])
    ]
  },
  {
    id: 'reading',
    name: 'Книга',
    icon: 'bookmark',
    hint: 'Цитаты, мысли, оценка',
    build: () => [
      h1('Название книги'),
      p('Автор · год · страниц.'),
      table([['Поле', 'Значение']], [['Оценка', '★★★★☆'], ['Дата начала', ''], ['Дата конца', '']]),
      h2('Главные идеи'),
      ol(['']),
      h2('Цитаты'),
      quote(''),
      h2('Как применю'),
      taskList([{ text: '' }]),
      bookmarkBlock('Ссылка на книгу', 'https://')
    ]
  },
  {
    id: 'trip',
    name: 'Поездка',
    icon: 'globe',
    hint: 'План, бюджет, чек-лист',
    build: () => [
      h1('Поездка'),
      table([['Поле', 'Значение']], [['Даты', ''], ['Город', ''], ['Бюджет', '']]),
      h2('Маршрут'),
      board(),
      h2('Билеты и брони'),
      taskList([{ text: 'Билеты' }, { text: 'Жильё' }, { text: 'Страховка' }]),
      h2('Чек-лист'),
      taskList([{ text: 'Документы' }, { text: 'Зарядки' }, { text: 'Лекарства' }]),
      h2('Бюджет'),
      table([['Статья', 'План', 'Факт']], [['', '', '']])
    ]
  },
  {
    id: 'blank-board',
    name: 'Доска с дорожной картой',
    icon: 'board',
    hint: 'Канбан и связи на холсте',
    isBoard: true,
    buildBoard: () => {
      const columns = [
        { x: 80, y: 80, title: 'Идеи', color: 'yellow', card: 'Придумать фичу' },
        { x: 380, y: 80, title: 'В работе', color: 'blue', card: 'Сделать прототип' },
        { x: 680, y: 80, title: 'Готово', color: 'green', card: 'Проверить' }
      ];
      const elements = [];
      let id = 1;
      for (const c of columns) {
        elements.push({
          id: 'el' + id++, type: 'frame', x: c.x, y: c.y, w: 260, h: 360,
          label: c.title, color: c.color, radius: 14
        });
        elements.push({
          id: 'el' + id++, type: 'card', x: c.x + 20, y: c.y + 56, w: 220, h: 110,
          text: c.card, color: c.color + 'Light'
        });
      }
      return { version: 1, elements, files: {}, view: { x: 0, y: 0, zoom: 1, grid: true } };
    }
  }
];

// ----- tiny node builders (JSON for the editor) -----
export function h1(text) { return { type: 'heading', attrs: { level: 1 }, content: text ? [{ type: 'text', text }] : [] }; }
export function h2(text) { return { type: 'heading', attrs: { level: 2 }, content: text ? [{ type: 'text', text }] : [] }; }
export function h3(text) { return { type: 'heading', attrs: { level: 3 }, content: text ? [{ type: 'text', text }] : [] }; }
export function p(text) { return { type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }; }
export function quote(text) { return { type: 'blockquote', content: text ? [p(text)] : [p('')] }; }
export function hr() { return { type: 'horizontalRule' }; }
export function draw() {
  return {
    type: 'draw',
    attrs: {
      data: encodeURIComponent(JSON.stringify({ v: 1, w: 900, h: 380, strokes: [] })),
      height: 300
    }
  };
}
export function board() {
  return {
    type: 'boardEmbed',
    attrs: { id: '', title: 'Доска' }
  };
}
export function codeBlock(language = 'plaintext', code = '') {
  return { type: 'codeBlock', attrs: { language }, content: code ? [{ type: 'text', text: code }] : [] };
}
export function bookmarkBlock(title, url) {
  return { type: 'bookmark', attrs: { url, title } };
}
export function callout(tone = 'info', title = '', body = '') {
  return {
    type: 'callout',
    attrs: { tone, icon: tone },
    content: [p(title ? `${title}${body ? ' — ' + body : ''}` : body)]
  };
}
export function table(header, rows) {
  // Accept both ['A','B'] and [['A','B']] for the header row.
  const head = Array.isArray(header?.[0]) ? header[0] : header;
  const normalize = (cell) => (Array.isArray(cell) ? cell.join(' ') : cell == null ? '' : String(cell));
  const build = (cells, type) => ({ type: 'tableRow', content: (cells || []).map(c => ({ type, content: [p(normalize(c))] })) });
  return {
    type: 'table',
    content: [
      build(head, 'tableHeader'),
      ...(rows || []).map(r => build(r, 'tableCell'))
    ]
  };
}
export function ul(items) {
  return { type: 'bulletList', content: items.map(t => ({ type: 'listItem', content: [p(t)] })) };
}
export function ol(items) {
  return { type: 'orderedList', content: items.map(t => ({ type: 'listItem', content: [p(t)] })) };
}
export function taskList(items) {
  return {
    type: 'taskList',
    content: items.map(i => ({
      type: 'taskItem',
      attrs: { checked: !!i.checked },
      content: [p(i.text || '')]
    }))
  };
}
export function tree(lines) {
  return { type: 'tree', attrs: { data: encodeURIComponent(JSON.stringify(lines)) } };
}

function startOfWeek(d) {
  const r = new Date(d);
  const day = (r.getDay() + 6) % 7;
  r.setDate(r.getDate() - day);
  r.setHours(0, 0, 0, 0);
  return r;
}
function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }

/** Wrap template nodes into a full editor document. */
export function templateDoc(template) {
  return { type: 'doc', content: template.build() };
}
