const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { startOfWeek, moveWeek, toDateKey, fromDateKey, createTaskStore } = require('../script.js');

test('неделя начинается в понедельник для каждого дня недели', () => {
  for (let day = 1; day <= 7; day += 1) {
    const date = new Date(2026, 5, day, 12);
    assert.equal(startOfWeek(date).getDay(), 1);
    assert.equal(toDateKey(startOfWeek(date)), '2026-06-01');
  }
});

test('переключение недели сохраняет день недели и сдвигает дату на семь дней', () => {
  const selected = new Date(2026, 0, 7, 12);
  assert.equal(toDateKey(moveWeek(selected, 1)), '2026-01-14');
  assert.equal(toDateKey(moveWeek(selected, -1)), '2025-12-31');
  assert.equal(moveWeek(selected, 1).getDay(), selected.getDay());
});

test('календарные переходы корректны на границе месяца и года', () => {
  assert.equal(toDateKey(moveWeek(new Date(2026, 0, 1, 12), -1)), '2025-12-25');
  assert.equal(toDateKey(moveWeek(new Date(2026, 11, 29, 12), 1)), '2027-01-05');
  assert.equal(toDateKey(startOfWeek(new Date(2027, 0, 1, 12))), '2026-12-28');
});

test('дата остаётся той же при преобразовании в ключ и обратно', () => {
  for (const key of ['2025-12-31', '2026-01-01', '2026-03-29', '2026-10-25']) {
    assert.equal(toDateKey(fromDateKey(key)), key);
  }
});

test('выбор дня, переключение недели и возврат на сегодня обновляют экран', () => {
  class Element {
    constructor(id = '') { this.id = id; this.handlers = {}; this.children = []; this.attributes = {}; this.dataset = {}; this.textContent = ''; this.value = ''; this.hidden = false; this.style = {}; this.classList = { add() {}, remove() {} }; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name]; }
    replaceChildren() { this.children = []; }
    append(...children) { this.children.push(...children); }
    click(target = this) { this.handlers.click?.({ target }); }
    change(target = this) { this.handlers.change?.({ target }); }
    querySelectorAll() { return []; }
    focus() { this.focused = true; }
    reset() {}
    submit() { this.handlers.submit?.({ preventDefault() {} }); }
    showModal() { this.open = true; }
    close() { this.open = false; }
    closest(selector) {
      if (selector === 'button[data-date]' && this.dataset.date) return this;
      if (selector === 'button[data-task-id]' && this.dataset.taskId) return this;
      if (selector === 'button[data-order-action]' && this.dataset.orderAction) return this;
      if (selector === 'button[data-drag-handle]' && this.dataset.dragHandle) return this;
      if (selector === 'article[data-occurrence-id]' && this.dataset.occurrenceId) return this;
      if (selector === 'input[data-task-id]' && this.type === 'checkbox' && this.dataset.taskId) return this;
      return null;
    }
  }
  const ids = ['today-label', 'week-label', 'week-strip', 'selected-date', 'today-button', 'previous-week', 'next-week', 'add-task', 'empty-state', 'task-list', 'overdue-panel', 'overdue-list', 'task-form', 'task-title', 'task-repeat', 'weekday-options', 'form-status', 'edit-dialog', 'edit-form', 'edit-title', 'edit-date', 'edit-task-id', 'edit-source-date', 'edit-moved-from', 'edit-status', 'cancel-edit'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element(id)]));
  const memory = new Map();
  const document = {
    getElementById: id => elements[id],
    createElement: () => new Element(),
    addEventListener() {},
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../script.js'), 'utf8'), { document, window: { localStorage: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) } }, Intl, Date, module: undefined });

  const strip = elements['week-strip'];
  const selectedDate = elements['selected-date'];
  const originalToday = selectedDate.textContent;
  const differentDay = strip.children.find(day => day.dataset.date !== toDateKey(new Date()));
  strip.click(differentDay);
  assert.notEqual(selectedDate.textContent, originalToday);
  assert.equal(strip.children.find(day => day.dataset.date === differentDay.dataset.date).getAttribute('aria-pressed'), 'true');

  const selectedAfterNext = fromDateKey(differentDay.dataset.date);
  elements['next-week'].click();
  assert.equal(strip.children.find(day => day.getAttribute('aria-pressed') === 'true').dataset.date, toDateKey(moveWeek(selectedAfterNext, 1)));
  elements['previous-week'].click();
  assert.equal(strip.children.find(day => day.getAttribute('aria-pressed') === 'true').dataset.date, differentDay.dataset.date);

  elements['today-button'].click();
  const todayKey = toDateKey(new Date());
  assert.equal(strip.children.find(day => day.dataset.date === todayKey).getAttribute('aria-pressed'), 'true');
});

