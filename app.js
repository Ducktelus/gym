// Daten: { plans: [{ id, name, exercises: [{ id, name, sets, reps, weight, log: [{ t, sets, reps, weight }] }] }] }
const KEY = 'gym';
let db = load();
const app = document.getElementById('app');
let mode = 'view', selected = new Set();

function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.plans)) return d; } catch {}
  return { plans: [] };
}
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const r1 = n => Math.round(n * 10) / 10;
const kg = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1, useGrouping: false });
const num = s => Number(String(s).trim().replace(',', '.'));
const day = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const same = (a, b) => a.sets === b.sets && a.reps === b.reps && a.weight === b.weight;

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
  homePage();
}
addEventListener('hashchange', () => { mode = 'view'; selected.clear(); route(); });

function homePage() {
  app.innerHTML = `
    <header><h1>Trainingspläne</h1></header>
    <main>
      <ul class="list">${db.plans.map(p => `
        <li><a href="#/plan/${p.id}"><span class="name">${esc(p.name)}</span>
          <span class="val">${p.exercises.length} Übungen ›</span></a></li>`).join('')}
      </ul>
      ${db.plans.length ? '' : '<p class="empty">Noch kein Plan. Leg unten einen an.</p>'}
      <form class="add" id="add"><input name="n" placeholder="Neuer Plan, z. B. Beine" required><button class="primary">+</button></form>
      <h2>Sicherung</h2>
      <div class="actions">
        <button id="exp">Exportieren</button>
        <label class="btn" style="margin:0;color:var(--text);font-size:inherit">Importieren<input id="imp" type="file" accept=".json,application/json" hidden></label>
      </div>
    </main>`;
  app.querySelector('#add').onsubmit = e => {
    e.preventDefault();
    db.plans.push({ id: uid(), name: e.target.n.value.trim(), exercises: [] });
    save(); route();
  };
  app.querySelector('#exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
    a.download = `gym-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  app.querySelector('#imp').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.plans)) throw 0;
      if (!confirm(`${d.plans.length} Pläne importieren? Die aktuellen Daten werden ersetzt.`)) return;
      db = d; save(); route();
    } catch { alert('Das ist keine gültige Sicherungsdatei.'); }
  };
}

function planPage(plan) {
  const exs = plan.exercises;
  const row = (ex, i) => {
    const val = `<span class="val"><b>${ex.sets} × ${ex.reps}</b> · <b>${kg(ex.weight)}</b> kg</span>`;
    const name = `<span class="name">${esc(ex.name)}</span>`;
    if (mode === 'select') return `<li class="${selected.has(ex.id) ? 'sel' : ''}" data-id="${ex.id}"><div class="row"><span class="check"></span>${name}${val}</div></li>`;
    if (mode === 'sort') return `<li><div class="row">${name}</div><span class="arrows">
      <button data-mv="${i},-1" ${i ? '' : 'disabled'} aria-label="Nach oben">↑</button>
      <button data-mv="${i},1" ${i < exs.length - 1 ? '' : 'disabled'} aria-label="Nach unten">↓</button></span></li>`;
    return `<li><a href="#/ex/${plan.id}/${ex.id}">${name}${val}</a></li>`;
  };
  app.innerHTML = `
    <header><a class="back" href="#/" aria-label="Zurück">‹</a><h1>${esc(plan.name)}</h1>
      ${exs.length ? `<button id="sel" class="${mode === 'select' ? 'on' : ''}">Auswählen</button>
      <button id="sort" class="${mode === 'sort' ? 'on' : ''}" aria-label="Sortieren">⇅</button>` : ''}
    </header>
    <main>
      <ul class="list">${exs.map(row).join('')}</ul>
      ${exs.length ? '' : '<p class="empty">Noch keine Übungen.</p>'}
      ${mode === 'view' ? `
        <div class="actions"><a class="btn primary" href="#/ex/${plan.id}/neu" style="text-decoration:none">+ Übung</a></div>
        <h2>Plan</h2>
        <div class="actions"><button id="ren">Umbenennen</button><button id="del" class="danger">Plan löschen</button></div>` : ''}
    </main>
    ${mode === 'select' ? `<div class="bar">
      <span class="info">${selected.size} von ${exs.length} markiert · <a href="#" id="all">${selected.size === exs.length ? 'keine' : 'alle'}</a></span>
      <button data-d="0,-1">−1 kg</button><button data-d="0,1">+1 kg</button>
      <button data-d="-1,0">−1 Wdh</button><button data-d="1,0">+1 Wdh</button></div>` : ''}`;

  const toggle = m => { mode = mode === m ? 'view' : m; selected.clear(); planPage(plan); };
  app.querySelector('#sel')?.addEventListener('click', () => toggle('select'));
  app.querySelector('#sort')?.addEventListener('click', () => toggle('sort'));
  app.querySelectorAll('li[data-id]').forEach(li => li.onclick = () => {
    const id = li.dataset.id;
    selected.has(id) ? selected.delete(id) : selected.add(id);
    planPage(plan);
  });
  app.querySelector('#all')?.addEventListener('click', e => {
    e.preventDefault();
    selected = selected.size === exs.length ? new Set() : new Set(exs.map(x => x.id));
    planPage(plan);
  });
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
    const [dr, dk] = b.dataset.d.split(',').map(Number);
    for (const ex of exs) if (selected.has(ex.id))
      setVals(ex, ex.sets, Math.max(1, ex.reps + dr), Math.max(0, r1(ex.weight + dk)));
    save(); planPage(plan);
  });
  app.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    const [i, d] = b.dataset.mv.split(',').map(Number);
    [exs[i], exs[i + d]] = [exs[i + d], exs[i]];
    save(); planPage(plan);
  });
  app.querySelector('#ren')?.addEventListener('click', () => {
    const n = prompt('Neuer Name', plan.name);
    if (n && n.trim()) { plan.name = n.trim(); save(); planPage(plan); }
  });
  app.querySelector('#del')?.addEventListener('click', () => {
    if (!confirm(`„${plan.name}“ mit ${exs.length} Übungen und ihrem Verlauf löschen?`)) return;
    db.plans = db.plans.filter(p => p !== plan); save(); location.hash = '#/';
  });
}

function exPage(plan, ex) {
  const isNew = !ex;
  const v = ex || { name: '', sets: 3, reps: 10, weight: '' };
  app.innerHTML = `
    <header><a class="back" href="#/plan/${plan.id}" aria-label="Zurück">‹</a><h1>${isNew ? 'Neue Übung' : esc(v.name)}</h1></header>
    <main>
      <form id="f">
        <label for="n">Übung / Maschine</label><input id="n" name="n" value="${esc(v.name)}" required placeholder="z. B. Butterfly">
        <div class="grid">
          <div><label for="s">Sätze</label><input id="s" name="s" type="number" inputmode="numeric" min="1" step="1" required value="${v.sets}"></div>
          <div><label for="r">Wdh</label><input id="r" name="r" type="number" inputmode="numeric" min="1" step="1" required value="${v.reps}"></div>
          <div><label for="w">Gewicht kg</label><input id="w" name="w" inputmode="decimal" pattern="\\d{1,4}([.,]\\d)?" required placeholder="0" value="${v.weight === '' ? '' : kg(v.weight)}"></div>
        </div>
        <div class="actions"><button class="primary" style="flex:1">Speichern</button>
          ${isNew ? '' : '<button type="button" id="del" class="danger">Löschen</button>'}</div>
      </form>
      ${isNew ? '' : stats(ex)}
    </main>`;
  app.querySelector('#f').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const target = ex || { id: uid(), log: [] };
    target.name = f.n.value.trim();
    setVals(target, num(f.s.value), num(f.r.value), r1(num(f.w.value)));
    if (isNew) plan.exercises.push(target);
    save(); location.hash = `#/plan/${plan.id}`;
  };
  app.querySelector('#del')?.addEventListener('click', () => {
    if (!confirm(`„${ex.name}“ und ihren Verlauf löschen?`)) return;
    plan.exercises = plan.exercises.filter(x => x !== ex); save(); location.hash = `#/plan/${plan.id}`;
  });
}

