// Daten: { plans: [{ id, name, exercises: [{ id, name, note, sets, reps, weight, log: [{ t, sets, reps, weight }] }] }] }
const KEY = 'gym';
const STALL_DAYS = 28; // so lange ohne Änderung = festgefahren (Fortschritts-Seite)
const D = 864e5;
let db = load();
const app = document.getElementById('app');
// flash: einmaliges Aufleuchten einer Übung beim nächsten Rendern der Plan-Seite.
let suppressClick = false, flash = {};

const svg = (d, w = 22) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  back: svg('<path d="M15 5l-7 7 7 7"/>', 26),
  next: svg('<path d="M9 5l7 7-7 7"/>', 18),
  chart: svg('<path d="M4 19h16"/><path d="M5 15l4-5 4 3 6-7"/>'),
  dots: svg('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
  note: svg('<path d="M5 4h14v11l-5 5H5z"/><path d="M9 9h6M9 13h4"/>', 18),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>', 20),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  grip: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>',
};

// Daten prüfen und reparieren, damit eine kaputte Datei die App nie lahmlegt:
// Unbrauchbares fällt raus, fehlende Werte bekommen Standardwerte. null = gar nicht lesbar.
function clean(d) {
  if (!d || !Array.isArray(d.plans)) return null;
  const obj = v => v && typeof v === 'object';
  const str = (v, def) => typeof v === 'string' && v.trim() ? v : def;
  const int = (v, def) => Number.isFinite(+v) && +v >= 1 ? Math.round(+v) : def;
  const wt = (v, def) => Number.isFinite(+v) && +v >= 0 ? Math.round(+v * 10) / 10 : def;
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return { ...d, accent: /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : undefined, plans: d.plans.filter(obj).map(p => ({
    ...p, id: str(p.id, id()), name: str(p.name, 'Plan'), seen: Number.isFinite(p.seen) ? p.seen : undefined,
    days: Array.isArray(p.days) ? p.days.filter(n => Number.isInteger(n) && n >= 0 && n < 7) : [], skip: p.skip === true,
    exercises: (Array.isArray(p.exercises) ? p.exercises : []).filter(obj).map(e => {
      const x = { ...e, id: str(e.id, id()), name: str(e.name, 'Übung'), note: typeof e.note === 'string' ? e.note : '',
        sets: int(e.sets, 3), reps: int(e.reps, 10), weight: wt(e.weight, 0) };
      x.log = (Array.isArray(e.log) ? e.log : []).filter(l => obj(l) && Number.isFinite(l.t))
        .map(l => ({ t: l.t, sets: int(l.sets, x.sets), reps: int(l.reps, x.reps), weight: wt(l.weight, x.weight) }))
        .sort((a, b) => a.t - b.t);
      if (!x.log.length) x.log.push({ t: Date.now(), sets: x.sets, reps: x.reps, weight: x.weight });
      const sess = s => obj(s) && Number.isFinite(s.t) && Array.isArray(s.sets)
        ? { t: s.t, sets: s.sets.filter(obj).map(y => ({ reps: int(y.reps, x.reps), weight: wt(y.weight, x.weight) })), note: typeof s.note === 'string' ? s.note : '', skip: s.skip === true } : null;
      x.sessions = (Array.isArray(e.sessions) ? e.sessions : []).map(sess).filter(s => s?.sets.length).sort((a, b) => a.t - b.t);
      x.draft = sess(e.draft)?.sets.length ? sess(e.draft) : undefined;
      return x;
    }) })) };
}
function load() {
  const raw = localStorage.getItem(KEY);
  try { const d = clean(JSON.parse(raw)); if (d) return d; } catch {}
  if (raw) localStorage.setItem(KEY + '-defekt', raw); // nichts überschreiben, was sich vielleicht noch retten lässt
  return { plans: [] };
}
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const r1 = n => Math.round(n * 10) / 10;
const kg = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1, useGrouping: false });
const signed = (n, unit) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${kg(Math.abs(n))}${unit}`;
const num = s => Number(String(s).trim().replace(',', '.'));
const day = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// Score = geschätztes Maximalgewicht für 1 Wiederholung (Epley). Steigt mit Gewicht und Wdh,
// und „Wdh hoch, dann Gewicht hoch und Wdh zurück“ zählt trotzdem als Fortschritt.
// Bei 0 kg (Körpergewicht, z. B. Klimmzüge) zählen die Wiederholungen.
// ponytail: wechselt eine Übung von 0 kg auf Zusatzgewicht, springt der Score; Körpergewicht als Einstellung, falls das vorkommt.
// Die Werte der Übung sind der aktuelle Stand (kein Ziel in der Zukunft): Hochsetzen = in allen Sätzen besser geworden.
// Stand: alle Sätze gleich, also Score eines Satzes. Training: Durchschnitt über so viele Sätze, wie der Stand
// damals hatte. Weitere Sätze (z. B. ein Dropsatz am Ende) zählen nicht, fehlende zählen als 0.
const rm = (w, r) => w > 0 ? w * (1 + r / 30) : r;
const score = e => rm(e.weight, e.reps);
const goalSets = (ex, t) => (ex.log.findLast(l => l.t <= t) || ex.log[0]).sets;
const sessScore = (ex, s) => { const n = goalSets(ex, s.t); return s.sets.slice(0, n).reduce((a, x) => a + rm(x.weight, x.reps), 0) / n; };
const wt = n => n ? `${kg(n)} kg` : 'KG';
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
  if (page === 'plan' && plan) { opened(plan); plan.seen = Date.now(); save(); return planPage(plan); }
  if (page === 'ex' && plan) return exPage(plan, plan.exercises.find(e => e.id === b));
  if (page === 'fortschritt') return progressPage();
  homePage();
}

// Seitenwechsel: tiefer = von rechts herein, zurück = nach rechts hinaus (View Transitions).
const depth = h => { const p = h.split('/')[1]; return p === 'ex' ? 2 : p ? 1 : 0; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let lastHash = location.hash, cameFrom = ''; // cameFrom: Seite, von der aus man tiefer gegangen ist (für „Zurück“)
addEventListener('hashchange', () => {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  fullLog = '';
  const dir = depth(location.hash) >= depth(lastHash) ? 'forward' : 'back';
  if (depth(location.hash) > depth(lastHash)) cameFrom = lastHash;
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
  d.onclick = e => { if (e.target === d) close(); }; // kein „return false“, sonst wird jeder Klick im Menü blockiert
  d.onclose = () => d.remove();
  // Am Strich oder an der Überschrift nach unten ziehen: das Menü folgt dem Finger. Weit genug oder schnell genug = zu.
  d.addEventListener('pointerdown', e => {
    const grab = e.target.closest('.handle, h3');
    if (!grab || !e.isPrimary || e.button) return;
    const y0 = e.clientY, t0 = e.timeStamp;
    let dy = 0;
    grab.setPointerCapture(e.pointerId);
    d.style.transition = 'none';
    grab.onpointermove = ev => { dy = Math.max(0, ev.clientY - y0); d.style.transform = `translateY(${dy}px)`; };
    grab.onpointerup = grab.onpointercancel = ev => {
      grab.onpointermove = grab.onpointerup = grab.onpointercancel = null;
      d.style.transition = '';
      const fast = dy > 30 && dy / (ev.timeStamp - t0) > 0.5; // px pro ms
      if (ev.type === 'pointerup' && (fast || dy > Math.min(120, d.offsetHeight / 3))) close();
      else d.style.transform = '';
    };
  });
  document.body.append(d);
  d.showModal();
  setup?.(d, close);
}

// „vor 3 Tagen“ nach Kalendertagen, ab zwei Wochen in Wochen.
const ago = t => {
  const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / D);
  return d < 1 ? 'heute' : d < 2 ? 'gestern' : d < 14 ? `vor ${d} Tagen` : `vor ${Math.floor(d / 7)} Wochen`;
};

// Wochentage wie Date.getDay (0 = So), angezeigt ab Montag.
const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], WEEK = [1, 2, 3, 4, 5, 6, 0];
const dayList = p => WEEK.filter(n => p.days?.includes(n)).map(n => DAYS[n]).join(', ');

// Welcher Plan ist dran? Herausgenommene Pläne (z. B. Bauch) nie.
// 1. Pläne mit dem heutigen Wochentag: „heute“.
// 2. Sonst die Reihenfolge der Pläne ohne Tage, von oben nach unten (siehe rotation).
// 3. Gibt es keine solchen, der Plan mit dem nächsten Trainingstag.
const usable = () => db.plans.filter(p => p.exercises.length && !p.skip);
// Reihenfolge: db.next zeigt auf den Plan, der dran ist. Erst wenn genau der geöffnet wird
// (geöffnet = trainiert, man öffnet ihn im Gym, um die Werte abzulesen), rückt sie eins weiter.
function rotation() {
  const ok = usable(), rot = ok.filter(p => !p.days.length);
  if (!(rot.length > 1 || (rot.length && ok.length > 1))) return { rot: [], cur: null };
  return { rot, cur: rot.find(p => p.id === db.next) || rot[0] };
}
function opened(plan) {
  const { rot, cur } = rotation();
  if (plan === cur) db.next = rot[(rot.indexOf(cur) + 1) % rot.length].id;
}
function upNext() {
  const ok = usable(), today = new Date().getDay();
  const now = ok.filter(p => p.days.includes(today));
  if (now.length) return { plans: now, tag: 'heute' };
  const { cur } = rotation();
  if (cur) return { plans: [cur], tag: 'als Nächstes' };
  for (let k = 1; k < 7; k++) {
    const p = ok.filter(p => p.days.includes((today + k) % 7));
    if (p.length) return { plans: p, tag: k === 1 ? 'morgen' : DAYS[(today + k) % 7] };
  }
  return { plans: [] };
}

// Bedienhinweise unter den Listen nur in den ersten drei Wochen, danach kennt man sie (nachlesen: Einstellungen).
const hint = html => {
  const first = Math.min(...db.plans.flatMap(p => p.exercises.map(e => e.log[0]?.t ?? Infinity)));
  return first < Date.now() - 21 * D ? '' : `<p class="hint">${html}</p>`;
};

function homePage() {
  const any = db.plans.some(p => p.exercises.length);
  const up = upNext();
  const sub = p => {
    const n = p.exercises.length;
    return [dayList(p) || (n === 1 ? '1 Übung' : `${n} Übungen`), p.skip && 'nebenbei', p.seen && ago(p.seen)].filter(Boolean).join(' · ');
  };
  app.innerHTML = `
    <header><h1>Trainingspläne</h1>
      ${any ? `<a class="icon" href="#/fortschritt" aria-label="Fortschritt">${I.chart}</a>` : ''}
      <button class="icon" popovertarget="menu" aria-label="Menü">${I.dots}</button>
      <div id="menu" class="menu" popover>
        <button id="set">Einstellungen</button>
        <button id="news">Was ist neu</button>
        <button id="exp">Sicherung exportieren</button>
        <label>Sicherung importieren<input id="imp" type="file" accept=".json,application/json" hidden></label>
      </div>
    </header>
    <main>
      <ul class="list" id="plans">${db.plans.map(p => `
        <li class="tap plan" data-id="${p.id}"><span class="grip" aria-label="Verschieben">${I.grip}</span>
          <span class="name">${esc(p.name)}<small>${sub(p)}</small></span>
          ${up.plans.includes(p) ? `<b class="tag">${up.tag}</b>` : `<span class="chev">${I.next}</span>`}</li>`).join('')}
      </ul>
      ${db.plans.length ? hint('Lange drücken: Tage, Umbenennen, Löschen<br>Am Griff ziehen: Reihenfolge') : '<p class="empty">Noch kein Plan. Leg unten einen an.</p>'}
    </main>
    <div class="bar"><button id="add">+ Plan</button></div>`;
  app.querySelectorAll('#plans li').forEach(li => {
    const plan = db.plans.find(p => p.id === li.dataset.id);
    longPress(li, () => planSheet(plan), e => e.target.closest('.grip'));
    li.onclick = e => { if (tapped() && !e.target.closest('.grip')) location.hash = `#/plan/${plan.id}`; };
  });
  dragSort(app.querySelector('#plans'), db.plans, () => { save(); homePage(); });
  app.querySelector('#add').onclick = () => sheet(`<h3>Neuer Plan</h3>
    <form class="add" id="np"><input name="n" placeholder="z. B. Beine" required autofocus aria-label="Name des Plans" enterkeyhint="done"><button class="primary">Anlegen</button></form>`,
    (d, close) => d.querySelector('#np').onsubmit = e => {
      e.preventDefault();
      const n = e.target.n.value.trim();
      if (!n) return;
      db.plans.push({ id: uid(), name: n, exercises: [], days: [], skip: false });
      save(); close(); homePage();
    });
  const menu = app.querySelector('#menu');
  app.querySelector('#set').onclick = () => { menu.hidePopover(); settingsSheet(); };
  app.querySelector('#news').onclick = () => { menu.hidePopover(); newsSheet(NEWS); };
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
      const d = clean(JSON.parse(await f.text()));
      if (!d) throw 0;
      if (!confirm(`${d.plans.length} Pläne importieren? Die aktuellen Daten werden ersetzt.`)) return;
      db = d; save(); applyAccent(); homePage();
    } catch { alert('Das ist keine gültige Sicherungsdatei.'); }
  };
}