test('форма добавляет задачу в выбранный день и редактор сохраняет новое название', () => {
  class Element {
    constructor(id = '') { this.id = id; this.handlers = {}; this.children = []; this.attributes = {}; this.dataset = {}; this.value = ''; this.textContent = ''; this.hidden = false; this.style = {}; this.classList = { add() {}, remove() {} }; }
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
    reset() {}
    submit() { this.handlers.submit?.({ preventDefault() {} }); }
    showModal() { this.open = true; }
    close() { this.open = false; }
    click(target = this) { this.handlers.click?.({ target }); }
    change(target = this) { this.handlers.change?.({ target }); }
  }
  const ids = ['today-label', 'week-label', 'week-strip', 'selected-date', 'today-button', 'previous-week', 'next-week', 'add-task', 'empty-state', 'task-list', 'overdue-panel', 'overdue-list', 'task-form', 'task-title', 'task-repeat', 'weekday-options', 'form-status', 'edit-dialog', 'edit-form', 'edit-title', 'edit-date', 'edit-task-id', 'edit-source-date', 'edit-moved-from', 'edit-status', 'cancel-edit'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element(id)]));
  const memory = new Map();
  let pointerTarget = null;
  const document = { getElementById: id => elements[id], createElement: () => new Element(), elementFromPoint: () => pointerTarget, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../script.js'), 'utf8'), { document, window: { localStorage: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) } }, Intl, Date, module: undefined });

  elements['task-title'].value = '  Позвонить маме  ';
  elements['task-repeat'].value = 'once';
  elements['task-form'].submit();
  assert.equal(JSON.parse(memory.get('planner-tasks-v1'))[0].title, 'Позвонить маме');
  assert.equal(elements['task-list'].children.length, 1);
  assert.equal(elements['empty-state'].hidden, true);

  const editButton = elements['task-list'].children[0].children[1].children[3];
  elements['task-list'].click(editButton);
  assert.equal(elements['edit-dialog'].open, true);
  elements['edit-title'].value = 'Купить продукты';
  elements['edit-form'].submit();
  assert.equal(JSON.parse(memory.get('planner-tasks-v1'))[0].title, 'Купить продукты');
  assert.equal(elements['task-list'].children[0].children[0].children[1].children[0].textContent, 'Купить продукты');
  const checkbox = elements['task-list'].children[0].children[0].children[0];
  checkbox.checked = true;
  elements['task-list'].change(checkbox);
  assert.equal(JSON.parse(memory.get('planner-tasks-v1'))[0].completed, true);
  assert.equal(elements['task-list'].children[0].children[0].children[0].checked, true);

  for (const title of ['Второе дело', 'Третье дело', 'Четвёртое дело']) {
    elements['task-title'].value = title;
    elements['task-repeat'].value = 'once';
    elements['task-form'].submit();
  }
  const todayKey = toDateKey(new Date());
  const todayButton = elements['week-strip'].children.find(button => button.dataset.date === todayKey);
  let preview = todayButton.children[3];
  assert.deepEqual(preview.children.slice(0, 2).map(item => item.textContent), ['Купить продукты', 'Второе дело']);
  assert.equal(preview.children[2].textContent, 'ещё 2');

  const moveDown = elements['task-list'].children[0].children[1].children[2];
  elements['task-list'].click(moveDown);
  const orderedTitles = elements['task-list'].children.map(card => card.children[0].children[1].children[0].textContent);
  assert.deepEqual(orderedTitles, ['Второе дело', 'Купить продукты', 'Третье дело', 'Четвёртое дело']);
  preview = elements['week-strip'].children.find(button => button.dataset.date === todayKey).children[3];
  assert.deepEqual(preview.children.slice(0, 2).map(item => item.textContent), ['Второе дело', 'Купить продукты']);
  assert.equal(preview.children[2].textContent, 'ещё 2');

  const sourceCard = elements['task-list'].children[3];
  const targetCard = elements['task-list'].children[0];
  const dragHandle = sourceCard.children[1].children[0];
  const transfer = { value: '', setData(_type, value) { this.value = value; }, getData() { return this.value; } };
  elements['task-list'].handlers.dragstart({ target: dragHandle, dataTransfer: transfer });
  elements['task-list'].handlers.drop({ target: targetCard, dataTransfer: transfer, preventDefault() {} });
  const draggedTitles = elements['task-list'].children.map(card => card.children[0].children[1].children[0].textContent);
  assert.deepEqual(draggedTitles, ['Четвёртое дело', 'Второе дело', 'Купить продукты', 'Третье дело']);
  preview = elements['week-strip'].children.find(button => button.dataset.date === todayKey).children[3];
  assert.deepEqual(preview.children.slice(0, 2).map(item => item.textContent), ['Четвёртое дело', 'Второе дело']);

  const touchSource = elements['task-list'].children[0].children[1].children[0];
  pointerTarget = elements['task-list'].children[3];
  elements['task-list'].handlers.pointerdown({ target: touchSource, pointerId: 7 });
  elements['task-list'].handlers.pointerup({ pointerId: 7, clientX: 0, clientY: 0 });
  const touchTitles = elements['task-list'].children.map(card => card.children[0].children[1].children[0].textContent);
  assert.deepEqual(touchTitles, ['Второе дело', 'Купить продукты', 'Третье дело', 'Четвёртое дело']);
});

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value)
  };
}

