/* ============================================================
   تطبيق يوسف — المنطق
   البيانات بتتحفظ في المتصفح (localStorage) على الجهاز نفسه.
   ============================================================ */
'use strict';

var STORE_KEY = 'youssef-app.v1';
var AR = 'ar-EG-u-nu-latn';

var DEFAULT_STATE = {
  tasks: [],
  notes: [],
  drawing: null,
  alarm: { enabled: false, time: '07:00', label: '' },
  calView: 'month'
};

var state = loadState();
var cursor = new Date();          // الشهر/الأسبوع المعروض
var selectedKey = todayKey();     // اليوم المختار في التقويم
var taskFilter = 'all';
var taskPrio = 'normal';
var editingNoteId = null;

/* ---------- تخزين ---------- */

function loadState() {
  var base = JSON.parse(JSON.stringify(DEFAULT_STATE));
  try {
    var raw = localStorage.getItem(STORE_KEY);
    if (!raw) return base;
    var saved = JSON.parse(raw);
    if (Array.isArray(saved.tasks)) base.tasks = saved.tasks.filter(function (t) { return t && t.title; });
    if (Array.isArray(saved.notes)) base.notes = saved.notes.filter(function (n) { return n && (n.title || n.body); });
    if (typeof saved.drawing === 'string' && saved.drawing.indexOf('data:image') === 0) base.drawing = saved.drawing;
    if (saved.alarm && typeof saved.alarm === 'object') {
      base.alarm.enabled = !!saved.alarm.enabled;
      base.alarm.time = /^\d{2}:\d{2}$/.test(saved.alarm.time || '') ? saved.alarm.time : '07:00';
      base.alarm.label = typeof saved.alarm.label === 'string' ? saved.alarm.label.slice(0, 40) : '';
    }
    if (saved.calView === 'month' || saved.calView === 'week' || saved.calView === 'list') base.calView = saved.calView;
  } catch (err) {
    console.warn('مش قادر أقرا البيانات المحفوظة', err);
  }
  return base;
}

function saveState() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.warn('مش قادر أحفظ', err);
    toast('المساحة على الجهاز مليانة، مش قادر أحفظ');
    return false;
  }
}

/* ---------- أدوات ---------- */

function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

function pad(n) { return String(n).padStart(2, '0'); }
function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseKey(k) { var p = k.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
function todayKey() { return keyOf(new Date()); }
function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
function weekStart(d) {
  var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var shift = (x.getDay() + 1) % 7; // الأسبوع يبدأ السبت
  return addDays(x, -shift);
}
function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function endOfMonth(d) { return new Date(d.getFullYear(), d.getMonth() + 1, 0); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

var dfFull = new Intl.DateTimeFormat(AR, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
var dfDayLong = new Intl.DateTimeFormat(AR, { weekday: 'long', day: 'numeric', month: 'long' });
var dfMonth = new Intl.DateTimeFormat(AR, { month: 'long', year: 'numeric' });
var dfMonthShort = new Intl.DateTimeFormat(AR, { month: 'short', day: 'numeric' });
var dfWeekday = new Intl.DateTimeFormat(AR, { weekday: 'long' });
var dfWeekdayShort = new Intl.DateTimeFormat(AR, { weekday: 'short' });

var WEEK_SHORT = ['سبت', 'حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة'];

function timeLabel(hm) {
  if (!hm) return '';
  var p = hm.split(':').map(Number);
  var h = p[0], m = p[1];
  var ampm = h < 12 ? 'ص' : 'م';
  var h12 = h % 12; if (h12 === 0) h12 = 12;
  return h12 + ':' + pad(m) + ' ' + ampm;
}

var toastTimer = null;
function toast(msg) {
  var el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
}

/* ---------- تنقل الأقسام ---------- */

function showView(name) {
  $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === 'view-' + name); });
  $$('.tab').forEach(function (t) { t.classList.toggle('is-on', t.dataset.view === name); });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'draw') { sizeCanvas(); }
  if (name === 'clock') { ensureAudio(); updateAlarmNote(); }
  if (name === 'tasks') { $('#taskDate').value = $('#taskDate').value || todayKey(); }
  try { localStorage.setItem(STORE_KEY + '.lastView', name); } catch (e) {}
}