// Neuigkeiten, neueste zuerst. Neues Update = neuer Eintrag oben mit der nächsten Nummer; er erscheint dann einmal beim Öffnen.
const NEWS = [
  { n: 3, title: 'Aufgeräumt', date: '30.12.26', items: [
    ['Stand statt Ziel', 'Die Werte einer Übung heißen jetzt „Stand“, denn sie zeigen, was du aktuell schaffst.'],
    ['Kürzerer Verlauf', 'Du siehst die letzten fünf Einträge, der Rest kommt mit „Ältere anzeigen“. Die Lupe durchsucht weiterhin alles.'],
    ['Weniger Hinweise', 'Die Bedienhinweise unter den Listen verschwinden nach drei Wochen. Nachlesen kannst du sie in den Einstellungen.'],
  ] },
  { n: 2, title: 'Menüs wegziehen', date: '30.12.26', items: [
    ['Runterziehen', 'Menüs von unten schließt du jetzt auch, indem du sie am Strich nach unten ziehst.'],
    ['Was ist neu', 'Nach einem Update siehst du hier einmal, was sich geändert hat. Nachlesen kannst du es im Menü ⋮.'],
  ] },
  { n: 1, title: 'Score, Suche und Farben', date: '30.12.26', items: [
    ['Neuer Score', 'Im Training zählt jetzt der Durchschnitt deiner Sätze, höchstens so viele, wie bei der Übung eingestellt sind. Ein Dropsatz am Ende zählt nicht mit.'],
    ['Nicht werten', 'Kurzes Training oder Maximalversuch? Mit dem Schalter bleibt es im Verlauf, zählt aber nicht für den Fortschritt.'],
    ['Lupe im Verlauf', 'Such nach Notiz oder Datum, zum Beispiel „Oktober“.'],
    ['Akzentfarbe', 'Wähl deine Farbe im Menü ⋮ unter „Einstellungen“.'],
  ] },
];
const NEWS_KEY = KEY + '-news'; // zuletzt gesehene Nummer, gilt pro Handy und gehört nicht in die Sicherung
const newsSheet = list => sheet(`<h3 tabindex="-1" autofocus>Was ist neu</h3>
  ${list.map(u => `<h4>${u.title}<small>${u.date}</small></h4><ul class="news">${u.items.map(([t, x]) => `<li><b>${t}</b>${x}</li>`).join('')}</ul>`).join('')}
  <button class="primary wide" id="ok">Alles klar</button>`, (d, close) => {
  d.querySelector('#ok').onclick = close;
  d.addEventListener('close', () => localStorage.setItem(NEWS_KEY, NEWS[0].n));
});
// Einmal nach einem Update zeigen. Wer die App ganz neu hat, kennt das Alte nicht und sieht nichts.
function showNews() {
  if (!db.plans.length) return localStorage.setItem(NEWS_KEY, NEWS[0].n);
  const fresh = NEWS.filter(u => u.n > (+localStorage.getItem(NEWS_KEY) || 0));
  if (fresh.length) newsSheet(fresh);
}