test('разовая задача сохраняет обрезанное название, редактируется и переносится', () => {
  const storage = createMemoryStorage();
  const store = createTaskStore(storage);
  const id = store.addTask({ title: '  Позвонить  ', date: '2026-06-08' });
  assert.equal(store.getOccurrences('2026-06-08')[0].title, 'Позвонить');
  assert.deepEqual(store.getOccurrences('2026-06-09'), []);
  store.updateOccurrence({ taskId: id, date: '2026-06-08', title: 'Записаться к врачу', targetDate: '2026-06-10' });
  assert.deepEqual(store.getOccurrences('2026-06-08'), []);
  assert.equal(store.getOccurrences('2026-06-10')[0].title, 'Записаться к врачу');
});

test('пустое название и недельный повтор без дней не сохраняются', () => {
  const storage = createMemoryStorage();
  const store = createTaskStore(storage);
  assert.throws(() => store.addTask({ title: '   ', date: '2026-06-08' }), /название/);
  assert.throws(() => store.addTask({ title: 'Встреча', repeat: 'weekly', date: '2026-06-08' }), /день недели/);
  assert.equal(storage.getItem('planner-tasks-v1'), null);
  assert.deepEqual(store.getTasks(), []);
});

test('ежедневный и недельный повторы появляются с даты начала по расписанию', () => {
  const store = createTaskStore(createMemoryStorage());
  store.addTask({ title: 'Вода', repeat: 'daily', date: '2026-06-09' });
  store.addTask({ title: 'Йога', repeat: 'weekly', weekdays: [1, 3], date: '2026-06-09' });
  assert.deepEqual(store.getOccurrences('2026-06-08'), []);
  assert.deepEqual(store.getOccurrences('2026-06-09').map(item => item.title), ['Вода']);
  assert.deepEqual(store.getOccurrences('2026-06-10').map(item => item.title), ['Вода', 'Йога']);
  assert.deepEqual(store.getOccurrences('2026-06-15').map(item => item.title), ['Вода', 'Йога']);
  assert.deepEqual(store.getOccurrences('2026-06-16').map(item => item.title), ['Вода']);
});