$$('.tab').forEach(function (t) {
  t.addEventListener('click', function () { showView(t.dataset.view); });
});

/* ---------- التقويم ---------- */

function tasksOnDay(key) {
  return state.tasks.filter(function (t) { return t.date === key; });
}

function buildWeekdays() {
  var wrap = $('#weekdays');
  wrap.innerHTML = WEEK_SHORT.map(function (w, i) {
    return '<span class="' + (i === 0 || i === 6 ? 'weekend' : '') + '">' + w + '</span>';
  }).join('');
}

function renderCalendar() {
  var view = state.calView;
  $$('#calViews button').forEach(function (b) { b.classList.toggle('is-on', b.dataset.calview === view); });

  $('#monthGrid').hidden = view !== 'month';
  $('#weekGrid').hidden = view !== 'week';
  $('#agenda').hidden = view !== 'list';

  if (view === 'month') {
    $('#calTitle').textContent = dfMonth.format(cursor);
    var late = state.tasks.filter(function (t) { return !t.done && t.date && t.date < todayKey(); }).length;
    var monthPrefix = cursor.getFullYear() + '-' + pad(cursor.getMonth() + 1);
    var monthOpen = state.tasks.filter(function (t) {
      return !t.done && t.date && t.date.indexOf(monthPrefix) === 0;
    }).length;
    $('#calSub').textContent = late
      ? late + ' مهمة متأخرة'
      : (monthOpen ? monthOpen + ' مهام الشهر ده' : 'مفيش مهام الشهر ده');
    renderMonthGrid();
  } else if (view === 'week') {
    var ws = weekStart(parseKey(selectedKey));
    var we = addDays(ws, 6);
    $('#calTitle').textContent = 'أسبوع ' + dfMonthShort.format(ws) + ' – ' + dfMonthShort.format(we);
    $('#calSub').textContent = 'اضغط على يوم تشوف مهامه';
    renderWeekGrid(ws);
  } else {
    $('#calTitle').textContent = 'المهام الجاية';
    $('#calSub').textContent = 'مرتبة بالتاريخ';
    renderAgenda();
  }

  renderDayPanel();
}

function renderMonthGrid() {
  var grid = $('#monthGrid');
  var first = startOfMonth(cursor);
  var last = endOfMonth(cursor);
  var start = weekStart(first);
  var todayK = todayKey();
  var cells = [];
  var totalDays = Math.ceil(((last - start) / 86400000 + 1) / 7) * 7;

  for (var i = 0; i < totalDays; i++) {
    var d = addDays(start, i);
    var k = keyOf(d);
    var dayTasks = tasksOnDay(k);
    var open = dayTasks.filter(function (t) { return !t.done; });
    var high = open.some(function (t) { return t.priority === 'high'; });
    var dots = '';
    for (var j = 0; j < Math.min(open.length, 3); j++) {
      dots += '<span class="dot' + (high && j === 0 ? ' high' : '') + '"></span>';
    }
    var cls = ['day-cell'];
    if (d.getMonth() !== cursor.getMonth()) cls.push('out');
    if (k === todayK) cls.push('today');
    if (k === selectedKey) cls.push('selected');
    cells.push(
      '<button type="button" class="' + cls.join(' ') + '" data-key="' + k + '" aria-label="' + esc(dfDayLong.format(d)) + '">' +
        '<span class="num">' + d.getDate() + '</span>' +
        '<span class="dots">' + dots + '</span>' +
      '</button>'
    );
  }
  grid.innerHTML = cells.join('');
}