// Akzentfarbe: die erste ist der Standard, eine eigene steht als Hexwert in db.accent.
const ACCENTS = [['Grün', '#4ade80'], ['Türkis', '#2dd4bf'], ['Blau', '#60a5fa'], ['Violett', '#a78bfa'], ['Pink', '#f472b6'], ['Orange', '#fb923c'], ['Gelb', '#facc15']];
// Zu dunkle Farben aufhellen, bis sie als Text auf den Karten (#22252c) lesbar sind (Kontrast 4,5).
// Dadurch bleibt auch die dunkle Schrift auf farbigen Knöpfen immer lesbar.
function readable(hex) {
  let c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = c => c.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  while ((lum(c) + 0.05) / (lum([0x22, 0x25, 0x2c]) + 0.05) < 4.5) {
    const m = Math.max(...c); // erst voll aufdrehen (Farbe bleibt kräftig), dann Richtung Weiß
    c = c.map(v => m >= 255 ? v + (255 - v) * 0.05 : m ? Math.min(255, v * 1.05) : 1);
  }
  return '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}
const applyAccent = () => document.documentElement.style.setProperty('--acc', readable(db.accent || ACCENTS[0][1]));

function settingsSheet() {
  const cur = () => (db.accent || ACCENTS[0][1]).toLowerCase();
  const own = () => !ACCENTS.some(a => a[1] === cur());
  sheet(`<h3 tabindex="-1" autofocus>Einstellungen</h3>
    <p class="sheet-label" id="al">Akzentfarbe</p>
    <div class="swatches" role="group" aria-labelledby="al">${ACCENTS.map(([n, c]) => `<button type="button" data-c="${c}"><i style="background:${c}"></i>${n}</button>`).join('')}
      <label class="own"><input type="color" value="${cur()}"><i></i>Eigene</label></div>
    <p class="sheet-label">Bedienung</p>
    <ul class="news"><li><b>Lange drücken</b>Plan, Übung oder Eintrag im Verlauf bearbeiten</li>
      <li><b>Zahlen antippen</b>Wiederholungen oder Gewicht schnell hochsetzen</li>
      <li><b>Am Griff ziehen</b>Reihenfolge ändern</li></ul>`, d => {
    const input = d.querySelector('.own input');
    const show = () => {
      d.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === cur()));
      input.parentElement.classList.toggle('on', own());
      d.querySelector('.own i').style.background = own() ? readable(cur()) : '';
    };
    const pick = c => { db.accent = c; save(); applyAccent(); show(); };
    d.querySelectorAll('[data-c]').forEach(b => b.onclick = () => pick(b.dataset.c));
    input.oninput = () => pick(input.value);
    show();
  });
}

