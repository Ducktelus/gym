// Daten: { plans: [{ id, name, exercises: [{ id, name, note, sets, reps, weight, log: [{ t, sets, reps, weight }] }] }] }
const KEY = 'gym';
const STALL_DAYS = 28; // so lange ohne Änderung = festgefahren (Fortschritts-Seite)
const D = 864e5;
let db = load();
const app = document.getElementById('app');
// UI-Zustand der Plan-Seite. flash/pop/rise steuern einmalige Animationen beim nächsten Rendern.
let mode = 'view', selected = new Set(), suppressClick = false, flash = {}, popId = null, rise = false;

const svg = (d, w = 22) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  back: svg('<path d="M15 5l-7 7 7 7"/>', 26),
  next: svg('<path d="M9 5l7 7-7 7"/>', 18),
  chart: svg('<path d="M4 19h16"/><path d="M5 15l4-5 4 3 6-7"/>'),
  dots: svg('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
  note: svg('<path d="M5 4h14v11l-5 5H5z"/><path d="M9 9h6M9 13h4"/>', 18),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 16),
  grip: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>',
};

function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.plans)) return d; } catch {}
  return { plans: [] };
}
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const r1 = n => Math.round(n * 10) / 10;
const kg = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1, useGrouping: false });
const signed = (n, unit) => `${n > 0 ? '+' : ''}${kg(n)}${unit}`;
const num = s => Number(String(s).trim().replace(',', '.'));
const day = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// Score = geschätztes Maximalgewicht für 1 Wiederholung (Epley). Steigt mit Gewicht und Wdh,
// und „Wdh hoch, dann Gewicht hoch und Wdh zurück“ zählt trotzdem als Fortschritt.
// ponytail: bei 0 kg (Körpergewicht) ist der Score 0; eigene Formel, falls solche Übungen dazukommen.
const score = e => e.weight * (1 + e.reps / 30);
const same = (a, b) => a.sets === b.sets && a.reps === b.reps && a.weight === b.weight;
const back = href => `<a class="back icon" href="${href}" aria-label="Zurück">${I.back}</a>`;

// Werte setzen und Änderung protokollieren. Pro Tag bleibt ein Eintrag (dreimal +1 kg = eine Änderung).
function setVals(ex, sets, reps, weight, now = Date.now()) {
  const next = { t: now, sets, reps, weight };
  if (ex.log.length && same(ex, next)) return;
  Object.assign(ex, { sets, reps, weight });
  const log = ex.log;
  if (log.length > 1 && day(log[log.length - 1].t) === day(now)) log.pop();
  const prev = log[log.length - 1];
  if (!prev || !same(prev, next)) log.push(next);
}

function route() {
  const [, page, a, b] = location.hash.split('/');
  const plan = db.plans.find(p => p.id === a);
  if (page === 'plan' && plan) return planPage(plan);
  if (page === 'ex' && plan) return exPage(plan, plan.exercises.find(e => e.id === b));
  if (page === 'fortschritt') return progressPage();
  homePage();
}

// Seitenwechsel: tiefer = von rechts herein, zurück = nach rechts hinaus (View Transitions).
const depth = h => { const p = h.split('/')[1]; return p === 'ex' ? 2 : p ? 1 : 0; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let lastHash = location.hash;
addEventListener('hashchange', () => {
  mode = 'view'; selected.clear();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  const dir = depth(location.hash) >= depth(lastHash) ? 'forward' : 'back';
  lastHash = location.hash;
  if (!document.startViewTransition || calm.matches) return route();
  document.documentElement.dataset.dir = dir;
  document.startViewTransition(route);
});

// Langer Druck wie in der Galerie: die Zeile gibt beim Halten nach, nach 450 ms rastet die Aktion ein.
function longPress(el, fire, skip = () => false) {
  let timer, x0, y0;
  const stop = () => { timer = clearTimeout(timer); el.classList.remove('pressing'); };
  el.addEventListener('pointerdown', e => {
    suppressClick = false;
    if (skip(e)) return;
    x0 = e.clientX; y0 = e.clientY;
    el.classList.add('pressing');
    timer = setTimeout(() => { stop(); suppressClick = true; navigator.vibrate?.(20); fire(); }, 450);
  });
  el.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => el.addEventListener(t, stop));
  el.oncontextmenu = e => e.preventDefault();
}
const tapped = () => { const ok = !suppressClick; suppressClick = false; return ok; };