function renderWeekGrid(ws) {
  var wrap = $('#weekGrid');
  var todayK = todayKey();
  var html = [];
  for (var i = 0; i < 7; i++) {
    var d = addDays(ws, i);
    var k = keyOf(d);
    var open = tasksOnDay(k).filter(function (t) { return !t.done; }).length;
    var cls = ['week-col'];
    if (k === todayK) cls.push('today');
    if (k === selectedKey) cls.push('selected');
    html.push(
      '<button type="button" class="' + cls.join(' ') + '" data-key="' + k + '">' +
        '<span class="wd">' + WEEK_SHORT[i] + '</span>' +
        '<span class="wn">' + d.getDate() + '</span>' +
        '<span class="wcount' + (open ? '' : ' empty') + '">' + open + '</span>' +
      '</button>'
    );
  }
  wrap.innerHTML = html.join('');
}

function renderAgenda() {
  var wrap = $('#agenda');
  var todayK = todayKey();
  var upcoming = state.tasks
    .filter(function (t) { return t.date && !t.done && t.date >= todayK; })
    .sort(function (a, b) { return (a.date + (a.time || '99:99')).localeCompare(b.date + (b.time || '99:99')); });

  var undated = state.tasks.filter(function (t) { return !t.done && !t.date; });

  if (!upcoming.length && !undated.length) {
    wrap.innerHTML = '<p class="empty">مفيش مهام جاية. ضيف من كارت المهام أو من المهمة السريعة تحت.</p>';
    return;
  }

  var groups = {};
  upcoming.forEach(function (t) { (groups[t.date] = groups[t.date] || []).push(t); });

  var html = Object.keys(groups).sort().slice(0, 60).map(function (k) {
    var d = parseKey(k);
    var isToday = k === todayK;
    var isTomorrow = k === keyOf(addDays(new Date(), 1));
    var label = (isToday ? 'النهارده — ' : isTomorrow ? 'بكرة — ' : '') + dfDayLong.format(d);
    return '<div class="agenda-day">' +
      '<h4 class="' + (isToday ? 'today-h' : '') + '">' + esc(label) + '</h4>' +
      '<ul class="task-list">' + groups[k].map(function (t) { return taskItemHTML(t, false); }).join('') + '</ul>' +
    '</div>';
  }).join('');

  if (undated.length) {
    html += '<div class="agenda-day"><h4>من غير تاريخ</h4><ul class="task-list">' +
      undated.map(function (t) { return taskItemHTML(t, false); }).join('') + '</ul></div>';
  }
  wrap.innerHTML = html;
}

function renderDayPanel() {
  var d = parseKey(selectedKey);
  $('#dayTitle').textContent = dfFull.format(d);
  var list = tasksOnDay(selectedKey).sort(function (a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return (a.time || '99:99').localeCompare(b.time || '99:99');
  });
  $('#dayCount').textContent = list.length ? list.length + ' مهمة' : 'فاضي';
  $('#dayTasks').innerHTML = list.length
    ? list.map(function (t) { return taskItemHTML(t, true); }).join('')
    : '<li class="empty">مفيش مهام في اليوم ده.</li>';
}

$('#monthGrid').addEventListener('click', function (e) {
  var cell = e.target.closest('.day-cell');
  if (!cell) return;
  selectedKey = cell.dataset.key;
  cursor = parseKey(selectedKey);
  renderCalendar();
});

$('#weekGrid').addEventListener('click', function (e) {
  var cell = e.target.closest('.week-col');
  if (!cell) return;
  selectedKey = cell.dataset.key;
  renderCalendar();
});

$('#calPrev').addEventListener('click', function () {
  if (state.calView === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1);
  else if (state.calView === 'week') selectedKey = keyOf(addDays(parseKey(selectedKey), -7));
  renderCalendar();
});