function planSheet(plan) {
  const n = plan.exercises.length;
  sheet(`<h3 tabindex="-1" autofocus>${esc(plan.name)}</h3>
    <form class="add" id="rn"><input name="n" value="${esc(plan.name)}" required aria-label="Name des Plans" enterkeyhint="done"><button class="primary">Umbenennen</button></form>
    <p class="sheet-label" id="dl">Trainingstage</p>
    <div class="days" role="group" aria-labelledby="dl">${WEEK.map(n =>
      `<button type="button" data-day="${n}" aria-pressed="${plan.days.includes(n)}">${DAYS[n]}</button>`).join('')}</div>
    <p class="sheet-hint">Ohne Tage läuft der Plan in der Reihenfolge der Startseite mit.</p>
    <label class="toggle"><input type="checkbox" id="skip" ${plan.skip ? 'checked' : ''}><span>Nebenbei<small>Nicht in der Reihenfolge beachten</small></span></label>
    <button class="danger wide" id="pd">Plan löschen</button>`, (d, close) => {
    // Tage und „Nebenbei“ gelten sofort, die Startseite dahinter zieht mit.
    d.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
      const n = +b.dataset.day, on = !plan.days.includes(n);
      plan.days = on ? [...plan.days, n] : plan.days.filter(x => x !== n);
      b.setAttribute('aria-pressed', on); save(); homePage();
    });
    d.querySelector('#skip').onchange = e => { plan.skip = e.target.checked; save(); homePage(); };
    d.querySelector('#rn').onsubmit = e => {
      e.preventDefault();
      const name = e.target.n.value.trim();
      if (!name) return;
      plan.name = name; save(); close(); homePage();
    };
    armed(d.querySelector('#pd'), n ? `Wirklich löschen? ${n} Übung${n > 1 ? 'en' : ''} samt Verlauf` : 'Wirklich löschen?',
      () => { db.plans = db.plans.filter(p => p !== plan); save(); close(); homePage(); });
  });
}

// Löschen braucht zwei Tipps: der erste fragt nach, der zweite löscht.
function armed(btn, ask, fire) {
  btn.onclick = () => btn.classList.contains('armed') ? fire() : (btn.classList.add('armed'), btn.textContent = ask);
}

// Lange auf eine Übung drücken: Name und Notiz ändern oder löschen.
function exSheet(plan, ex, done) {
  sheet(`<h3 tabindex="-1" autofocus>${esc(ex.name)}</h3>
    <form id="rn"><label for="xn">Name</label><input id="xn" name="n" value="${esc(ex.name)}" required>
      <label for="xo">Notiz</label><textarea id="xo" name="no" rows="2" placeholder="z. B. Sitz 4, Lehne 2, enger Griff">${esc(ex.note || '')}</textarea>
      <button class="primary wide">Speichern</button></form>
    <button class="danger wide" id="xd">Übung löschen</button>`, (d, close) => {
    d.querySelector('#rn').onsubmit = e => {
      e.preventDefault();
      const name = e.target.n.value.trim();
      if (!name) return;
      ex.name = name; ex.note = e.target.no.value.trim(); save(); close(); done();
    };
    armed(d.querySelector('#xd'), 'Wirklich löschen? Samt Verlauf',
      () => { plan.exercises = plan.exercises.filter(x => x !== ex); save(); close(); done(); });
  });
}

function planPage(plan) {
  const exs = plan.exercises;
  const cell = (ex, k, v) => `<i class="n${flash[ex.id]?.k === k ? ` bump-${flash[ex.id].dir}` : ''}">${v}</i>`;
  app.innerHTML = `
    <header>${back('#/')}<h1>${esc(plan.name)}</h1></header>
    <main>
      <ul class="list" id="exs">${exs.map(ex => `
        <li class="ex${flash[ex.id] ? ` flash-${flash[ex.id].dir}` : ''}" data-id="${ex.id}">
          <span class="grip" aria-label="Verschieben">${I.grip}</span>
          <span class="name">${esc(ex.name)}</span>
          ${ex.note ? `<button class="icon note" aria-label="Notiz anzeigen">${I.note}</button>` : ''}
          <span class="val"><span><b>${ex.sets} × ${cell(ex, 'r', ex.reps)}</b> · <b>${cell(ex, 'w', ex.weight ? kg(ex.weight) : 'KG')}</b>${ex.weight ? ' kg' : ''}</span></span>
        </li>`).join('')}
      </ul>
      ${!exs.length ? '<p class="empty">Noch keine Übungen.</p>' : hint('Zahlen antippen zum Hochsetzen<br>Lange drücken: Name, Notiz, Löschen · Griff zum Verschieben')}
    </main>
    <div class="bar"><a class="btn primary" href="#/ex/${plan.id}/neu">+ Übung</a></div>`;
  flash = {};

  const rerender = () => planPage(plan);
  const ul = app.querySelector('#exs');
  ul.querySelectorAll('li').forEach(li => {
    const ex = exs.find(x => x.id === li.dataset.id);
    longPress(li, () => exSheet(plan, ex, rerender), e => e.target.closest('.grip, .note'));
    li.onclick = e => {
      if (!tapped() || e.target.closest('.grip')) return;
      if (e.target.closest('.note')) return showNote(ex);
      if (e.target.closest('.val')) return quickSheet(ex, rerender);
      location.hash = `#/ex/${plan.id}/${ex.id}`;
    };
  });
  dragSort(ul, exs, () => { save(); rerender(); });
}

// ±1 Wdh (dr) oder ±1 kg (dk); merkt sich die Richtung für das Aufleuchten der Zeile.
function bump(ex, dr, dk) {
  const before = dr ? ex.reps : ex.weight;
  setVals(ex, ex.sets, Math.max(1, ex.reps + dr), Math.max(0, r1(ex.weight + dk)));
  if ((dr ? ex.reps : ex.weight) !== before) flash[ex.id] = { k: dr ? 'r' : 'w', dir: dr + dk > 0 ? 'up' : 'down' };
}