function stats(ex) {
  const log = ex.log;
  const change = (a, b, key, label, unit = '') => a[key] === b[key] ? '' :
    `<span class="${b[key] > a[key] ? 'up' : 'down'}">${label}${kg(a[key])} → ${kg(b[key])}${unit}</span>`;
  const items = log.map((e, i) => {
    const p = log[i - 1];
    const text = p ? [change(p, e, 'weight', '', ' kg'), change(p, e, 'reps', 'Wdh '), change(p, e, 'sets', 'Sätze ')].filter(Boolean).join(' · ')
      : `Angelegt: ${e.sets} × ${e.reps} · ${kg(e.weight)} kg`;
    return `<li><time>${day(e.t)}</time><span>${text}</span></li>`;
  }).reverse().join('');
  return `<h2>Verlauf</h2>
    ${log.length > 1 ? chart(log, 'weight', 'Gewicht (kg)') + chart(log, 'reps', 'Wiederholungen') : ''}
    <ul class="log">${items}</ul>`;
}

// Treppenkurve: ein Wert gilt bis zur nächsten Änderung, die Linie läuft bis heute.
function chart(log, key, title) {
  const W = 320, H = 130, L = 34, R = 8, T = 10, B = 22;
  const pts = log.map(e => [e.t, e[key]]).concat([[Date.now(), log[log.length - 1][key]]]);
  const ts = pts.map(p => p[0]), vs = pts.map(p => p[1]);
  const t0 = Math.min(...ts), t1 = Math.max(...ts), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const x = t => L + (t1 > t0 ? (t - t0) / (t1 - t0) : 1) * (W - L - R);
  const y = v => T + (v1 > v0 ? (v1 - v) / (v1 - v0) : 0.5) * (H - T - B);
  let d = `M${x(pts[0][0])},${y(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i][0])} V${y(pts[i][1])}`;
  return `<figure><figcaption>${title}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#30343c"/>
    <path d="${d}" fill="none" stroke="#4ade80" stroke-width="2.5"/>
    ${log.map(e => `<circle cx="${x(e.t)}" cy="${y(e[key])}" r="3.5" fill="#4ade80"/>`).join('')}
    <text x="${L - 6}" y="${y(v1) + 4}" text-anchor="end">${kg(v1)}</text>
    ${v1 > v0 ? `<text x="${L - 6}" y="${y(v0) + 4}" text-anchor="end">${kg(v0)}</text>` : ''}
    <text x="${L}" y="${H - 6}">${day(t0)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">heute</text>
  </svg></figure>`;
}

route();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