$('#calNext').addEventListener('click', function () {
  if (state.calView === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  else if (state.calView === 'week') selectedKey = keyOf(addDays(parseKey(selectedKey), 7));
  renderCalendar();
});

$('#calToday').addEventListener('click', function () {
  cursor = new Date();
  selectedKey = todayKey();
  renderCalendar();
});

$$('#calViews button').forEach(function (b) {
  b.addEventListener('click', function () {
    state.calView = b.dataset.calview;
    saveState();
    renderCalendar();
  });
});

$('#quickAdd').addEventListener('submit', function (e) {
  e.preventDefault();
  var input = $('#quickTitle');
  var title = input.value.trim();
  if (!title) return;
  state.tasks.push({
    id: uid(), title: title, date: selectedKey, time: '', priority: 'normal',
    done: false, createdAt: Date.now()
  });
  saveState();
  input.value = '';
  renderAll();
  toast('اتضافت على ' + dfDayLong.format(parseKey(selectedKey)));
});

/* ---------- المهام ---------- */

function taskItemHTML(t, showDate) {
  var meta = [];
  if (showDate === false && t.date) {
    meta.push('<span>' + esc(dfMonthShort.format(parseKey(t.date))) + '</span>');
  }
  if (t.time) meta.push('<span>' + esc(timeLabel(t.time)) + '</span>');
  if (t.priority === 'high' && !t.done) meta.push('<span class="hi">مهم</span>');
  if (!t.done && t.date && t.date < todayKey()) meta.push('<span class="late">متأخرة</span>');

  return '<li class="task-item' + (t.priority === 'high' ? ' is-high' : '') + (t.done ? ' is-done' : '') + '" data-id="' + t.id + '">' +
    '<button class="check" type="button" data-act="toggle" aria-label="' + (t.done ? 'رجّعها' : 'خلّصتها') + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>' +
    '</button>' +
    '<div class="task-body">' +
      '<div class="task-title">' + esc(t.title) + '</div>' +
      (meta.length ? '<div class="task-meta">' + meta.join('') + '</div>' : '') +
    '</div>' +
    '<button class="del-btn" type="button" data-act="del" aria-label="امسح المهمة">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7h12M9 7V5h6v2M8 7l1 13h6l1-13"/></svg>' +
    '</button>' +
  '</li>';
}

function filteredTasks() {
  var todayK = todayKey();
  var list = state.tasks.slice();
  if (taskFilter === 'today') list = list.filter(function (t) { return t.date === todayK; });
  else if (taskFilter === 'late') list = list.filter(function (t) { return !t.done && t.date && t.date < todayK; });
  else if (taskFilter === 'done') list = list.filter(function (t) { return t.done; });
  else list = list.filter(function (t) { return !t.done; });

  list.sort(function (a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1;
    var ka = (a.date || '9999-99-99') + ' ' + (a.time || '99:99');
    var kb = (b.date || '9999-99-99') + ' ' + (b.time || '99:99');
    if (ka !== kb) return ka.localeCompare(kb);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  return list;
}

function renderTasks() {
  var list = filteredTasks();
  var openCount = state.tasks.filter(function (t) { return !t.done; }).length;
  $('#taskCount').textContent = openCount + ' مفتوحة';
  $('#allTasks').innerHTML = list.length
    ? list.map(function (t) { return taskItemHTML(t, false); }).join('')
    : '<li class="empty">مفيش مهام هنا. ضيف واحدة من الفورم فوق.</li>';
}

function handleTaskClick(e) {
  var btn = e.target.closest('[data-act]');
  if (!btn) return;
  var li = btn.closest('.task-item');
  if (!li) return;
  var id = li.dataset.id;
  var task = state.tasks.find(function (t) { return t.id === id; });
  if (!task) return;

  if (btn.dataset.act === 'toggle') {
    task.done = !task.done;
    saveState();
    renderAll();
    if (task.done) toast('تمام، خلصت ✓');
  } else if (btn.dataset.act === 'del') {
    state.tasks = state.tasks.filter(function (t) { return t.id !== id; });
    saveState();
    renderAll();
    toast('اتمسحت');
  }
}

['#dayTasks', '#allTasks', '#agenda'].forEach(function (sel) {
  $(sel).addEventListener('click', handleTaskClick);
});

$('#taskForm').addEventListener('submit', function (e) {
  e.preventDefault();
  var title = $('#taskTitle').value.trim();
  if (!title) return;
  state.tasks.push({
    id: uid(), title: title,
    date: $('#taskDate').value || '',
    time: $('#taskTime').value || '',
    priority: taskPrio, done: false, createdAt: Date.now()
  });
  saveState();
  $('#taskTitle').value = '';
  $('#taskTime').value = '';
  renderAll();
  toast('المهمة اتضافت');
});

$$('#prioChips .chip').forEach(function (c) {
  c.addEventListener('click', function () {
    taskPrio = c.dataset.prio;
    $$('#prioChips .chip').forEach(function (x) { x.classList.toggle('is-on', x === c); });
  });
});

$$('#taskFilters button').forEach(function (b) {
  b.addEventListener('click', function () {
    taskFilter = b.dataset.filter;
    $$('#taskFilters button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
    renderTasks();
  });
});

/* ---------- الملاحظات ---------- */

function renderNotes() {
  var wrap = $('#notesList');
  var notes = state.notes.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
  if (!notes.length) {
    wrap.innerHTML = '<p class="empty">مفيش ملاحظات لسه. اكتب أول واحدة فوق.</p>';
    return;
  }
  wrap.innerHTML = notes.map(function (n) {
    var d = new Date(n.updatedAt || Date.now());
    var stamp = dfMonthShort.format(d) + ' — ' + timeLabel(pad(d.getHours()) + ':' + pad(d.getMinutes()));
    return '<article class="note-card" data-id="' + n.id + '">' +
      (n.title ? '<h4>' + esc(n.title) + '</h4>' : '') +
      (n.body ? '<p>' + esc(n.body) + '</p>' : '') +
      '<div class="note-foot">' +
        '<span class="stamp">' + esc(stamp) + '</span>' +
        '<span class="note-actions">' +
          '<button class="del-btn" type="button" data-act="edit" aria-label="عدّل">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4-1 9-9-3-3-9 9z"/><path d="M14 7l3 3"/></svg>' +
          '</button>' +
          '<button class="del-btn" type="button" data-act="del" aria-label="امسح">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7h12M9 7V5h6v2M8 7l1 13h6l1-13"/></svg>' +
          '</button>' +
        '</span>' +
      '</div>' +
    '</article>';
  }).join('');
}

$('#noteForm').addEventListener('submit', function (e) {
  e.preventDefault();
  var title = $('#noteTitle').value.trim();
  var body = $('#noteBody').value.trim();
  if (!title && !body) return;

  if (editingNoteId) {
    var note = state.notes.find(function (n) { return n.id === editingNoteId; });
    if (note) {
      note.title = title;
      note.body = body;
      note.updatedAt = Date.now();
    }
    editingNoteId = null;
    $('#noteFormTitle').textContent = 'ملاحظة جديدة';
    $('#noteSubmit').textContent = 'حفظ الملاحظة';
    $('#noteCancel').hidden = true;
    toast('الملاحظة اتعدلت');
  } else {
    state.notes.push({ id: uid(), title: title, body: body, updatedAt: Date.now() });
    toast('الملاحظة اتحفظت');
  }
  saveState();
  $('#noteTitle').value = '';
  $('#noteBody').value = '';
  renderNotes();
});

$('#noteCancel').addEventListener('click', function () {
  editingNoteId = null;
  $('#noteTitle').value = '';
  $('#noteBody').value = '';
  $('#noteFormTitle').textContent = 'ملاحظة جديدة';
  $('#noteSubmit').textContent = 'حفظ الملاحظة';
  $('#noteCancel').hidden = true;
});

$('#notesList').addEventListener('click', function (e) {
  var btn = e.target.closest('[data-act]');
  if (!btn) return;
  var card = btn.closest('.note-card');
  var id = card.dataset.id;
  var note = state.notes.find(function (n) { return n.id === id; });
  if (!note) return;

  if (btn.dataset.act === 'del') {
    state.notes = state.notes.filter(function (n) { return n.id !== id; });
    saveState();
    renderNotes();
    toast('الملاحظة اتمسحت');
  } else if (btn.dataset.act === 'edit') {
    editingNoteId = id;
    $('#noteTitle').value = note.title || '';
    $('#noteBody').value = note.body || '';
    $('#noteFormTitle').textContent = 'تعديل الملاحظة';
    $('#noteSubmit').textContent = 'حفظ التعديل';
    $('#noteCancel').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    $('#noteTitle').focus();
  }
});

/* ---------- الساعة والمنبه ---------- */

var audioCtx = null;
var ringTimer = null;
var ringing = false;
var lastFired = '';
var wakeLock = null;

function ensureAudio() {
  if (!audioCtx) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (AC) { try { audioCtx = new AC(); } catch (e) { audioCtx = null; } }
  }
  if (audioCtx && audioCtx.state === 'suspended') { audioCtx.resume().catch(function () {}); }
  return audioCtx;
}

function beep(times) {
  var ctx = ensureAudio();
  if (!ctx) return;
  var t0 = ctx.currentTime;
  for (var i = 0; i < (times || 1); i++) {
    [0, 0.26].forEach(function (off, idx) {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = idx ? 880 : 660;
      var at = t0 + i * 0.85 + off;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.24);
    });
  }
}

function renderClock(now) {
  var h = now.getHours();
  var ampm = h < 12 ? 'ص' : 'م';
  var h12 = h % 12; if (h12 === 0) h12 = 12;
  $('#clockTime').innerHTML = '<span class="t">' + pad(h12) + ':' + pad(now.getMinutes()) +
    '<span class="sec">:' + pad(now.getSeconds()) + '</span></span>' +
    '<span class="ampm">' + ampm + '</span>';
  $('#clockDay').textContent = dfWeekday.format(now);
  $('#clockDate').textContent = dfFull.format(now);
  $('#topDate').textContent = dfDayLong.format(now);
}

function nextAlarmText() {
  var a = state.alarm;
  if (!a.enabled) return 'المنبه مقفول.';
  var parts = a.time.split(':').map(Number);
  var now = new Date();
  var target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), parts[0], parts[1], 0, 0);
  if (target <= now) target = addDays(target, 1);
  var diffMin = Math.round((target - now) / 60000);
  var when = diffMin < 60
    ? 'بعد ' + diffMin + ' دقيقة'
    : (target.getDate() === now.getDate() ? 'النهارده' : (target.getDate() === addDays(now, 1).getDate() ? 'بكرة' : dfDayLong.format(target)));
  return 'المنبه شغال على ' + timeLabel(a.time) + ' — ' + when + '.';
}