// Zahlen einer Übung antippen: Werte übertroffen, ein Tipp setzt es hoch. Das Menü schließt sofort, die Zeile leuchtet auf.
function quickSheet(ex, done) {
  sheet(`<h3 tabindex="-1" autofocus>${esc(ex.name)}</h3>
    <p class="quick-now">${ex.sets} × ${ex.reps} · ${wt(ex.weight)}</p>
    <div class="quick">${['1,0|+1 Wdh', '0,1|+1 kg', '-1,0|−1 Wdh', '0,-1|−1 kg'].map(s => s.split('|')).map(([d, l], i) =>
      `<button class="${i < 2 ? 'primary' : ''}" data-q="${d}">${l}</button>`).join('')}</div>`, (d, close) =>
    d.querySelectorAll('[data-q]').forEach(b => b.onclick = () => {
      const [dr, dk] = b.dataset.q.split(',').map(Number);
      bump(ex, dr, dk); save(); close(); done();
    }));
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
  // Von der Fortschritts-Seite geöffnet: Zurück und Speichern führen dorthin, sonst in den Plan.
  const ret = cameFrom === '#/fortschritt' ? '#/fortschritt' : `#/plan/${plan.id}`;
  app.innerHTML = `
    <header>${back(ret)}<h1>${isNew ? 'Neue Übung' : esc(v.name)}</h1></header>
    <main>
      <form id="f">
        <label for="n">Übung / Maschine</label><input id="n" name="n" value="${esc(v.name)}" required placeholder="z. B. Butterfly">
        <div class="grid">
          <div><label for="s">Sätze</label><input id="s" name="s" type="number" inputmode="numeric" min="1" step="1" required value="${v.sets}"></div>
          <div><label for="r">Wdh</label><input id="r" name="r" type="number" inputmode="numeric" min="1" step="1" required value="${v.reps}"></div>
          <div><label for="w">Gewicht kg</label><input id="w" name="w" inputmode="decimal" pattern="\\d{1,4}([.,]\\d)?" placeholder="leer = KG" value="${v.weight ? kg(v.weight) : ''}"></div>
        </div>
        <label for="no">Notiz</label><textarea id="no" name="no" rows="2" placeholder="z. B. Sitz 4, Lehne 2, enger Griff">${esc(v.note || '')}</textarea>
      </form>
      ${isNew ? '' : stats(ex)}
    </main>
    <div class="bar">${isNew ? '' : `<button type="button" id="tr">Training ${ex.draft && day(ex.draft.t) === day(Date.now()) ? 'fortsetzen' : 'eintragen'}</button>`}<button class="primary" form="f">Speichern</button></div>`;
  const redraw = () => exPage(plan, ex);
  app.querySelector('#tr')?.addEventListener('click', () => trainingSheet(ex, redraw));
  app.querySelectorAll('[data-sdel]').forEach(b => b.onclick = () => {
    const s = ex.sessions[+b.dataset.sdel];
    if (!confirm(`Training vom ${day(s.t)} löschen?`)) return;
    ex.sessions = ex.sessions.filter(x => x !== s);
    save(); redraw();
  });
  // Lupe: Verlauf nach Notiz und Datum filtern („26.12“ oder „Dezember“), alle Wörter müssen vorkommen. Nochmal antippen schließt die Suche und zeigt wieder alles.
  const hs = app.querySelector('#hs'), hq = app.querySelector('#hq');
  const more = app.querySelector('#older');
  const filter = () => {
    const words = hq.value.toLowerCase().split(/[\s,]+/).filter(Boolean), lis = [...app.querySelectorAll('.log > li.entry')];
    lis.forEach((li, i) => {
      if (!words.length) { li.hidden = i >= LOG_SHORT && fullLog !== ex.id; return; }
      const e = li.dataset.s ? ex.sessions[+li.dataset.s] : ex.log[+li.dataset.l];
      const dt = new Date(e.t), short = day(e.t); // 05.01.27, 5.1.27, 5.1.2027, Dienstag, 5. Januar 2027
      const text = [short, short.replace(/\b0/g, ''), dt.toLocaleDateString('de-DE'), dt.toLocaleDateString('de-DE', { dateStyle: 'full' }), e.note || ''].join('\n').toLowerCase();
      li.hidden = !words.every(w => text.includes(w));
    });
    app.querySelector('#hn').hidden = lis.some(li => !li.hidden);
    more.hidden = words.length > 0 || fullLog === ex.id || lis.length <= LOG_SHORT;
  };
  if (hs) hs.onclick = () => {
    hq.hidden = !hq.hidden;
    hs.setAttribute('aria-expanded', !hq.hidden);
    app.querySelector('main figure')?.toggleAttribute('hidden', !hq.hidden); // Treffer direkt unter dem Feld, nicht hinter der Tastatur
    if (hq.hidden) hq.value = '';
    filter();
    if (!hq.hidden) { hq.focus({ preventScroll: true }); hs.parentElement.scrollIntoView(); }
  };
  if (hq) {
    hq.oninput = filter;
    more.onclick = () => { fullLog = ex.id; filter(); };
    filter();
  }
  // Lange auf einen Eintrag im Verlauf drücken: Werte nachträglich ändern.
  app.querySelectorAll('.log > li.entry').forEach(li => longPress(li, () => {
    if (li.dataset.s) trainingSheet(ex, redraw, ex.sessions[+li.dataset.s]);
    else logSheet(ex, +li.dataset.l, redraw);
  }, e => e.target.closest('button')));
  app.querySelector('#f').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    const target = ex || { id: uid(), log: [], sessions: [] };
    target.name = f.n.value.trim();
    target.note = f.no.value.trim();
    setVals(target, num(f.s.value), num(f.r.value), r1(num(f.w.value)));
    if (isNew) plan.exercises.push(target);
    save(); location.hash = ret;
  };
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const log = ex.log, i = +b.dataset.del, isLast = i === log.length - 1;
    const prev = isLast ? log[i - 1] : null;
    if (!confirm(`Eintrag vom ${day(log[i].t)} löschen?` +
      (prev ? `\nDie aktuellen Werte gehen zurück auf ${prev.sets} × ${prev.reps} · ${wt(prev.weight)}.` : ''))) return;
    log.splice(i, 1);
    const last = log[log.length - 1];
    Object.assign(ex, { sets: last.sets, reps: last.reps, weight: last.weight });
    save(); exPage(plan, ex);
  });
}

// Ein Punkt pro Tag (der letzte Stand), sonst gibt es senkrechte Sprünge bei mehreren Änderungen am selben Tag.
const perDay = pts => [...new Map(pts.map(p => [day(p[0]), p])).values()];
const pct = g => signed(Math.abs(g) < 10 ? r1(g) : Math.round(g), ' %');
// Score-Verlauf einer Übung, ein Punkt pro Tag: der Stand, an Tagen mit eingetragenem Training dessen echte Sätze.
const dayStart = t => new Date(t).setHours(0, 0, 0, 0);
const series = ex => perDay([...ex.log.map(l => [l.t, score(l), 0]), ...(ex.sessions || []).filter(s => !s.skip).map(s => [s.t, sessScore(ex, s), 1])]
  .sort((a, b) => dayStart(a[0]) - dayStart(b[0]) || a[2] - b[2] || a[0] - b[0])).map(([t, v]) => [t, v]);
// Score zum Zeitpunkt t (vor dem ersten Eintrag gilt der Startwert) und Zuwachs seitdem bis heute.
const scoreAt = (e, t) => { const s = series(e); let v = s[0][1]; for (const [pt, pv] of s) { if (pt > t) break; v = pv; } return v; };
const gainSince = (e, t) => { const a = scoreAt(e, t), s = series(e); return a > 0 ? (s[s.length - 1][1] / a - 1) * 100 : null; };