test('изменение и перенос повтора затрагивают только выбранный экземпляр', () => {
  const store = createTaskStore(createMemoryStorage());
  const id = store.addTask({ title: 'Прогулка', repeat: 'daily', date: '2026-06-08' });
  store.updateOccurrence({ taskId: id, date: '2026-06-09', title: 'Длинная прогулка' });
  assert.equal(store.getOccurrences('2026-06-09')[0].title, 'Длинная прогулка');
  assert.equal(store.getOccurrences('2026-06-10')[0].title, 'Прогулка');
  store.updateOccurrence({ taskId: id, date: '2026-06-09', title: 'Длинная прогулка', targetDate: '2026-06-12' });
  assert.deepEqual(store.getOccurrences('2026-06-09'), []);
  assert.equal(store.getOccurrences('2026-06-10')[0].title, 'Прогулка');
  const destination = store.getOccurrences('2026-06-12');
  assert.equal(destination.length, 2);
  assert.equal(destination.find(item => item.movedFrom).title, 'Длинная прогулка');
});

test('порядок задач хранится отдельно по датам и сохраняется после перезапуска', () => {
  const storage = createMemoryStorage();
  const first = createTaskStore(storage);
  const a = first.addTask({ title: 'Первое дело', repeat: 'daily', date: '2026-06-08' });
  const b = first.addTask({ title: 'Второе дело', repeat: 'daily', date: '2026-06-08' });
  const c = first.addTask({ title: 'Разовое дело', date: '2026-06-09' });
  const monday = first.getOccurrences('2026-06-08').map(item => item.occurrenceId);
  first.reorderOccurrences('2026-06-08', [monday[1], monday[0]]);
  assert.deepEqual(first.getOccurrences('2026-06-08').map(item => item.taskId), [b, a]);
  assert.deepEqual(first.getOccurrences('2026-06-09').map(item => item.taskId), [a, b, c]);

  const restored = createTaskStore(storage);
  assert.deepEqual(restored.getOccurrences('2026-06-08').map(item => item.taskId), [b, a]);
  assert.deepEqual(restored.getOccurrences('2026-06-09').map(item => item.taskId), [a, b, c]);
  assert.throws(() => restored.reorderOccurrences('2026-06-08', [monday[0], monday[0]]), /Список задач изменился/);
});

test('недельный мини-список совпадает с порядком дня и точно считает остальные задачи', () => {
  const store = createTaskStore(createMemoryStorage());
  const ids = ['Письмо', 'Звонок', 'Прогулка', 'Покупки'].map(title => store.addTask({ title, date: '2026-06-08' }));
  let preview = store.getDayPreview('2026-06-08');
  assert.deepEqual(preview.tasks.map(item => item.title), ['Письмо', 'Звонок']);
  assert.equal(preview.remaining, 2);

  store.setOccurrenceDone({ taskId: ids[1], date: '2026-06-08', done: true });
  preview = store.getDayPreview('2026-06-08');
  assert.equal(preview.tasks[1].done, true);
  store.reorderOccurrences('2026-06-08', [ids[2], ids[0], ids[1], ids[3]]);
  preview = store.getDayPreview('2026-06-08');
  assert.deepEqual(preview.tasks.map(item => item.title), ['Прогулка', 'Письмо']);
  assert.equal(preview.remaining, 2);
  store.addTask({ title: 'Документы', date: '2026-06-08' });
  assert.equal(store.getDayPreview('2026-06-08').remaining, 3);
});

