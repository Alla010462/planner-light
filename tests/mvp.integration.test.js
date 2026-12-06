const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { toDateKey, createTaskStore } = require('../script.js');

const scriptSource = fs.readFileSync(require.resolve('../script.js'), 'utf8');

function createPage(storage, networkAttempts, consoleErrors) {
  class Element {
    constructor(id = '') {
      this.id = id;
      this.handlers = {};
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this.style = {};
      this.classList = { add() {}, remove() {} };
      this.value = '';
      this.textContent = '';
      this.hidden = false;
    }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name]; }
    replaceChildren() { this.children = []; }
    append(...children) { this.children.push(...children); }
    closest(selector) {
      if (selector === 'button[data-date]' && this.dataset.date) return this;
      if (selector === 'button[data-task-id]' && this.dataset.taskId) return this;
      if (selector === 'button[data-order-action]' && this.dataset.orderAction) return this;
      if (selector === 'button[data-drag-handle]' && this.dataset.dragHandle) return this;
      if (selector === 'article[data-occurrence-id]' && this.dataset.occurrenceId) return this;
      if (selector === 'input[data-task-id]' && this.type === 'checkbox' && this.dataset.taskId) return this;
      return null;
    }
    querySelectorAll() { return []; }
    focus() {}
    reset() {
      if (this.id === 'task-form') {
        this.owner['task-title'].value = '';
        this.owner['task-repeat'].value = 'once';
      }
    }
    submit() { this.handlers.submit?.({ preventDefault() {} }); }
    showModal() { this.open = true; }
    close() { this.open = false; }
    click(target = this) { this.handlers.click?.({ target }); }
    change(target = this) { this.handlers.change?.({ target }); }
  }

  const ids = [
    'today-label', 'week-label', 'week-strip', 'selected-date', 'today-button',
    'previous-week', 'next-week', 'add-task', 'empty-state', 'task-list',
    'overdue-panel', 'overdue-list', 'task-form', 'task-title', 'task-repeat',
    'weekday-options', 'form-status', 'edit-dialog', 'edit-form', 'edit-title',
    'edit-date', 'edit-task-id', 'edit-source-date', 'edit-moved-from',
    'edit-status', 'cancel-edit'
  ];
  const elements = Object.fromEntries(ids.map(id => [id, new Element(id)]));
  for (const element of Object.values(elements)) element.owner = elements;
  const document = {
    getElementById: id => elements[id],
    createElement: () => new Element(),
    elementFromPoint: () => null,
    addEventListener() {}
  };
  const window = { localStorage: storage };
  const console = { error: (...args) => consoleErrors.push(args.join(' ')), warn() {}, log() {} };
  vm.runInNewContext(scriptSource, {
    document,
    window,
    console,
    Intl,
    Date,
    module: undefined,
    fetch: (...args) => { networkAttempts.push(['fetch', ...args]); throw new Error('Внешняя сеть запрещена в тесте.'); },
    XMLHttpRequest: class { constructor() { networkAttempts.push(['xhr']); } },
    WebSocket: class { constructor() { networkAttempts.push(['websocket']); } }
  });
  return elements;
}

function cardTitle(card) {
  return card.children[0].children[1].children[0].textContent;
}

test('полный сценарий MVP сохраняется между открытиями страницы и не вызывает сеть', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  const networkAttempts = [];
  const consoleErrors = [];
  let page = createPage(storage, networkAttempts, consoleErrors);
  const today = toDateKey(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = toDateKey(tomorrowDate);

  assert.equal(page['week-strip'].children.filter(button => button.getAttribute('aria-pressed') === 'true')[0].dataset.date, today);
  page['task-title'].value = 'Прогулка';
  page['task-repeat'].value = 'daily';
  page['task-form'].submit();
  page['task-title'].value = 'Позвонить';
  page['task-repeat'].value = 'once';
  page['task-form'].submit();

  const dailyCard = page['task-list'].children.find(card => cardTitle(card) === 'Прогулка');
  const dailyCheck = dailyCard.children[0].children[0];
  dailyCheck.checked = true;
  page['task-list'].change(dailyCheck);
  assert.equal(createTaskStore(storage).getOccurrences(today).find(item => item.title === 'Прогулка').done, true);

  const onceCard = page['task-list'].children.find(card => cardTitle(card) === 'Позвонить');
  const edit = onceCard.children[1].children.find(button => button.className === 'task-edit-button');
  page['task-list'].click(edit);
  page['edit-date'].value = tomorrow;
  page['edit-form'].submit();

  for (const title of ['Вода', 'Чтение']) {
    page['task-title'].value = title;
    page['task-repeat'].value = 'once';
    page['task-form'].submit();
  }
  const down = page['task-list'].children[0].children[1].children.find(button => button.dataset.orderAction === 'down');
  page['task-list'].click(down);
  assert.deepEqual(page['task-list'].children.map(cardTitle), ['Вода', 'Прогулка', 'Чтение']);
  const preview = page['week-strip'].children.find(button => button.dataset.date === today).children[3];
  assert.deepEqual(preview.children.slice(0, 2).map(item => item.textContent), ['Вода', 'Прогулка']);
  assert.equal(preview.children[2].textContent, 'ещё 1');

  if (!page['week-strip'].children.some(button => button.dataset.date === tomorrow)) page['next-week'].click();
  page['week-strip'].click(page['week-strip'].children.find(button => button.dataset.date === tomorrow));
  assert.equal(page['week-strip'].children.find(button => button.getAttribute('aria-pressed') === 'true').dataset.date, tomorrow);

  page = createPage(storage, networkAttempts, consoleErrors);
  assert.equal(page['week-strip'].children.find(button => button.dataset.date === today).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(page['task-list'].children.map(cardTitle), ['Вода', 'Прогулка', 'Чтение']);
  assert.equal(page['task-list'].children[1].children[0].children[0].checked, true);

  if (!page['week-strip'].children.some(button => button.dataset.date === tomorrow)) page['next-week'].click();
  page['week-strip'].click(page['week-strip'].children.find(button => button.dataset.date === tomorrow));
  const tomorrowCards = page['task-list'].children;
  assert.deepEqual(tomorrowCards.map(cardTitle), ['Прогулка', 'Позвонить']);
  assert.equal(tomorrowCards[0].children[0].children[0].checked, false);

  assert.deepEqual(networkAttempts, []);
  assert.deepEqual(consoleErrors, []);
});

test('проектные файлы не подключают внешние ресурсы и сетевые API', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const css = fs.readFileSync(require.resolve('../style.css'), 'utf8');
  assert.doesNotMatch(`${html}\n${css}\n${scriptSource}`, /https?:\/\//i);
  assert.doesNotMatch(scriptSource, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/);
});

test('основные поля и действия имеют доступные подписи, полоса недели прокручивается отдельно', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const css = fs.readFileSync(require.resolve('../style.css'), 'utf8');
  assert.match(html, /<label for="task-title">/);
  assert.match(html, /id="task-repeat"[^>]*aria-label="Повторение"/);
  assert.match(html, /<label for="edit-title">/);
  assert.match(html, /<label for="edit-date">/);
  assert.match(scriptSource, /aria-label', occurrence\.done \?/);
  assert.match(scriptSource, /aria-label', `Перетащить задачу:/);
  assert.match(scriptSource, /aria-label', `\$\{accessibleName\}:/);
  assert.match(css, /\.week-strip\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
});