function updateAlarmNote() {
  var el = $('#alarmNext');
  if (!el) return;
  el.textContent = nextAlarmText();
  el.className = 'note' + (state.alarm.enabled ? ' ok' : '');
}

function tick() {
  var now = new Date();
  renderClock(now);
  if (state.alarm.enabled && !ringing) {
    var hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
    var stamp = todayKey() + ' ' + hm;
    if (hm === state.alarm.time && lastFired !== stamp) {
      lastFired = stamp;
      fireAlarm();
    }
  }
}

function fireAlarm() {
  ringing = true;
  $('#ringOverlay').hidden = false;
  $('#ringTime').textContent = timeLabel(state.alarm.time);
  $('#ringLabel').textContent = state.alarm.label || 'وقت المنبه';
  beep(1);
  clearInterval(ringTimer);
  ringTimer = setInterval(function () { beep(1); }, 1400);
  if (navigator.vibrate) {
    try { navigator.vibrate([400, 200, 400, 200, 400]); } catch (e) {}
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification('المنبه — يوسف', { body: (state.alarm.label || 'وقت المنبه') + ' ' + timeLabel(state.alarm.time), tag: 'youssef-alarm' });
    } catch (e) {}
  }
}

function stopAlarm() {
  ringing = false;
  clearInterval(ringTimer);
  ringTimer = null;
  $('#ringOverlay').hidden = true;
  if (navigator.vibrate) { try { navigator.vibrate(0); } catch (e) {} }
}