// Menü von unten. setup(dialog, close) hängt die Aktionen an.
function sheet(html, setup) {
  const d = document.createElement('dialog');
  d.className = 'sheet';
  d.innerHTML = `<div class="in"><div class="handle"></div>${html}</div>`;
  const close = () => {
    if (d.classList.contains('out')) return;
    d.classList.add('out');
    d.addEventListener('animationend', () => d.close(), { once: true });
    setTimeout(() => d.close(), 340); // falls keine Animation läuft (gedrosselt, Energiesparen)
  };
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  d.onclick = e => e.target === d && close();
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
  setup?.(d, close);
}

function homePage() {
  const any = db.plans.some(p => p.exercises.length);
  app.innerHTML = `
    <header><h1>Trainingspläne</h1>
      ${any ? `<a class="icon" href="#/fortschritt" aria-label="Fortschritt">${I.chart}</a>` : ''}
      <button class="icon" popovertarget="menu" aria-label="Menü">${I.dots}</button>
      <div id="menu" class="menu" popover>
        <button id="exp">Sicherung exportieren</button>
        <label>Sicherung importieren<input id="imp" type="file" accept=".json,application/json" hidden></label>
      </div>
    </header>
    <main>
      <ul class="list" id="plans">${db.plans.map(p => `
        <li class="tap" data-id="${p.id}"><span class="name">${esc(p.name)}</span>
          <span class="val">${p.exercises.length} Übungen</span><span class="chev">${I.next}</span></li>`).join('')}
      </ul>
      ${db.plans.length ? '<p class="hint">Lange drücken zum Umbenennen oder Löschen</p>' : '<p class="empty">Noch kein Plan. Leg unten einen an.</p>'}
      <form class="add" id="add"><input name="n" placeholder="Neuer Plan, z. B. Beine" required enterkeyhint="done"><button class="primary" aria-label="Plan anlegen">+</button></form>
    </main>`;
  app.querySelectorAll('#plans li').forEach(li => {
    const plan = db.plans.find(p => p.id === li.dataset.id);
    longPress(li, () => planSheet(plan));
    li.onclick = () => tapped() && (location.hash = `#/plan/${plan.id}`);
  });
  app.querySelector('#add').onsubmit = e => {
    e.preventDefault();
    const n = e.target.n.value.trim();
    if (!n) return;
    db.plans.push({ id: uid(), name: n, exercises: [] });
    save(); homePage();
  };
  const menu = app.querySelector('#menu');
  app.querySelector('#exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
    a.download = `gym-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    menu.hidePopover();
  };
  app.querySelector('#imp').onchange = async e => {
    const f = e.target.files[0];
    menu.hidePopover();
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.plans)) throw 0;
      if (!confirm(`${d.plans.length} Pläne importieren? Die aktuellen Daten werden ersetzt.`)) return;
      db = d; save(); homePage();
    } catch { alert('Das ist keine gültige Sicherungsdatei.'); }
  };
}

function planSheet(plan) {
  const n = plan.exercises.length;
  sheet(`<h3 tabindex="-1" autofocus>${esc(plan.name)}</h3>
    <form class="add" id="rn"><input name="n" value="${esc(plan.name)}" required aria-label="Name des Plans" enterkeyhint="done"><button class="primary">Umbenennen</button></form>
    <button class="danger wide" id="pd">Plan löschen</button>`, (d, close) => {
    d.querySelector('#rn').onsubmit = e => {
      e.preventDefault();
      const name = e.target.n.value.trim();
      if (!name) return;
      plan.name = name; save(); close(); homePage();
    };
    const del = d.querySelector('#pd');
    del.onclick = () => {
      if (!del.classList.contains('armed')) {
        del.classList.add('armed');
        del.textContent = n ? `Wirklich löschen? ${n} Übung${n > 1 ? 'en' : ''} samt Verlauf` : 'Wirklich löschen?';
        return;
      }
      db.plans = db.plans.filter(p => p !== plan); save(); close(); homePage();
    };
  });
}

function planPage(plan) {
  const exs = plan.exercises, sel = mode === 'select';
  const cell = (ex, k, v) => `<i class="n${flash[ex.id]?.k === k ? ` bump-${flash[ex.id].dir}` : ''}">${v}</i>`;
  app.innerHTML = `
    <header>${back('#/')}<h1>${esc(plan.name)}</h1></header>
    <main>
      <ul class="list" id="exs">${exs.map(ex => `
        <li class="ex${selected.has(ex.id) ? ' sel' : ''}${flash[ex.id] ? ` flash-${flash[ex.id].dir}` : ''}" data-id="${ex.id}">
          ${sel ? `<span class="check${popId === ex.id ? ' pop' : ''}">${I.check}</span>` : `<span class="grip" aria-label="Verschieben">${I.grip}</span>`}
          <span class="name">${esc(ex.name)}</span>
          ${ex.note ? `<button class="icon note" aria-label="Notiz anzeigen">${I.note}</button>` : ''}
          <span class="val"><b>${ex.sets} × ${cell(ex, 'r', ex.reps)}</b> · <b>${cell(ex, 'w', kg(ex.weight))}</b> kg</span>
        </li>`).join('')}
      </ul>
      ${!exs.length ? '<p class="empty">Noch keine Übungen.</p>' : sel ? '' : '<p class="hint">Lange drücken zum Auswählen · am Griff ziehen zum Verschieben</p>'}
    </main>
    ${sel ? `<div class="bar${rise ? ' rise' : ''}">
      <div class="info"><span>${selected.size} von ${exs.length} markiert · <a href="#" id="all">${selected.size === exs.length ? 'keine' : 'alle'}</a></span><button id="done">Fertig</button></div>
      ${['0,-1|−1 kg', '0,1|+1 kg', '-1,0|−1 Wdh', '1,0|+1 Wdh'].map(s => s.split('|')).map(([d, l]) =>
        `<button data-d="${d}" ${selected.size ? '' : 'disabled'}>${l}</button>`).join('')}</div>`
    : `<div class="bar"><a class="btn primary" href="#/ex/${plan.id}/neu">+ Übung</a></div>`}`;
  flash = {}; popId = null; rise = false;

  const rerender = () => planPage(plan);
  app.querySelector('#done')?.addEventListener('click', () => { mode = 'view'; selected.clear(); rerender(); });
  const ul = app.querySelector('#exs');
  ul.querySelectorAll('li').forEach(li => {
    const ex = exs.find(x => x.id === li.dataset.id);
    longPress(li, () => {
      if (!sel) rise = true;
      mode = 'select'; selected.add(ex.id); popId = ex.id; rerender();
    }, e => sel || e.target.closest('.grip, .note'));
    li.onclick = e => {
      if (!tapped() || e.target.closest('.grip')) return;
      if (e.target.closest('.note')) return showNote(ex);
      if (!sel) return void (location.hash = `#/ex/${plan.id}/${ex.id}`);
      selected.has(ex.id) ? selected.delete(ex.id) : (selected.add(ex.id), popId = ex.id);
      rerender();
    };
  });
  if (!sel) dragSort(ul, exs, () => { save(); rerender(); });
  app.querySelector('#all')?.addEventListener('click', e => {
    e.preventDefault();
    selected = selected.size === exs.length ? new Set() : new Set(exs.map(x => x.id));
    rerender();
  });
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
    const [dr, dk] = b.dataset.d.split(',').map(Number);
    for (const ex of exs) if (selected.has(ex.id)) {
      const before = dr ? ex.reps : ex.weight;
      setVals(ex, ex.sets, Math.max(1, ex.reps + dr), Math.max(0, r1(ex.weight + dk)));
      if ((dr ? ex.reps : ex.weight) !== before) flash[ex.id] = { k: dr ? 'r' : 'w', dir: dr + dk > 0 ? 'up' : 'down' };
    }
    save(); rerender();
  });
}