test('задачи и экземпляры повторов восстанавливаются после перезапуска', () => {
  const storage = createMemoryStorage();
  const first = createTaskStore(storage);
  const id = first.addTask({ title: 'Пробежка', repeat: 'weekly', weekdays: [2, 4], date: '2026-06-09' });
  first.updateOccurrence({ taskId: id, date: '2026-06-11', title: 'Лёгкая пробежка' });
  const restored = createTaskStore(storage);
  assert.equal(restored.getOccurrences('2026-06-11')[0].title, 'Лёгкая пробежка');
  assert.equal(restored.getOccurrences('2026-06-16')[0].title, 'Пробежка');
});

test('отметка повтора относится только к одной дате и сохраняется после перезапуска', () => {
  const storage = createMemoryStorage();
  const first = createTaskStore(storage);
  const id = first.addTask({ title: 'Витамины', repeat: 'daily', date: '2026-06-08' });
  first.setOccurrenceDone({ taskId: id, date: '2026-06-09', done: true });
  assert.equal(first.getOccurrences('2026-06-09')[0].done, true);
  assert.equal(first.getOccurrences('2026-06-10')[0].done, false);
  const restored = createTaskStore(storage);
  assert.equal(restored.getOccurrences('2026-06-09')[0].done, true);
  restored.setOccurrenceDone({ taskId: id, date: '2026-06-09', done: false });
  assert.equal(createTaskStore(storage).getOccurrences('2026-06-09')[0].done, false);
});

test('разовая выполненная задача остаётся в списке и её можно снова активировать', () => {
  const store = createTaskStore(createMemoryStorage());
  const id = store.addTask({ title: 'Оплатить счёт', date: '2026-06-10' });
  store.setOccurrenceDone({ taskId: id, date: '2026-06-10', done: true });
  assert.equal(store.getOccurrences('2026-06-10').length, 1);
  assert.equal(store.getOccurrences('2026-06-10')[0].done, true);
  store.setOccurrenceDone({ taskId: id, date: '2026-06-10', done: false });
  assert.equal(store.getOccurrences('2026-06-10')[0].done, false);
});

test('просрочку можно перенести на сегодня или оставить без повторного предложения', () => {
  const storage = createMemoryStorage();
  const store = createTaskStore(storage);
  const movedId = store.addTask({ title: 'Отправить письмо', date: '2026-06-08' });
  const leftId = store.addTask({ title: 'Купить корм', date: '2026-06-09' });
  const doneId = store.addTask({ title: 'Оплатить счёт', date: '2026-06-07' });
  store.setOccurrenceDone({ taskId: doneId, date: '2026-06-07', done: true });
  store.addTask({ title: 'Зарядка', repeat: 'daily', date: '2026-06-01' });
  const today = '2026-06-10';

  assert.deepEqual(store.getOverdueTasks(today).map(item => item.taskId), [movedId, leftId]);
  store.resolveOverdue({ taskId: movedId, today, action: 'move' });
  store.resolveOverdue({ taskId: leftId, today, action: 'leave' });
  assert.deepEqual(store.getOverdueTasks(today), []);
  assert.equal(store.getOccurrences('2026-06-08').some(item => item.taskId === movedId), false);
  const moved = store.getOccurrences(today).find(item => item.taskId === movedId);
  assert.equal(moved.title, 'Отправить письмо');
  assert.equal(moved.done, false);
  assert.equal(store.getOccurrences('2026-06-09').some(item => item.taskId === leftId), true);
  assert.equal(createTaskStore(storage).getOverdueTasks(today).length, 0);
  assert.throws(() => store.resolveOverdue({ taskId: movedId, today, action: 'move' }), /обработана/);
});