// Optional: was im Training wirklich geschafft wurde, pro Satz. Vorausgefüllt mit dem aktuellen Stand
// (oder dem heutigen Eintrag); pro Tag bleibt ein Training, erneutes Speichern ersetzt es.
// Ein Training ändert den Stand nie: ein einzelner guter Satz heißt noch nicht, dass alle Sätze besser sind.
// Was eingetippt ist, bleibt als Entwurf (ex.draft) gespeichert, auch wenn das Menü zugeht: Satz eintragen, Menü zu, nächster Satz.
// skip = steht im Verlauf, zählt aber nirgends mit (kurzes Training, Maximalversuch).
// edit = ein älteres Training aus dem Verlauf ändern (ohne Entwurf).
function trainingSheet(ex, done, edit) {
  const now = Date.now();
  const today = edit || ex.sessions.find(s => day(s.t) === day(now));
  const draft = !edit && ex.draft && day(ex.draft.t) === day(now) ? ex.draft : null;
  let rows = (draft || today)?.sets.map(s => ({ ...s })) || Array.from({ length: ex.sets }, () => ({ reps: ex.reps, weight: ex.weight }));
  sheet(`<h3 tabindex="-1" autofocus>${esc(ex.name)}</h3>
    <p class="quick-now">${edit ? `Training vom ${day(edit.t)}` : `Stand ${ex.sets} × ${ex.reps} · ${wt(ex.weight)}`}</p>
    <form id="tf"><div id="rows"></div>
      <button type="button" class="wide" id="more">+ Satz</button>
      <label for="tn">Notiz zum Training</label><textarea id="tn" rows="2" placeholder="z. B. Maximalgewicht getestet">${esc((draft || today)?.note || '')}</textarea>
      <label class="toggle"><input type="checkbox" id="ts" ${(draft || today)?.skip ? 'checked' : ''}><span>Nicht werten<small>Bleibt im Verlauf, zählt aber nicht für den Fortschritt</small></span></label>
      <button class="primary wide">${edit ? 'Änderung speichern' : 'Training speichern'}</button></form>`, (d, close) => {
    d.addEventListener('close', done);
    const box = d.querySelector('#rows'), note = d.querySelector('#tn'), skip = d.querySelector('#ts');
    const read = () => rows = rows.map((r, i) => ({
      reps: Math.max(1, Math.round(num(box.querySelector(`[name=r${i}]`).value)) || r.reps),
      weight: Math.max(0, r1(num(box.querySelector(`[name=w${i}]`).value)) || 0) }));
    const draw = () => box.innerHTML = rows.map((r, i) => `<div class="set"><span>Satz ${i + 1}</span>
      <input name="r${i}" type="number" inputmode="numeric" min="1" step="1" required value="${r.reps}" aria-label="Wiederholungen Satz ${i + 1}"><i>Wdh</i>
      <input name="w${i}" inputmode="decimal" pattern="\\d{1,4}([.,]\\d)?" placeholder="KG" value="${r.weight ? kg(r.weight) : ''}" aria-label="Gewicht Satz ${i + 1} in kg"><i>kg</i>
      ${rows.length > 1 ? `<button type="button" class="icon" data-rm="${i}" aria-label="Satz ${i + 1} entfernen">${I.x}</button>` : '<span></span>'}</div>`).join('');
    const extra = () => ({ note: note.value.trim(), skip: skip.checked });
    const keep = () => { if (!edit) { read(); ex.draft = { t: Date.now(), sets: rows, ...extra() }; save(); } };
    draw();
    box.oninput = note.oninput = skip.onchange = keep;
    d.querySelector('#more').onclick = () => { read(); rows.push({ ...rows[rows.length - 1] }); draw(); keep(); };
    box.onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { read(); rows.splice(+b.dataset.rm, 1); draw(); keep(); } };
    d.querySelector('#tf').onsubmit = e => {
      e.preventDefault(); read();
      const s = { t: edit ? edit.t : Date.now(), sets: rows, ...extra() };
      ex.sessions = ex.sessions.filter(x => x !== today).concat(s).sort((a, b) => a.t - b.t);
      if (!edit) delete ex.draft;
      save(); close();
    };
  });
}

// Werte eines Stand-Eintrags im Verlauf ändern. Beim neuesten Eintrag ändert sich damit auch der aktuelle Stand.
function logSheet(ex, i, done) {
  const e = ex.log[i];
  sheet(`<h3 tabindex="-1" autofocus>${esc(ex.name)}</h3>
    <p class="quick-now">${i ? 'Stand' : 'Start'} vom ${day(e.t)}</p>
    <form id="lf"><div class="grid">
      <div><label for="ls">Sätze</label><input id="ls" name="s" type="number" inputmode="numeric" min="1" step="1" required value="${e.sets}"></div>
      <div><label for="lr">Wdh</label><input id="lr" name="r" type="number" inputmode="numeric" min="1" step="1" required value="${e.reps}"></div>
      <div><label for="lw">Gewicht kg</label><input id="lw" name="w" inputmode="decimal" pattern="\\d{1,4}([.,]\\d)?" placeholder="leer = KG" value="${e.weight ? kg(e.weight) : ''}"></div>
    </div><button class="primary wide">Änderung speichern</button></form>`, (d, close) =>
    d.querySelector('#lf').onsubmit = ev => {
      ev.preventDefault();
      const f = ev.target;
      Object.assign(e, { sets: num(f.s.value), reps: num(f.r.value), weight: r1(num(f.w.value)) || 0 });
      if (i === ex.log.length - 1) Object.assign(ex, { sets: e.sets, reps: e.reps, weight: e.weight });
      save(); close(); done();
    });
}