// Am Griff ziehen: die Zeile hebt sich an und folgt dem Finger, die anderen rücken nach.
// ponytail: kein Auto-Scroll und gleich hohe Zeilen angenommen; reicht für Pläne, die auf einen Bildschirm passen.
function dragSort(ul, list, done) {
  ul.querySelectorAll('.grip').forEach(g => g.onpointerdown = e => {
    e.preventDefault();
    const li = g.closest('li'), items = [...ul.children], from = items.indexOf(li);
    const h = li.offsetHeight + parseFloat(getComputedStyle(li).marginBottom), y0 = e.clientY;
    let to = from;
    g.setPointerCapture(e.pointerId);
    li.classList.add('drag');
    li.style.transform = 'scale(1.02)';
    g.onpointermove = ev => {
      const dy = ev.clientY - y0;
      to = Math.max(0, Math.min(items.length - 1, from + Math.round(dy / h)));
      li.style.transform = `translateY(${dy}px) scale(1.02)`;
      items.forEach((it, i) => {
        if (it !== li) it.style.transform = i > from && i <= to ? `translateY(${-h}px)` : i < from && i >= to ? `translateY(${h}px)` : '';
      });
    };
    g.onpointerup = g.onpointercancel = () => {
      g.onpointermove = g.onpointerup = g.onpointercancel = null;
      if (to !== from) list.splice(to, 0, list.splice(from, 1)[0]);
      done();
    };
  });
}

