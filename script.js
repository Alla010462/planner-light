(() => {
  const STORAGE_KEY = 'planner-tasks-v1';
  const pad = value => String(value).padStart(2, '0');

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function fromDateKey(key) {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day, 12);
  }

  function isDateKey(key) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    const date = fromDateKey(key);
    return toDateKey(date) === key;
  }

  function startOfWeek(date) {
    const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return monday;
  }

  function moveWeek(date, direction) {
    const moved = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    moved.setDate(moved.getDate() + direction * 7);
    return moved;
  }

  function createTaskStore(storage, storageKey = STORAGE_KEY) {
    let tasks = [];
    let orderByDate = {};
    let nextId = 1;
    try {
      const saved = storage.getItem(storageKey);
      const parsed = saved ? JSON.parse(saved) : [];
      if (Array.isArray(parsed)) {
        tasks = parsed.map(task => ({
          ...task,
          overrides: task.overrides || {},
          skipDates: task.skipDates || [],
          moves: (task.moves || []).map(move => ({ done: false, ...move })),
          doneDates: task.doneDates || {},
          completed: Boolean(task.completed),
          overdueDecision: task.overdueDecision || null
        }));
      }
    } catch { tasks = []; }
    try {
      const savedOrder = storage.getItem(`${storageKey}-orders`);
      const parsedOrder = savedOrder ? JSON.parse(savedOrder) : {};
      if (parsedOrder && typeof parsedOrder === 'object' && !Array.isArray(parsedOrder)) orderByDate = parsedOrder;
    } catch { orderByDate = {}; }

    function save(next) {
      storage.setItem(storageKey, JSON.stringify(next));
      tasks = next;
    }

    function scheduledOn(task, date) {
      if (date < task.startDate || task.skipDates.includes(date)) return false;
      if (task.repeat === 'once') return date === task.startDate;
      if (task.repeat === 'daily') return true;
      return task.weekdays.includes(fromDateKey(date).getDay() || 7);
    }

    function occurrenceId(task, date, movedFrom = null) {
      if (movedFrom) return `${task.id}@move:${movedFrom}`;
      return task.repeat === 'once' ? task.id : `${task.id}@${date}`;
    }

    function getOccurrences(date) {
      if (!isDateKey(date)) throw new TypeError('Укажите корректную дату.');
      const occurrences = [];
      for (const task of tasks) {
        if (scheduledOn(task, date)) {
          occurrences.push({
            taskId: task.id,
            date,
            title: task.overrides[date]?.title || task.title,
            repeat: task.repeat,
            movedFrom: null,
            occurrenceId: occurrenceId(task, date),
            done: task.repeat === 'once' ? task.completed : Boolean(task.doneDates[date])
          });
        }
        for (const move of task.moves) {
          if (move.to === date) {
            occurrences.push({
              taskId: task.id,
              date,
              title: move.title,
              repeat: task.repeat,
              movedFrom: move.from,
              occurrenceId: occurrenceId(task, date, move.from),
              done: Boolean(move.done)
            });
          }
        }
      }
      const order = orderByDate[date] || [];
      const positions = new Map(order.map((id, index) => [id, index]));
      return occurrences.sort((left, right) => (positions.get(left.occurrenceId) ?? Number.MAX_SAFE_INTEGER) - (positions.get(right.occurrenceId) ?? Number.MAX_SAFE_INTEGER));
    }

    function reorderOccurrences(date, occurrenceIds) {
      if (!isDateKey(date) || !Array.isArray(occurrenceIds)) throw new TypeError('Не удалось изменить порядок задач.');
      const currentIds = getOccurrences(date).map(item => item.occurrenceId);
      if (occurrenceIds.length !== currentIds.length || new Set(occurrenceIds).size !== currentIds.length || currentIds.some(id => !occurrenceIds.includes(id))) {
        throw new TypeError('Список задач изменился. Обновите порядок и попробуйте снова.');
      }
      const next = { ...orderByDate, [date]: [...occurrenceIds] };
      storage.setItem(`${storageKey}-orders`, JSON.stringify(next));
      orderByDate = next;
    }

    function getDayPreview(date) {
      const occurrences = getOccurrences(date);
      return {
        tasks: occurrences.slice(0, 2),
        remaining: Math.max(0, occurrences.length - 2)
      };
    }

    function addTask({ title, repeat = 'once', weekdays = [], date }) {
      const cleanTitle = String(title ?? '').trim();
      if (!cleanTitle) throw new TypeError('Введите название задачи.');
      if (!isDateKey(date)) throw new TypeError('Укажите корректную дату.');
      if (!['once', 'daily', 'weekly'].includes(repeat)) throw new TypeError('Выберите способ повторения.');
      const cleanWeekdays = [...new Set(weekdays.map(Number))].filter(day => Number.isInteger(day) && day >= 1 && day <= 7).sort();
      if (repeat === 'weekly' && cleanWeekdays.length === 0) throw new TypeError('Выберите хотя бы один день недели.');

      const task = {
        id: `task-${Date.now()}-${nextId++}`,
        title: cleanTitle,
        repeat,
        startDate: date,
        weekdays: repeat === 'weekly' ? cleanWeekdays : [],
        overrides: {},
        skipDates: [],
        moves: [],
        doneDates: {},
        completed: false,
        overdueDecision: null
      };
      save([...tasks, task]);
      return task.id;
    }

    function updateOccurrence({ taskId, date, title, targetDate = date, movedFrom = null }) {
      const cleanTitle = String(title ?? '').trim();
      if (!cleanTitle) throw new TypeError('Введите название задачи.');
      if (!isDateKey(date) || !isDateKey(targetDate)) throw new TypeError('Укажите корректную дату.');
      const next = JSON.parse(JSON.stringify(tasks));
      const task = next.find(item => item.id === taskId);
      if (!task) throw new TypeError('Задача больше не найдена.');

      if (task.repeat === 'once') {
        if (task.startDate !== date) throw new TypeError('Задача не относится к выбранному дню.');
        task.title = cleanTitle;
        task.startDate = targetDate;
      } else if (movedFrom) {
        const move = task.moves.find(item => item.from === movedFrom && item.to === date);
        if (!move) throw new TypeError('Экземпляр задачи больше не найден.');
        move.title = cleanTitle;
        move.to = targetDate;
      } else {
        if (!scheduledOn(task, date)) throw new TypeError('Задача не относится к выбранному дню.');
        if (targetDate === date) {
          task.overrides[date] = { title: cleanTitle };
        } else {
          task.skipDates.push(date);
          task.moves.push({ from: date, to: targetDate, title: cleanTitle });
        }
      }
      save(next);
    }

    function setOccurrenceDone({ taskId, date, done, movedFrom = null }) {
      if (!isDateKey(date) || typeof done !== 'boolean') throw new TypeError('Не удалось изменить состояние задачи.');
      const next = JSON.parse(JSON.stringify(tasks));
      const task = next.find(item => item.id === taskId);
      if (!task) throw new TypeError('Задача больше не найдена.');
      if (task.repeat === 'once') {
        if (task.startDate !== date) throw new TypeError('Задача не относится к выбранному дню.');
        task.completed = done;
      } else if (movedFrom) {
        const move = task.moves.find(item => item.from === movedFrom && item.to === date);
        if (!move) throw new TypeError('Экземпляр задачи больше не найден.');
        move.done = done;
      } else {
        if (!scheduledOn(task, date)) throw new TypeError('Задача не относится к выбранному дню.');
        task.doneDates[date] = done;
      }
      save(next);
    }

    function getOverdueTasks(today) {
      if (!isDateKey(today)) throw new TypeError('Укажите корректную дату.');
      return tasks
        .filter(task => task.repeat === 'once' && task.startDate < today && !task.completed && !task.overdueDecision)
        .map(task => ({ taskId: task.id, title: task.title, date: task.startDate }));
    }

    function resolveOverdue({ taskId, today, action }) {
      if (!isDateKey(today) || !['move', 'leave'].includes(action)) throw new TypeError('Выберите действие для просроченной задачи.');
      const next = JSON.parse(JSON.stringify(tasks));
      const task = next.find(item => item.id === taskId);
      if (!task || task.repeat !== 'once' || task.startDate >= today || task.completed || task.overdueDecision) {
        throw new TypeError('Эта просроченная задача уже обработана.');
      }
      task.overdueDecision = action === 'move' ? 'moved' : 'left';
      if (action === 'move') task.startDate = today;
      save(next);
    }

    return {
      addTask,
      updateOccurrence,
      setOccurrenceDone,
      getOccurrences,
      reorderOccurrences,
      getDayPreview,
      getOrder: date => [...(orderByDate[date] || [])],
      getOverdueTasks,
      resolveOverdue,
      getTasks: () => JSON.parse(JSON.stringify(tasks))
    };
  }

  const calendar = { toDateKey, fromDateKey, startOfWeek, moveWeek };
  const api = { ...calendar, createTaskStore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  const weekdays = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  const weekdayLong = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
  const monthLong = new Intl.DateTimeFormat('ru-RU', { month: 'long' });
  const monthShort = new Intl.DateTimeFormat('ru-RU', { month: 'short' });
  const state = { today: new Date(), selected: new Date() };
  state.today.setHours(12, 0, 0, 0);
  state.selected = new Date(state.today);

  let storage;
  try { storage = window.localStorage; }
  catch { storage = { getItem: () => null, setItem: () => { throw new Error('Локальное сохранение недоступно в браузере.'); } }; }
  const tasks = createTaskStore(storage);
  const elements = {
    todayLabel: document.getElementById('today-label'),
    weekLabel: document.getElementById('week-label'),
    strip: document.getElementById('week-strip'),
    selectedDate: document.getElementById('selected-date'),
    todayButton: document.getElementById('today-button'),
    previous: document.getElementById('previous-week'),
    next: document.getElementById('next-week'),
    add: document.getElementById('add-task'),
    empty: document.getElementById('empty-state'),
    list: document.getElementById('task-list'),
    overduePanel: document.getElementById('overdue-panel'),
    overdueList: document.getElementById('overdue-list'),
    taskForm: document.getElementById('task-form'),
    title: document.getElementById('task-title'),
    repeat: document.getElementById('task-repeat'),
    weekdays: document.getElementById('weekday-options'),
    status: document.getElementById('form-status'),
    dialog: document.getElementById('edit-dialog'),
    editForm: document.getElementById('edit-form'),
    editTitle: document.getElementById('edit-title'),
    editDate: document.getElementById('edit-date'),
    editTaskId: document.getElementById('edit-task-id'),
    editSourceDate: document.getElementById('edit-source-date'),
    editMovedFrom: document.getElementById('edit-moved-from'),
    editStatus: document.getElementById('edit-status'),
    cancelEdit: document.getElementById('cancel-edit')
  };

  function formatSelected(date) {
    const weekday = weekdayLong[(date.getDay() + 6) % 7];
    return `${weekday}, ${date.getDate()} ${monthLong.format(date)}`;
  }

  function formatWeek(start, end) {
    const firstMonth = monthShort.format(start).replace('.', '');
    const lastMonth = monthShort.format(end).replace('.', '');
    if (start.getFullYear() !== end.getFullYear()) {
      return `${start.getDate()} ${firstMonth} ${start.getFullYear()} — ${end.getDate()} ${lastMonth} ${end.getFullYear()}`;
    }
    if (start.getMonth() !== end.getMonth()) return `${start.getDate()} ${firstMonth} — ${end.getDate()} ${lastMonth}`;
    return `${start.getDate()} — ${end.getDate()} ${lastMonth}`;
  }

  function repeatLabel(repeat) {
    if (repeat === 'daily') return 'Каждый день';
    if (repeat === 'weekly') return 'По выбранным дням';
    return 'Один раз';
  }

  function renderTasks() {
    const date = toDateKey(state.selected);
    const occurrences = tasks.getOccurrences(date);
    elements.empty.hidden = occurrences.length > 0;
    elements.list.replaceChildren();
    for (const [index, occurrence] of occurrences.entries()) {
      const card = document.createElement('article');
      card.className = `task-card${occurrence.done ? ' is-completed' : ''}`;
      card.dataset.occurrenceId = occurrence.occurrenceId;
      const checkLabel = document.createElement('label');
      checkLabel.className = 'task-check';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = occurrence.done;
      checkbox.dataset.taskId = occurrence.taskId;
      checkbox.dataset.date = occurrence.date;
      checkbox.dataset.movedFrom = occurrence.movedFrom || '';
      checkbox.setAttribute('aria-label', occurrence.done ? `Снять отметку: ${occurrence.title}` : `Отметить выполненной: ${occurrence.title}`);
      const text = document.createElement('div');
      text.className = 'task-card-title';
      const title = document.createElement('span');
      title.textContent = occurrence.title;
      const meta = document.createElement('span');
      meta.className = 'task-card-meta';
      meta.textContent = occurrence.movedFrom ? 'Перенесённый экземпляр' : repeatLabel(occurrence.repeat);
      text.append(title, meta);
      checkLabel.append(checkbox, text);
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'task-edit-button';
      edit.dataset.taskId = occurrence.taskId;
      edit.dataset.date = occurrence.date;
      edit.dataset.movedFrom = occurrence.movedFrom || '';
      edit.setAttribute('aria-label', `Изменить задачу: ${occurrence.title}`);
      edit.textContent = 'Изменить';
      const orderControls = document.createElement('div');
      orderControls.className = 'task-order-controls';
      const dragHandle = document.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = 'drag-handle';
      dragHandle.draggable = true;
      dragHandle.dataset.dragHandle = 'true';
      dragHandle.dataset.occurrenceId = occurrence.occurrenceId;
      dragHandle.setAttribute('aria-label', `Перетащить задачу: ${occurrence.title}`);
      dragHandle.textContent = '⠿';
      const controls = [
        ['up', '↑', 'Переместить выше'],
        ['down', '↓', 'Переместить ниже']
      ];
      orderControls.append(dragHandle);
      for (const [action, label, accessibleName] of controls) {
        const orderButton = document.createElement('button');
        orderButton.type = 'button';
        orderButton.className = 'task-order-button';
        orderButton.dataset.orderAction = action;
        orderButton.dataset.occurrenceId = occurrence.occurrenceId;
        orderButton.disabled = action === 'up' ? index === 0 : index === occurrences.length - 1;
        orderButton.setAttribute('aria-label', `${accessibleName}: ${occurrence.title}`);
        orderButton.textContent = label;
        orderControls.append(orderButton);
      }
      orderControls.append(edit);
      card.append(checkLabel, orderControls);
      elements.list.append(card);
    }
  }

  function renderOverdue() {
    const todayKey = toDateKey(state.today);
    const overdue = toDateKey(state.selected) === todayKey ? tasks.getOverdueTasks(todayKey) : [];
    elements.overduePanel.hidden = overdue.length === 0;
    elements.overdueList.replaceChildren();
    for (const task of overdue) {
      const card = document.createElement('article');
      card.className = 'overdue-card';
      const title = document.createElement('span');
      title.className = 'overdue-title';
      title.textContent = task.title;
      const actions = document.createElement('div');
      actions.className = 'overdue-actions';
      for (const [action, label] of [['move', 'Перенести на сегодня'], ['leave', 'Оставить в прежнем дне']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.taskId = task.taskId;
        button.dataset.overdueAction = action;
        button.textContent = label;
        actions.append(button);
      }
      card.append(title, actions);
      elements.overdueList.append(card);
    }
  }

  function render() {
    const todayKey = toDateKey(state.today);
    const selectedKey = toDateKey(state.selected);
    const start = startOfWeek(state.selected);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    elements.todayLabel.textContent = `СЕГОДНЯ · ${formatSelected(state.today)}`;
    elements.weekLabel.textContent = formatWeek(start, end);
    elements.selectedDate.textContent = formatSelected(state.selected);
    elements.strip.replaceChildren();

    for (let index = 0; index < 7; index += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      const key = toDateKey(date);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `date-button${key === todayKey ? ' is-today' : ''}`;
      button.setAttribute('aria-pressed', String(key === selectedKey));
      button.setAttribute('aria-label', `${weekdayLong[index]}, ${date.getDate()} ${monthLong.format(date)}${key === todayKey ? ', сегодня' : ''}`);
      button.dataset.date = key;
      const weekday = document.createElement('span');
      weekday.className = 'weekday';
      weekday.textContent = weekdays[index];
      const number = document.createElement('span');
      number.className = 'day-number';
      number.textContent = String(date.getDate());
      const todayDot = document.createElement('span');
      todayDot.className = 'today-dot';
      todayDot.setAttribute('aria-hidden', 'true');
      if (key !== todayKey) todayDot.style.visibility = 'hidden';
      const preview = document.createElement('span');
      preview.className = 'week-day-preview';
      const dayPreview = tasks.getDayPreview(key);
      for (const occurrence of dayPreview.tasks) {
        const miniTask = document.createElement('span');
        miniTask.className = `mini-task${occurrence.done ? ' is-completed' : ''}`;
        miniTask.textContent = occurrence.title;
        preview.append(miniTask);
      }
      if (dayPreview.remaining > 0) {
        const more = document.createElement('span');
        more.className = 'mini-more';
        more.textContent = `ещё ${dayPreview.remaining}`;
        preview.append(more);
      }
      button.append(weekday, number, todayDot, preview);
      elements.strip.append(button);
    }
    renderTasks();
    renderOverdue();
  }

  function moveOccurrence(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    try {
      const date = toDateKey(state.selected);
      const ids = tasks.getOccurrences(date).map(item => item.occurrenceId);
      const sourceIndex = ids.indexOf(sourceId);
      const targetIndex = ids.indexOf(targetId);
      if (sourceIndex < 0 || targetIndex < 0) return;
      ids.splice(targetIndex, 0, ids.splice(sourceIndex, 1)[0]);
      tasks.reorderOccurrences(date, ids);
      elements.status.textContent = '';
      render();
    } catch (error) {
      elements.status.textContent = error.message || 'Не удалось изменить порядок задач.';
    }
  }

  function shiftOccurrence(occurrenceId, direction) {
    const ids = tasks.getOccurrences(toDateKey(state.selected)).map(item => item.occurrenceId);
    const currentIndex = ids.indexOf(occurrenceId);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= ids.length) return;
    [ids[currentIndex], ids[nextIndex]] = [ids[nextIndex], ids[currentIndex]];
    try {
      tasks.reorderOccurrences(toDateKey(state.selected), ids);
      elements.status.textContent = '';
      render();
    } catch (error) {
      elements.status.textContent = error.message || 'Не удалось изменить порядок задач.';
    }
  }

  elements.strip.addEventListener('click', event => {
    const button = event.target.closest('button[data-date]');
    if (!button) return;
    state.selected = fromDateKey(button.dataset.date);
    elements.status.textContent = '';
    render();
  });
  elements.previous.addEventListener('click', () => { state.selected = moveWeek(state.selected, -1); render(); });
  elements.next.addEventListener('click', () => { state.selected = moveWeek(state.selected, 1); render(); });
  elements.todayButton.addEventListener('click', () => { state.selected = new Date(state.today); render(); });
  elements.add.addEventListener('click', () => elements.title.focus());
  elements.repeat.addEventListener('change', () => { elements.weekdays.hidden = elements.repeat.value !== 'weekly'; });

  elements.taskForm.addEventListener('submit', event => {
    event.preventDefault();
    const selectedWeekdays = [...elements.taskForm.querySelectorAll('input[name="weekdays"]:checked')].map(input => Number(input.value));
    try {
      tasks.addTask({
        title: elements.title.value,
        repeat: elements.repeat.value,
        weekdays: selectedWeekdays,
        date: toDateKey(state.selected)
      });
      elements.taskForm.reset();
      elements.weekdays.hidden = true;
      elements.status.textContent = '';
      render();
      elements.title.focus();
    } catch (error) {
      elements.status.textContent = error.message || 'Не удалось сохранить задачу.';
    }
  });

  elements.list.addEventListener('click', event => {
    const orderButton = event.target.closest('button[data-order-action]');
    if (orderButton) {
      shiftOccurrence(orderButton.dataset.occurrenceId, orderButton.dataset.orderAction === 'up' ? -1 : 1);
      return;
    }
    const button = event.target.closest('button[data-task-id]');
    if (!button || button.className !== 'task-edit-button') return;
    const occurrence = tasks.getOccurrences(button.dataset.date).find(item =>
      item.taskId === button.dataset.taskId && (item.movedFrom || '') === button.dataset.movedFrom
    );
    if (!occurrence) return;
    elements.editTitle.value = occurrence.title;
    elements.editDate.value = occurrence.date;
    elements.editTaskId.value = occurrence.taskId;
    elements.editSourceDate.value = occurrence.date;
    elements.editMovedFrom.value = occurrence.movedFrom || '';
    elements.editStatus.textContent = '';
    elements.dialog.showModal();
  });

  elements.list.addEventListener('change', event => {
    const checkbox = event.target.closest('input[data-task-id]');
    if (!checkbox) return;
    try {
      tasks.setOccurrenceDone({
        taskId: checkbox.dataset.taskId,
        date: checkbox.dataset.date,
        done: checkbox.checked,
        movedFrom: checkbox.dataset.movedFrom || null
      });
      elements.status.textContent = '';
      render();
    } catch (error) {
      elements.status.textContent = error.message || 'Не удалось сохранить состояние задачи.';
      renderTasks();
    }
  });

  elements.overdueList.addEventListener('click', event => {
    const button = event.target.closest('button[data-overdue-action]');
    if (!button) return;
    try {
      tasks.resolveOverdue({ taskId: button.dataset.taskId, today: toDateKey(state.today), action: button.dataset.overdueAction });
      elements.status.textContent = '';
      render();
    } catch (error) {
      elements.status.textContent = error.message || 'Не удалось обработать задачу.';
    }
  });

  let draggedOccurrenceId = null;
  elements.list.addEventListener('dragstart', event => {
    const handle = event.target.closest('button[data-drag-handle]');
    if (!handle) return;
    draggedOccurrenceId = handle.dataset.occurrenceId;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', draggedOccurrenceId);
    }
  });
  elements.list.addEventListener('dragover', event => {
    if (!draggedOccurrenceId) return;
    const card = event.target.closest('article[data-occurrence-id]');
    if (!card) return;
    event.preventDefault();
    card.classList.add('is-drop-target');
  });
  elements.list.addEventListener('dragleave', event => {
    const card = event.target.closest('article[data-occurrence-id]');
    if (card) card.classList.remove('is-drop-target');
  });
  elements.list.addEventListener('drop', event => {
    const card = event.target.closest('article[data-occurrence-id]');
    if (!card) return;
    event.preventDefault();
    card.classList.remove('is-drop-target');
    const sourceId = draggedOccurrenceId || event.dataTransfer?.getData('text/plain');
    draggedOccurrenceId = null;
    moveOccurrence(sourceId, card.dataset.occurrenceId);
  });
  elements.list.addEventListener('dragend', () => { draggedOccurrenceId = null; });

  let pointerDrag = null;
  elements.list.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse') return;
    const handle = event.target.closest('button[data-drag-handle]');
    if (!handle) return;
    pointerDrag = { pointerId: event.pointerId, sourceId: handle.dataset.occurrenceId };
    handle.setPointerCapture?.(event.pointerId);
  });
  elements.list.addEventListener('pointerup', event => {
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
    const target = document.elementFromPoint?.(event.clientX, event.clientY)?.closest('article[data-occurrence-id]');
    const sourceId = pointerDrag.sourceId;
    pointerDrag = null;
    if (target) moveOccurrence(sourceId, target.dataset.occurrenceId);
  });
  elements.list.addEventListener('pointercancel', () => { pointerDrag = null; });

  elements.cancelEdit.addEventListener('click', () => elements.dialog.close());
  elements.editForm.addEventListener('submit', event => {
    event.preventDefault();
    try {
      tasks.updateOccurrence({
        taskId: elements.editTaskId.value,
        date: elements.editSourceDate.value,
        title: elements.editTitle.value,
        targetDate: elements.editDate.value,
        movedFrom: elements.editMovedFrom.value || null
      });
      elements.dialog.close();
      elements.status.textContent = '';
      render();
    } catch (error) {
      elements.editStatus.textContent = error.message || 'Не удалось изменить задачу.';
    }
  });
  render();
})();