// Verlauf: Änderungen am Stand und eingetragene Trainings, neueste oben. Trainings mit einer Zeile pro Satz,
// jeder Eintrag mit seinem Score und der Veränderung zum Eintrag davor.
const LOG_SHORT = 5; // so viele Einträge zeigt der Verlauf, bis man „Ältere anzeigen“ antippt
let fullLog = ''; // Übung, deren Verlauf gerade ganz offen ist
function stats(ex) {
  const log = ex.log;
  const change = (a, b, key, label, f = kg) => a[key] === b[key] ? '' :
    `<span class="${b[key] > a[key] ? 'up' : 'down'}">${label}${f(a[key])} → ${f(b[key])}</span>`;
  const entries = [...log.map((e, i) => ({ t: e.t, sc: score(e), kind: i ? 'Stand' : 'Start', i, e })),
    ...(ex.sessions || []).map((s, i) => ({ t: s.t, sc: s.skip ? null : sessScore(ex, s), kind: 'Training', i, s }))].sort((a, b) => a.t - b.t);
  let last = null; // letzter gewerteter Eintrag
  for (const x of entries) { x.d = last && x.sc !== null ? (x.sc / last.sc - 1) * 100 : null; if (x.sc !== null) last = x; }
  const items = entries.reverse().map(x => {
    const del = x.s ? `<button class="icon" data-sdel="${x.i}" aria-label="Training vom ${day(x.t)} löschen">${I.x}</button>`
      : log.length > 1 ? `<button class="icon" data-del="${x.i}" aria-label="Eintrag vom ${day(x.t)} löschen">${I.x}</button>` : '';
    const delta = x.d === null ? '' : Math.abs(x.d) < 0.05 ? '<span class="delta">±0 %</span>'
      : `<span class="delta${x.d > 0 ? ' up' : ''}">${pct(x.d)}</span>`;
    let body;
    if (x.s) {
      const n = x.s.skip ? 0 : goalSets(ex, x.t);
      body = `<ol class="sets">${x.s.sets.map((y, j) => `<li${j >= n ? ' class="off"' : ''}><span>Satz ${j + 1}</span>
        <span><b>${y.reps}</b> Wdh</span><span>${y.weight ? `<b>${kg(y.weight)}</b> kg` : '<b>KG</b>'}</span></li>`).join('')}</ol>${x.s.note ? `<p class="tnote">${esc(x.s.note)}</p>` : ''}`;
    } else {
      const p = log[x.i - 1], e = x.e;
      body = `<p class="chg">${p ? [change(p, e, 'weight', '', wt), change(p, e, 'reps', 'Wdh '), change(p, e, 'sets', 'Sätze ')].filter(Boolean).join(' · ')
        : `${e.sets} × ${e.reps} · ${wt(e.weight)}`}</p>`;
    }
    return `<li class="entry" ${x.s ? `data-s="${x.i}"` : `data-l="${x.i}"`}><div class="eh"><time>${day(x.t)}</time><span class="kind">${x.kind}</span>
      <span class="sc">${x.sc === null ? 'ohne Wertung' : `Score ${kg(r1(x.sc))}`}</span>${delta}${del}</div>${body}</li>`;
  }).join('');
  const g = gainSince(ex, Date.now() - 30 * D);
  const pts = series(ex);
  return `<div class="h2row"><h2>Verlauf</h2>${entries.length > 1 ? `<button class="icon" id="hs" aria-label="Verlauf durchsuchen" aria-expanded="false">${I.search}</button>` : ''}</div>
    <input id="hq" type="search" placeholder="Notiz oder Datum" aria-label="Verlauf durchsuchen" enterkeyhint="search" autocomplete="off" hidden>
    ${pts.length > 1 ? chart(pts, ex.weight ? 'Score' : 'Wiederholungen', g === null ? '' : `Letzte 30 Tage <b>${pct(g)}</b>`) : ''}
    <ul class="log">${items}</ul>
    <button class="wide" id="older" hidden>Ältere anzeigen (${entries.length - LOG_SHORT})</button>
    <p class="empty" id="hn" hidden>Nichts gefunden.</p>
    ${hint('Lange drücken: Eintrag bearbeiten')}`;
}

// Zeiträume gleitend. Jahr erst, wenn Daten älter als 30 Tage sind, Gesamt erst ab einem Jahr.
const SPANS = { m: ['Monat', 30, 'in 30 Tagen'], y: ['Jahr', 365, 'in 12 Monaten'], all: ['Gesamt', Infinity, 'seit Start'] };
let period = 'm';

function progressPage() {
  const now = Date.now();
  const exs = db.plans.flatMap(p => p.exercises.map(ex => ({ p, ex }))).filter(({ ex }) => ex.log.length && series(ex)[0][1] > 0);
  const head = `<header>${back('#/')}<h1>Fortschritt</h1></header>`;
  if (!exs.length) { app.innerHTML = `${head}<main><p class="empty">Noch keine Übungen.</p></main>`; return; }
  const oldest = Math.min(...exs.map(({ ex }) => series(ex)[0][0]));
  const avail = ['m', ...(now - oldest > 30 * D ? ['y'] : []), ...(now - oldest > 365 * D ? ['all'] : [])];
  if (!avail.includes(period)) period = 'm';
  const [, days, text] = SPANS[period];
  const start = period === 'all' ? oldest : now - days * D;

  // Gesamtkurve im Zeitraum, gemessen am Stand zu Beginn des Zeitraums (= 0 %).
  const curve = list => {
    const pts = overall(list);
    let v0 = pts[0].v;
    for (const p of pts) { if (p.t > start) break; v0 = p.v; }
    const rel = v => (v / v0 - 1) * 100, vNow = rel(pts[pts.length - 1].v);
    return { gain: vNow, pts: [[start, 0], ...pts.filter(p => p.t > start).map(p => [p.t, rel(p.v)]), [now, vNow]] };
  };
  const total = curve(exs.map(x => x.ex));
  const plans = db.plans.map(p => ({ name: p.name, list: p.exercises.filter(e => exs.some(x => x.ex === e)) }))
    .filter(x => x.list.length).map(x => ({ name: x.name, gain: curve(x.list).gain })).sort((a, b) => b.gain - a.gain);
  const rows = exs.map(({ p, ex }) => {
    const idle = Math.floor((now - ex.log[ex.log.length - 1].t) / D);
    return { name: ex.name, gain: gainSince(ex, start), href: `#/ex/${p.id}/${ex.id}`,
      note: idle >= STALL_DAYS ? `seit ${Math.floor(idle / 7)} Wochen gleich` : '' };
  }).sort((a, b) => b.gain - a.gain);

  app.innerHTML = `${head}
    <main>
      ${avail.length > 1 ? `<div class="seg" role="tablist" aria-label="Zeitraum">${avail.map(k =>
        `<button role="tab" aria-selected="${k === period}" data-p="${k}">${SPANS[k][0]}</button>`).join('')}</div>` : ''}
      ${chart(total.pts, 'Alle Übungen', `<b>${pct(total.gain)}</b> ${text}`, ' %')}
      ${plans.length > 1 ? `<h2>Pläne</h2>${ranking(plans)}` : ''}
      <h2>Übungen</h2>${ranking(rows)}
      <p class="hint">Jede Übung zählt gleich viel, egal wie schwer. Grundlage ist der Score aus Gewicht und Wiederholungen, bei Körpergewicht zählen die Wiederholungen. Ist ein Training eingetragen, zählt der Durchschnitt seiner Sätze, höchstens so viele, wie bei der Übung eingestellt sind.</p>
    </main>`;
  app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { period = b.dataset.p; progressPage(); });
}