function showNote(ex) {
  sheet(`<h3 tabindex="-1" autofocus>${esc(ex.name)}</h3><p class="note-text">${esc(ex.note)}</p><button class="primary wide" id="ok">OK</button>`,
    (d, close) => d.querySelector('#ok').onclick = close);
}

function exPage(plan, ex) {
  const isNew = !ex;
  const v = ex || { name: '', note: '', sets: 3, reps: 10, weight: '' };
  app.innerHTML = `
    <header>${back(`#/plan/${plan.id}`)}<h1>${isNew ? 'Neue Übung' : esc(v.name)}</h1></header>
    <main>
      <form id="f">
        <label for="n">Übung / Maschine</label><input id="n" name="n" value="${esc(v.name)}" required placeholder="z. B. Butterfly">
        <div class="grid">
          <div><label for="s">Sätze</label><input id="s" name="s" type="number" inputmode="numeric" min="1" step="1" required value="${v.sets}"></div>
          <div><label for="r">Wdh</label><input id="r" name="r" type="number" inputmode="numeric" min="1" step="1" required value="${v.reps}"></div>
          <div><label for="w">Gewicht kg</label><input id="w" name="w" inputmode="decimal" pattern="\\d{1,4}([.,]\\d)?" required placeholder="0" value="${v.weight === '' ? '' : kg(v.weight)}"></div>
        </div>
        <label for="no">Notiz</label><textarea id="no" name="no" rows="2" placeholder="z. B. Sitz 4, Lehne 2, enger Griff">${esc(v.note || '')}</textarea>
        ${isNew ? '' : '<div class="actions"><button type="button" id="del" class="danger">Übung löschen</button></div>'}
      </form>
      ${isNew ? '' : stats(ex)}
    </main>
    <div class="bar"><button class="primary" form="f">Speichern</button></div>`;
  app.querySelector('#f').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const target = ex || { id: uid(), log: [] };
    target.name = f.n.value.trim();
    target.note = f.no.value.trim();
    setVals(target, num(f.s.value), num(f.r.value), r1(num(f.w.value)));
    if (isNew) plan.exercises.push(target);
    save(); location.hash = `#/plan/${plan.id}`;
  };
  app.querySelector('#del')?.addEventListener('click', () => {
    if (!confirm(`„${ex.name}“ und ihren Verlauf löschen?`)) return;
    plan.exercises = plan.exercises.filter(x => x !== ex); save(); location.hash = `#/plan/${plan.id}`;
  });
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const log = ex.log, i = +b.dataset.del, isLast = i === log.length - 1;
    const prev = isLast ? log[i - 1] : null;
    if (!confirm(`Eintrag vom ${day(log[i].t)} löschen?` +
      (prev ? `\nDie aktuellen Werte gehen zurück auf ${prev.sets} × ${prev.reps} · ${kg(prev.weight)} kg.` : ''))) return;
    log.splice(i, 1);
    const last = log[log.length - 1];
    Object.assign(ex, { sets: last.sets, reps: last.reps, weight: last.weight });
    save(); exPage(plan, ex);
  });
}