$('#ringStop').addEventListener('click', stopAlarm);

$('#alarmToggle').addEventListener('change', function (e) {
  state.alarm.enabled = e.target.checked;
  if (state.alarm.enabled) {
    ensureAudio();
    // لو الوقت الحالي هو نفس وقت المنبه، منع الرنين الفوري
    var now = new Date();
    var hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
    if (hm === state.alarm.time) lastFired = todayKey() + ' ' + hm;
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(function () {});
    }
    requestWakeLock();
    toast('المنبه اتشغّل — سيب التطبيق مفتوح');
  } else {
    stopAlarm();
    toast('المنبه اتقفل');
  }
  saveState();
  updateAlarmNote();
});

$('#alarmTime').addEventListener('change', function (e) {
  var v = e.target.value;
  if (!/^\d{2}:\d{2}$/.test(v)) return;
  state.alarm.time = v;
  saveState();
  updateAlarmNote();
  if (state.alarm.enabled) toast('المنبه اتظبط على ' + timeLabel(v));
});

$('#alarmLabel').addEventListener('input', function (e) {
  state.alarm.label = e.target.value.slice(0, 40);
  saveState();
});

$('#alarmTest').addEventListener('click', function () {
  ensureAudio();
  beep(2);
  toast('ده صوت الرنين');
});

