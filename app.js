/* Vezérlő: állapot, kirajzolás, műveletek. */
(function () {
  var CA = window.CA = window.CA || {};
  var U = CA.util, Sch = CA.sched, Store = CA.store, V = CA.views;
  CA.VERSION = '1.6.3';
  var ALL = [0, 1, 2, 3, 4, 5, 6];

  var state = null, root = null;
  var ui = {
    tab: 'ma', sheet: null, stack: [], cal: { month: null, sel: null }, notes: 'ideas', ideaF: 'all', trF: 'all', res: 7,
    q: { title: '', body: '', proj: '', dictated: false }, showGot: false, showDone: false, showPast: false, showArch: false,
    toast: null, update: null, listening: false, persisted: false, day: null, showClosed: false
  };
  CA.ui = ui;

  /* ---------- Kirajzolás ---------- */
  var lastSheetKey = '', lastTab = '';
  function sheetKey() { return ui.sheet ? ui.sheet.type + ':' + (ui.sheet.id || '') : ''; }
  /* Asztali nézet: 2–3 képernyő egymás mellett, lapozható sávban. */
  var DESK_MIN = 1000, PANE_MIN = 400, PANE_MAX = 560, GAP = 24, SIDE = 32;
  var desk = { start: 0, lastStart: null, k: 1 };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nem baj */ } }
  function deskInfo() {
    var mm = window.matchMedia && window.matchMedia('(min-width: ' + DESK_MIN + 'px)');
    if (!mm || !mm.matches) return null;
    var W = document.documentElement.clientWidth || window.innerWidth;
    var max = Math.max(2, Math.min(3, Math.floor((W - 2 * SIDE + GAP) / (PANE_MIN + GAP))));
    var pref = parseInt(lsGet('callan.cols'), 10);
    var k = pref >= 2 ? Math.min(pref, max) : max;
    var pw = Math.min(PANE_MAX, Math.floor((W - 2 * SIDE - (k - 1) * GAP) / k));
    var n = V.TABS.length, idx = V.TABS.indexOf(ui.tab);
    var start = Math.max(0, Math.min(desk.start, n - k));
    if (idx < start) start = idx; else if (idx >= start + k) start = idx - k + 1;
    desk.start = start; desk.k = k;
    return { k: k, max: max, pw: pw, start: start };
  }
  CA.deskInfo = deskInfo;

  var lastSheetKey = '', lastTab = '';
  function sheetKey() { return ui.sheet ? ui.sheet.type + ':' + (ui.sheet.id || '') : ''; }
  function render() {
    if (!state) return;
    var sheetEl = root.querySelector('.sheet'), sIn = root.querySelector('.sheet-in');
    var sTop = sheetEl ? sheetEl.scrollTop : 0, sInTop = sIn ? sIn.scrollTop : 0;
    var y = window.scrollY;
    var paneTops = {};
    Array.prototype.forEach.call(root.querySelectorAll('.pane'), function (p) { paneTops[p.dataset.tab] = p.scrollTop; });
    var ae = document.activeElement, aid = ae && ae.id, sel = null;
    try { if (ae && ae.selectionStart != null) sel = [ae.selectionStart, ae.selectionEnd]; } catch (e) { sel = null; }
    var dk = deskInfo();
    root.classList.toggle('desk', !!dk);
    if (dk) { root.style.setProperty('--pw', dk.pw + 'px'); root.style.setProperty('--gap', GAP + 'px'); root.style.setProperty('--k', dk.k); }
    Sch.beginPass();
    try {
      root.innerHTML = (dk ? V.deskHead(ui, dk) + V.deskTrack(state, ui, dk) : V.screen(state, ui) + V.nav(ui)) +
        (ui.sheet ? V.sheet(state, ui) : '') + V.toast(ui);
    } finally { Sch.endPass(); }
    document.body.style.overflow = ui.sheet || dk ? 'hidden' : '';
    var key = sheetKey();
    if (ui.sheet && key === lastSheetKey) {
      var s2 = root.querySelector('.sheet'), s3 = root.querySelector('.sheet-in');
      if (s2) s2.scrollTop = sTop;
      if (s3) s3.scrollTop = sInTop;
    }
    if (dk) {
      Array.prototype.forEach.call(root.querySelectorAll('.pane'), function (p) { if (paneTops[p.dataset.tab]) p.scrollTop = paneTops[p.dataset.tab]; });
      var tr = root.querySelector('.dtrack');
      var off = function (st) { return 'translateX(' + (-st * (dk.pw + GAP)) + 'px)'; };
      if (desk.lastStart != null && desk.lastStart !== dk.start && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        tr.style.transition = 'none'; tr.style.transform = off(desk.lastStart);
        void tr.offsetWidth;
        tr.style.transition = ''; tr.style.transform = off(dk.start);
      } else tr.style.transform = off(dk.start);
      desk.lastStart = dk.start;
    } else {
      desk.lastStart = null;
      if (ui.tab !== lastTab) window.scrollTo(0, 0); else window.scrollTo(0, y);
    }
    lastSheetKey = key; lastTab = ui.tab;
    if (aid) {
      var el = document.getElementById(aid);
      if (el && el !== document.activeElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
        el.focus({ preventScroll: true });
        if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* nem szöveges mező */ } }
      }
    }
  }
  function deskMove(dir) {
    var dk = deskInfo(); if (!dk) return;
    var n = V.TABS.length, st = Math.max(0, Math.min(n - dk.k, dk.start + dir));
    if (st === dk.start) return;
    desk.start = st;
    var idx = V.TABS.indexOf(ui.tab);
    if (idx < st) ui.tab = V.TABS[st]; else if (idx >= st + dk.k) ui.tab = V.TABS[st + dk.k - 1];
    if (ui.tab === 'cal' && !ui.cal.sel) ui.cal.sel = U.today();
    render();
  }
  var syncTimer = null;
  function syncSoon(ms) {
    if (!state || !state.settings.notify || (!state.settings.notify.on && !Object.keys(state.notifySent || {}).length)) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      CA.notify.sync(state).then(function (r) { if (r && r.changed) { Store.save(state); if (ui.sheet && ui.sheet.type === 'settings') render(); } });
    }, ms == null ? 600 : ms);
  }
  function syncNow() {
    // Bezáráskor / háttérbe kerüléskor azonnal feltölti, ami még nem ment ki.
    clearTimeout(syncTimer);
    if (!state || !state.settings.notify || (!state.settings.notify.on && !Object.keys(state.notifySent || {}).length)) return;
    CA.notify.sync(state).then(function () { Store.save(state); });
  }
  var cloudTimer = null;
  function cloudSoon(ms) {
    var c = CA.sync && CA.sync.cfg();
    if (!c || !c.connected) return;
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(function () { CA.sync.sync(); }, ms == null ? 4000 : ms);
  }
  function commit() { Store.save(state); render(); syncSoon(); cloudSoon(); }
  var toastTimer = null;
  function toast(text, a, id, label) {
    ui.toast = { text: text, a: a, id: id, label: label };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast = null; render(); }, a ? 8000 : 3500);
    render();
  }
  function ensureToday() {
    var t = U.today();
    if (ui.day !== t) {
      ui.day = t;
      if (Sch.fixDay(state, t)) Store.save(state);
    }
  }
  function isTyping() { var a = document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName); }

  /* ---------- Útvonal-segédek ---------- */
  function setPath(obj, path, v) {
    var ps = path.split('.'), o = obj;
    for (var i = 0; i < ps.length - 1; i++) o = o[/^\d+$/.test(ps[i]) ? +ps[i] : ps[i]];
    o[/^\d+$/.test(ps[ps.length - 1]) ? +ps[ps.length - 1] : ps[ps.length - 1]] = v;
  }
  function getPath(obj, path) { return path.split('.').reduce(function (o, k) { return o == null ? o : o[/^\d+$/.test(k) ? +k : k]; }, obj); }

  /* ---------- Lapok megnyitása ---------- */
  function newAct() { return { title: '', type: 'daily', n: 2, quota: 1, days: ALL.slice(), time: '', dur: 30, important: false, habit: true }; }
  function openSheet(type, ds) {
    ds = ds || {};
    var t = U.today(), s = { type: type, id: ds.id || null, date: ds.date || null };
    if (type === 'newcat') {
      var used = state.categories.map(function (c) { return c.color; });
      s.draft = { name: '', color: Store.PALETTE.find(function (c) { return used.indexOf(c) < 0; }) || Store.PALETTE[0], icon: 'star' };
    } else if (type === 'entry') {
      if (ds.edit === 'event') {
        var e = state.events.find(function (x) { return x.id === ds.id; });
        if (!e) return;
        s.draft = { mode: 'event', editId: e.id, title: e.title, date: e.date, start: e.start || '', end: e.end || '', allDay: !!e.allDay, travel: e.travel || '', catId: e.catId, projectId: e.projectId || '', note: e.note || '', res: {}, remind: e.remind };
      } else if (ds.edit === 'task') {
        var k = state.tasks.find(function (x) { return x.id === ds.id; });
        if (!k) return;
        s.draft = { mode: 'task', editId: k.id, title: k.title, tmode: k.mode === 'due' ? 'due' : (k.date ? 'day' : 'some'), date: k.date || '', time: k.time || '', due: k.due || '', estH: k.est ? String(Math.round(k.est / 60 * 100) / 100).replace('.', ',') : '', chunk: k.chunk || 60, spent: k.spent || 0, catId: k.catId, projectId: k.projectId || '', res: {}, remind: k.remind, note: k.note || '', recur: (k.recur && k.recur.type) || 'none', recurN: (k.recur && k.recur.n) || 3 };
      } else {
        var p = ds.proj ? Sch.proj(state, ds.proj) : null;
        var st0 = ds.time || '', en0 = '';
        if (st0) { var m0 = U.toMin(st0), mu = ds.until ? U.toMin(ds.until) : m0 + 60; en0 = U.toInputTime(Math.min(m0 + 60, mu)); }
        s.draft = { mode: ds.mode || 'event', title: '', date: ds.date || (ds.proj && ds.mode === 'task' ? '' : (ds.proj ? t : (ui.cal.sel || t))), start: st0, end: en0, allDay: false, travel: '', catId: p ? p.catId : null, projectId: p ? p.id : '', note: '', res: {}, tmode: 'day', time: st0, due: '', estH: '', chunk: 60, spent: 0, recur: 'none', recurN: 3 };
      }
      s.id = ds.id || 'new';
    } else if (type === 'projForm') {
      var pr = ds.id ? Sch.proj(state, ds.id) : null;
      var gm = pr ? (pr.goal && pr.goal.metricId ? state.metrics.find(function (m) { return m.id === pr.goal.metricId; }) : state.metrics.find(function (m) { return m.projectId === pr.id && m.projectMetric; })) : null;
      s.draft = pr ? {
        id: pr.id, name: pr.name, catId: pr.catId, client: pr.client || '', note: pr.note || '', goalType: (pr.goal && pr.goal.type === 'quantity') ? 'quantity' : 'none',
        target: pr.goal && pr.goal.target != null ? pr.goal.target : '', unit: (pr.goal && pr.goal.unit) || '', start: pr.goal && pr.goal.start ? pr.goal.start : '',
        hasDeadline: !!pr.deadline, deadline: pr.deadline || '', countdown: !!pr.countdown,
        metricOn: !!gm, metricId: gm ? gm.id : null, metricName: gm ? gm.name : '', metricUnit: gm ? gm.unit : '', metricTarget: gm && gm.target != null ? gm.target : ''
      } : { name: '', catId: ds.cat || (state.categories[0] ? state.categories[0].id : null), client: '', note: '', goalType: 'none', target: '', unit: '', start: '', hasDeadline: false, deadline: '', countdown: true, metricOn: false, metricName: '', metricUnit: '', metricTarget: '' };
      s.id = ds.id || 'new';
    } else if (type === 'proj') {
      s.month = (ui.sheet && ui.sheet.type === 'proj' && ui.sheet.id === ds.id && ui.sheet.month) || U.today().slice(0, 7);
    } else if (type === 'act') {
      var ac = ds.id ? Sch.act(state, ds.id) : null;
      s.draft = ac ? { id: ac.id, projectId: ac.projectId, title: ac.title, type: ac.sched.type === 'weekdays' ? 'daily' : ac.sched.type, n: ac.sched.n || 2, quota: ac.sched.quota || 1, days: (ac.sched.days && ac.sched.days.length ? ac.sched.days : ALL).slice(), time: ac.time || '', dur: ac.dur, important: !!ac.important, habit: !!ac.habit, log: !!ac.log, paused: !!ac.paused }
        : Object.assign(newAct(), { projectId: ds.proj || null, log: false });
      s.id = ds.id || 'new';
    } else if (type === 'log') {
      s.draft = logDraft(ds);
      if (!s.draft) return;
      s.id = ds.id || ds.task || ds.event || 'new';
    } else if (type === 'export') {
      s.month = ds.month || U.today().slice(0, 7);
    } else if (type === 'idea') {
      var i = state.ideas.find(function (x) { return x.id === ds.id; });
      if (!i) return;
      s.draft = { title: i.title, body: i.body, projectId: i.projectId || '' };
    } else if (type === 'treasure') {
      var tr = ds.id ? state.treasures.find(function (x) { return x.id === ds.id; }) : null;
      s.draft = tr ? JSON.parse(JSON.stringify(tr)) : { title: '', type: (ui.trF !== 'all' && ui.trF) || (state.treasureCats[0] || {}).id || 'other', buy: '', link: '', date: '', got: false, note: '' };
      s.id = ds.id || 'new';
    } else if (type === 'tcat') {
      var tc = ds.id ? state.treasureCats.find(function (x) { return x.id === ds.id; }) : null;
      s.draft = tc ? JSON.parse(JSON.stringify(tc)) : { name: '', kind: 'product', icon: 'beauty' };
      s.target = ds.target; s.id = ds.id || 'new';
    } else if (type === 'ideaCat') {
      s.draft = { name: '' }; s.target = ds.target;
    } else if (type === 'weight') {
      var lw = state.metricLogs[t] && state.metricLogs[t].m_weight;
      s.draft = { date: t, v: lw != null ? String(lw).replace('.', ',') : '' };
    }
    if (ui.sheet) ui.stack.push(ui.sheet);
    ui.sheet = s;
    if (type === 'settings' && CA.sync) CA.sync.backup().then(function (b) { var v = !!(b && b.state); if (v !== !!ui.cloudBackup) { ui.cloudBackup = v; render(); } });
    render();
  }
  function closeSheet() { ui.sheet = ui.stack.pop() || null; render(); }
  function closeAll() { ui.sheet = null; ui.stack = []; }

  /* ---------- Biztonsági mentés ---------- */
  function doBackup() {
    var blob = Store.exportBlob(state);
    // Az Android megosztás a .txt-t biztosan elfogadja; a visszaállítás bármelyik kiterjesztést olvassa.
    var name = 'callan-mentes-' + U.today() + '.txt';
    var file = null;
    try { file = new File([blob], name, { type: 'text/plain' }); } catch (e) { file = null; }
    function done() { state.settings.lastBackup = U.today(); Store.save(state); toast('Biztonsági másolat kész.'); }
    function download() {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      done();
    }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Callan mentés' }).then(done).catch(function (err) { if (err && err.name === 'AbortError') return; download(); });
    } else download();
  }

  /* ---------- Diktálás ---------- */
  var rec = null;
  function mic() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('Itt nem tudok diktálást indítani. A billentyűzet mikrofonja ugyanígy működik.'); return; }
    if (ui.listening && rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'hu-HU'; rec.continuous = true; rec.interimResults = true;
    var base = ui.q.body ? ui.q.body.replace(/\s*$/, ' ') : '';
    rec.onresult = function (e) {
      var fin = '', inter = '';
      for (var i = e.resultIndex; i < e.results.length; i++) { var r = e.results[i]; if (r.isFinal) fin += r[0].transcript; else inter += r[0].transcript; }
      if (fin) base += fin.trim() + ' ';
      ui.q.body = (base + inter).trim(); ui.q.dictated = true;
      var ta = document.getElementById('q-body'); if (ta) ta.value = ui.q.body;
    };
    rec.onerror = function (e) {
      ui.listening = false;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('A mikrofon nincs engedélyezve. A böngésző webhely-beállításaiban kapcsolhatod be.');
      else if (e.error === 'network') toast('A diktáláshoz internetkapcsolat kell.');
      else render();
    };
    rec.onend = function () { ui.listening = false; render(); };
    try { rec.start(); ui.listening = true; render(); } catch (e) { toast('A diktálás most nem indult el. Próbáld újra.'); }
  }

  /* ---------- Segédek ---------- */
  function metricAutoDone(m, v, date) {
    if (!m.activityId || v == null) return;
    var day = state.days[date]; if (!day) return;
    var it = day.items.find(function (i) { return i.refId === m.activityId; }); if (!it) return;
    var ok = m.doneWhen === 'target' ? (m.target ? v >= m.target : v > 0) : v > 0;
    if (ok) it.done = true;
  }
  function removeActsFromDays(ids) {
    var t = U.today();
    Object.keys(state.days).forEach(function (d) {
      if (d < t) return;
      var day = state.days[d];
      day.items = day.items.filter(function (i) { return !(i.kind === 'activity' && ids[i.refId] && !i.done); });
      day.top3 = (day.top3 || []).filter(function (id) { return day.items.some(function (i) { return i.id === id; }); });
    });
  }

  /* ---------- Napló ---------- */
  function minsH(m) { return m ? String(Math.round(m / 60 * 100) / 100).replace('.', ',') : ''; }
  function snapshot(t) { return { date: t.date || null, due: t.due || null, time: t.time || null, spent: t.spent || 0, done: !!t.done, doneAt: t.doneAt || null, pushes: t.pushes || 0 }; }
  function findItem(date, id) { var day = date && state.days[date]; return day ? day.items.find(function (i) { return i.id === id; }) || null : null; }
  function logDraft(ds) {
    var t = U.today();
    if (ds.id) {
      var e = state.log.find(function (x) { return x.id === ds.id; });
      if (!e) return null;
      return { kind: 'edit', editId: e.id, title: e.title, projectId: e.projectId || '', date: e.date, minsH: minsH(e.mins), note: e.note || '', link: e.link || '' };
    }
    if (ds.event) {
      var ev = state.events.find(function (x) { return x.id === ds.event; });
      if (!ev) return null;
      var em = ev.allDay ? null : (U.toMin(ev.end) || U.toMin(ev.start) + 60) - U.toMin(ev.start);
      return { kind: 'new', eventId: ev.id, title: ev.title, projectId: ev.projectId || '', date: ev.date, minsH: minsH(em), note: '', link: '' };
    }
    if (ds.task || ds.item) {
      var it = ds.item ? findItem(ds.date, ds.item) : null;
      var tk = ds.task ? Sch.task(state, ds.task) : (it && it.kind === 'task' ? Sch.task(state, it.refId) : null);
      var ac = it && it.kind === 'activity' ? Sch.act(state, it.refId) : null;
      if (!it && tk) { // listából: ha ma van nyitott blokkja, azt pipálja ki
        var td = state.days[t], cand = td && td.items.find(function (i) { return i.kind === 'task' && i.refId === tk.id && !i.done; });
        if (cand) { it = cand; ds.date = t; }
      }
      if (!tk && !ac) return null;
      var date = (it && ds.date) || t;
      var mins = it ? it.dur : (tk && tk.est ? (tk.mode === 'due' ? Math.min(60, Sch.taskRemaining(tk) || 60) : tk.est) : null);
      var d = { kind: 'done', taskId: tk ? tk.id : null, actId: ac ? ac.id : null, itemDate: it ? ds.date : null, itemId: it ? it.id : null, title: (tk || ac).title, projectId: (tk || ac).projectId || '', date: date, minsH: minsH(mins), note: '', link: '', full: true, nextOn: false, next: '' };
      if (tk) {
        if (tk.mode === 'due' && tk.est) d.full = (tk.spent || 0) + (mins || 0) >= tk.est;
        var nx = Sch.nextDate(tk, date);
        d.nextOn = !!nx; d.next = nx || U.addDays(date, 7);
      }
      return d;
    }
    var pp = ds.proj ? Sch.proj(state, ds.proj) : null;
    return { kind: 'new', title: '', projectId: pp ? pp.id : '', date: t, minsH: '', note: '', link: '' };
  }
  function undoLog(e) {
    // Visszaállítja a feladatot a pipálás előtti állapotra, és leveszi a pipát a napról.
    if (e.taskId && e.undo) { var tk = Sch.task(state, e.taskId); if (tk) Object.assign(tk, e.undo); }
    if (e.ref) { var p = e.ref.split('|'), it = findItem(p[0], p[1]); if (it) { it.done = false; it.doneAt = null; } }
    state.log = state.log.filter(function (x) { return x.id !== e.id; });
  }
  function removeProjFromDays(pid) {
    var t = U.today();
    Object.keys(state.days).forEach(function (d) {
      if (d < t) return;
      var day = state.days[d];
      day.items = day.items.filter(function (i) { return !((i.kind === 'activity' || i.kind === 'task') && i.projectId === pid && !i.done); });
      day.top3 = (day.top3 || []).filter(function (id) { return day.items.some(function (i) { return i.id === id; }); });
    });
  }
  function setProjActive(p, on) {
    state.activities.forEach(function (a) {
      if (a.projectId !== p.id) return;
      if (!on) { if (!a.paused) { a.paused = true; a.pausedBy = 'proj'; } }
      else if (a.pausedBy !== 'user') { a.paused = false; delete a.pausedBy; }
    });
    if (!on) removeProjFromDays(p.id);
    else {
      var t = U.today();
      if (state.days[t]) state.activities.forEach(function (a) { if (a.projectId === p.id && !a.paused && Sch.isDue(state, a, t)) Sch.addToDay(state, t, a); });
    }
  }
  function moveItem(date, id, m) {
    var info = Sch.getDay(state, date), it = info.items.find(function (i) { return i.id === id; });
    if (!it || m == null) return false;
    m = Math.max(0, Math.min(24 * 60 - (it.dur || 15), m));
    if (info.fixed) { it.start = m; it.end = m + it.dur; delete it.auto; delete it.hard; Sch.markConflicts(info.day.items); Sch.sortItems(info.day.items); }
    else state.overrides[(it.kind === 'task' ? 'k:' : '') + it.refId + '|' + date] = { time: U.toInputTime(m) };
    return true;
  }

  /* ---------- Műveletek ---------- */
  var A = {};
  A.dropItem = function (d) {
    var day = state.days[d.date]; if (!day) return;
    day.items = day.items.filter(function (i) { return i.id !== d.id; });
    day.top3 = (day.top3 || []).filter(function (id) { return id !== d.id; });
    closeAll(); commit(); toast('Eltávolítva a napból.');
  };
  A.toggle = function (d) { ui[d.k] = !ui[d.k]; render(); };
  A.deskMove = function (d) { deskMove(Number(d.d)); };
  A.deskCols = function (d) { lsSet('callan.cols', String(d.n)); render(); };
  A.tab = function (d) { ui.tab = d.t; closeAll(); if (d.t === 'cal' && !ui.cal.sel) ui.cal.sel = U.today(); render(); };
  A.open = function (d) { openSheet(d.s, d); };
  A.close = function () { closeSheet(); };
  A.d = function (d) {
    if (d.k === 'logMode') { ui.sheet.draft.log = d.v === 'log'; ui.sheet.draft.habit = d.v !== 'log'; render(); return; }
    setPath(ui.sheet.draft, d.k, d.v);
    if (d.k === 'mode') ui.sheet.draft.res = {};
    render();
  };
  A.dToggle = function (d) { setPath(ui.sheet.draft, d.k, !getPath(ui.sheet.draft, d.k)); render(); };
  A.dDay = function (d) {
    var arr = d.i === 'x' ? ui.sheet.draft.days : ui.sheet.draft.acts[+d.i].days, k = +d.d, at = arr.indexOf(k);
    if (at >= 0) { if (arr.length > 1) arr.splice(at, 1); } else { arr.push(k); arr.sort(); }
    render();
  };
  A.dActAdd = function () { var a = newAct(); a.title = ''; ui.sheet.draft.acts.push(a); render(); };
  A.dActDel = function (d) { ui.sheet.draft.acts.splice(+d.i, 1); render(); };
  A.dRes = function (d) { var r = ui.sheet.draft.res; r[d.id] = r[d.id] === d.how ? undefined : d.how; render(); };

  A.done = function (d) {
    var day = state.days[d.date];
    if (!day) return;
    var it = day.items.find(function (i) { return i.id === d.id; });
    if (!it) return;
    var ac = it.kind === 'activity' ? Sch.act(state, it.refId) : null;
    if (!it.done && (it.kind === 'task' || (ac && ac.log))) { openSheet('log', { date: d.date, item: it.id }); return; }
    if (it.done) {
      var ref = d.date + '|' + it.id, e = state.log.slice().reverse().find(function (x) { return x.ref === ref; });
      if (e) { undoLog(e); commit(); toast('Visszavonva, a naplóbejegyzés törölve.'); return; }
      if (it.kind === 'task') { // régi, napló nélküli pipa
        var tk0 = Sch.task(state, it.refId);
        if (tk0 && tk0.mode === 'due') { tk0.spent = Math.max(0, (tk0.spent || 0) - it.dur); if (tk0.done && tk0.spent < tk0.est) tk0.done = false; }
        else if (tk0) { tk0.done = false; tk0.doneAt = null; }
      }
    }
    it.done = !it.done; it.doneAt = it.done ? Date.now() : null;
    commit();
  };
  A.star = function (d) {
    var day = state.days[d.date]; if (!day) return;
    day.top3 = day.top3 || [];
    var at = day.top3.indexOf(d.id);
    if (at >= 0) day.top3.splice(at, 1);
    else if (day.top3.length >= 3) { toast('Legfeljebb három fő dolog lehet. Előbb vegyél ki egyet.'); return; }
    else day.top3.push(d.id);
    commit();
  };
  A.task = function (d) {
    var t = state.tasks.find(function (x) { return x.id === d.id; }); if (!t) return;
    if (t.done) { A.reopenTask(d); return; }
    openSheet('log', { task: t.id });
  };
  A.reopenTask = function (d) {
    var t = Sch.task(state, d.id); if (!t) return;
    t.done = false; t.doneAt = null;
    if (ui.sheet && ui.sheet.type === 'log') closeSheet();
    commit(); toast('„' + t.title + '” újra nyitott. A naplóbejegyzés megmarad.');
  };
  A.saveLog = function () {
    var d = ui.sheet.draft, t = U.today(), now = Date.now();
    var title = (d.title || '').trim();
    if (!title) { toast('Írd be, mi volt.'); return; }
    var mins = V.estMinutes(d.minsH);
    if (d.kind === 'edit') {
      var ex = state.log.find(function (x) { return x.id === d.editId; });
      if (ex) Object.assign(ex, { title: title, projectId: d.projectId || null, date: d.date || ex.date, mins: mins, note: (d.note || '').trim(), link: (d.link || '').trim() });
      closeSheet(); commit(); toast('Bejegyzés frissítve.'); return;
    }
    var e = { id: 'lg_' + U.uid(), projectId: d.projectId || null, title: title, date: d.date || t, mins: mins, note: (d.note || '').trim(), link: (d.link || '').trim(), at: now };
    if (d.eventId) e.eventId = d.eventId;
    var msg = 'Naplózva.';
    if (d.kind === 'done') {
      var it = d.itemId ? findItem(d.itemDate, d.itemId) : null;
      if (d.actId) e.actId = d.actId;
      if (d.taskId) {
        var tk = Sch.task(state, d.taskId);
        if (tk) {
          e.taskId = tk.id; e.undo = snapshot(tk);
          var full = tk.mode !== 'due' || !tk.est || d.full;
          if (tk.mode === 'due') tk.spent = (tk.spent || 0) + (mins || (it ? it.dur : 0));
          if (!full) { e.partial = true; msg = 'Naplózva. Még ' + U.num(Sch.taskRemaining(tk) / 60, 1) + ' óra van hátra belőle.'; }
          else {
            e.final = true;
            if (d.nextOn && d.next) {
              if (tk.mode === 'due') { tk.due = d.next; tk.spent = 0; } else tk.date = d.next;
              tk.done = false; tk.doneAt = null; tk.pushes = 0; e.next = d.next;
              msg = 'Naplózva. Következő: ' + U.fmtLong(d.next) + '.';
            } else { tk.done = true; tk.doneAt = now; msg = 'Kész és naplózva.'; }
          }
        }
      }
      if (it) { it.done = true; it.doneAt = now; e.ref = d.itemDate + '|' + d.itemId; }
    }
    state.log.push(e);
    closeSheet(); commit(); toast(msg);
  };
  A.delLog = function () {
    var e = state.log.find(function (x) { return x.id === ui.sheet.draft.editId; }); if (!e) return;
    var latest = e.taskId ? state.log.filter(function (x) { return x.taskId === e.taskId; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); })[0] : null;
    var restore = latest && latest.id === e.id && e.undo;
    if (!confirm('Törlöd ezt a naplóbejegyzést?' + (restore ? ' A feladat visszaáll a kipipálás előtti állapotába.' : ''))) return;
    if (restore) undoLog(e);
    else { if (e.ref) { var p0 = e.ref.split('|'), it0 = findItem(p0[0], p0[1]); if (it0) it0.done = false; } state.log = state.log.filter(function (x) { return x.id !== e.id; }); }
    closeSheet(); commit(); toast('Bejegyzés törölve.');
  };
  A.projMonth = function (d) {
    var s0 = ui.sheet; if (!s0) return;
    var m = (s0.month || U.today().slice(0, 7)).split('-').map(Number);
    var nm = U.ymd(new Date(m[0], m[1] - 1 + (+d.d), 1)).slice(0, 7);
    if (nm > U.today().slice(0, 7)) return;
    s0.month = nm; render();
  };
  function reportText() { var s0 = ui.sheet; return V.monthReport(state, s0.id, s0.month, s0.compact); }
  A.exportMode = function (d) { ui.sheet.compact = d.v === '1'; render(); };
  A.exportCopy = function () {
    var txt = reportText();
    function fallback() { var ta = document.getElementById('ex-txt'); if (ta) { ta.removeAttribute('readonly'); ta.select(); try { document.execCommand('copy'); toast('Kimásolva.'); } catch (e) { toast('Jelöld ki a szöveget, és másold ki.'); } ta.setAttribute('readonly', ''); } }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { toast('Kimásolva. Beillesztheted egy levélbe vagy riportba.'); }, fallback);
    else fallback();
  };
  A.exportShare = function () {
    var p = Sch.proj(state, ui.sheet.id);
    navigator.share({ title: (p ? p.name : 'Callan') + ' – havi kivonat', text: reportText() }).catch(function () { /* megszakítva */ });
  };
  A.itemShift = function (d) {
    var info = Sch.getDay(state, d.date), it = info.items.find(function (i) { return i.id === d.id; });
    if (!it || it.start == null) return;
    var m;
    if (d.m === 'free') {
      var from = Math.max(it.start + 15, d.date === U.today() ? Math.ceil(U.nowMin() / 15) * 15 : 0);
      m = Sch.findSlot(state, info.items.filter(function (i) { return i !== it; }), it.dur, it.catId, from);
      if (m == null) { toast('Ma már nincs ilyen hosszú szabad hely.'); return; }
    } else m = it.start + (+d.m);
    if (!moveItem(d.date, d.id, m)) return;
    closeAll(); commit(); toast('Áthelyezve: ' + U.toHM(m) + '.');
  };
  A.taskMove = function (d) {
    var i = state.tasks.findIndex(function (x) { return x.id === d.id; }); if (i < 0) return;
    if (d.to === 'del') { var gone = state.tasks.splice(i, 1)[0]; commit(); toast('„' + gone.title + '" törölve.'); return; }
    var t = state.tasks[i], to = d.to === 'today' ? U.today() : U.addDays(U.today(), 1);
    if (t.mode === 'due') t.due = to; else t.date = to;
    t.pushes = (t.pushes || 0) + 1;
    commit();
  };
  A.taskDate = function (d) {
    var t = state.tasks.find(function (x) { return x.id === d.id; }); if (!t) return;
    t.date = d.d; commit(); toast('Beosztva: ' + U.fmtLong(d.d));
  };
  A.addTask = function (d) {
    var ti = document.getElementById('nt-title'), dt = document.getElementById('nt-date');
    var title = ti && ti.value.trim();
    if (!title) { toast('Írd be, mi a feladat.'); return; }
    var p = Sch.proj(state, d.id);
    state.tasks.push({ id: U.uid(), title: title, date: (dt && dt.value) || null, projectId: d.id, catId: p ? p.catId : null, done: false, pushes: 0, createdAt: Date.now() });
    commit();
  };
  A.resolve = function (d) {
    Sch.resolve(state, d.date, d.id, d.how);
    if (ui.sheet && ui.sheet.type === 'item') closeAll();
    Store.save(state);
    toast({ later: 'Áttettem későbbre.', skip: 'Aznap kimarad.', tomorrow: 'Átkerült másnapra.' }[d.how]);
  };
  A.itemTime = function (d) {
    var v = (document.getElementById('it-time') || {}).value;
    if (!v) { toast('Adj meg egy időpontot.'); return; }
    if (!moveItem(d.date, d.id, U.toMin(v))) return;
    closeAll(); Store.save(state); syncSoon(); cloudSoon(); toast('Áthelyezve: ' + v + '.');
  };
  A.addToday = function (d) {
    var a = Sch.act(state, d.id); if (!a) return;
    var it = Sch.addToDay(state, U.today(), a);
    ui.toast = null; commit();
    toast(it && it.start != null ? 'Bekerült a mai napba, ' + U.toHM(it.start) + '-kor.' : 'Bekerült, de ma nem találtam neki helyet.');
  };
  function doSwap(d, choice) {
    var r = Sch.swap(state, d.date, d.id, choice);
    if (!r) { toast('Ezt most nem tudtam cserélni.'); return; }
    closeAll(); commit();
    toast(r.item.title + ' kerül a helyére' + (r.note ? '; ' + r.orig.title + ' ' + r.note : '') + '.');
  }
  A.swapTo = function (d) { doSwap(d, { kind: d.kind, id: d.ref }); };
  A.swapNew = function (d) {
    var v = (document.getElementById('sw-new') || {}).value;
    if (!v || !v.trim()) { toast('Írd be, mi legyen helyette.'); return; }
    doSwap(d, { kind: 'new', title: v.trim() });
  };
  A.calMonth = function (d) {
    var m = (ui.cal.month || U.today().slice(0, 7)).split('-').map(Number);
    var nd = new Date(m[0], m[1] - 1 + (+d.d), 1);
    ui.cal.month = U.ymd(nd).slice(0, 7);
    render();
  };
  A.calSel = function (d) { ui.cal.sel = d.d; ui.cal.month = d.d.slice(0, 7); render(); };
  A.calTomorrow = function () { closeAll(); ui.tab = 'cal'; var tm = U.addDays(U.today(), 1); ui.cal.sel = tm; ui.cal.month = tm.slice(0, 7); render(); };
  A.notesTab = function (d) { ui.notes = d.t; render(); };
  A.ideaF = function (d) { ui.ideaF = d.f; render(); };
  A.trF = function (d) { ui.trF = d.f; render(); };
  A.res = function (d) { ui.res = +d.n; render(); };
  A.toggleGot = function () { ui.showGot = !ui.showGot; render(); };
  A.toggleDone = function () { ui.showDone = !ui.showDone; render(); };
  A.togglePast = function () { ui.showPast = !ui.showPast; render(); };
  A.toggleArch = function () { ui.showArch = !ui.showArch; render(); };
  A.ideasOf = function (d) { closeAll(); ui.tab = 'notes'; ui.notes = 'ideas'; ui.ideaF = d.id; render(); };
  A.mic = mic;
  A.saveIdea = function () {
    var q = ui.q, body = (q.body || '').trim(), title = (q.title || '').trim();
    if (!title && !body) { toast('Írj vagy mondj be valamit.'); return; }
    if (!title) title = body.split(/\s+/).slice(0, 6).join(' ') + (body.split(/\s+/).length > 6 ? '…' : '');
    if (rec && ui.listening) rec.stop();
    state.ideas.push({ id: U.uid(), title: title, body: body, projectId: q.proj || null, dictated: !!q.dictated, createdAt: Date.now() });
    ui.q = { title: '', body: '', proj: q.proj, dictated: false };
    commit(); toast('Ötlet elmentve.');
  };
  A.saveIdeaEdit = function () {
    var d = ui.sheet.draft, i = state.ideas.find(function (x) { return x.id === ui.sheet.id; });
    if (!i) return;
    i.title = (d.title || '').trim() || i.title; i.body = d.body || ''; i.projectId = d.projectId || null;
    closeSheet(); commit();
  };
  A.delIdea = function () {
    if (!confirm('Biztosan törlöd ezt az ötletet?')) return;
    state.ideas = state.ideas.filter(function (x) { return x.id !== ui.sheet.id; });
    closeSheet(); commit();
  };
  A.saveIdeaCat = function () {
    var d = ui.sheet.draft, name = (d.name || '').trim();
    if (!name) { toast('Adj nevet a kategóriának.'); return; }
    var p = { id: 'p_' + U.uid(), name: name, catId: 'write', kind: 'collection', goal: { type: 'none' }, deadline: null, countdown: false, createdAt: Date.now() };
    if (!Sch.cat(state, 'write')) p.catId = state.categories[0].id;
    state.projects.push(p);
    var target = ui.sheet.target;
    ui.sheet = ui.stack.pop() || null;
    if (target === 'draft' && ui.sheet && ui.sheet.draft) ui.sheet.draft.projectId = p.id;
    else ui.q.proj = p.id;
    commit(); toast('„' + name + '” kategória kész.');
  };
  A.notifyToggle = function () {
    var n = state.settings.notify;
    if (n.on) {
      n.on = false; commit();
      CA.notify.sync(state).then(function () { Store.save(state); render(); });
      toast('Értesítések kikapcsolva. A beütemezetteket töröltem.');
      return;
    }
    if (!n.topic) n.topic = CA.notify.newTopic();
    n.on = true; n.lastError = null; commit(); syncSoon(0);
  };
  A.notifyTest = function () {
    CA.notify.test(state).then(function () { toast('Elküldtem. Pár másodpercen belül meg kell érkeznie.'); })
      .catch(function () { toast('Nem értem el az értesítő szolgáltatást. Van internet?'); });
  };
  A.notifyCopy = function () {
    var t = state.settings.notify.topic;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast('Témanév vágólapra másolva.'); }, function () { toast(t); });
    else toast(t);
  };
  A.cloudConnect = function (d) {
    var url = (d && d.url) || (document.getElementById('cl-url') || {}).value, sec = (d && d.secret) || (document.getElementById('cl-secret') || {}).value;
    ui.cloud = { busy: true }; render();
    CA.sync.connect(url, sec).then(function (r) {
      if (!r.remoteHasData && r.localPristine) { ui.cloud = null; return CA.sync.wait().then(render); }   // üres eszköz, üres felhő: megvárjuk a telefont
      if (!r.remoteHasData) return A.cloudStart({ m: 'local' });                                   // ezen vannak az adatok → fel
      if (r.localPristine) return A.cloudStart({ m: 'cloud' });                                    // új eszköz → letölti
      ui.cloud = { ask: true, savedAt: r.savedAt, device: r.device, remote: r.remote, local: r.local };
      render();
    }).catch(function (e) { ui.cloud = { error: e.message, url: url }; render(); });
  };
  A.cloudCheck = function () {
    CA.sync.checkWaiting().then(function (got) { render(); toast(got ? 'Megjöttek az adatok. Összekapcsolva.' : 'A felhő még üres. Csatlakoztasd előbb a telefont.'); });
  };
  A.cloudCopy = function () {
    var l = CA.sync.link();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(l).then(function () { toast('Link vágólapra másolva. Csak magadnak küldd el!'); }, function () { toast(l); });
    else toast(l);
  };
  A.cloudQR = function () { ui.cloudQR = !ui.cloudQR; render(); };
  A.cloudRestore = function () {
    if (!confirm('Visszaállítod az összekapcsolás előtti adatokat ezen az eszközön? Ezek kerülnek fel a felhőbe is.')) return;
    CA.sync.restoreBackup().then(function (okk) { render(); toast(okk ? 'Visszaállítva.' : 'Nincs mit visszaállítani.'); });
  };
  A.cloudStart = function (d) {
    if (d.m === 'local' && ui.cloud && ui.cloud.ask && !confirm('A felhőben lévő adatokat ennek az eszköznek az adatai írják felül. Folytatod?')) return;
    if (d.m === 'cloud' && ui.cloud && ui.cloud.ask && !confirm('Ennek az eszköznek az adatait a felhőben lévők váltják fel. (Előtte elmentem őket, és a Beállításokban visszaállíthatod.) Folytatod?')) return;
    ui.cloud = { busy: true }; render();
    return CA.sync.start(d.m).then(function (r) {
      ui.cloud = null; render();
      toast(r && r.ok ? 'Összekapcsolva. Innentől minden eszközön ugyanaz látszik.' : 'Összekapcsolva, de a szinkron most nem sikerült. Újrapróbálom.');
    }).catch(function (e) { ui.cloud = { error: e.message }; render(); });
  };
  A.cloudSync = function () {
    CA.sync.sync().then(function (r) { render(); toast(r.ok ? 'Szinkronizálva.' : 'Nem sikerült: ' + (r.error || 'később újrapróbálom')); });
  };
  A.cloudOff = function () {
    if (!confirm('Leválasztod ezt az eszközt? Az adatok itt megmaradnak, csak nem szinkronizál tovább.')) return;
    CA.sync.disconnect().then(function () { ui.cloud = null; render(); });
  };
  A.newsOk = function () { CA.sync.markSeen(state); render(); };
  A.notifyCheck = function () {
    ui.notifyCheck = { loading: true };
    render();
    CA.notify.check(state).then(function (r) { ui.notifyCheck = r; render(); })
      .catch(function () { ui.notifyCheck = { error: true }; render(); });
  };
  A.notifySync = function () {
    CA.notify.sync(state, { force: true }).then(function (r) { Store.save(state); render(); toast(r.ok ? 'Emlékeztetők frissítve.' : 'Nem értem el az értesítő szolgáltatást. Később újrapróbálom.'); });
  };
  function newPlant(name) { return { id: 'w_' + U.uid(), name: name || 'Virágok', every: 7, last: null, start: U.today(), log: [] }; }
  A.waterToggle = function () {
    var w = state.settings.water;
    w.on = !w.on;
    if (w.on && !w.plants.length) w.plants.push(newPlant('Virágok'));
    commit();
  };
  A.waterNotify = function () { state.settings.water.notify = !state.settings.water.notify; commit(); };
  A.waterAdd = function () { state.settings.water.plants.push(newPlant('Új növény')); commit(); };
  A.waterDel = function (d) {
    var w = state.settings.water, p = w.plants.find(function (x) { return x.id === d.id; });
    if (!p || !confirm('Törlöd: ' + p.name + '?')) return;
    w.plants = w.plants.filter(function (x) { return x.id !== d.id; }); commit();
  };
  A.water = function (d) {
    var p = state.settings.water.plants.find(function (x) { return x.id === d.id; }); if (!p) return;
    var t = U.today();
    p.prevLast = p.last; p.last = t;
    p.log = (p.log || []).filter(function (x) { return x !== t; }).concat([t]).slice(-60);
    commit(); toast('Megöntözve. Legközelebb: ' + U.fmtLong(U.addDays(t, Math.max(1, parseInt(p.every, 10) || 7))));
  };
  A.waterUndo = function (d) {
    var p = state.settings.water.plants.find(function (x) { return x.id === d.id; }); if (!p) return;
    var t = U.today();
    p.last = p.prevLast && p.prevLast !== t ? p.prevLast : null;
    p.log = (p.log || []).filter(function (x) { return x !== t; });
    commit();
  };
  A.cycleToggle = function () {
    var c = state.settings.cycle; c.on = !c.on; commit();
  };
  A.cycleUseAvg = function (d) { state.settings.cycle.len = +d.v; commit(); };
  A.periodAdd = function (d) {
    var ps = state.periods = state.periods || [];
    var per = parseInt(state.settings.cycle.period, 10) || 5;
    // ha ugyanannak a menstruációnak a közepén jelöli, a korábbi kezdetet cseréli
    state.periods = ps.filter(function (x) { var g = U.diffDays(x, d.d); return g < 0 || g >= per; });
    state.periods.push(d.d); state.periods.sort();
    commit(); toast('Rögzítve. A következő kezdetet ehhez igazítom.');
  };
  A.periodDel = function (d) { state.periods = (state.periods || []).filter(function (x) { return x !== d.d; }); commit(); };

  A.saveTreasure = function () {
    var d = ui.sheet.draft;
    if (!(d.title || '').trim()) { toast('Adj neki nevet.'); return; }
    var obj = { title: d.title.trim(), type: d.type, buy: (d.buy || '').trim(), link: (d.link || '').trim(), date: d.date || null, got: !!d.got, note: (d.note || '').trim() };
    if (d.id) Object.assign(state.treasures.find(function (x) { return x.id === d.id; }), obj);
    else state.treasures.push(Object.assign({ id: U.uid(), createdAt: Date.now() }, obj));
    closeSheet(); commit(); toast(obj.date ? 'Elmentve. ' + U.cap(U.onDay(obj.date)) + ' szólok.' : 'Elmentve a Kincsesládába.');
  };
  A.saveTcat = function () {
    var d = ui.sheet.draft, name = (d.name || '').trim();
    if (!name) { toast('Adj nevet a kategóriának.'); return; }
    var c = d.id ? state.treasureCats.find(function (x) { return x.id === d.id; }) : null;
    if (c) Object.assign(c, { name: name, kind: d.kind, icon: d.icon });
    else { c = { id: 't_' + U.uid(), name: name, kind: d.kind, icon: d.icon }; state.treasureCats.push(c); }
    var target = ui.sheet.target;
    ui.sheet = ui.stack.pop() || null;
    if (target === 'draft' && ui.sheet && ui.sheet.draft) ui.sheet.draft.type = c.id;
    commit(); toast('„' + name + '” elmentve.');
  };
  A.delTcat = function () {
    var d = ui.sheet.draft;
    var rest = state.treasureCats.filter(function (x) { return x.id !== d.id; });
    var n = state.treasures.filter(function (x) { return x.type === d.id; }).length;
    var to = rest.find(function (x) { return x.id === 'other'; }) || rest[0];
    if (!confirm('Törlöd: ' + d.name + '?' + (n ? ' A ' + n + ' kincse ide kerül: ' + to.name + '.' : ''))) return;
    state.treasures.forEach(function (x) { if (x.type === d.id) x.type = to.id; });
    state.treasureCats = rest;
    if (ui.trF === d.id) ui.trF = 'all';
    closeSheet(); commit();
  };
  A.delTreasure = function () {
    if (!confirm('Biztosan törlöd?')) return;
    state.treasures = state.treasures.filter(function (x) { return x.id !== ui.sheet.draft.id; });
    closeSheet(); commit();
  };
  A.saveWeight = function () {
    var d = ui.sheet.draft, v = U.parseNum(d.v);
    if (v == null || !d.date) { toast('Add meg a napot és a testsúlyt.'); return; }
    (state.metricLogs[d.date] = state.metricLogs[d.date] || {}).m_weight = v;
    closeSheet(); commit(); toast('Mérés elmentve.');
  };
  A.saveEntry = function () {
    var d = ui.sheet.draft;
    if (!(d.title || '').trim()) { toast('Adj neki címet.'); return; }
    var p = Sch.proj(state, d.projectId);
    if (d.mode === 'event') {
      if (!d.date) { toast('Válassz napot.'); return; }
      if (!d.allDay && !d.start) { toast('Add meg, mikor kezdődik.'); return; }
      var ev = d.editId ? state.events.find(function (x) { return x.id === d.editId; }) : { id: U.uid() };
      var endTxt = d.end || U.toInputTime(U.toMin(d.start) + 60);
      if (!d.allDay && U.toMin(endTxt) <= U.toMin(d.start)) endTxt = U.toInputTime(U.toMin(d.start) + 60);
      Object.assign(ev, { title: d.title.trim(), date: d.date, start: d.allDay ? null : d.start, end: d.allDay ? null : endTxt, allDay: !!d.allDay, travel: parseInt(d.travel, 10) || 0, catId: d.catId || (p && p.catId) || null, projectId: d.projectId || null, note: d.note || '', remind: d.remind });
      if (!d.editId) state.events.push(ev);
      Object.keys(d.res || {}).forEach(function (id) { if (d.res[id]) Sch.resolve(state, d.date, id, d.res[id]); });
      closeSheet(); commit(); toast(d.editId ? 'Esemény frissítve.' : 'Bekerült a naptárba: ' + U.fmtLong(d.date));
    } else {
      var est = V.estMinutes(d.estH), due = d.tmode === 'due', some = d.tmode === 'some';
      if (due && !d.due) { toast('Add meg a határidőt.'); return; }
      if (due && !est) { toast('Add meg, mennyi időt szánsz rá.'); return; }
      if (d.tmode === 'day' && !d.date) { toast('Válassz napot, vagy a „Valamikor” lehetőséget.'); return; }
      var t = d.editId ? state.tasks.find(function (x) { return x.id === d.editId; }) : { id: U.uid(), done: false, pushes: 0, spent: 0, createdAt: Date.now() };
      var recur = some || !d.recur || d.recur === 'none' ? { type: 'none' } : { type: d.recur };
      if (recur.type === 'days') recur.n = Math.max(1, parseInt(d.recurN, 10) || 1);
      if (recur.type === 'month') recur.dom = U.parse(due ? d.due : d.date).getDate();
      Object.assign(t, { title: d.title.trim(), note: (d.note || '').trim(), recur: recur, mode: due ? 'due' : 'day', date: due || some ? null : (d.date || null), time: due || some ? null : (d.time || null), due: due ? d.due : null, est: est, chunk: due ? (+d.chunk || 60) : null, projectId: d.projectId || null, catId: (p && p.catId) || d.catId || null, remind: d.remind });
      if (due && t.done && t.spent < t.est) t.done = false;
      if (!d.editId) state.tasks.push(t);
      closeSheet(); commit();
      if (due) {
        var plan = Sch.taskPlan(state, t), keys = Object.keys(plan).sort();
        var inToday = state.days[U.today()] && state.days[U.today()].items.some(function (i) { return i.refId === t.id && !i.done; });
        toast(keys.length || inToday ? 'Ütemezve ' + U.untilDay(t.due) + (keys.length ? ', első alkalom: ' + U.relDay(keys[0]) : ', ma') + '.' : 'Elmentve.');
      } else toast(d.editId ? 'Feladat frissítve.' : (t.date ? 'Feladat elmentve: ' + U.relDay(t.date) + (t.time ? ', ' + t.time + ' (fix időpont)' : '') + '.' : 'Elmentve „valamikor” feladatként. A heti tervezésnél beoszthatod.'));
    }
  };
  A.delEntry = function () {
    var d = ui.sheet.draft;
    if (!confirm('Biztosan törlöd?')) return;
    if (d.mode === 'event') state.events = state.events.filter(function (x) { return x.id !== d.editId; });
    else state.tasks = state.tasks.filter(function (x) { return x.id !== d.editId; });
    closeAll(); commit(); toast('Törölve.');
  };
  A.saveProj = function () {
    var d = ui.sheet.draft;
    if (!(d.name || '').trim()) { toast('Adj nevet a projektnek.'); return; }
    if (!d.catId) { toast('Válassz területet.'); return; }
    var isNew = !d.id;
    var p = isNew ? { id: 'p_' + U.uid(), createdAt: Date.now(), status: 'active', kind: 'goal' } : Sch.proj(state, d.id);
    p.name = d.name.trim(); p.catId = d.catId; p.client = (d.client || '').trim(); p.note = (d.note || '').trim();
    p.goal = { type: d.goalType === 'quantity' ? 'quantity' : 'none', metricId: p.goal && p.goal.metricId || null };
    if (p.goal.type === 'quantity') { p.goal.target = U.parseNum(d.target); p.goal.unit = (d.unit || '').trim(); p.goal.start = U.parseNum(d.start) || 0; }
    p.deadline = d.hasDeadline && d.deadline ? d.deadline : null;
    p.countdown = !!(p.deadline && d.countdown);
    // a projekt területe a feladataira is átszáll
    state.tasks.forEach(function (x) { if (x.projectId === p.id) x.catId = p.catId; });
    var firstAct = state.activities.find(function (a) { return a.projectId === p.id; });
    var m = d.metricId ? state.metrics.find(function (x) { return x.id === d.metricId; }) : null;
    if (d.metricOn) {
      if (!m) { m = { id: 'm_' + U.uid(), projectId: p.id, mode: 'daily', doneWhen: 'any', projectMetric: true }; state.metrics.push(m); }
      m.name = (d.metricName || '').trim() || p.name; m.unit = (d.metricUnit || '').trim(); m.target = U.parseNum(d.metricTarget);
      if (!m.activityId) m.activityId = firstAct ? firstAct.id : null;
      if (p.goal.type === 'quantity') p.goal.metricId = m.id;
    } else if (m) {
      state.metrics = state.metrics.filter(function (x) { return x.id !== m.id; });
      if (p.goal.metricId === m.id) p.goal.metricId = null;
    }
    if (isNew) state.projects.push(p);
    ui.stack = []; ui.sheet = { type: 'proj', id: p.id, month: U.today().slice(0, 7) };
    commit(); toast(isNew ? 'Projekt kész. Vedd fel a feladatait és a rendszeres teendőit.' : 'Változások elmentve.');
  };
  A.saveAct = function () {
    var a = ui.sheet.draft, t = U.today();
    if (!(a.title || '').trim()) { toast('Adj nevet a teendőnek.'); return; }
    if (!a.projectId || !Sch.proj(state, a.projectId)) { toast('Válaszd ki, melyik projekthez tartozik.'); return; }
    var ex = a.id ? Sch.act(state, a.id) : null;
    var sched = { type: a.type, days: a.days.slice(), n: Math.max(2, parseInt(a.n, 10) || 2), quota: Math.max(1, parseInt(a.quota, 10) || 1) };
    if (a.type === 'every') sched.anchor = ex && ex.sched.type === 'every' && ex.sched.anchor ? ex.sched.anchor : t;
    var obj = ex || { id: 'a_' + U.uid(), startDate: t };
    obj.projectId = a.projectId;
    var wasPaused = !!(ex && ex.paused);
    Object.assign(obj, { title: a.title.trim(), sched: sched, time: a.time || null, dur: Math.max(5, parseInt(a.dur, 10) || 30), important: !!a.important, habit: !!a.habit, log: !!a.log });
    if (ex) { obj.paused = !!a.paused; if (a.paused) obj.pausedBy = 'user'; else delete obj.pausedBy; }
    if (!Sch.projActive(state, obj.projectId)) { obj.paused = true; obj.pausedBy = obj.pausedBy || 'proj'; }
    if (!ex) state.activities.push(obj);
    if (obj.paused && !wasPaused) { var r = {}; r[obj.id] = 1; removeActsFromDays(r); }
    var mm = state.metrics.find(function (m) { return m.projectId === obj.projectId && m.projectMetric && !m.activityId; });
    if (mm) mm.activityId = obj.id;
    closeSheet(); commit();
    if (!ex && !obj.paused && Sch.isDue(state, obj, t) && state.days[t] && !state.days[t].items.some(function (i) { return i.refId === obj.id; })) toast('Holnaptól ott lesz a napodban.', 'addToday', obj.id, 'Mára is');
    else toast(ex ? 'Elmentve.' : 'Rendszeres teendő kész.');
  };
  A.delAct = function () {
    var a = ui.sheet.draft;
    if (!confirm('Törlöd: ' + a.title + '? A sorozata is elvész.')) return;
    var r = {}; r[a.id] = 1; removeActsFromDays(r);
    state.activities = state.activities.filter(function (x) { return x.id !== a.id; });
    state.metrics.forEach(function (m) { if (m.activityId === a.id) m.activityId = null; });
    closeSheet(); commit(); toast('Törölve.');
  };
  A.delProj = function (d) {
    var p = Sch.proj(state, d.id); if (!p) return;
    var nT = state.tasks.filter(function (x) { return x.projectId === p.id; }).length, nL = state.log.filter(function (x) { return x.projectId === p.id; }).length;
    if (!confirm('Véglegesen törlöd: ' + p.name + '?\n\nTörlődik vele ' + nT + ' feladat, a rendszeres teendői és ' + nL + ' naplóbejegyzés. Az események és ötletek projekt nélkül megmaradnak.\n\nHa csak elrejtenéd, válaszd inkább az Archiválást.')) return;
    var removed = {}, gone = {};
    state.activities = state.activities.filter(function (a) { if (a.projectId === p.id) { removed[a.id] = 1; return false; } return true; });
    removeActsFromDays(removed);
    state.tasks = state.tasks.filter(function (x) { if (x.projectId === p.id) { gone[x.id] = 1; return false; } return true; });
    removeProjFromDays(p.id);
    state.log = state.log.filter(function (x) { return x.projectId !== p.id; });
    state.metrics = state.metrics.filter(function (m) { return m.projectId !== p.id; });
    ['events', 'ideas'].forEach(function (k) { state[k].forEach(function (x) { if (x.projectId === p.id) x.projectId = null; }); });
    state.projects = state.projects.filter(function (x) { return x.id !== p.id; });
    closeAll(); commit(); toast('Projekt törölve.');
  };
  A.archiveProj = function (d) {
    var p = Sch.proj(state, d.id); if (!p) return;
    p.archived = !p.archived;
    setProjActive(p, Sch.projState(p) === 'active');
    closeAll(); commit(); toast(p.archived ? 'Archiválva. A Projektek alján találod.' : 'Visszaállítva.');
  };
  A.closeProj = function (d) {
    var p = Sch.proj(state, d.id); if (!p) return;
    if (p.status === 'closed') {
      p.status = 'active'; p.closedAt = null; setProjActive(p, !p.archived);
      commit(); toast('Újranyitva.'); return;
    }
    var open = state.tasks.filter(function (x) { return x.projectId === p.id && !x.done; }).length;
    if (!confirm('Lezárod: ' + p.name + '?' + (open ? '\n\n' + open + ' nyitott feladata van; ezek nem kerülnek többé a napodba (újranyitással visszajönnek).' : '') + '\n\nA napló megmarad.')) return;
    p.status = 'closed'; p.closedAt = U.today(); setProjActive(p, false);
    closeAll(); commit(); toast('Lezárva. Gratulálok!');
  };
  A.saveCat = function () {
    var d = ui.sheet.draft;
    if (!(d.name || '').trim()) { toast('Adj nevet a kategóriának.'); return; }
    var c = { id: 'c_' + U.uid(), name: d.name.trim(), color: d.color, icon: d.icon || 'dot' };
    state.categories.push(c);
    ui.sheet = ui.stack.pop() || null;
    if (ui.sheet && ui.sheet.draft && 'catId' in ui.sheet.draft) ui.sheet.draft.catId = c.id;
    commit();
  };
  A.catIconSet = function (d) { var c = Sch.cat(state, d.id); if (c) { c.icon = d.k; if (!d.stay) closeSheet(); commit(); } };
  A.gridTap = function (d, el, e) {
    var r = el.getBoundingClientRect(), y = (e && e.clientY != null ? e.clientY : r.top) - r.top;
    var m = Math.floor((+d.lo + y / V.PXM) / 15) * 15;
    m = Math.max(0, Math.min(24 * 60 - 15, m));
    openSheet('entry', { mode: 'task', date: d.date, time: U.toInputTime(m) });
  };
  A.delArea = function (d) {
    var c = Sch.cat(state, d.id); if (!c) return;
    var others = state.categories.filter(function (x) { return x.id !== c.id; });
    if (!others.length) return;
    var ps = state.projects.filter(function (p) { return p.catId === c.id; });
    var to = Sch.cat(state, (document.getElementById('ar-to') || {}).value) || others[0];
    if (d.how === 'all') {
      if (!confirm('Törlöd a(z) ' + c.name + ' területet és a hozzá tartozó ' + ps.length + ' projektet, a feladataikkal, rendszeres teendőikkel és naplójukkal együtt? Ez nem vonható vissza.')) return;
      if (!confirm('Biztosan? A projekt nélküli feladatok és események megmaradnak, terület nélkül.')) return;
      ps.forEach(function (p) {
        var removed = {};
        state.activities = state.activities.filter(function (a) { if (a.projectId === p.id) { removed[a.id] = 1; return false; } return true; });
        removeActsFromDays(removed);
        state.tasks = state.tasks.filter(function (x) { return x.projectId !== p.id; });
        removeProjFromDays(p.id);
        state.log = state.log.filter(function (x) { return x.projectId !== p.id; });
        state.metrics = state.metrics.filter(function (m) { return m.projectId !== p.id; });
        ['events', 'ideas'].forEach(function (k) { state[k].forEach(function (x) { if (x.projectId === p.id) x.projectId = null; }); });
      });
      state.projects = state.projects.filter(function (p) { return p.catId !== c.id; });
      ['tasks', 'events'].forEach(function (k) { state[k].forEach(function (x) { if (x.catId === c.id) x.catId = null; }); });
    } else {
      if (!confirm('Törlöd a(z) ' + c.name + ' területet?' + (ps.length ? ' A ' + ps.length + ' projektje ide kerül: ' + to.name + '.' : ''))) return;
      ps.forEach(function (p) { p.catId = to.id; });
      ['tasks', 'events'].forEach(function (k) { state[k].forEach(function (x) { if (x.catId === c.id) x.catId = to.id; }); });
      Object.keys(state.days).forEach(function (dd) { state.days[dd].items.forEach(function (i) { if (i.catId === c.id) i.catId = to.id; }); });
    }
    state.categories = others;
    closeAll(); commit(); toast('Terület törölve.');
  };
  A.catColor = function (d) { var c = Sch.cat(state, d.id); if (c) { c.color = d.c; commit(); } };
  A.screenOk = function (d) { var day = state.days[U.today()]; if (day) { day.screenOk = d.v === '1'; commit(); } };
  A.closeDay = function () {
    var day = state.days[U.today()]; if (day) day.closed = true;
    closeAll(); commit(); toast('Jó éjszakát.');
  };
  A.backup = doBackup;
  A.update = function () { if (ui.update) ui.update.postMessage({ type: 'skip' }); };
  A.resetAll = function () {
    if (!confirm('Minden adatot törölsz ezen a telefonon. Előtte érdemes mentést készíteni. Folytatod?')) return;
    if (!confirm('Biztosan? Ez nem vonható vissza.')) return;
    state = Store.seed(); Store.saveNow(state); ui.day = null; closeAll(); ensureToday(); ui.tab = 'ma'; render();
  };

  /* ---------- Változásfigyelők ---------- */
  var CH = {};
  CH.metric = function (el) {
    var d = el.dataset, v = U.parseNum(el.value);
    var logs = state.metricLogs[d.date] = state.metricLogs[d.date] || {};
    if (v == null) delete logs[d.id]; else logs[d.id] = v;
    var m = state.metrics.find(function (x) { return x.id === d.id; });
    if (m) metricAutoDone(m, v, d.date);
    commit();
  };
  CH.entryProj = function (el) {
    var d = ui.sheet && ui.sheet.draft; if (!d) return;
    d.projectId = el.value; var p = Sch.proj(state, el.value);
    if (p) d.catId = p.catId;
    render();
  };
  CH.remind = function (el) { if (ui.sheet && ui.sheet.draft) { ui.sheet.draft.remind = CA.notify.parseRemind(el.value); } };
  CH.setting = function (el) {
    var k = el.dataset.k;
    state.settings[k] = k === 'weighDay' ? parseInt(el.value, 10) : el.value;
    commit();
  };
  CH.waterSet = function (el) {
    var p = state.settings.water.plants.find(function (x) { return x.id === el.dataset.id; }); if (!p) return;
    var k = el.dataset.k, v = el.value;
    if (k === 'name') { if (!v.trim()) return; p.name = v.trim(); }
    else if (k === 'every') { var n = parseInt(v, 10); if (!n) return; p.every = Math.max(1, Math.min(90, n)); }
    else if (k === 'last') { p.last = v || null; if (v) p.log = (p.log || []).filter(function (x) { return x !== v; }).concat([v]).slice(-60); }
    commit();
  };
  CH.cloudDevice = function (el) { if (el.value.trim()) { CA.sync.setDevice(el.value.trim()); render(); } };
  CH.cycle = function (el) {
    var n = parseInt(el.value, 10);
    if (!n) return;
    if (el.dataset.k === 'len') n = Math.max(15, Math.min(60, n));
    else n = Math.max(1, Math.min(14, n));
    state.settings.cycle[el.dataset.k] = n; commit();
  };
  CH.periodLast = function (el) {
    if (!el.value) return;
    if ((state.periods || []).indexOf(el.value) < 0) A.periodAdd({ d: el.value }); else commit();
  };
  CH.catName = function (el) { var c = Sch.cat(state, el.dataset.id); if (c && el.value.trim()) { c.name = el.value.trim(); commit(); } };
  CH.import = function (el) {
    var f = el.files && el.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var s = Store.parseImport(r.result);
        if (!confirm('A mentés felülírja a mostani adatokat ezen a telefonon. Folytatod?')) return;
        state = s; Store.saveNow(state); ui.day = null; closeAll(); ensureToday(); ui.tab = 'ma'; render(); toast('Visszaállítva a mentésből.');
      } catch (e) { toast(e.message && /Callan/.test(e.message) ? e.message : 'Ezt a fájlt nem tudom beolvasni. Callan-mentést válassz.'); }
    };
    r.readAsText(f);
  };

  function bind() {
    root.addEventListener('click', function (e) {
      var el = e.target.closest('[data-a]');
      if (!el || !root.contains(el)) return;
      var fn = A[el.dataset.a];
      if (fn) { e.preventDefault(); fn(el.dataset, el, e); }
    });
    root.addEventListener('input', function (e) {
      var el = e.target;
      if (el.value === '__new' && el.tagName === 'SELECT') {
        var prev = el.dataset.bind ? getPath(ui.sheet.draft, el.dataset.bind) : getPath(ui, el.dataset.bindui);
        el.value = prev || '';
        openSheet('ideaCat', { target: el.dataset.bind ? 'draft' : 'q' });
        return;
      }
      if (el.dataset.bind && ui.sheet && ui.sheet.draft) setPath(ui.sheet.draft, el.dataset.bind, el.value);
      else if (el.dataset.bindui) setPath(ui, el.dataset.bindui, el.value);
    });
    root.addEventListener('change', function (e) {
      var el = e.target;
      if (el.value === '__new') return;
      if (el.dataset.change && CH[el.dataset.change]) CH[el.dataset.change](el);
      else if (el.dataset.rerender) {
        if (el.dataset.bind && ui.sheet && ui.sheet.draft) setPath(ui.sheet.draft, el.dataset.bind, el.value);
        render();
      }
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('num-input')) e.target.blur();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && ui.sheet) { closeSheet(); return; }
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || ui.sheet || isTyping() || e.altKey || e.ctrlKey || e.metaKey) return;
      if (!root.classList.contains('desk')) return;
      e.preventDefault();
      deskMove(e.key === 'ArrowLeft' ? -1 : 1);
    });
    var rsT = null, wasDesk = null;
    window.addEventListener('resize', function () {
      clearTimeout(rsT);
      rsT = setTimeout(function () {
        var dk = deskInfo();
        if (dk || wasDesk) { if (!isTyping()) render(); }
        wasDesk = !!dk;
      }, 120);
    });
    // Asztalon a képernyőre kattintás azt teszi aktuálissá (a fejlécben kiemelve).
    root.addEventListener('pointerdown', function (e) {
      var p = e.target.closest && e.target.closest('.pane');
      if (!p || p.dataset.tab === ui.tab) return;
      ui.tab = p.dataset.tab;
      Array.prototype.forEach.call(root.querySelectorAll('.pane'), function (x) { x.classList.toggle('cur', x === p); });
      Array.prototype.forEach.call(root.querySelectorAll('.dpill'), function (b) { var on = b.dataset.t === ui.tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    });
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (reloading) return; reloading = true; Store.flush(state).then(function () { location.reload(); }); });
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      function ready(w) { ui.update = w; render(); }
      if (reg.waiting && navigator.serviceWorker.controller) ready(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', function () { if (w.state === 'installed' && navigator.serviceWorker.controller) ready(w); });
      });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) reg.update().catch(function () { }); });
    }).catch(function () { /* helyi fájlként megnyitva nincs service worker */ });
  }

  function tick() {
    ensureToday();
    var dk = deskInfo(), maVis = dk ? dk.start === 0 : ui.tab === 'ma';
    if (!ui.sheet && maVis && !isTyping()) render();
  }

  function init() {
    root = document.getElementById('app');
    Store.load().then(function (s) {
      state = s;
      CA._state = function () { return state; };
      ensureToday();
      render();
      bind();
      Store.persist().then(function (p) { ui.persisted = !!p; });
      registerSW();
      CA.sync.init({
        getState: function () { return state; },
        setState: function (s, info) {
          state = s; ui.day = null; ensureToday();
          Store.save(state);
          if (!isTyping()) render();
          syncSoon();
        },
        isBusy: function () { return isTyping(); },
        onChange: function () { if (ui.sheet && ui.sheet.type === 'settings') render(); }
      }).then(function () {
        // Csatlakozó link (QR-kódból vagy üzenetből): #callan-sync=…&k=…
        var lk = CA.sync.parseLink(location.hash);
        if (lk) {
          try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
          var c0 = CA.sync.cfg();
          if (!(c0 && c0.connected)) { openSheet('settings'); A.cloudConnect(lk); return; }
        }
        var c1 = CA.sync.cfg();
        if (c1 && c1.waiting) CA.sync.checkWaiting().then(function (got) { if (got) render(); });
        cloudSoon(300);
      });
      setInterval(function () {
        if (document.hidden) return;
        var c = CA.sync.cfg();
        if (c && c.waiting) CA.sync.checkWaiting().then(function (got) { if (got) { render(); toast('Megjöttek az adatok. Összekapcsolva.'); } });
        else cloudSoon(0);
      }, 2 * 60000);
      setInterval(tick, 60000);
      setInterval(function () { syncSoon(0); }, 15 * 60000);
      syncSoon(1500);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) { Store.flush(state); syncNow(); cloudSoon(0); }
        else { ensureToday(); if (!isTyping()) render(); syncSoon(800); cloudSoon(500); }
      });
      window.addEventListener('pagehide', function () { Store.flush(state); syncNow(); });
    });
  }
  CA.start = init;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