function stats(ex) {
  const log = ex.log;
  const change = (a, b, key, label, unit = '') => a[key] === b[key] ? '' :
    `<span class="${b[key] > a[key] ? 'up' : 'down'}">${label}${kg(a[key])} → ${kg(b[key])}${unit}</span>`;
  const items = log.map((e, i) => {
    const p = log[i - 1];
    const text = p ? [change(p, e, 'weight', '', ' kg'), change(p, e, 'reps', 'Wdh '), change(p, e, 'sets', 'Sätze ')].filter(Boolean).join(' · ')
      : `Start: ${e.sets} × ${e.reps} · ${kg(e.weight)} kg`;
    const del = log.length > 1 ? `<button class="icon" data-del="${i}" aria-label="Eintrag vom ${day(e.t)} löschen">${I.x}</button>` : '';
    return `<li><time>${day(e.t)}</time><span class="name">${text}</span>${del}</li>`;
  }).reverse().join('');
  return `<h2>Verlauf</h2>
    ${log.length > 1 ? chart(log, score, 'Score') : ''}
    <ul class="log">${items}</ul>`;
}

function progressPage() {
  const now = Date.now();
  const row = (p, ex) => {
    const first = ex.log[0], last = ex.log[ex.log.length - 1];
    const dw = r1(ex.weight - first.weight), dr = ex.reps - first.reps;
    const ds = score(first) > 0 ? Math.round((score(ex) / score(first) - 1) * 100) : 0;
    const gain = [ds ? `<span class="${ds > 0 ? 'up' : 'down'}">Score ${signed(ds, ' %')}</span>` : '',
      dw ? `<span class="${dw > 0 ? 'up' : 'down'}">${signed(dw, ' kg')}</span>` : '',
      dr ? `<span class="${dr > 0 ? 'up' : 'down'}">${signed(dr, ' Wdh')}</span>` : ''].filter(Boolean).join(' · ') || 'noch keine Steigerung';
    const days = Math.floor((now - last.t) / D);
    const when = days >= STALL_DAYS ? `<span class="stall">seit ${Math.floor(days / 7)} Wochen gleich</span>`
      : days < 1 ? 'heute geändert' : `vor ${days} Tag${days > 1 ? 'en' : ''}`;
    return `<li><a href="#/ex/${p.id}/${ex.id}"><span class="name">${esc(ex.name)}<small>${gain}</small></span>
      <span class="val">${when}</span></a></li>`;
  };
  const total = overall();
  app.innerHTML = `
    <header>${back('#/')}<h1>Fortschritt</h1></header>
    <main>
      ${total.length > 1 ? chart(total, p => p.v - 100, 'Gesamt seit Start', ' %') +
        '<p class="hint">Durchschnitt aller Übungen, jede zählt gleich viel, egal wie schwer.</p>' : ''}
      ${db.plans.filter(p => p.exercises.length).map(p =>
      `<h2>${esc(p.name)}</h2><ul class="list">${p.exercises.map(ex => row(p, ex)).join('')}</ul>`).join('')}
      <p class="hint">Steigerung seit dem ersten Eintrag. „Gleich“ heißt: ${STALL_DAYS / 7} Wochen oder länger keine Änderung.</p>
    </main>`;
}