test('экран показывает просрочку с двумя действиями и убирает предложение после решения', () => {
  class Element {
    constructor(id = '') { this.id = id; this.handlers = {}; this.children = []; this.attributes = {}; this.dataset = {}; this.value = ''; this.textContent = ''; this.hidden = false; this.style = {}; this.classList = { add() {}, remove() {} }; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    setAttribute(name, value) { this.attributes[name] = value; }
    replaceChildren() { this.children = []; }
    append(...children) { this.children.push(...children); }
    closest(selector) {
      if (selector === 'button[data-date]' && this.dataset.date) return this;
      if (selector === 'button[data-task-id]' && this.dataset.taskId) return this;
      if (selector === 'button[data-overdue-action]' && this.dataset.overdueAction) return this;
      return null;
    }
    querySelectorAll() { return []; }
    focus() {}
    reset() {}
    submit() { this.handlers.submit?.({ preventDefault() {} }); }
    showModal() { this.open = true; }
    close() { this.open = false; }
    click(target = this) { this.handlers.click?.({ target }); }
  }
  const ids = ['today-label', 'week-label', 'week-strip', 'selected-date', 'today-button', 'previous-week', 'next-week', 'add-task', 'empty-state', 'task-list', 'overdue-panel', 'overdue-list', 'task-form', 'task-title', 'task-repeat', 'weekday-options', 'form-status', 'edit-dialog', 'edit-form', 'edit-title', 'edit-date', 'edit-task-id', 'edit-source-date', 'edit-moved-from', 'edit-status', 'cancel-edit'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element(id)]));
  const memory = new Map();
  const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const seed = createTaskStore(storage);
  seed.addTask({ title: 'Перенести дело', date: toDateKey(yesterday) });
  seed.addTask({ title: 'Оставить дело', date: toDateKey(yesterday) });
  seed.addTask({ title: 'Повтор', repeat: 'daily', date: toDateKey(yesterday) });
  const document = { getElementById: id => elements[id], createElement: () => new Element(), addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../script.js'), 'utf8'), { document, window: { localStorage: storage }, Intl, Date, module: undefined });

  assert.equal(elements['overdue-panel'].hidden, false);
  assert.equal(elements['overdue-list'].children.length, 2);
  const firstActions = elements['overdue-list'].children[0].children[1].children;
  assert.equal(firstActions[0].textContent, 'Перенести на сегодня');
  assert.equal(firstActions[1].textContent, 'Оставить в прежнем дне');
  elements['overdue-list'].click(firstActions[0]);
  assert.equal(elements['task-list'].children.length, 2);
  const taskTitles = elements['task-list'].children.map(card => card.children[0].children[1].children[0].textContent);
  assert.deepEqual(taskTitles, ['Перенести дело', 'Повтор']);
  assert.equal(elements['overdue-list'].children.length, 1);
  const leaveAction = elements['overdue-list'].children[0].children[1].children[1];
  elements['overdue-list'].click(leaveAction);
  assert.equal(elements['overdue-panel'].hidden, true);
  assert.equal(createTaskStore(storage).getOverdueTasks(toDateKey(new Date())).length, 0);
});

test('страница загружает только локальные файлы и содержит узкую раскладку', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const css = fs.readFileSync(require.resolve('../style.css'), 'utf8');
  assert.match(html, /name="viewport"/);
  assert.match(html, /href="style\.css"/);
  assert.match(html, /src="script\.js"/);
  assert.doesNotMatch(`${html}\n${css}`, /https?:\/\//i);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /\.planner-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
  assert.match(css, /\.week-panel\s*\{[^}]*order:\s*0/s);
  assert.match(css, /\.day-panel\s*\{[^}]*order:\s*1/s);
});

test('основные элементы выбора даты имеют доступные названия', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  assert.match(html, /aria-label="Предыдущая неделя"/);
  assert.match(html, /aria-label="Следующая неделя"/);
  assert.match(html, /aria-label="Выбрать день недели"/);
  assert.match(html, /id="today-button"[^>]*>Сегодня/);
});