// Rangliste mit Balken ab einer gemeinsamen Nulllinie: Zuwachs grün nach rechts, Rückschritt grau nach links.
function ranking(items) {
  const max = Math.max(0, ...items.map(i => i.gain)), min = Math.min(0, ...items.map(i => i.gain));
  const span = max - min || 1, z = -min / span * 100;
  return `<ul class="rank">${items.map((it, i) => {
    const w = Math.abs(it.gain) / span * 100, left = it.gain >= 0 ? z : z - w;
    const body = `<span class="rname">${esc(it.name)}${it.note ? `<small class="stall">${it.note}</small>` : ''}</span>
      <span class="track">${min < 0 ? `<i class="zero" style="left:${z}%"></i>` : ''}<span class="fill${it.gain < 0 ? ' neg' : ''}" style="left:${left}%;width:${w}%;--i:${Math.min(i, 8)}"></span></span>
      <span class="rval">${pct(it.gain)}</span>`;
    return `<li>${it.href ? `<a class="rrow" href="${it.href}">${body}</a>` : `<div class="rrow">${body}</div>`}</li>`;
  }).join('')}</ul>`;
}

// Gesamt-Fortschritt als verketteter Index (Start = 100): bei jeder Änderung wächst er um die
// durchschnittliche Score-Veränderung der Übungen, die es davor schon gab. So zählt jede Übung
// gleich viel, und eine neu angelegte Übung drückt die Kurve nicht nach unten.
function overall(exs) {
  const ser = new Map(exs.map(e => [e, series(e)]));
  const times = perDay([...ser.values()].flat().sort((a, b) => a[0] - b[0])).map(([t]) => t);
  const at = (e, t) => { let s = 0; for (const [pt, v] of ser.get(e)) if (pt <= t) s = v; return s; };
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

// Trendlinie per kleinster Quadrate: v ≈ mv + slope · (t − mt).
function trend(pts) {
  const n = pts.length, mt = pts.reduce((s, p) => s + p[0], 0) / n, mv = pts.reduce((s, p) => s + p[1], 0) / n;
  const sxx = pts.reduce((s, [t]) => s + (t - mt) ** 2, 0);
  const slope = sxx ? pts.reduce((s, [t, v]) => s + (t - mt) * (v - mv), 0) / sxx : 0;
  return t => mv + slope * (t - mt);
}

// Linie aus [Zeit, Wert]-Paaren, darunter ein Hauch Fläche, gestrichelt der Trend. Zeichnet sich beim Öffnen,
// Antippen oder Wischen zeigt Datum und Wert oben rechts.
function chart(pts, title, note, unit = '') {
  const W = 320, H = 140, L = unit ? 42 : 34, R = 8, T = 10, B = 22;
  const fmt = v => unit ? pct(v) : kg(r1(v));
  const fit = trend(pts);
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  const vs = pts.map(p => p[1]).concat(fit(t0), fit(t1));
  const v0 = Math.min(...vs), v1 = Math.max(...vs); // Skala inkl. Trendlinie
  const d0 = Math.min(...pts.map(p => p[1])), d1 = Math.max(...pts.map(p => p[1])); // Beschriftung nur echte Werte
  const x = t => +(L + (t1 > t0 ? (t - t0) / (t1 - t0) : 1) * (W - L - R)).toFixed(1);
  const y = v => +(T + (v1 > v0 ? (v1 - v) / (v1 - v0) : 0.5) * (H - T - B)).toFixed(1);
  const line = pts.map(([t, v]) => `${x(t)},${y(v)}`).join(' ');
  const data = pts.map(([t, v]) => [x(t), y(v), `${day(t)} · ${fmt(v)}`]);
  return `<figure><figcaption><span>${title}</span><span class="note">${note}</span></figcaption>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" data-pts="${esc(JSON.stringify(data))}">
    <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--acc)" stop-opacity=".16"/><stop offset="1" stop-color="var(--acc)" stop-opacity="0"/></linearGradient></defs>
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#30343c"/>
    <polygon class="fade" points="${x(t0)},${H - B} ${line} ${x(t1)},${H - B}" fill="url(#fill)"/>
    <line class="fade late" x1="${x(t0)}" y1="${y(fit(t0))}" x2="${x(t1)}" y2="${y(fit(t1))}" stroke="#9aa0ab" stroke-width="1.5" stroke-dasharray="5 4"/>
    <polyline class="draw" pathLength="1" points="${line}" fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <text x="${L - 6}" y="${y(d1) + 4}" text-anchor="end">${fmt(d1)}</text>
    ${d1 > d0 ? `<text x="${L - 6}" y="${y(d0) + 4}" text-anchor="end">${fmt(d0)}</text>` : ''}
    <text x="${L}" y="${H - 6}">${day(t0)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${day(t1)}</text>
    <g class="cursor"><line class="cl" y1="${T}" y2="${H - B}" stroke="#9aa0ab"/><circle class="cd" r="4.5" fill="var(--acc)" stroke="#22252c" stroke-width="2"/></g>
  </svg></figure>`;
}

// Diagramm abtasten: nächster Punkt zur Fingerposition, Wert ersetzt kurz die Beschriftung oben rechts.
function scrub(svg, e) {
  const data = JSON.parse(svg.dataset.pts), r = svg.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width * svg.viewBox.baseVal.width;
  const [cx, cy, label] = data.reduce((a, b) => Math.abs(b[0] - px) < Math.abs(a[0] - px) ? b : a);
  svg.classList.add('scrub');
  svg.querySelector('.cl').setAttribute('x1', cx); svg.querySelector('.cl').setAttribute('x2', cx);
  svg.querySelector('.cd').setAttribute('cx', cx); svg.querySelector('.cd').setAttribute('cy', cy);
  const n = svg.closest('figure').querySelector('.note');
  n.dataset.orig ??= n.innerHTML;
  n.textContent = label;
}
function unscrub(svg) {
  svg.classList.remove('scrub');
  const n = svg.closest('figure').querySelector('.note');
  if (n.dataset.orig != null) { n.innerHTML = n.dataset.orig; delete n.dataset.orig; }
}
app.addEventListener('pointerdown', e => {
  const svg = e.target.closest('svg.chart');
  app.querySelectorAll('svg.chart.scrub').forEach(s => s !== svg && unscrub(s));
  if (svg) scrub(svg, e);
});
app.addEventListener('pointermove', e => {
  const svg = e.target.closest('svg.chart');
  if (svg && (e.pointerType === 'mouse' || e.buttons)) scrub(svg, e);
});
app.addEventListener('pointerout', e => {
  const svg = e.target.closest('svg.chart');
  if (svg && e.pointerType === 'mouse' && !svg.contains(e.relatedTarget)) unscrub(svg);
});

applyAccent();
route();
showNews();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