function requestWakeLock() {
  if (!('wakeLock' in navigator) || wakeLock) return;
  try {
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () {});
  } catch (e) {}
}

document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && state.alarm.enabled) requestWakeLock();
});

/* ---------- الرسم ---------- */

var canvas = $('#canvas');
var ctx = canvas.getContext('2d');
var strokes = [];
var currentStroke = null;
var isDrawing = false;
var brushColor = '#111827';
var brushSize = 4;
var erasing = false;
var bgImage = null;
var logicalW = 0, logicalH = 0;

function sizeCanvas() {
  if (!canvas) return;
  var rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  logicalW = rect.width;
  logicalH = rect.height;
  canvas.width = Math.round(logicalW * dpr);
  canvas.height = Math.round(logicalH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  redraw();
}

function drawStroke(s) {
  if (!s.points.length) return;
  ctx.save();
  ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (s.points.length === 1) {
    ctx.beginPath();
    ctx.arc(s.points[0].x, s.points[0].y, s.size / 2, 0, Math.PI * 2);
    ctx.fillStyle = s.color;
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(s.points[0].x, s.points[0].y);
    for (var i = 1; i < s.points.length; i++) {
      var p = s.points[i];
      var prev = s.points[i - 1];
      var mx = (prev.x + p.x) / 2;
      var my = (prev.y + p.y) / 2;
      ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
    }
    var last = s.points[s.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
  ctx.restore();
}

function redraw() {
  ctx.clearRect(0, 0, logicalW, logicalH);
  if (bgImage) {
    try { ctx.drawImage(bgImage, 0, 0, logicalW, logicalH); } catch (e) {}
  }
  strokes.forEach(drawStroke);
}

function pointFrom(e) {
  var rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

canvas.addEventListener('pointerdown', function (e) {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  isDrawing = true;
  currentStroke = { color: brushColor, size: brushSize, erase: erasing, points: [pointFrom(e)] };
  strokes.push(currentStroke);
  drawStroke(currentStroke);
});

canvas.addEventListener('pointermove', function (e) {
  if (!isDrawing || !currentStroke) return;
  e.preventDefault();
  var p = pointFrom(e);
  var last = currentStroke.points[currentStroke.points.length - 1];
  if (Math.abs(p.x - last.x) < 0.6 && Math.abs(p.y - last.y) < 0.6) return;
  currentStroke.points.push(p);
  // ارسم الجزء الجديد فقط
  ctx.save();
  ctx.globalCompositeOperation = currentStroke.erase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = currentStroke.color;
  ctx.lineWidth = currentStroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);
  ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.restore();
});

function endStroke(e) {
  if (!isDrawing) return;
  isDrawing = false;
  currentStroke = null;
  try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
}

canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);
canvas.addEventListener('pointerleave', function (e) { if (isDrawing) endStroke(e); });

$$('#swatches .swatch').forEach(function (s) {
  s.addEventListener('click', function () {
    brushColor = s.dataset.color;
    erasing = false;
    $('#drawErase').classList.remove('is-on');
    $$('#swatches .swatch').forEach(function (x) { x.classList.toggle('is-on', x === s); });
  });
});

$('#brushSize').addEventListener('input', function (e) {
  brushSize = Number(e.target.value) || 4;
});

$('#drawErase').addEventListener('click', function () {
  erasing = !erasing;
  $('#drawErase').classList.toggle('is-on', erasing);
});

$('#drawUndo').addEventListener('click', function () {
  if (!strokes.length) { toast('مفيش حاجة أترجعها'); return; }
  strokes.pop();
  redraw();
});

$('#drawClear').addEventListener('click', function () {
  if (!strokes.length && !bgImage) { toast('اللوحة فاضية أصلاً'); return; }
  strokes = [];
  bgImage = null;
  redraw();
  state.drawing = null;
  saveState();
  $('#drawStatus').textContent = 'اللوحة اتمسحت.';
  toast('اللوحة اتمسحت');
});

function compositeDataURL() {
  var out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  var octx = out.getContext('2d');
  octx.fillStyle = '#ffffff';
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(canvas, 0, 0);
  return out.toDataURL('image/png');
}

$('#drawSave').addEventListener('click', function () {
  if (!strokes.length && !bgImage) { toast('ارسم حاجة الأول'); return; }
  var data = compositeDataURL();
  var approxMB = (data.length * 0.75) / (1024 * 1024);
  if (approxMB > 3) { toast('الرسم كبير أوي، امسح شوية وارسم تاني'); return; }
  state.drawing = data;
  if (saveState()) {
    var now = new Date();
    $('#drawStatus').textContent = 'آخر حفظ: ' + timeLabel(pad(now.getHours()) + ':' + pad(now.getMinutes()));
    toast('الرسم اتحفظ على جهازك');
  }
});

$('#drawDownload').addEventListener('click', function () {
  if (!strokes.length && !bgImage) { toast('مفيش رسم تنزّله'); return; }
  var link = document.createElement('a');
  link.href = compositeDataURL();
  link.download = 'youssef-drawing.png';
  document.body.appendChild(link);
  link.click();
  link.remove();
});

function loadSavedDrawing() {
  if (!state.drawing) return;
  var img = new Image();
  img.onload = function () {
    bgImage = img;
    redraw();
    $('#drawStatus').textContent = 'فيه رسم محفوظ، كمّل عليه أو امسحه.';
  };
  img.src = state.drawing;
}

/* ---------- التشغيل ---------- */

function renderAll() {
  renderCalendar();
  renderTasks();
  renderNotes();
  updateAlarmNote();
}

function init() {
  buildWeekdays();
  $('#alarmToggle').checked = state.alarm.enabled;
  $('#alarmTime').value = state.alarm.time;
  $('#alarmLabel').value = state.alarm.label;
  $('#taskDate').value = todayKey();

  renderAll();
  renderClock(new Date());
  loadSavedDrawing();
  setInterval(tick, 500);
  setTimeout(sizeCanvas, 120);
  setTimeout(sizeCanvas, 600);

  window.addEventListener('resize', function () { sizeCanvas(); });
  window.addEventListener('orientationchange', function () { setTimeout(sizeCanvas, 250); });

  var lastView = null;
  try { lastView = localStorage.getItem(STORE_KEY + '.lastView'); } catch (e) {}
  if (lastView && document.getElementById('view-' + lastView)) showView(lastView);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function (err) {
        console.warn('السيرفس وركر مش اشتغل', err);
      });
    });
  }
}

var deferredPrompt = null;
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  deferredPrompt = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').addEventListener('click', function () {
  if (!deferredPrompt) { toast('من قائمة المتصفح اختار «إضافة إلى الشاشة الرئيسية»'); return; }
  deferredPrompt.prompt();
  deferredPrompt.userChoice.finally(function () { deferredPrompt = null; $('#installBtn').hidden = true; });
});
window.addEventListener('appinstalled', function () { $('#installBtn').hidden = true; });

document.addEventListener('DOMContentLoaded', init);
if (document.readyState !== 'loading') init();