// Gesamt-Fortschritt als verketteter Index (Start = 100): bei jeder Änderung wächst er um die
// durchschnittliche Score-Veränderung aller Übungen, die es davor schon gab. So zählt jede Übung
// gleich viel, und eine neu angelegte Übung drückt die Kurve nicht nach unten.
function overall() {
  const exs = db.plans.flatMap(p => p.exercises).filter(e => e.log.length);
  const times = [...new Set(exs.flatMap(e => e.log.map(l => l.t)))].sort((a, b) => a - b);
  const at = (e, t) => { let s = 0; for (const l of e.log) if (l.t <= t) s = score(l); return s; };
  let v = 100, prev = null;
  return times.map(t => {
    if (prev !== null) {
      const rs = exs.map(e => [at(e, prev), at(e, t)]).filter(([a, b]) => a > 0 && b > 0).map(([a, b]) => b / a);
      if (rs.length) v *= rs.reduce((s, r) => s + r, 0) / rs.length;
    }
    prev = t;
    return { t, v };
  });
}

// Trendlinie per kleinster Quadrate: v ≈ mv + slope · (t − mt). Liefert Funktion und Steigung pro ms.
function trend(pts) {
  const n = pts.length, mt = pts.reduce((s, p) => s + p[0], 0) / n, mv = pts.reduce((s, p) => s + p[1], 0) / n;
  const sxx = pts.reduce((s, [t]) => s + (t - mt) ** 2, 0);
  const slope = sxx ? pts.reduce((s, [t, v]) => s + (t - mt) * (v - mv), 0) / sxx : 0;
  return { fit: t => mv + slope * (t - mt), slope };
}

// Werte direkt verbunden, darunter leicht gefüllt, gestrichelt der Trend. Die Linie zeichnet sich beim Öffnen.
function chart(log, val, title, unit = '') {
  const W = 320, H = 140, L = unit ? 42 : 34, R = 8, T = 10, B = 22;
  const fmt = v => unit ? signed(Math.round(v), unit) : kg(r1(v));
  const pts = log.map(e => [e.t, val(e)]);
  const { fit, slope } = trend(pts);
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  const vs = pts.map(p => p[1]).concat(fit(t0), fit(t1));
  const v0 = Math.min(...vs), v1 = Math.max(...vs); // Skala inkl. Trendlinie
  const d0 = Math.min(...pts.map(p => p[1])), d1 = Math.max(...pts.map(p => p[1])); // Beschriftung nur echte Werte
  const x = t => (L + (t1 > t0 ? (t - t0) / (t1 - t0) : 1) * (W - L - R)).toFixed(1);
  const y = v => (T + (v1 > v0 ? (v1 - v) / (v1 - v0) : 0.5) * (H - T - B)).toFixed(1);
  const line = pts.map(([t, v]) => `${x(t)},${y(v)}`).join(' ');
  const perMonth = slope * 30 * D;
  return `<figure><figcaption><span>${title}</span>
      <span class="${perMonth > 0 ? 'up' : perMonth < 0 ? 'down' : ''}">Trend ${signed(r1(perMonth), unit)} / Monat</span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}, Trend ${signed(r1(perMonth), unit)} pro Monat">
    <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4ade80" stop-opacity=".25"/><stop offset="1" stop-color="#4ade80" stop-opacity="0"/></linearGradient></defs>
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#30343c"/>
    <polygon class="fade" points="${x(t0)},${H - B} ${line} ${x(t1)},${H - B}" fill="url(#fill)"/>
    <line class="fade late" x1="${x(t0)}" y1="${y(fit(t0))}" x2="${x(t1)}" y2="${y(fit(t1))}" stroke="#9aa0ab" stroke-width="1.5" stroke-dasharray="5 4"/>
    <polyline class="draw" pathLength="1" points="${line}" fill="none" stroke="#4ade80" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    <text x="${L - 6}" y="${+y(d1) + 4}" text-anchor="end">${fmt(d1)}</text>
    ${d1 > d0 ? `<text x="${L - 6}" y="${+y(d0) + 4}" text-anchor="end">${fmt(d0)}</text>` : ''}
    <text x="${L}" y="${H - 6}">${day(t0)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${day(t1)}</text>
  </svg></figure>`;
}

route();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
