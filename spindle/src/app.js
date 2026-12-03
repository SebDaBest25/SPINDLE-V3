// SPINDLE - window logic. Made by Seb.
const bridge = window.spindle || window.mockSpindle;
const api = (name, ...args) => bridge.call(name, ...args);

let S = null;          // everything from the main process
let page = 'play';
const ui = { picked: new Set(), storeTab: 'all', store: null, storeQ: '', storeSort: 'popular', updates: {}, updatesAt: 0, filter: 'all', search: '', cfgFile: null, cfg: null, cfgChanges: {}, logFilter: 'all', log: null, icons: {}, drawer: null };

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n || 0} B`);
function ago(t) {
  if (!t) return 'never';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString();
}
// A neat generated icon for mods that don't ship one (colour picked from the name).
function genIcon(name) {
  let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const initials = String(name).replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+|(?=[A-Z][a-z])/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  return `<span class="gen-icon" style="--h:${hue}">${esc(initials)}</span>`;
}
const iconHtml = (src, name) => (src ? `<img src="${esc(src)}" alt="" loading="lazy" data-name="${esc(name)}"/>` : genIcon(name));
// If a mod's icon can't load, swap in a generated one.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img && img.tagName === 'IMG' && img.dataset.name !== undefined) { const t = document.createElement('template'); t.innerHTML = genIcon(img.dataset.name); img.replaceWith(t.content); }
}, true);

// ---------- Safe mini Markdown (for mod info pages) ----------
// Everything is escaped first. Only https links/images survive. No HTML from the page is ever run.
function renderMarkdown(md) {
  const images = [];
  const safeUrl = (u) => { try { const x = new URL(u.trim()); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
  let text = String(md || '').replace(/\r/g, '');
  text = text.replace(/<img[^>]*src=["']([^"']+)["'][^>]*>/gi, (_, u) => { const x = safeUrl(u); if (x) images.push(x); return ''; });
  text = text.replace(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g, (_, u) => { const x = safeUrl(u); if (x) images.push(x); return ''; });
  text = text.replace(/<[^>]+>/g, '');
  const blocks = [];
  text = text.replace(/```[\s\S]*?```/g, (m) => { blocks.push(m.replace(/```\w*\n?|```/g, '')); return `\u0000${blocks.length - 1}\u0000`; });
  const inline = (t) => esc(t)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, u) => { const x = safeUrl(u.replace(/&amp;/g, '&')); return x ? `<a class="link" data-act="url" data-id="${esc(x)}">${label}</a>` : label; });
  const out = [];
  let list = null;
  const flush = () => { if (list) { out.push(`<${list.t}>${list.items.join('')}</${list.t}>`); list = null; } };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    let m;
    if (/^\u0000\d+\u0000$/.test(line.trim())) { flush(); out.push(`<pre>${esc(blocks[Number(line.trim().slice(1, -1))])}</pre>`); continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*)/))) { flush(); out.push(`<h${Math.min(6, m[1].length + 2)}>${inline(m[2])}</h${Math.min(6, m[1].length + 2)}>`); continue; }
    if ((m = line.match(/^\s*[-*+]\s+(.*)/))) { if (!list || list.t !== 'ul') { flush(); list = { t: 'ul', items: [] }; } list.items.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (!list || list.t !== 'ol') { flush(); list = { t: 'ol', items: [] }; } list.items.push(`<li>${inline(m[1])}</li>`); continue; }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) { flush(); out.push('<hr/>'); continue; }
    if (!line.trim()) { flush(); continue; }
    flush(); out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return { html: out.join(''), images: [...new Set(images)].slice(0, 12) };
}

const VERDICT = { clean: ['clean', 'Safe'], caution: ['caution', 'Check this'], danger: ['danger', 'Blocked'] };
const REASON = { manual: 'You made it', 'before-modded-run': 'Before modded run', 'after-modded-run': 'After modded run', 'before-restore': 'Before restore', 'before-slot-copy': 'Before slot copy', 'before-slot-delete': 'Before slot delete', 'before-import': 'Before import' };
const hm = (ms) => { const m = Math.round((ms || 0) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const SOURCE = { gamepass: 'Game Pass', steam: 'Steam', custom: 'Custom folder', pc: 'Steam / PC' };

// ---------- Icons ----------
const I = {
  phone: '<svg viewBox="0 0 24 24" class="ico"><rect x="7" y="3" width="10" height="18" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M11 17.5h2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  lock: '<svg viewBox="0 0 24 24" class="ico-s"><rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  dl: '<svg viewBox="0 0 24 24" class="ico-s"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  star: '<svg viewBox="0 0 24 24" class="ico-s"><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  tick: '<svg viewBox="0 0 24 24" class="ico-s"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24" class="ico"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6zM12 15v5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  restore: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12l4 4 10-10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M5 19h4L19 9l-4-4L5 15v4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 15V5h10" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  out: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 9l5-5 5 5M5 20h14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  in: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  folder: '<svg viewBox="0 0 24 24" class="ico"><path d="M3 7h6l2 2h10v10H3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" class="ico-s"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>',
  back: '<svg viewBox="0 0 24 24" class="ico-s"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" class="ico"><path d="M20 12a8 8 0 1 1-2.5-5.8M20 4v4h-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// ---------- Feedback ----------
function toast(msg, kind = '') {
  const t = $('#toast');
  t.className = `toast show ${kind}`;
  t.textContent = msg;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 3600);
}
function busy(text) {
  const b = $('#busy');
  if (!text) return b.classList.remove('show');
  $('#busy-text').textContent = text;
  b.classList.add('show');
}
// modal({ title, html, input, placeholder, value, ok, danger, cancel }) -> Promise(value | true | false)
function modal(o) {
  return new Promise((resolve) => {
    const card = $('#modal-card');
    card.innerHTML = `
      <h3>${esc(o.title)}</h3>
      ${o.html || ''}
      ${o.input ? `<input class="input" id="m-input" type="${o.input}" placeholder="${esc(o.placeholder || '')}" value="${esc(o.value || '')}" spellcheck="false"/>` : ''}
      ${o.after || ''}
      <div class="modal-actions">
        ${o.cancel === false ? '' : `<button class="btn btn-soft sm" id="m-cancel">${esc(o.cancel || 'Cancel')}</button>`}
        <button class="btn ${o.danger ? 'btn-danger' : 'btn-red'} sm" id="m-ok">${esc(o.ok || 'OK')}</button>
      </div>`;
    $('#modal').classList.add('show');
    const inp = $('#m-input');
    if (inp) { inp.focus(); inp.select(); }
    const done = (v) => { $('#modal').classList.remove('show'); resolve(v); };
    $('#m-ok').onclick = () => done(inp ? inp.value : true);
    if ($('#m-cancel')) $('#m-cancel').onclick = () => done(false);
    card.onkeydown = (e) => { if (e.key === 'Enter' && inp) done(inp.value); if (e.key === 'Escape') done(false); };
  });
}
const confirmBox = (title, text, ok = 'Yes', danger = false) => modal({ title, html: `<p>${esc(text)}</p>`, ok, danger });
const info = (title, html) => modal({ title, html, ok: 'Got it', cancel: false });

// Run an action, show errors in plain words, then redraw.
async function act(name, args = [], { working, done, quiet } = {}) {
  if (working) busy(working);
  const r = await api(name, ...args);
  busy(null);
  if (!r.ok) { if (!quiet) info('That did not work', `<p>${esc(r.error)}</p>`); return null; }
  if (done) toast(done, 'good');
  await refresh();
  return r;
}

// ---------- State ----------
async function refresh() {
  const r = await api('state');
  if (!r.ok) return;
  S = r;
  document.body.classList.toggle('calm', !!S.settings.reduceMotion);
  document.body.classList.toggle('mac', S.platform === 'darwin');
  document.body.classList.toggle('notwin', S.platform && S.platform !== 'win32');
  if (document.body.dataset.theme !== (S.settings.theme || 'silk')) { document.body.dataset.theme = S.settings.theme || 'silk'; window.dispatchEvent(new Event('themechange')); }
  if ($('#screen-app').classList.contains('active')) { renderChrome(); renderPage(); }
  else renderSignin();
}

function show(screen) {
  $$('.screen').forEach((s) => s.classList.remove('active'));
  $(`#screen-${screen}`).classList.add('active');
  if (screen === 'app') { renderChrome(); renderPage(); } else renderSignin();
}

const activeProfile = () => S.profiles.list.find((p) => p.id === S.profiles.active) || S.profiles.list[0];
const modById = (id) => S.mods.find((m) => m.id === id);
const flagged = () => S.mods.filter((m) => m.quarantined || (m.scan && m.scan.verdict !== 'clean'));
const isOn = (m) => activeProfile().mods.includes(m.id);

// ---------- Signed-out screen ----------
function renderSignin() {
  if (!S) return;
  const rows = [];
  const g = S.game;
  rows.push(g.found ? { c: 'ok', t: 'Silksong', s: `Found (${SOURCE[g.source]}) · ${g.folder}` } : { c: 'bad', t: 'Silksong', s: 'Not found yet', fix: true });
  rows.push(S.saves.found ? { c: 'ok', t: 'Save files', s: S.saves.slots.length ? `${S.saves.slots.length} save slots found` : `${S.saves.fileCount} save files found` } : { c: 'warn', t: 'Save files', s: 'None yet, play once to make one' });
  rows.push(S.loader.installed ? { c: 'ok', t: 'Mod loader', s: 'Installed' } : { c: 'warn', t: 'Mod loader', s: 'Not installed yet, one click later' });
  $('#checks').innerHTML = rows.map((r) => `<li class="check ${r.c}"><span class="state"></span><div><b>${r.t}</b><small title="${esc(r.s)}">${esc(r.s)}</small></div>${r.fix ? '<button class="fix" data-act="pick-game">Find it</button>' : ''}</li>`).join('');
}

// ---------- Sidebar ----------
function renderChrome() {
  const p = activeProfile();
  $('#pdot').style.background = `linear-gradient(145deg, ${p.color}, #2a1418)`;
  $('#pname').textContent = p.name;
  $('#nav-mods').textContent = S.mods.length ? `${p.mods.length}/${S.mods.length}` : '';
  $('#nav-safety').textContent = flagged().length || '';
  $('#nav-packs').textContent = S.profiles.list.length;
  $('#nav-logs').textContent = '';
  $$('.nav').forEach((n) => n.classList.toggle('active', n.dataset.page === page));
  $('#nav-phone').textContent = S.pad && S.pad.phones ? '●' : '';
  if (['safety', 'configs', 'logs', 'settings'].includes(page)) $('#more-toggle').classList.add('more-open');
  $('#tb-run').textContent = S.session.running ? `Silksong running · ${S.session.mode}` : '';

  const acc = S.accounts.xbox || S.accounts.steam;
  $('#account-chip').innerHTML = acc
    ? `<span class="avatar ${acc.type}">${acc.avatar ? `<img src="${esc(acc.avatar)}" alt=""/>` : esc(acc.name[0])}</span><span class="ellipsis"><b class="ellipsis">${esc(acc.name)}</b><small>${acc.type === 'xbox' ? 'Xbox' : 'Steam'} · signed in</small></span>`
    : '<span class="avatar">?</span><span><b>Not signed in</b><small>Tap to sign in</small></span>';

  $('#profile-menu').innerHTML = `
    ${S.profiles.list.map((x) => `<button class="pm-item ${x.id === p.id ? 'active' : ''}" data-act="profile-use" data-id="${esc(x.id)}"><span class="pdot" style="background:${esc(x.color)}"></span><b>${esc(x.name)}</b><small>${x.mods.length} mod${x.mods.length === 1 ? "" : "s"}</small></button>`).join('')}
    <div class="pm-sep"></div>
    <button class="pm-item" data-act="go" data-id="packs">All modpacks…</button>
    <button class="pm-item" data-act="profile-new">+ New modpack</button>
    <button class="pm-item" data-act="profile-dup">Duplicate “${esc(p.name)}”</button>
    <button class="pm-item" data-act="profile-rename">Rename</button>
    <button class="pm-item" data-act="profile-share">Share code</button>
    <button class="pm-item" data-act="profile-import">Paste a share code</button>
    ${S.profiles.list.length > 1 ? '<button class="pm-item" data-act="profile-delete" style="color:#ff8f99">Delete this modpack</button>' : ''}`;
}

// ---------- Pages ----------
const PAGES = { packs: packsPage, browse: browsePage, phone: phonePage, play: playPage, mods: modsPage, saves: savesPage, safety: safetyPage, configs: configsPage, logs: logsPage, settings: settingsPage };
function renderPage() {
  const el = $('#page');
  el.innerHTML = PAGES[page]();
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  if (page === 'mods' || page === 'packs') loadIcons();
}
function go(p) {
  if (p === 'packs') ui.pack = null;
  page = p;
  closeDrawer();
  renderChrome();
  renderPage();
  if (p === 'logs' || p === 'play') loadLog();
  if (p === 'configs') loadConfigs();
  if (p === 'browse' || p === 'packs') loadStore();
  if (p === 'packs') loadIcons();
  if (p === 'mods') { loadUpdates(); loadStore(); }
}
// force = fetch a fresh list from Thunderstore. quiet = just re-read what SPINDLE has learned so far.
async function loadStore(force, quiet) {
  if (ui.store && !force && !quiet) return;
  const r = await api('browse:list', !!force && !quiet);
  ui.store = r.ok ? tagStore(r.items) : { error: r.error };
  if (page === 'browse' || page === 'mods' || page === 'packs') { const y = $('#page').scrollTop; renderPage(); $('#page').scrollTop = y; }
}
async function loadUpdates() {
  if (Date.now() - ui.updatesAt < 10 * 60 * 1000) return;
  ui.updatesAt = Date.now();
  const r = await api('mods:updates');
  if (r.ok) { ui.updates = r.updates; if (page === 'mods') renderPage(); }
}

function problemAlerts() {
  return S.problems.length ? `<div class="alerts mt">${S.problems.map((x) => `
    <div class="alert ${x.level === 'danger' ? 'danger' : ''}"><span class="state ${x.level === 'danger' ? 'bad' : 'warn'}" style="display:grid"></span><span>${esc(x.text)}</span>
    ${x.fix ? `<button class="btn btn-soft sm" data-act="mod-on" data-id="${esc(x.fix)}">Switch it on</button>` : ''}</div>`).join('')}</div>` : '';
}

function playPage() {
  const p = activeProfile();
  const g = S.game;
  const L = S.loader;
  const lastBackup = S.saves.backups[0];
  const enabled = S.mods.filter((m) => isOn(m) && !m.quarantined);
  const steps = [
    { done: L.installed, t: 'Set up the mod loader', s: 'One click. SPINDLE downloads BepInEx and keeps a list so it can remove it cleanly.', btn: '<button class="btn btn-red sm" data-act="loader-install">Set it up</button>' },
    { done: S.mods.length > 0, t: 'Add your mods', s: 'Drop .zip or .dll files anywhere in SPINDLE. Each one gets a virus check.', btn: '<button class="btn btn-soft sm" data-act="mods-add">Add mods</button>' },
    { done: p.mods.length > 0, t: 'Switch mods on', s: `Pick which mods the “${esc(p.name)}” modpack uses, or grab a ready-made pack.`, btn: '<button class="btn btn-soft sm" data-act="go" data-id="packs">Open Modpacks</button>' },
  ];
  const nowIdx = steps.findIndex((s) => !s.done);

  return `
  <div class="play-hero card">
    <p class="eyebrow">${esc(p.name)} modpack</p>
    <h1 class="play-title">Hollow Knight: Silksong</h1>
    <div class="play-sub">
      ${g.found ? `<span class="tag clean">${SOURCE[g.source]} copy found</span>` : '<span class="tag danger">Game not found</span>'}
      ${L.installed ? '<span class="tag clean">Mod loader ready</span>' : '<span class="tag caution">Mod loader not set up</span>'}
      <span class="tag plain">${enabled.length} mod${enabled.length === 1 ? '' : 's'} on</span>
    </div>
    ${S.session.running ? `
      <div class="running"><span class="pulse"></span><div><b>Silksong is running · ${esc(S.session.mode)}</b><div class="muted" style="font-size:13px;margin-top:3px">${S.session.mode === 'modded' ? 'When you close the game, SPINDLE tidies up and puts your normal saves back.' : 'Have fun!'}</div></div></div>`
    : `
      <div class="play-row">
        <button class="btn-play" data-act="play-modded" ${!g.found || !L.installed ? 'disabled' : ''}><b>Play modded</b><small>${!L.installed ? 'Set up the mod loader first' : `${enabled.length} mod${enabled.length === 1 ? '' : 's'} · saves protected`}</small></button>
        <button class="btn-play alt" data-act="play-normal" ${!g.found ? 'disabled' : ''}><b>Play normal</b><small>No mods, untouched game</small></button>
      </div>
      <div class="row mt"><button class="btn btn-soft" data-act="quick-mobile" ${!g.found ? 'disabled' : ''}>${I.phone}Quick mobile play</button><span class="dim" style="font-size:12px">Play on your phone or tablet</span></div>`}
    ${S.platform && S.platform !== 'win32' ? '<div class="alerts mt"><div class="alert info"><span>On Mac and Linux, SPINDLE manages saves, checks mods and starts the normal game. Modded play is Windows only for now.</span></div></div>' : ''}
    ${!g.found ? '<div class="alerts mt"><div class="alert danger"><span class="state bad" style="display:grid"></span><span>SPINDLE could not find Silksong.</span><button class="btn btn-soft sm" data-act="pick-game">Find the folder</button></div></div>' : ''}
  </div>
  ${nowIdx >= 0 ? `
  <div class="mt-l"><p class="section-title" style="margin-bottom:12px">Get ready · step ${nowIdx + 1} of 3</p>
    <div class="steps">${steps.map((s, i) => `<div class="step ${s.done ? 'done' : i === nowIdx ? 'now' : ''}"><span class="num">${s.done ? I.tick : i + 1}</span><div><b>${s.t}</b><small>${s.s}</small>${i === nowIdx ? s.btn : ''}</div></div>`).join('')}</div>
  </div>` : ''}
  ${ui.log && ui.log.found && ui.log.errors && !S.session.running ? `<div class="crash-banner mt-l"><span class="state" style="display:grid;background:rgba(224,65,79,.15);color:var(--red-hot)">!</span><div style="flex:1"><b>Your last modded run had ${ui.log.errors} error${ui.log.errors === 1 ? '' : 's'}</b><div class="muted" style="font-size:13px;margin-top:2px">SPINDLE can work out which mod caused it.</div></div><button class="btn btn-red sm" data-act="crash-explain">Find the cause</button></div>` : ''}
  ${problemAlerts()}
  <div class="grid-3 mt-l" style="grid-template-columns:repeat(4,minmax(0,1fr))">
    <div class="tile" data-act="go" data-id="mods"><h4>Mods on</h4><p>${enabled.length}<span class="dim" style="font-size:15px"> / ${S.mods.length}</span></p><small>in ${esc(p.name)}</small></div>
    <div class="tile" data-act="go" data-id="saves"><h4>Last backup</h4><p>${lastBackup ? ago(lastBackup.created) : 'None'}</p><small>${S.saves.backups.length} backups kept</small></div>
    <div class="tile" data-act="go" data-id="safety"><h4>Safety</h4><p>${flagged().length ? `${flagged().length} flagged` : 'All clear'}</p><small>${[S.keys.vtKey && 'VirusTotal', S.keys.aiKey && 'AI'].filter(Boolean).join(' + ') || 'Rules only'} check</small></div>
    <div class="tile" data-act="go" data-id="saves"><h4>Playtime</h4><p>${hm((S.stats.profiles[p.id] || {}).ms)}</p><small>${(S.stats.profiles[p.id] || {}).runs || 0} runs · ${hm(S.stats.total)} all packs</small></div>
  </div>
  <div class="card panel mt-l" style="padding:16px 20px"><div class="setting-row" style="padding:0">
    <div class="txt"><b>Safe mode</b><small>${p.safe ? 'All mods are off. Turn safe mode off to bring them all back.' : 'Turn every mod off in one tap. Your mod list is remembered.'}</small></div>
    <button class="switch ${p.safe ? 'on' : ''}" data-act="safe-toggle"></button></div></div>`;
}

function modsPage() {
  const p = activeProfile();
  let list = S.mods;
  const q = ui.search.toLowerCase();
  if (q) list = list.filter((m) => `${m.name} ${m.author} ${m.description}`.toLowerCase().includes(q));
  if (ui.filter === 'on') list = list.filter(isOn);
  if (ui.filter === 'off') list = list.filter((m) => !isOn(m));
  if (ui.filter === 'flagged') list = list.filter((m) => m.quarantined || m.scan.verdict !== 'clean');

  return `
  <div class="page-head">
    <div><p class="eyebrow">${esc(p.name)} modpack</p><h1>Mods</h1><p>${p.mods.length} on · ${S.mods.length} in your library</p></div>
    <div class="actions">${Object.keys(ui.updates).filter((id) => modById(id)).length ? `<button class="btn btn-soft" data-act="update-all">${I.refresh}Update all (${Object.keys(ui.updates).filter((id) => modById(id)).length})</button>` : ''}<button class="btn btn-soft" data-act="go" data-id="browse">Get mods</button><button class="btn btn-red" data-act="mods-add">${I.plus}Add files</button></div>
  </div>
  ${!S.loader.installed ? '<div class="alerts" style="margin-bottom:16px"><div class="alert info"><span class="state" style="display:grid;background:rgba(127,176,201,.15);color:var(--info)">i</span><span>The mod loader is not set up yet. You can add mods now, they’ll be ready once it is.</span><button class="btn btn-soft sm" data-act="loader-install">Set it up</button></div></div>' : ''}
  ${S.mods.length ? `
  <div class="toolbar">
    <label class="search">${I.search}<input class="input" id="mod-search" placeholder="Search your mods" value="${esc(ui.search)}"/></label>
    <div class="chips">${[['all', 'All'], ['on', 'On'], ['off', 'Off'], ['flagged', 'Flagged']].map(([k, l]) => `<button class="chip ${ui.filter === k ? 'on' : ''}" data-act="filter" data-id="${k}">${l}</button>`).join('')}</div>
  </div>
  ${problemAlerts().replace('alerts mt', 'alerts')}
  <div class="mod-list ${S.problems.length ? 'mt' : ''}">
    ${list.map(modRow).join('') || '<div class="empty"><p>No mods match.</p></div>'}
  </div>` : `
  <div class="empty mt">
    <div class="big">No mods yet</div>
    <p>Add your mod files (.zip or .dll). You can also drag them anywhere onto SPINDLE. Every file gets a virus check before it goes anywhere near your game.</p>
    <button class="btn btn-red" data-act="mods-add">${I.plus}Add mods</button>
  </div>`}`;
}

function modRow(m) {
  const on = isOn(m);
  const [cls, label] = m.quarantined ? VERDICT.danger : VERDICT[m.scan.verdict];
  const icon = ui.icons[m.id];
  return `
  <div class="mod ${on ? '' : 'off'} ${m.quarantined ? 'blocked' : ''}" data-act="mod-open" data-id="${esc(m.id)}">
    <div class="mod-icon">${icon ? `<img src="${icon}" alt=""/>` : (storeIcon(m) ? iconHtml(storeIcon(m), m.name) : genIcon(m.name))}</div>
    <div style="min-width:0">
      <div class="mod-name"><b>${esc(m.name)}</b><span>${esc(m.version ? `v${m.version}` : '')}${m.author ? ` · ${esc(m.author)}` : ''}</span></div>
      <div class="mod-desc">${esc(m.description || m.fileName)}</div>
    </div>
    <div class="mod-tags">
      <span class="tag ${cls}">${label}</span>
      ${m.steamOnly ? '<span class="tag info plain">Steam only?</span>' : ''}
      ${m.userOverride ? '<span class="tag plain">Allowed by you</span>' : ''}
      ${ui.updates[m.id] ? `<button class="update-pill" data-act="mod-update" data-id="${esc(m.id)}">Update to v${esc(ui.updates[m.id].version)}</button>` : ''}
    </div>
    <button class="switch ${on && !m.quarantined ? 'on' : ''}" data-act="mod-toggle" data-id="${esc(m.id)}" ${m.quarantined ? 'disabled title="Blocked mods can’t be switched on"' : ''}></button>
  </div>`;
}

async function loadIcons() {
  for (const m of S.mods) {
    if (ui.icons[m.id] !== undefined) continue;
    const r = await api('mods:icon', m.id);
    ui.icons[m.id] = (r.ok && r.icon) || null;
    if (r.ok && r.icon && page === 'mods') {
      const el = document.querySelector(`.mod[data-id="${CSS.escape(m.id)}"] .mod-icon`);
      if (el) el.innerHTML = `<img src="${r.icon}" alt=""/>`;
    }
  }
}

// ---------- Mod drawer ----------
function verdictText(m) {
  if (m.quarantined && !m.userOverride) return ['danger', 'Blocked and quarantined', 'SPINDLE found signs of something harmful, so this mod is locked away and can’t reach your game.'];
  const v = m.scan.verdict;
  if (v === 'clean') return ['clean', 'Looks safe', 'Nothing harmful found.'];
  if (v === 'caution') return ['caution', 'Check this one', 'Nothing clearly harmful, but it does a few things worth knowing about before you use it.'];
  return ['danger', 'You allowed this mod', 'SPINDLE flagged it as harmful, but you chose to trust it.'];
}
function layerLabel(v) {
  return { clean: '<span class="tag clean">Safe</span>', caution: '<span class="tag caution">Careful</span>', danger: '<span class="tag danger">Harmful</span>', skipped: '<span class="tag plain">Off</span>', error: '<span class="tag plain">Failed</span>' }[v] || esc(v);
}
function openDrawer(id) {
  const m = modById(id);
  if (!m) return;
  ui.drawer = id;
  const [cls, title, text] = verdictText(m);
  const sc = m.scan;
  const findings = sc.findings.filter((f) => f.level !== 'info');
  const infos = sc.findings.filter((f) => f.level === 'info');
  $('#drawer').innerHTML = `
    <button class="close-x" data-act="drawer-close">${I.x}</button>
    <div class="d-head">
      <div class="mod-icon">${ui.icons[m.id] ? `<img src="${ui.icons[m.id]}" alt=""/>` : (storeIcon(m) ? iconHtml(storeIcon(m), m.name) : genIcon(m.name))}</div>
      <div><h2>${esc(m.name)}</h2><div class="muted" style="margin-top:4px">${esc(m.version ? `v${m.version}` : 'No version')}${m.author ? ` · by ${esc(m.author)}` : ''}</div></div>
    </div>
    ${m.description ? `<p class="muted" style="margin-top:16px;line-height:1.55">${esc(m.description)}</p>` : ''}
    <div class="verdict ${cls}">
      <h3>${title}</h3>
      <p class="muted" style="margin-top:6px;line-height:1.5">${esc(sc.ai ? sc.ai.summary : text)}</p>
      <div class="layers">
        <div class="layer"><b>Rules</b>${layerLabel(sc.layers.rules)}</div>
        <div class="layer"><b>VirusTotal</b>${layerLabel(sc.layers.virustotal)}</div>
        <div class="layer"><b>AI</b>${layerLabel(sc.layers.ai)}</div>
      </div>
      ${sc.vtError || sc.aiError ? `<p class="dim" style="font-size:12px;margin-top:10px">${esc([sc.vtError, sc.aiError].filter(Boolean).join(' '))}</p>` : ''}
    </div>
    ${findings.length || (sc.ai && sc.ai.reasons && sc.ai.reasons.length) ? `
    <p class="section-title mt-l">What SPINDLE found</p>
    <div class="mt">
      ${findings.map((f) => `<div class="finding"><b><span class="tag ${f.level}">${f.level === 'danger' ? 'Harmful' : 'Careful'}</span>${esc(f.title)}</b><p>${esc(f.detail)}${f.file ? ` <span class="dim">(${esc(f.file)})</span>` : ''}</p></div>`).join('')}
      ${sc.ai && sc.ai.reasons ? sc.ai.reasons.map((r) => `<div class="finding"><b><span class="tag info plain">AI</span>${esc(r)}</b></div>`).join('') : ''}
    </div>` : ''}
    <p class="section-title mt-l">Details</p>
    <dl class="kv mt">
      <dt>File</dt><dd>${esc(m.fileName)}</dd>
      <dt>Size</dt><dd>${size(m.size)} · ${m.deploy.length} file${m.deploy.length === 1 ? '' : 's'}</dd>
      <dt>Added</dt><dd>${ago(m.added)}${m.updated !== m.added ? ` · updated ${ago(m.updated)}` : ''}</dd>
      <dt>Checked</dt><dd>${ago(sc.scannedAt)}</dd>
      ${m.dependencies.length ? `<dt>Needs</dt><dd>${m.dependencies.map((d) => esc(d.replace(/-\d+\.\d+\.\d+$/, ''))).join(', ')}</dd>` : ''}
      ${sc.tags.length ? `<dt>Uses</dt><dd>${sc.tags.map(esc).join(', ')}</dd>` : ''}
      ${infos.length ? `<dt>Web links</dt><dd class="mono" style="font-size:11px">${esc(infos[0].detail)}</dd>` : ''}
      ${m.website ? `<dt>Website</dt><dd><a class="link" data-act="url" data-id="${esc(m.website)}">${esc(m.website)}</a></dd>` : ''}
    </dl>
    ${m.steamOnly ? '<div class="alerts mt"><div class="alert info"><span>This mod mentions Steam. It may not work on the Game Pass version.</span></div></div>' : ''}
    <div class="row mt-l" style="flex-wrap:wrap;gap:8px">
      ${m.quarantined ? `<button class="btn btn-danger sm" data-act="mod-allow" data-id="${esc(m.id)}">Allow anyway…</button>` : `<button class="btn ${isOn(m) ? 'btn-soft' : 'btn-red'} sm" data-act="mod-toggle" data-id="${esc(m.id)}">${isOn(m) ? 'Switch off' : 'Switch on'}</button>`}
      <button class="btn btn-soft sm" data-act="mod-rescan" data-id="${esc(m.id)}">${I.refresh}Check again</button>
      ${storeItem(m.id) ? `<button class="btn btn-soft sm" data-act="mod-info" data-id="${esc(m.id)}">Info & photos</button>` : ''}
      <span class="spacer"></span>
      <button class="btn btn-soft sm" data-act="mod-remove" data-id="${esc(m.id)}">Remove</button>
    </div>`;
  $('#drawer').classList.add('show');
}
// ---------- Mod info panel (from Get mods) ----------
async function openStoreDrawer(fullName) {
  const m = Array.isArray(ui.store) && ui.store.find((x) => x.fullName === fullName);
  if (!m) return;
  const f = FEATURED.find((x) => norm(x.owner) === norm(m.owner) && norm(m.name).startsWith(norm(x.name)));
  const title = (f && f.title) || m.name;
  const mine = S.mods.find((x) => x.id === m.id);
  ui.drawer = 'store:' + fullName;
  const head = `
    <button class="close-x" data-act="drawer-close">${I.x}</button>
    <div class="d-head"><div class="mod-icon big">${iconHtml(m.icon, title)}</div>
      <div><h2>${esc(title)}</h2><div class="muted" style="margin-top:4px">by ${esc(m.owner)} · v${esc(m.version)}</div>
      ${f ? '<span class="tag clean" style="margin-top:8px">Trusted pick</span>' : ''}</div></div>
    <div class="stats">
      <div><b>${m.downloads.toLocaleString()}</b><small>downloads</small></div>
      <div><b>${m.rating}</b><small>likes</small></div>
      <div><b>${ago(m.updated)}</b><small>updated</small></div>
      <div><b>${m.size ? size(m.size) : '-'}</b><small>size</small></div>
    </div>
    <div class="row mt" style="gap:8px;flex-wrap:wrap">
      ${mine ? (ui.updates[m.id] ? `<button class="btn btn-red sm" data-act="mod-update" data-id="${esc(m.id)}">Update to v${esc(ui.updates[m.id].version)}</button>` : '<span class="tag clean">In your library</span>') : `<button class="btn btn-red" data-act="store-get" data-id="${esc(m.fullName)}">${I.plus}Get this mod</button>`}
      ${m.page ? `<button class="btn btn-soft sm" data-act="url" data-id="${esc(m.page)}">Open on Thunderstore</button>` : ''}
    </div>
    <p class="muted" style="margin-top:16px;line-height:1.55">${esc((f && f.why) || m.description)}</p>
    ${m.caution ? `<div class="alerts mt"><div class="alert danger"><span class="state warn" style="display:grid"></span><span><b>Save risk:</b> ${esc(m.caution)} Put it in its own modpack.</span></div></div>` : ''}`;
  const tail = `
    <p class="section-title mt-l">Details</p>
    <dl class="kv mt">
      ${(m.tags || []).length ? `<dt>What it is</dt><dd><div class="mtags" style="margin:0">${tagChips(m, 4)}</div></dd>` : ''}
      ${m.categories.length ? `<dt>Thunderstore says</dt><dd>${m.categories.map((c) => esc(c.replace(/\(deprecated category\)\s*/i, ''))).join(', ')}</dd>` : ''}
      <dt>Needs</dt><dd>${m.dependencies.length ? m.dependencies.map((d) => esc(d.replace(/-\d+\.\d+\.\d+$/, '').replace('-', ' · '))).join('<br/>') : 'Nothing else'}</dd>
      <dt>Safety</dt><dd>Gets SPINDLE’s full virus check before it’s added${mine ? ` · result: ${VERDICT[mine.quarantined ? 'danger' : mine.scan.verdict][1]}` : ''}</dd>
    </dl>`;
  $('#drawer').innerHTML = head + '<div id="d-gallery"></div><div id="d-readme" class="readme"><p class="dim">Loading info…</p></div>' + tail;
  $('#drawer').classList.add('show');
  const r = await api('browse:readme', m.fullName, m.version);
  if (ui.drawer !== 'store:' + fullName) return;
  const md = renderMarkdown(r.ok ? r.markdown : '');
  ui.gallery = { images: md.images, i: 0 };
  drawGallery();
  $('#d-readme').innerHTML = md.html ? `<p class="section-title" style="margin:22px 0 8px">About this mod</p>${md.html}` : '';
}
function drawGallery() {
  const g = ui.gallery, el = $('#d-gallery');
  if (!el) return;
  if (!g || !g.images.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="gallery">
      <div class="g-main"><img src="${esc(g.images[g.i])}" alt=""/>
        ${g.images.length > 1 ? `<button class="g-nav prev" data-act="g-prev">‹</button><button class="g-nav next" data-act="g-next">›</button><span class="g-count">${g.i + 1} / ${g.images.length}</span>` : ''}</div>
      ${g.images.length > 1 ? `<div class="g-thumbs">${g.images.map((u, i) => `<button class="${i === g.i ? 'on' : ''}" data-act="g-go" data-id="${i}"><img src="${esc(u)}" alt="" loading="lazy"/></button>`).join('')}</div>` : ''}
    </div>`;
}

function closeDrawer() { ui.drawer = null; $('#drawer').classList.remove('show'); }

// ---------- Get mods (Thunderstore) ----------
// Hand-picked, well-known mods. They still go through the full virus check when you get them.
const FEATURED = [
  { tabs: ['qol'], owner: 'jakobhellermann', name: 'BepInExConfigurationManager', title: 'Configuration Manager', why: 'Press F1 in-game to change any mod’s settings live. Used by almost every mod.' },
  { tabs: ['qol'], owner: 'silksong_modding', name: 'ModMenu', why: 'From the official Silksong modding team. Adds a Mods page to the game’s options.' },
  { tabs: ['qol', 'bosses'], owner: 'XiaohaiMod', name: 'ShowDamage', why: 'Shows damage numbers and enemy health bars.' },
  { tabs: ['qol', 'moves'], owner: 'BatAtVideoGames', name: 'CrestWheel', why: 'Switch crests anywhere with a quick radial menu.' },
  { tabs: ['content'], owner: 'cometcake575', name: 'Architect', why: 'The most downloaded Silksong mod. Build and share your own levels.' },
  { tabs: ['visuals'], owner: 'alexkiri', name: 'BackgroundBlurImproved', title: 'Background Blur Improved', why: 'Sharper, smoother blurred backgrounds with no flicker. Open source.' },
  { tabs: ['visuals'], owner: 'Bigfootmech', name: 'Silksong_Remove_Atmosphere', title: 'Remove Vignette (Clear View)', why: 'Removes the dark screen edges and the glow around Hornet for an even picture.' },
  { tabs: ['skins'], owner: 'MorningRain', name: 'NightmareHornet', title: 'Nightmare Hornet', why: 'The top-rated Hornet skin: a Grimm Troupe style red-and-black look.' },
  { tabs: ['skins', 'multiplayer'], owner: 'Michael4d45', name: 'HornetCloakColor', title: 'Hornet Cloak Colour', why: 'Recolour Hornet’s cloak with presets or any colour you like. Open source.' },
  { tabs: ['skins'], owner: 'Dalias', name: 'OriSkinForHornet', title: 'Ori Skin for Hornet', why: 'Turns Hornet into a little white spirit. One of the best-rated skins.' },
  { tabs: ['skins'], owner: 'SilksongSkinCreators', name: 'Stitchwork', why: 'Skin and colour toolkit: load skin packs and tune Hornet’s colours live.' },
  { tabs: ['multiplayer'], owner: 'SSMP', name: 'SSMP', title: 'Silksong Multiplayer', why: 'Host a game and let friends join you in Pharloom.' },
  // Added Dec 2026 after checking each one's Thunderstore page: public source code, no save or bug warnings.
  { tabs: ['qol'], owner: 'Vitaxses', name: 'QoL', title: 'Quality of Life', why: 'Faster menus, text, lifts and levers, skippable cutscenes and a flea counter. Open source.' },
  { tabs: ['qol', 'maps', 'easier'], owner: 'x753', name: 'FreeCompass', title: 'Free Compass', why: 'The compass costs nothing and doesn’t need equipping. Open source.' },
  { tabs: ['qol', 'maps'], owner: 'DemoJameson', name: 'Return_to_Bench', title: 'Return to Bench', why: 'Adds “Return to bench” to the pause menu. Open source.' },
  { tabs: ['maps'], owner: 'jakobhellermann', name: 'MapWarp', title: 'Map Warp', why: 'Right-click the map to travel there. By the maker of Configuration Manager.' },
  { tabs: ['qol'], owner: 'flibber', name: 'RecentItemsDisplay', title: 'Recent Items', why: 'Shows what you just picked up in the top corner. Open source.' },
  { tabs: ['maps'], owner: 'DemoJameson', name: 'ScreenshotMarker', title: 'Screenshot Marker', why: 'Take screenshots and pin them on your map. Open source.' },
  { tabs: ['qol'], owner: 'capitalists', name: 'GamepadUISwitcher', title: 'Gamepad Button Icons', why: 'Pick which controller’s buttons show on screen (Xbox, PlayStation…). Open source.' },
  { tabs: ['moves'], owner: 'DemoJameson', name: 'Make_Float_Great_Again', title: 'Float Button', why: 'Brings back the old float move (down + jump). Open source.' },
  { tabs: ['easier'], owner: 'BlueRaja', name: 'rosaries_never_permanently_lost', title: 'Keep Your Rosaries', why: 'Dying twice merges your cocoons, so you never lose rosaries for good. Open source.' },
  { tabs: ['qol', 'visuals'], owner: 'Kokomi', name: 'Silken_Impact', title: 'Silken Impact', why: 'Animated health bars and big hit numbers, like Genshin. Open source.' },
  { tabs: ['easier'], owner: 'NarrowsProjects', name: 'ReplenishTools', title: 'Replenish Tools', why: 'Tools refill slowly while you play, no bench needed. Open source.' },
  { tabs: ['easier'], owner: 'BlueRaja', name: 'double_silk', big: true, title: 'Double Silk', why: 'Get twice the silk from everything. Makes the game easier. Open source.' },
  { tabs: ['moves'], owner: 'jadedbay', name: 'NeedleArts', title: 'Needle Arts', why: 'Equip more than one Needle Strike from any crest. Open source.' },
  { tabs: ['moves'], owner: 'danielstegink', name: 'NeedolinArsenal', title: 'Needolin Arsenal', why: 'Your tools get bonus effects with the Needolin. Open source.' },
  { tabs: ['moves'], owner: 'danielstegink', name: 'SilkAndSong', big: true, title: 'Silk and Song', why: 'Adds RPG-style levelling up. Open source.' },
  { tabs: ['moves'], owner: 'Clazex', name: 'BetterReaper', title: 'Better Reaper', why: 'Makes the Reaper crest stronger. Open source.' },
  { tabs: ['moves', 'harder'], owner: 'Cmdpro', name: 'CrossStitchMadness', big: true, title: 'Cross Stitch Madness', why: 'Turns Silksong into a parry game. A big change, so try it in its own modpack. Open source.' },
  { tabs: ['content'], owner: 'Esper89', name: 'PlasteelSoul', title: 'Plasteel Soul', why: 'Lets you reach Steel Soul-only content in a normal save. Open source.' },
  { tabs: ['fun'], owner: 'Ruttie', name: 'PetDatDawg', title: 'Pet the Bell Beast', why: 'You can pet the Bell Beast. That’s it. Open source.' },
  { tabs: ['bosses', 'content'], owner: 'chunniunai', name: 'Radiance', title: 'Radiance Fight', why: 'A new room in Bellhart where you can fight the Radiance. Open source.' },
  { tabs: ['bosses'], owner: 'Samihamer1', name: 'LostAndChained', title: 'Lost and Chained', why: 'A remade final fight with Lost Lace. Hit the glowing target to change phase. Open source.' },
  { tabs: ['bosses', 'harder'], owner: 'MicheliniDev', name: 'KarmelitaPrime', title: 'Karmelita Prime', why: 'A much harder Karmelita boss fight. Open source.' },
  { tabs: ['bosses', 'harder'], owner: 'CC_Collection', name: 'WhiteKnightLace', title: 'White Knight Lace', why: 'A harder second Lace fight with new attacks. Open source.' },
  { tabs: ['harder'], owner: 'adwamogus', name: 'DoubleEnemiesMod', big: true, title: 'Double Enemies', why: 'Every enemy, arena and boss comes in twos. You can change the amount. Open source.' },
  { tabs: ['harder'], owner: 'spacemonkeyy', name: 'MasterMode', big: true, title: 'Master Mode', why: 'A much harder game. Best on a fresh save, so use its own modpack. Open source.' },
  { tabs: ['visuals', 'audio'], owner: 'Norrie_Boy', name: 'Pharlooms_Glory', title: 'Pharloom’s Glory', why: 'Gives two areas a coral makeover: new art, backgrounds, music and map colours. Open source.' },
  { tabs: ['audio'], owner: 'Maskedcreeper10_RYS', name: 'MetalOST', title: 'Metal Soundtrack', why: 'Swaps the music for hand-made metal covers. Open source.' },
  { tabs: ['audio', 'fun'], owner: 'Syncinfl0ow', name: 'HornetSings', title: 'Hornet Sings', why: 'Play Sherma’s bell and sing along with him. Open source.' },
  // Added Dec 2026 (Seb's picks): open source, no warnings on their pages. Newer, so fewer downloads.
  { tabs: ['audio'], owner: 'Kamunal', name: 'Needolin', title: 'Needolin (Your Own Music)', why: 'Swap the soundtrack for your own MP3 or WAV songs, in order or shuffled. Use WAV if MP3 stutters. Open source.' },
  { tabs: ['qol'], owner: 'jakobhellermann', name: 'SpeedrunGym', title: 'Speedrun Gym', why: 'Speedrun practice: pogo and jump timing readouts, silk waste alerts and a training dummy. By the maker of Configuration Manager. Open source.' },
  { tabs: ['qol'], owner: 'ilgax', name: 'KeyboardToolRebinds', title: 'Keyboard Tool Keys', why: 'Use your up and down tools with their own keys instead of holding a direction. Open source.' },
];
// Mods whose OWN Thunderstore page warns about your save (checked Dec 2026). They aren't blocked,
// but SPINDLE warns you first and suggests a modpack of their own.
const CAUTION = [
  { owner: 'hk_speedrunning', name: 'DebugMod', why: 'Its page says loading a savestate overwrites your save file with no undo.' },
  { owner: 'Cuckson', name: 'Godhome', why: 'Its page says it could corrupt your save data.' },
  { owner: 'Mhz', name: 'Teleport', why: 'Its page warns you can get stuck in places, and about losing data.' },
  { owner: 'shownyoung', name: 'KnightInSilksong', why: 'It edits your save files, and the maker lists bugs still to fix.' },
  { owner: 'CardiaDarkhill', name: 'LegacyoftheAbyss', why: 'Its page says some moves can break your story progress, with no safeguards.' },
  { owner: 'momochi003', name: 'Pantheon_Of_Pharloom', why: 'It turns off saving while it is on, and the maker suggests backing up saves first.' },
  { owner: 'kaycodes13', name: 'QueenCrest', why: 'It changes your save data. The maker says to back up saves first.' },
  { owner: 'Launfer', name: 'AwakenedGrandMotherSilk', why: 'You have to rename and move save files by hand to use it.' },
  { owner: 'Yoraiz0r', name: 'Completionist_Map', why: 'Its teleport can get you stuck in walls.' },
  { owner: 'Lucaspl', name: 'SilksongRandomizer', why: 'The maker says to expect bugs and softlocks (getting stuck for good).' },
  { owner: 'Brothergaming52', name: 'BasicEnemySync', why: 'The maker says game-breaking bugs may happen.' },
];
const cautionFor = (m) => CAUTION.find((c) => norm(c.owner) === norm(m.owner) && norm(m.name).startsWith(norm(c.name)));

// Tabs. SPINDLE reads each mod's name, description, Thunderstore categories and info page (src/tagger.js).
const TAGGER = window.SpindleTagger;
const TABS = [['all', 'All'], ...TAGGER.TAGS.map((t) => [t.key, t.label])];
const tabOf = (m) => m.tags || [];
const HIDDEN_FROM_ALL = ['libraries', 'devtools']; // parts other mods need, and tools for mod makers
// Work out tags for every store mod. Trusted picks also get the tabs I chose for them by hand.
function tagStore(items) {
  return items.map((m) => {
    const f = FEATURED.find((x) => norm(x.owner) === norm(m.owner) && norm(m.name).startsWith(norm(x.name)));
    const auto = TAGGER.tagMod(m);
    const tags = f ? [...new Set([...f.tabs, ...auto.filter((k) => !HIDDEN_FROM_ALL.includes(k))])] : auto;
    return { ...m, tags: tags.slice(0, 4), ai: TAGGER.aiMade(m), caution: (cautionFor(m) || {}).why || '' };
  });
}
const tagChips = (m, n = 3) => `${m.caution ? `<span class="mtag t-risk" title="${esc(m.caution)}">Save risk</span>` : ''}${(m.tags || []).slice(0, n).map((k) => `<span class="mtag t-${k}">${esc(TAGGER.labelOf(k))}</span>`).join('')}${m.ai ? '<span class="mtag t-ai" title="The maker says AI helped make this mod">AI made</span>' : ''}`;
const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
const storeItem = (id) => (Array.isArray(ui.store) ? ui.store.find((x) => x.id === id) : null);
const storeIcon = (m) => { const x = storeItem(m.id); return x && x.icon; };
function featuredItems(tab) {
  if (!Array.isArray(ui.store)) return [];
  return FEATURED.map((f) => {
    const m = ui.store.find((x) => norm(x.owner) === norm(f.owner) && norm(x.name).startsWith(norm(f.name)));
    return m && { ...m, why: f.why, title: f.title, big: !!f.big };
  }).filter((m) => m && (tab === 'all' || (m.tags || []).includes(tab)));
}
// ---------- Modpacks ----------
// Ready-made packs. Every mod here is on the trusted list above (checked one by one), nothing else.
const PREMADE = [
  { key: 'vanilla-plus', kinds: ['easy'], name: 'Vanilla+', color: '#8fbf8a', blurb: 'The normal game, just smoother. Faster menus, a free compass, a bench button and more.',
    mods: [['Vitaxses', 'QoL'], ['x753', 'FreeCompass'], ['DemoJameson', 'Return_to_Bench'], ['BlueRaja', 'rosaries_never_permanently_lost'], ['flibber', 'RecentItemsDisplay'], ['silksong_modding', 'ModMenu'], ['jakobhellermann', 'BepInExConfigurationManager']] },
  { key: 'pretty', kinds: ['looks'], name: 'Pretty Pharloom', color: '#7fb0c9', blurb: 'Looks better on any screen: smoother blur, no dark edges, a coral makeover and cloak colours.',
    mods: [['alexkiri', 'BackgroundBlurImproved'], ['Bigfootmech', 'Silksong_Remove_Atmosphere'], ['Norrie_Boy', 'Pharlooms_Glory'], ['Michael4d45', 'HornetCloakColor']] },
  { key: 'boss-rush', kinds: ['hard'], name: 'Boss Rush', color: '#d8a657', blurb: 'New and harder boss fights, with health bars so you can see your damage.',
    mods: [['chunniunai', 'Radiance'], ['Samihamer1', 'LostAndChained'], ['MicheliniDev', 'KarmelitaPrime'], ['CC_Collection', 'WhiteKnightLace'], ['XiaohaiMod', 'ShowDamage']] },
  { key: 'hard-mode', kinds: ['hard'], name: 'Hard Mode', color: '#c32a3a', blurb: 'Master Mode plus double enemies. It gets fresh saves of its own, so your main run is safe.',
    mods: [['spacemonkeyy', 'MasterMode'], ['adwamogus', 'DoubleEnemiesMod'], ['XiaohaiMod', 'ShowDamage']] },
  { key: 'chill', kinds: ['easy'], name: 'Chill Mode', color: '#e0899a', blurb: 'Easier and relaxed: double silk, tools that refill, and rosaries you can’t lose.',
    mods: [['BlueRaja', 'double_silk'], ['NarrowsProjects', 'ReplenishTools'], ['BlueRaja', 'rosaries_never_permanently_lost'], ['x753', 'FreeCompass'], ['BatAtVideoGames', 'CrestWheel']] },
  { key: 'new-moves', kinds: ['moves'], name: 'New Moves', color: '#a68bd1', blurb: 'New ways to fight: more Needle Strikes, Needolin combos, levelling up and a stronger Reaper crest.',
    mods: [['jadedbay', 'NeedleArts'], ['danielstegink', 'NeedolinArsenal'], ['danielstegink', 'SilkAndSong'], ['Clazex', 'BetterReaper'], ['silksong_modding', 'ModMenu']] },
  { key: 'friends', kinds: ['friends'], name: 'Play with Friends', color: '#5fa8a0', blurb: 'Silksong Multiplayer, plus cloak colours so everyone looks different.',
    mods: [['SSMP', 'SSMP'], ['Michael4d45', 'HornetCloakColor']] },
  { key: 'metal', kinds: ['looks', 'fun'], name: 'Metal Hornet', color: '#8a1f2b', blurb: 'The Nightmare Hornet skin, a metal soundtrack and big hit numbers. Loud.',
    mods: [['MorningRain', 'NightmareHornet'], ['Maskedcreeper10_RYS', 'MetalOST'], ['Kokomi', 'Silken_Impact']] },

  { key: 'explorer', kinds: ['explore'], name: 'Explorer', color: '#5fa8a0', blurb: 'For finding every secret: warp around the map, a free compass, map screenshots and a bench button.',
    mods: [['jakobhellermann', 'MapWarp'], ['x753', 'FreeCompass'], ['DemoJameson', 'ScreenshotMarker'], ['flibber', 'RecentItemsDisplay'], ['DemoJameson', 'Return_to_Bench']] },
  { key: 'completionist', kinds: ['explore'], name: 'Completionist', color: '#d8a657', blurb: 'Going for 100%? Steel Soul content in a normal save, item pop-ups, map warps and screenshot pins.',
    mods: [['Esper89', 'PlasteelSoul'], ['flibber', 'RecentItemsDisplay'], ['jakobhellermann', 'MapWarp'], ['DemoJameson', 'ScreenshotMarker'], ['x753', 'FreeCompass']] },
  { key: 'brutal-bosses', kinds: ['hard'], name: 'Brutal Bosses', color: '#8a1f2b', blurb: 'Master Mode plus the hardest boss reworks. Only for the brave. Gets fresh saves of its own.',
    mods: [['spacemonkeyy', 'MasterMode'], ['MicheliniDev', 'KarmelitaPrime'], ['CC_Collection', 'WhiteKnightLace'], ['Samihamer1', 'LostAndChained'], ['XiaohaiMod', 'ShowDamage']] },
  { key: 'parry-master', kinds: ['hard', 'moves'], name: 'Parry Master', color: '#ff7a59', blurb: 'Silksong becomes a parry game. Health bars and a crest wheel help you keep up.',
    mods: [['Cmdpro', 'CrossStitchMadness'], ['XiaohaiMod', 'ShowDamage'], ['BatAtVideoGames', 'CrestWheel']] },
  { key: 'cozy', kinds: ['fun', 'easy'], name: 'Cozy Pharloom', color: '#f2c14e', blurb: 'Slow down: pet the Bell Beast, sing with Sherma, coral areas, and rosaries you can’t lose.',
    mods: [['Ruttie', 'PetDatDawg'], ['Syncinfl0ow', 'HornetSings'], ['Norrie_Boy', 'Pharlooms_Glory'], ['BlueRaja', 'rosaries_never_permanently_lost'], ['x753', 'FreeCompass']] },
  { key: 'wardrobe', kinds: ['looks'], name: 'Hornet’s Wardrobe', color: '#e0899a', blurb: 'Make Hornet your own: the Stitchwork skin kit and any cloak colour you like.',
    mods: [['SilksongSkinCreators', 'Stitchwork'], ['Michael4d45', 'HornetCloakColor'], ['silksong_modding', 'ModMenu'], ['jakobhellermann', 'BepInExConfigurationManager']] },
  { key: 'little-spirit', kinds: ['looks', 'fun'], name: 'Little Spirit', color: '#7fb0c9', blurb: 'Play as a tiny white spirit in a clearer, smoother-looking Pharloom.',
    mods: [['Dalias', 'OriSkinForHornet'], ['alexkiri', 'BackgroundBlurImproved'], ['Bigfootmech', 'Silksong_Remove_Atmosphere'], ['Syncinfl0ow', 'HornetSings']] },
  { key: 'level-builder', kinds: ['build'], name: 'Level Builder', color: '#a68bd1', blurb: 'Build your own levels with Architect, and play levels other people share.',
    mods: [['cometcake575', 'Architect'], ['silksong_modding', 'ModMenu'], ['jakobhellermann', 'BepInExConfigurationManager']] },
];
const PACK_KINDS = [['all', 'All'], ['easy', 'Easier'], ['hard', 'Harder'], ['looks', 'Looks'], ['moves', 'New moves'], ['explore', 'Explore'], ['fun', 'Fun'], ['friends', 'Friends'], ['build', 'Build']];const featuredFor = (owner, name) => FEATURED.find((f) => norm(f.owner) === norm(owner) && norm(f.name) === norm(name));
// Only trusted mods can be part of a ready-made pack, even if the list above gets edited by mistake.
function resolveRef([owner, name]) {
  const f = featuredFor(owner, name);
  if (!f || !Array.isArray(ui.store)) return null;
  const m = ui.store.find((x) => norm(x.owner) === norm(owner) && norm(x.name).startsWith(norm(name)));
  return m ? { ...m, title: f.title || m.name } : null;
}
const packById = (id) => S.profiles.list.find((x) => x.id === id);
const installedPremade = (key) => S.profiles.list.find((x) => x.premade === key);
function packIcons(pr) {
  return pr.mods.map(modById).filter(Boolean).map((m) => ({ icon: ui.icons[m.id] || storeIcon(m), name: m.name }));
}
function coverHtml(icons, name, color, big) {
  const cells = icons.slice(0, 4);
  const inner = cells.length
    ? `<div class="cover-grid n${cells.length}">${cells.map((c) => `<span>${c.icon ? iconHtml(c.icon, c.name) : genIcon(c.name)}</span>`).join('')}</div>`
    : `<div class="cover-empty">${genIcon(name)}</div>`;
  return `<div class="cover ${big ? 'big' : ''}" style="--pc:${esc(color)}">${inner}${icons.length > 4 ? `<em>+${icons.length - 4}</em>` : ''}</div>`;
}
function savesLine(pr) {
  if (!pr.separateSaves) return 'Shares your normal saves (backed up every run)';
  if (!S.canSwap) return 'Saves backed up before and after every run';
  const si = pr.saveInfo || { files: 0 };
  if (pr.saveSlot === 'modded') return si.files ? 'Own modded saves' : 'Own modded saves · fresh';
  return si.files ? `Own saves · played ${ago(si.last)}` : 'Own saves · fresh';
}
function packCard(pr) {
  const active = pr.id === S.profiles.active;
  const st = S.stats.profiles[pr.id] || {};
  return `
  <div class="pack ${active ? 'active' : ''}" data-act="pack-open" data-id="${esc(pr.id)}" style="--pc:${esc(pr.color)}">
    ${coverHtml(packIcons(pr), pr.name, pr.color)}
    <div class="cover-tags">${active ? '<span class="tag clean solid">Selected</span>' : ''}${pr.premade ? '<span class="tag solid">Ready-made</span>' : ''}</div>
    <div class="pack-body">
      <div class="pack-title"><b class="ellipsis">${esc(pr.name)}</b></div>
      <small>${pr.mods.length} mod${pr.mods.length === 1 ? '' : 's'} · ${st.ms ? `${hm(st.ms)} played` : 'not played yet'}</small>
      <small class="dim">${esc(savesLine(pr))}</small>
    </div>
    <div class="pack-foot">
      <button class="btn btn-red sm" data-act="pack-play" data-id="${esc(pr.id)}" ${!S.game.found || !S.loader.installed || S.session.running ? 'disabled' : ''}>${I.play}Play</button>
      <button class="btn btn-soft sm" data-act="pack-open" data-id="${esc(pr.id)}">Open</button>
    </div>
  </div>`;
}
function premadeCard(def) {
  const refs = def.mods.map(resolveRef);
  const found = refs.filter(Boolean);
  const mine = installedPremade(def.key);
  return `
  <div class="pack premade" style="--pc:${esc(def.color)}" ${mine ? `data-act="pack-open" data-id="${esc(mine.id)}"` : ''}>
    ${coverHtml(found.map((m) => ({ icon: m.icon, name: m.title })), def.name, def.color)}
    ${mine ? '<div class="cover-tags"><span class="tag clean solid">Installed</span></div>' : ''}
    <div class="pack-body">
      <div class="pack-title"><b>${esc(def.name)}</b></div>
      <p class="pack-blurb">${esc(def.blurb)}</p>
      <div class="pack-mods">${def.mods.map((r, i) => `<span>${esc(refs[i] ? refs[i].title : (featuredFor(...r) || {}).title || r[1].replace(/_/g, ' '))}</span>`).join('')}</div>
    </div>
    <div class="pack-foot">
      ${mine
        ? `<button class="btn btn-red sm" data-act="pack-play" data-id="${esc(mine.id)}" ${!S.game.found || !S.loader.installed || S.session.running ? 'disabled' : ''}>${I.play}Play</button><button class="btn btn-soft sm" data-act="pack-open" data-id="${esc(mine.id)}">Open</button>`
        : `<button class="btn btn-red sm" data-act="premade-get" data-id="${esc(def.key)}" ${found.length ? '' : 'disabled'}>${I.dl}Get pack · ${def.mods.length} mods</button>`}
    </div>
  </div>`;
}
function packsPage() {
  if (ui.pack && packById(ui.pack)) return packDetail(packById(ui.pack));
  ui.pack = null;
  const storeState = !ui.store ? '<p class="muted">Loading ready-made packs…</p>' : ui.store.error ? `<div class="alert info"><span>Ready-made packs need the internet. ${esc(ui.store.error)}</span><button class="btn btn-soft sm" data-act="store-refresh">Try again</button></div>` : '';
  return `
  <div class="page-head">
    <div><p class="eyebrow">Like Modrinth instances</p><h1>Modpacks</h1><p>Each modpack is its own setup with its own mods${S.canSwap ? ' and its own saves' : ''}. Packs can’t mess with each other.</p></div>
    <div class="actions"><button class="btn btn-soft" data-act="pack-import">Paste a code</button><button class="btn btn-red" data-act="pack-new">${I.plus}New modpack</button></div>
  </div>
  <p class="section-title" style="margin-bottom:12px">Your modpacks</p>
  <div class="pack-grid">${S.profiles.list.map(packCard).join('')}
    ${S.profiles.list.length % 4 === 0 ? '' : `<button class="pack add" data-act="pack-new"><span class="plus-ring">${I.plus}</span><b>New modpack</b><small>Start empty, then add mods</small></button>`}
  </div>
  <div class="row mt-l" style="margin-bottom:12px;align-items:baseline;gap:12px"><p class="section-title">Ready-made packs</p><span class="dim" style="font-size:12px">Made from mods that passed SPINDLE’s safety check. One click gets everything, and each mod still gets a virus check.</span></div>
  ${storeState || `<div class="chips" style="margin-bottom:14px">${PACK_KINDS.map(([k, l]) => `<button class="chip ${(ui.packKind || 'all') === k ? 'on' : ''}" data-act="pack-kind" data-id="${k}">${l}<span class="dim" style="margin-left:6px">${k === 'all' ? PREMADE.length : PREMADE.filter((d) => d.kinds.includes(k)).length}</span></button>`).join('')}</div>
  <div class="pack-grid">${PREMADE.filter((d) => (ui.packKind || 'all') === 'all' || d.kinds.includes(ui.packKind)).map(premadeCard).join('')}</div>`}`;
}
function packModRow(m, pr) {
  const on = pr.mods.includes(m.id);
  const [cls, label] = m.quarantined ? VERDICT.danger : VERDICT[m.scan.verdict];
  const icon = ui.icons[m.id] || storeIcon(m);
  return `
  <div class="mod ${on ? '' : 'off'} ${m.quarantined ? 'blocked' : ''}">
    <div class="mod-icon">${icon ? iconHtml(icon, m.name) : genIcon(m.name)}</div>
    <div style="min-width:0">
      <div class="mod-name"><b>${esc(m.name)}</b><span>${esc(m.version ? `v${m.version}` : '')}${m.author ? ` · ${esc(m.author)}` : ''}</span></div>
      <div class="mod-desc">${esc(m.description || m.fileName)}</div>
    </div>
    <div class="mod-tags"><span class="tag ${cls}">${label}</span></div>
    <button class="switch ${on && !m.quarantined ? 'on' : ''}" data-act="pack-mod" data-id="${esc(m.id)}" ${m.quarantined ? 'disabled title="Blocked mods can’t be switched on"' : ''} aria-label="${on ? 'Take out of' : 'Put in'} this pack"></button>
  </div>`;
}
function packDetail(pr) {
  const active = pr.id === S.profiles.active;
  const inPack = pr.mods.map(modById).filter(Boolean);
  const others = S.mods.filter((m) => !pr.mods.includes(m.id) && !m.quarantined);
  const st = S.stats.profiles[pr.id] || {};
  const ready = S.game.found && S.loader.installed && !S.session.running;
  return `
  <button class="back" data-act="pack-back">${I.back}All modpacks</button>
  <div class="pack-hero card" style="--pc:${esc(pr.color)}">
    ${coverHtml(packIcons(pr), pr.name, pr.color, true)}
    <div style="min-width:0;flex:1">
      <p class="eyebrow">${pr.premade ? 'Ready-made modpack' : 'Modpack'}${active ? ' · selected' : ''}</p>
      <h1 class="pack-name">${esc(pr.name)}</h1>
      ${pr.desc ? `<p class="muted" style="margin-top:6px;max-width:560px">${esc(pr.desc)}</p>` : ''}
      <div class="play-sub">
        <span class="tag plain">${pr.mods.length} mod${pr.mods.length === 1 ? '' : 's'}</span>
        <span class="tag plain">${st.ms ? `${hm(st.ms)} played` : 'Not played yet'}</span>
        <span class="tag ${pr.separateSaves && S.canSwap ? 'clean' : 'plain'}">${esc(savesLine(pr))}</span>
      </div>
      <div class="row mt" style="gap:8px;flex-wrap:wrap">
        <button class="btn btn-red" data-act="pack-play" data-id="${esc(pr.id)}" ${ready ? '' : 'disabled'}>${I.play}Play this pack</button>
        <button class="btn btn-soft" data-act="pack-add" data-id="${esc(pr.id)}">${I.plus}Add mods</button>
        <button class="btn btn-soft sm" data-act="pack-edit" data-id="${esc(pr.id)}">Edit</button>
        <button class="btn btn-soft sm" data-act="pack-share" data-id="${esc(pr.id)}">Share</button>
        <button class="btn btn-soft sm" data-act="pack-dup" data-id="${esc(pr.id)}">Duplicate</button>
        ${S.profiles.list.length > 1 ? `<button class="btn btn-soft sm" data-act="pack-delete" data-id="${esc(pr.id)}" style="color:#ff8f99">Delete</button>` : ''}
      </div>
      ${!S.loader.installed ? '<p class="dim" style="font-size:12px;margin-top:10px">Set up the mod loader on the Play page first.</p>' : ''}
    </div>
  </div>
  ${!S.canSwap && pr.separateSaves ? '<div class="alerts mt"><div class="alert info"><span class="state" style="display:grid;background:rgba(127,176,201,.15);color:var(--info)">i</span><span>Your copy is from Game Pass. Xbox cloud sync could mix up separate saves, so SPINDLE backs up your saves before and after every run instead.</span></div></div>' : ''}
  <div class="row mt-l" style="margin-bottom:12px;align-items:baseline;gap:12px"><p class="section-title">In this pack</p><span class="dim" style="font-size:12px">Switch a mod off to take it out. It stays in your library.</span></div>
  <div class="mod-list">${inPack.map((m) => packModRow(m, pr)).join('') || `<div class="empty"><p>No mods in this pack yet.</p><button class="btn btn-red sm" data-act="pack-add" data-id="${esc(pr.id)}">${I.plus}Add mods</button></div>`}</div>
  ${others.length ? `<p class="section-title mt-l" style="margin-bottom:12px">Also in your library</p><div class="mod-list">${others.map((m) => packModRow(m, pr)).join('')}</div>` : ''}`;
}
async function confirmRisk(list) {
  return modal({ title: list.length === 1 ? 'This mod can affect your save' : `${list.length} of these mods can affect your save`, ok: 'Add anyway', danger: true,
    html: `${list.map((m) => `<div class="finding"><b><span class="tag caution">Save risk</span>${esc(m.title || m.name)}</b><p>${esc(m.caution)}</p></div>`).join('')}
      <p class="mt">Best idea: put it in <b>its own modpack</b> (Modpacks → New modpack) so it gets its own saves. SPINDLE also backs up your saves before every modded run.</p>` });
}
async function sharePack(id) {
  const r = await api('profiles:code', id);
  if (!r.ok) return info('That did not work', `<p>${esc(r.error)}</p>`);
  try { await navigator.clipboard.writeText(r.code); } catch {}
  return info('Share code copied', `<p>Send this to a friend. They paste it in SPINDLE (Modpacks → Paste a code) and get the same pack. Any mods they’re missing download from Thunderstore and get virus-checked.</p><textarea class="input mono" readonly style="height:90px;padding:10px;margin-top:14px;resize:none">${esc(r.code)}</textarea>`);
}
async function importPack() {
  const code = await modal({ title: 'Paste a modpack code', input: 'text', placeholder: 'SPINDLE-…', ok: 'Add pack' });
  if (!code) return;
  const r = await act('profiles:importCode', [code]);
  if (!r) return;
  ui.pack = r.profile.id; page = 'packs'; renderChrome(); renderPage();
  const can = r.missing.filter((m) => m.fullName), cant = r.missing.filter((m) => !m.fullName);
  if (!r.missing.length) return info('Modpack added', '<p>You have every mod in it. Ready to play!</p>');
  const yes = await modal({ title: 'Modpack added', ok: can.length ? `Download ${can.length} mod${can.length === 1 ? '' : 's'}` : 'Got it', cancel: can.length ? 'Not now' : false,
    html: `${can.length ? `<p>You’re missing ${can.length} mod${can.length === 1 ? '' : 's'} that SPINDLE can download from Thunderstore (each gets a virus check):</p><p><b>${can.map((m) => esc(m.name)).join(', ')}</b></p>` : ''}${cant.length ? `<p class="mt">These were added by hand, so you need their files from your friend:</p><p><b>${cant.map((m) => esc(m.name)).join(', ')}</b></p>` : ''}` });
  if (yes && can.length) { const f = await act('packs:fill', [r.profile.id, can.map((m) => m.fullName)], { working: 'Downloading…' }); if (f) importResults(f); }
}
async function editPack(pr) {
  const name = await modal({ title: 'Edit modpack', input: 'text', value: pr.name, placeholder: 'Modpack name', ok: 'Save',
    html: '<p class="dim" style="font-size:12px;margin-bottom:6px">Name</p>',
    after: `<p class="dim" style="font-size:12px;margin:14px 0 6px">What’s it for? (optional)</p><input class="input" id="m-desc" maxlength="200" value="${esc(pr.desc || '')}" placeholder="e.g. My hard mode run"/>` });
  if (name === false) return;
  const desc = $('#m-desc') ? $('#m-desc').value : pr.desc;
  await act('profiles:update', [pr.id, { name: name.trim() || pr.name, desc }], { done: 'Saved' });
}
function storeCard(m, have) {
  const mine = have.get(m.id);
  const btn = mine ? (ui.updates[m.id] ? `<button class="btn btn-red sm" data-act="mod-update" data-id="${esc(m.id)}">Update</button>` : '<span class="tag clean">Added</span>') : `<button class="btn btn-red sm" data-act="store-get" data-id="${esc(m.fullName)}">Get</button>`;
  const sel = !mine && ui.picked.has(m.fullName);
  return `<div class="store-card ${m.why ? 'featured' : ''} ${sel ? 'picked' : ''}" data-act="store-open" data-id="${esc(m.fullName)}">
    ${mine ? '' : `<button class="pick ${sel ? 'on' : ''}" data-act="store-pick" data-id="${esc(m.fullName)}" title="Select to add many at once">${sel ? I.tick : ''}</button>`}
    <div class="mod-icon">${iconHtml(m.icon, m.title || m.name)}</div>
    <div style="min-width:0"><b class="ellipsis">${esc(m.title || m.name)}</b><span class="by">by ${esc(m.owner)} · v${esc(m.version)}${m.big ? ' · <span class="big-txt" title="Changes the game a lot. Best in its own modpack.">Big change</span>' : ''}</span>
      <p>${esc(m.why || m.description)}</p>
      <div class="mtags">${tagChips(m)}</div>
      <div class="meta"><span class="ic">${I.dl}${m.downloads.toLocaleString()}</span><span class="ic">${I.star}${m.rating}</span>${m.dependencies.length ? `<span>+${m.dependencies.length} extra</span>` : ''}${btn}</div></div>
  </div>`;
}
function browsePage() {
  const head = `<div class="page-head"><div><h1>Get mods</h1><p>Silksong mods from Thunderstore. Every one gets a virus check before it’s added.</p></div>
    <div class="actions"><button class="btn btn-soft" data-act="store-refresh">${I.refresh}Refresh</button></div></div>`;
  if (!ui.store) return `${head}<p class="muted">Loading mods…</p>`;
  if (ui.store.error) return `${head}<div class="empty"><div class="big">Can’t load mods</div><p>${esc(ui.store.error)}</p><button class="btn btn-soft" data-act="store-refresh">Try again</button></div>`;
  const q = ui.storeQ.toLowerCase();
  const tab = ui.storeTab;
  const picks = featuredItems(tab);
  const pickIds = new Set(picks.map((m) => m.id));
  // Search looks at the name, maker, description, tags AND what the mod's info page says.
  const words = q.split(/\s+/).filter(Boolean);
  const hay = (m) => `${m.title || ''} ${m.name} ${m.owner} ${m.description} ${m.categories.join(' ')} ${(m.tags || []).map(TAGGER.labelOf).join(' ')} ${m.about || ''}`.toLowerCase();
  const shown = (m, k) => (k === 'all' ? !(m.tags || []).some((t) => HIDDEN_FROM_ALL.includes(t)) || !!q : tabOf(m).includes(k));
  let list = ui.store.filter((m) => shown(m, tab) && !pickIds.has(m.id))
    .filter((m) => !words.length || words.every((w) => hay(m).includes(w)));
  // Best matches first: name hits beat info-page hits.
  if (words.length) list.forEach((m) => { m._score = words.reduce((n, w) => n + (`${m.name} ${m.title || ''}`.toLowerCase().includes(w) ? 3 : 0) + ((m.tags || []).some((t) => TAGGER.labelOf(t).toLowerCase().includes(w)) ? 2 : 0), 0); });
  const sorts = { popular: (a, b) => b.downloads - a.downloads, new: (a, b) => b.updated - a.updated, rated: (a, b) => b.rating - a.rating };
  list = list.sort((a, b) => (words.length ? (b._score || 0) - (a._score || 0) : 0) || sorts[ui.storeSort](a, b)).slice(0, 60);
  const have = new Map(S.mods.map((m) => [m.id, m]));
  const count = (k) => ui.store.filter((m) => shown(m, k)).length;
  const learned = ui.store.filter((m) => m.about).length;
  const showPicks = tab === 'all' && !ui.allPicks ? picks.slice(0, 9) : picks;
  const ap = activeProfile();
  return `${head}
  <div class="into-bar" style="--pc:${esc(ap.color)}"><span class="pdot" style="background:${esc(ap.color)}"></span><span>Mods you get go into <b>${esc(ap.name)}</b></span><span class="spacer"></span><button class="btn btn-soft sm" data-act="pack-pick">Change pack</button><button class="btn btn-soft sm" data-act="pack-open" data-id="${esc(ap.id)}">Open pack</button></div>
  <div class="tabs scroll">${TABS.map(([k, label]) => `<button class="tab ${tab === k ? 'on' : ''}" data-act="store-tab" data-id="${k}">${label}<span>${count(k)}</span></button>`).join('')}</div>
  ${['libraries', 'devtools'].includes(tab) ? `<p class="dim" style="font-size:12px;margin:-4px 0 12px">${tab === 'libraries' ? 'Parts other mods need. SPINDLE adds these by itself when a mod needs one, so you rarely need to get them here.' : 'Tools for people who make mods. Most players don’t need these.'}</p>` : ''}
  <div class="toolbar">
    <label class="search">${I.search}<input class="input" id="store-search" placeholder="Search ${tab === 'all' ? 'all mods' : TABS.find((t) => t[0] === tab)[1].toLowerCase()}…" value="${esc(ui.storeQ)}"/></label>
    <div class="chips">${[['popular', 'Popular'], ['new', 'New'], ['rated', 'Top rated']].map(([k, l]) => `<button class="chip ${ui.storeSort === k ? 'on' : ''}" data-act="store-sort" data-id="${k}">${l}</button>`).join('')}</div>
    <span class="spacer"></span>
    <button class="btn btn-soft sm" data-act="store-pick-all">Select all trusted</button>
  </div>
  <p class="dim learned">${I.spark}SPINDLE has read the info pages of ${learned} of ${ui.store.length} mods to tag them${learned < Math.min(160, ui.store.length) ? '. Reading more in the background…' : '.'}</p>
  ${!q && picks.length ? `
  <div class="row" style="margin-bottom:12px;align-items:baseline"><p class="section-title">Trusted picks</p><span class="dim" style="font-size:12px">Well-known mods from trusted makers. Still virus-checked when you add them.</span></div>
  <div class="store-grid">${showPicks.map((m) => storeCard(m, have)).join('')}</div>
  ${showPicks.length < picks.length ? `<div class="row mt" style="justify-content:center"><button class="btn btn-soft" data-act="store-all-picks">Show all ${picks.length} trusted picks</button></div>` : ''}
  ${tab === 'shaders' ? '<p class="dim" style="font-size:12px;margin-top:10px">These are BepInEx mods, so you can switch them on and off like any other. No BepInEx mod can add true HDR to Silksong yet.</p>' : ''}
  <p class="section-title mt-l" style="margin-bottom:12px">More ${tab === 'all' ? 'mods' : TABS.find((t) => t[0] === tab)[1].toLowerCase()}</p>` : ''}
  <div class="store-grid">${list.map((m) => storeCard(m, have)).join('') || '<p class="muted">No mods here yet.</p>'}</div>
  ${ui.picked.size ? `<div class="massbar"><b>${ui.picked.size} selected</b><span class="muted">Each one gets a virus check. Anything they need comes too.</span><span class="spacer"></span><button class="btn btn-soft sm" data-act="store-pick-clear">Clear</button><button class="btn btn-red" data-act="store-get-many">${I.plus}Add ${ui.picked.size} mod${ui.picked.size === 1 ? '' : 's'}</button></div>` : ''}`;
}

// ---------- Phone controller page ----------
function phonePage() {
  const P = S.pad || { on: false };
  const head = `<div class="page-head"><div><h1>Phone play</h1><p>Play on your phone or tablet, or use it as a controller. Works on any Wi-Fi.</p></div>
    ${P.on ? '<div class="actions"><button class="btn btn-soft" data-act="pad-code">New code</button><button class="btn btn-soft" data-act="pad-off">Turn off</button></div>' : ''}</div>`;
  if (!P.on) {
    return `${head}<div class="empty"><div class="big">Play Silksong on your phone</div>
      <p>One click turns on phone play and starts the game. Then scan the code with your phone.</p>
      <button class="btn btn-red" data-act="quick-mobile">Quick mobile play</button>
      <p class="dim ic" style="font-size:12px;margin-top:18px;justify-content:center">${I.lock}Encrypted. Every new phone needs your OK on this PC.</p></div>`;
  }
  if (P.error) return `${head}<div class="alerts"><div class="alert danger"><span>${esc(P.error)}</span><button class="btn btn-soft sm" data-act="pad-on">Try again</button></div></div>`;
  const connected = P.phones > 0;
  return `${head}
  <div class="grid-2" style="grid-template-columns:auto 1fr;gap:28px">
    <div class="card qr-card"><div class="qr">${P.qr}</div></div>
    <div>
      <div class="big-status ${connected ? 'ok' : ''}"><span class="dot"></span><div>
        <b>${connected ? `${esc(P.names.join(', '))} connected${P.watching ? ' · playing on phone' : ''}` : 'Waiting for your phone…'}</b>
        <small>${connected ? (P.gameRunning ? 'Ready. Click the game window on this PC once, then play.' : 'Now start Silksong.') : 'Scan the code with your phone camera.'}</small></div></div>
      <div class="num-steps">
        <div><span>1</span><p>Scan the code with your phone camera</p></div>
        <div><span>2</span><p>Click <b>Allow</b> on this PC</p></div>
        <div><span>3</span><p>Pick <b>Play on this phone</b> or <b>Controller only</b></p></div>
      </div>
      ${!P.canPress ? `<div class="alerts mt"><div class="alert danger"><span>${S.platform && S.platform !== 'win32' ? 'Phone play works with Windows PCs for now.' : 'This PC can’t take controller presses yet. Reinstall SPINDLE, then try again.'}</span></div></div>` : ''}
      <div class="alerts mt"><div class="alert info"><span class="lock-ico">${I.lock}</span><span><b>Safe on any Wi-Fi.</b> Everything is encrypted, the code never travels over the Wi-Fi, and only phones you allow can connect. It turns itself off after 20 minutes with no phone.</span></div></div>
      <p class="dim" style="font-size:12px;margin-top:14px;line-height:1.6">Phones can also sign in with the same Xbox or Steam account as this PC.<br/>First time only: if Windows asks to let SPINDLE use the network, click <b class="muted">Allow</b>.</p>
      <div class="row mt"><button class="btn btn-soft sm" data-act="phones-list">Allowed phones</button></div>
    </div>
  </div>`;
}

// ---------- Saves page ----------
function savesPage() {
  const sv = S.saves;
  const p = activeProfile();
  if (!sv.found && !sv.backups.length) {
    return `<div class="page-head"><div><h1>Saves</h1><p>Backups, restore points and save slots.</p></div></div>
    <div class="empty"><div class="big">No saves found yet</div><p>Play Silksong once and make a save, then come back. SPINDLE checks the Game Pass and Steam save folders by itself.</p><button class="btn btn-soft" data-act="refresh">${I.refresh}Check again</button></div>`;
  }
  const accounts = [...new Set(sv.slots.map((s) => s.account))];
  const steamAcc = S.accounts.steam && S.accounts.steam.accountId;
  const account = accounts.includes(steamAcc) ? steamAcc : accounts[0];

  return `
  <div class="page-head">
    <div><h1>Saves</h1><p>${SOURCE[sv.source] || ''} saves · ${sv.fileCount} files · ${size(sv.totalSize)}</p></div>
    <div class="actions">
      <button class="btn btn-soft" data-act="open-folder" data-id="${esc(sv.folder)}">${I.folder}Open folder</button>
      <button class="btn btn-red" data-act="backup-now">${I.plus}Back up now</button>
    </div>
  </div>

  <div class="card panel">
    <div class="setting-row" style="padding-top:0">
      <div class="txt"><b>Separate modded saves</b>
        <small>${S.canSwap
          ? 'Modded runs get their own saves. SPINDLE swaps them in when you press Play modded and puts your normal saves back when the game closes, even after a crash.'
          : 'Your copy uses Xbox cloud saves. Swapping save files could get mixed up by the cloud, so SPINDLE plays it safe instead: it backs up your saves before <i>and</i> after every modded run, and you can restore with one click.'}</small></div>
      ${S.canSwap ? `<button class="switch ${p.separateSaves ? 'on' : ''}" data-act="toggle-separate"></button>` : '<span class="tag clean">Backup mode on</span>'}
    </div>
  </div>

  <div class="card panel mt">
    <div class="setting-row" style="padding:0">
      <div class="txt"><b>Cloud backup</b><small>${sv.cloudFolder ? `Every backup is also copied to <span class="mono">${esc(sv.cloudFolder)}</span>${sv.cloudLast ? ` · last copy ${ago(sv.cloudLast)}` : ''}${sv.cloudError ? ` · <span style="color:#ff8f99">${esc(sv.cloudError)}</span>` : ''}` : 'Copy every backup to OneDrive (or any folder that syncs), so your saves survive even if your PC doesn’t.'}</small></div>
      ${sv.cloudFolder ? '<button class="btn btn-soft sm" data-act="cloud-pick">Change</button><button class="switch on" data-act="cloud-off"></button>' : `<button class="btn btn-red sm" data-act="${S.oneDrive ? 'cloud-onedrive' : 'cloud-pick'}">${S.oneDrive ? 'Use OneDrive' : 'Pick a folder'}</button>`}
    </div>
  </div>

  ${sv.source === 'pc' && account ? `
  <p class="section-title mt-l" style="margin-bottom:12px">Save slots${accounts.length > 1 ? ` · account ${esc(account)}` : ''}</p>
  <div class="slots">${[1, 2, 3, 4].map((n) => {
    const s = sv.slots.find((x) => x.account === account && x.slot === n);
    if (!s) return `<div class="slot emptyslot"><div><div class="num" style="color:var(--dim)">${n}</div><small>Empty slot</small><button class="btn btn-soft sm mt" data-act="slot-import" data-id="${esc(account)}" data-n="${n}">${I.in.replace('<svg', '<svg class="ico"')}Import</button></div></div>`;
    return `<div class="slot"><div class="num">${n}</div><b class="ellipsis">${esc(s.label || `Slot ${n}`)}</b><small>Played ${ago(s.modified)} · ${size(s.size)}</small>
      <div class="slot-actions">
        <button class="icon-btn" title="Name it" data-act="slot-label" data-id="${esc(s.rel)}">${I.edit}</button>
        <button class="icon-btn" title="Copy to another slot" data-act="slot-copy" data-id="${esc(s.rel)}" data-n="${n}">${I.copy}</button>
        <button class="icon-btn" title="Export" data-act="slot-export" data-id="${esc(s.rel)}">${I.out}</button>
        <button class="icon-btn" title="Delete (backed up first)" data-act="slot-delete" data-id="${esc(s.rel)}">${I.trash}</button>
      </div></div>`;
  }).join('')}</div>` : sv.source === 'gamepass' ? `
  <div class="alerts mt-l"><div class="alert info"><span>Game Pass keeps saves in locked cloud containers, so slots can’t be edited one at a time. SPINDLE always backs up the whole folder together, which is the safe way to do it.</span></div></div>` : ''}

  <div class="row mt-l" style="margin-bottom:12px">
    <p class="section-title">Backups</p><span class="spacer"></span>
    <span class="dim" style="font-size:12px">Keep newest</span>
    <select class="input" style="width:90px;height:34px" data-act="keep">${[10, 25, 50, 100].map((n) => `<option ${S.settings.keep == n ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <span class="dim" style="font-size:12px">· pinned ones are kept forever</span>
  </div>
  <div class="card" style="padding:10px 8px">
    ${sv.backups.length ? `<table class="table"><thead><tr><th>When</th><th>Why</th><th>Name</th><th>Size</th><th></th></tr></thead><tbody>
    ${sv.backups.map((b) => `<tr>
      <td><b>${ago(b.created)}</b><div class="dim" style="font-size:12px">${new Date(b.created).toLocaleString()}</div></td>
      <td><span class="tag plain">${esc(REASON[b.reason] || b.reason)}</span></td>
      <td class="muted">${esc(b.label || '-')}</td>
      <td class="muted">${size(b.size)}</td>
      <td><div class="acts">
        <button class="icon-btn ${b.pinned ? 'on' : ''}" title="${b.pinned ? 'Unpin' : 'Pin (never auto-delete)'}" data-act="backup-pin" data-id="${esc(b.id)}">${I.pin}</button>
        <button class="icon-btn" title="Name it" data-act="backup-rename" data-id="${esc(b.id)}">${I.edit}</button>
        <button class="icon-btn" title="Check it isn't damaged" data-act="backup-verify" data-id="${esc(b.id)}">${I.check}</button>
        <button class="icon-btn" title="Delete" data-act="backup-delete" data-id="${esc(b.id)}">${I.trash}</button>
        <button class="btn btn-soft sm" data-act="backup-restore" data-id="${esc(b.id)}">${I.restore.replace('<svg', '<svg class="ico"')}Restore</button>
      </div></td></tr>`).join('')}
    </tbody></table>` : '<p class="muted" style="padding:20px">No backups yet. SPINDLE makes one before every modded run, or press “Back up now”.</p>'}
  </div>`;
}

// ---------- Safety page ----------
function safetyPage() {
  const quarantined = S.mods.filter((m) => m.quarantined);
  const L = [
    { k: 'rules', ico: I.shield, t: 'Rule check', on: true, s: 'Looks inside every file for things a game mod should never need, like hidden programs, scripts, or reaching outside the game.', btn: '<span class="tag clean">Always on</span>' },
    { k: 'vt', ico: I.globe, t: 'VirusTotal', on: S.keys.vtKey, s: '70+ scanners check every .dll. Free key, 4 checks a minute.', btn: S.keys.vtKey ? '<span class="tag clean">On</span> <button class="link" data-act="key" data-id="vtKey">Change key</button>' : '<button class="btn btn-red sm" data-act="key" data-id="vtKey">Add free key</button>' },
    { k: 'ai', ico: I.spark, t: 'AI check', on: S.keys.aiKey, s: 'Claude reads what the mod does and explains it in plain words. Needs an Anthropic API key (costs a tiny amount per check).', btn: S.keys.aiKey ? '<span class="tag clean">On</span> <button class="link" data-act="key" data-id="aiKey">Change key</button>' : '<button class="btn btn-soft sm" data-act="key" data-id="aiKey">Add key</button>' },
  ];
  return `
  <div class="page-head"><div><h1>Safety</h1><p>Three layers check every mod. The worst result wins.</p></div>
    <div class="actions">${S.mods.length ? `<button class="btn btn-soft" data-act="rescan-all">${I.refresh}Check all again</button>` : ''}</div></div>
  <div class="shield-hero">${L.map((l) => `
    <div class="card layer-card"><div class="lc-top"><span class="lc-ico" style="color:${l.on ? 'var(--good)' : 'var(--dim)'}">${l.ico}</span><b>${l.t}</b></div><p>${l.s}</p><div class="row">${l.btn}</div></div>`).join('')}
  </div>

  ${quarantined.length ? `
  <p class="section-title mt-l" style="margin-bottom:12px">Quarantine · locked away from your game</p>
  <div class="mod-list">${quarantined.map((m) => `
    <div class="mod blocked" data-act="mod-open" data-id="${esc(m.id)}" style="grid-template-columns:52px 1fr auto">
      <div class="mod-icon">${genIcon(m.name)}</div>
      <div style="min-width:0"><div class="mod-name"><b>${esc(m.name)}</b></div><div class="mod-desc">${esc((m.scan.findings.find((f) => f.level === 'danger') || {}).title || 'Flagged as harmful')}</div></div>
      <div class="row"><button class="btn btn-soft sm" data-act="mod-remove" data-id="${esc(m.id)}">Delete</button></div>
    </div>`).join('')}</div>` : ''}

  <p class="section-title mt-l" style="margin-bottom:12px">Every mod</p>
  <div class="card" style="padding:10px 8px">
  ${S.mods.length ? `<table class="table"><thead><tr><th>Mod</th><th>Result</th><th>Rules</th><th>VirusTotal</th><th>AI</th><th>Checked</th><th></th></tr></thead><tbody>
    ${S.mods.map((m) => { const [c, l] = m.quarantined ? VERDICT.danger : VERDICT[m.scan.verdict]; return `<tr>
      <td><b>${esc(m.name)}</b></td><td><span class="tag ${c}">${l}</span></td>
      <td>${layerLabel(m.scan.layers.rules)}</td><td>${layerLabel(m.scan.layers.virustotal)}</td><td>${layerLabel(m.scan.layers.ai)}</td>
      <td class="muted">${ago(m.scan.scannedAt)}</td>
      <td><div class="acts"><button class="btn btn-soft sm" data-act="mod-open" data-id="${esc(m.id)}">Details</button></div></td></tr>`; }).join('')}
  </tbody></table>` : '<p class="muted" style="padding:20px">No mods yet.</p>'}
  </div>

  <div class="card panel mt-l">
    <h3>How SPINDLE keeps your game safe</h3>
    <div class="grid-2 mt" style="gap:10px 28px;font-size:13px;line-height:1.5">
      <p class="muted tickline">${I.tick}<span>Blocked mods are quarantined and can never be switched on by accident.</span></p>
      <p class="muted tickline">${I.tick}<span>Mods live in SPINDLE’s library. The game only gets copies in its own folder.</span></p>
      <p class="muted tickline">${I.tick}<span>Mods you added by hand are never touched.</span></p>
      <p class="muted tickline">${I.tick}<span>Every backup and copy is fingerprint-checked (SHA-256).</span></p>
      <p class="muted tickline">${I.tick}<span>Nothing is deleted straight away. It sits in SPINDLE’s trash for 14 days.</span></p>
      <p class="muted tickline">${I.tick}<span>Removing the mod loader puts your game back exactly how it was.</span></p>
    </div>
    <p class="dim" style="font-size:12px;margin-top:14px">No virus check can promise 100%. Only add mods from people and sites you trust.</p>
  </div>`;
}

// ---------- Mod settings page ----------
async function loadConfigs() {
  const r = await api('loader:configs');
  ui.cfgList = r.ok ? r.list : [];
  if (ui.cfgFile && ui.cfgList.some((c) => c.name === ui.cfgFile)) await openCfg(ui.cfgFile, true);
  else if (page === 'configs') renderPage();
}
async function openCfg(name, keep) {
  const r = await api('loader:readConfig', name);
  if (!r.ok) return info('Could not open', `<p>${esc(r.error)}</p>`);
  ui.cfgFile = name; ui.cfg = r; if (!keep) ui.cfgChanges = {};
  if (page === 'configs') renderPage();
}
function cfgInput(e) {
  const v = e.line in ui.cfgChanges ? ui.cfgChanges[e.line] : e.value;
  const attrs = `data-act="cfg" data-id="${e.line}"`;
  if (/^bool/i.test(e.type) || /^(true|false)$/i.test(e.value)) return `<button class="switch ${String(v).toLowerCase() === 'true' ? 'on' : ''}" ${attrs} data-bool="1" style="justify-self:end"></button>`;
  if (e.options && e.options.length > 1) return `<select class="input" ${attrs}>${e.options.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  return `<input class="input" ${attrs} value="${esc(v)}" spellcheck="false"/>`;
}
function configsPage() {
  const list = ui.cfgList || [];
  if (!list.length) {
    return `<div class="page-head"><div><h1>Mod settings</h1><p>Change mod options without opening any files.</p></div></div>
    <div class="empty"><div class="big">No settings yet</div><p>Mods create their settings the first time you play modded. Play once, close the game, then come back here.</p><button class="btn btn-soft" data-act="cfg-reload">${I.refresh}Check again</button></div>`;
  }
  const changed = Object.keys(ui.cfgChanges).length;
  let section = null;
  return `
  <div class="page-head"><div><h1>Mod settings</h1><p>Your old settings are saved before every change.</p></div>
    <div class="actions">${ui.cfg ? `<button class="btn btn-soft" data-act="cfg-revert" ${changed ? '' : 'disabled'}>Undo changes</button><button class="btn btn-red" data-act="cfg-save" ${changed ? '' : 'disabled'}>Save${changed ? ` ${changed} change${changed === 1 ? '' : 's'}` : ''}</button>` : ''}</div></div>
  <div class="split">
    <div class="card file-list">${list.map((c) => `<button class="file-item ${c.name === ui.cfgFile ? 'on' : ''}" data-act="cfg-open" data-id="${esc(c.name)}" title="${esc(c.name)}">${esc(c.name.replace(/\.cfg$/i, ''))}</button>`).join('')}</div>
    <div class="card panel">${ui.cfg ? ui.cfg.entries.map((e) => {
      const head = e.section !== section ? `<div class="cfg-section">${esc(e.section)}</div>` : '';
      section = e.section;
      return `${head}<div class="cfg-row ${e.line in ui.cfgChanges ? 'changed' : ''}"><div><b>${esc(e.key)}</b><small>${esc(e.note || '')}${e.def ? ` <span class="dim">Default: ${esc(e.def)}</span>` : ''}</small></div>${cfgInput(e)}</div>`;
    }).join('') || '<p class="muted">This file has no settings.</p>' : '<p class="muted">Pick a mod on the left.</p>'}</div>
  </div>`;
}

// ---------- Logs page ----------
async function loadLog() {
  const r = await api('loader:log');
  ui.log = r.ok ? r : { found: false, lines: [] };
  $('#nav-logs').textContent = ui.log.errors ? ui.log.errors : '';
  if (page === 'logs' || page === 'play') renderPage();
}
function logsPage() {
  const L = ui.log;
  if (!L) return '<div class="page-head"><div><h1>Logs</h1></div></div><p class="muted">Loading…</p>';
  if (!L.found) return `<div class="page-head"><div><h1>Logs</h1><p>What the mod loader wrote while the game ran.</p></div></div>
    <div class="empty"><div class="big">No log yet</div><p>The log appears after your first modded run. If a mod crashes the game, this is where you'll see why.</p><button class="btn btn-soft" data-act="log-reload">${I.refresh}Check again</button></div>`;
  const cls = (l) => (/\[(Error|Fatal)/i.test(l) ? 'e' : /\[Warning/i.test(l) ? 'w' : /\[Debug/i.test(l) ? 'd' : 'i');
  const lines = L.lines.filter((l) => ui.logFilter === 'all' || (ui.logFilter === 'errors' ? cls(l) === 'e' : cls(l) === 'w'));
  return `
  <div class="page-head"><div><h1>Logs</h1><p>Last run ${ago(L.modified)} · <span style="color:#ff8f99">${L.errors} errors</span> · <span style="color:var(--warn)">${L.warnings} warnings</span></p></div>
    <div class="actions">${L.errors ? '<button class="btn btn-red" data-act="crash-explain">Find the cause</button>' : ''}<button class="btn btn-soft" data-act="log-copy">${I.copy.replace('<svg', '<svg class="ico"')}Copy</button><button class="btn btn-soft" data-act="log-reload">${I.refresh}Refresh</button></div></div>
  <div class="toolbar"><div class="chips">${[['all', 'Everything'], ['errors', 'Errors'], ['warnings', 'Warnings']].map(([k, l]) => `<button class="chip ${ui.logFilter === k ? 'on' : ''}" data-act="log-filter" data-id="${k}">${l}</button>`).join('')}</div></div>
  <div class="logbox">${lines.map((l) => `<span class="${cls(l)}">${esc(l)}</span>`).join('\n') || '<span class="d">Nothing here.</span>'}</div>`;
}

// ---------- Settings page ----------
function keyRow(id, title, text) {
  const set = S.keys[id];
  return `<div class="setting-row"><div class="txt"><b>${title}</b><small>${text}</small></div>
    ${set ? '<span class="tag clean">Saved</span>' : '<span class="tag plain">Not set</span>'}
    <button class="btn btn-soft sm" data-act="key" data-id="${id}">${set ? 'Change' : 'Add'}</button>
    ${set ? `<button class="icon-btn" title="Remove" data-act="key-clear" data-id="${id}">${I.trash}</button>` : ''}</div>`;
}
function settingsPage() {
  const g = S.game, L = S.loader, xb = S.accounts.xbox, st = S.accounts.steam;
  return `
  <div class="page-head"><div><h1>Settings</h1><p>Everything is saved straight away.</p></div></div>
  <div class="grid-2">
    <div class="stack">
      <div class="card panel"><h3>Game</h3>
        <div class="setting-row"><div class="txt"><b>${g.found ? `${SOURCE[g.source]} copy` : 'Not found'}</b><small class="mono ellipsis">${esc(g.folder || 'SPINDLE could not find Silksong.')}</small></div><button class="btn btn-soft sm" data-act="pick-game">Change</button></div>
      </div>
      <div class="card panel"><h3>Mod loader (BepInEx)</h3>
        <div class="setting-row"><div class="txt"><b>${L.installed ? 'Installed' : 'Not installed'}</b><small>${L.installed ? `${L.managedBySpindle ? `Set up by SPINDLE ${ago(L.installedAt)}.` : 'Installed by hand.'} It is only switched on while you play modded.` : 'Needed for any mod to work. SPINDLE downloads the Silksong version from Thunderstore.'}</small></div>
          ${L.installed ? (L.managedBySpindle ? '<button class="btn btn-soft sm" data-act="loader-install">Update</button><button class="btn btn-danger sm" data-act="loader-remove">Remove</button>' : '') : '<button class="btn btn-red sm" data-act="loader-install">Install</button>'}</div>
        <div class="setting-row"><div class="txt"><b>Keep the game folder clean</b><small>Like Modrinth: your mods live in SPINDLE and are only put into the game while you play modded. When the game closes they go straight back out.</small></div><button class="switch ${S.settings.cleanGame !== false ? 'on' : ''}" data-act="clean-toggle"></button></div>
        <div class="setting-row"><div class="txt"><b>Install from a file</b><small>Already downloaded BepInEx? Pick the .zip.</small></div><button class="btn btn-soft sm" data-act="loader-file">Pick file</button></div>
      </div>
      <div class="card panel"><h3>Accounts</h3>
        <div class="setting-row"><div class="txt"><b>Xbox</b><small>${xb ? `Signed in as ${esc(xb.name)}` : 'Shows your gamertag and picture.'}</small></div>${xb ? '<button class="btn btn-soft sm" data-act="signout" data-id="xbox">Sign out</button>' : '<button class="btn btn-red sm" data-act="signin" data-id="xbox">Sign in</button>'}</div>
        <div class="setting-row"><div class="txt"><b>Steam</b><small>${st ? `Signed in as ${esc(st.name)}${st.ownsSilksong === true ? ' · owns Silksong' : ''}` : 'Matches your Steam save folder.'}</small></div>${st ? '<button class="btn btn-soft sm" data-act="signout" data-id="steam">Sign out</button>' : '<button class="btn btn-soft sm" data-act="signin" data-id="steam">Sign in</button>'}</div>
      </div>
    </div>
    <div class="stack">
      <div class="card panel"><h3>Keys</h3><p class="lead">Stored encrypted on this PC only. Never shared.</p>
        ${keyRow('vtKey', 'VirusTotal key', 'Free. Turns on the 70-engine virus check.')}
        ${keyRow('aiKey', 'Anthropic API key', 'Turns on the AI check.')}
        ${keyRow('steamKey', 'Steam Web API key', 'Optional. Lets SPINDLE confirm you own Silksong on Steam.')}
        ${keyRow('msClientId', 'Microsoft app ID', 'Needed once for Xbox sign-in.')}
      </div>
      <div class="card panel"><h3>Theme</h3>
        <div class="theme-row mt">${[['silk', '#c32a3a', 'Silk red'], ['moss', '#5ea86a', 'Moss'], ['frost', '#4f9fd0', 'Frost'], ['bone', '#d9c4a0', 'Bone']].map(([k, c, n]) => `<button class="swatch ${(S.settings.theme || 'silk') === k ? 'on' : ''}" title="${n}" data-act="theme" data-id="${k}"><span style="background:${c}"></span></button>`).join('')}</div>
      </div>
      <div class="card panel"><h3>Discord status</h3>
        <div class="setting-row"><div class="txt"><b>Show “Playing Silksong · 5 mods”</b><small>${S.settings.discordAppId ? 'Shows on your Discord profile while you play from SPINDLE.' : 'Needs a free Discord app ID once (2 minutes).'}</small></div>
          ${S.settings.discordAppId ? `<button class="switch ${S.settings.discordOn ? 'on' : ''}" data-act="discord-toggle"></button>` : '<button class="btn btn-soft sm" data-act="discord-id">Set up</button>'}</div>
        ${S.settings.discordAppId ? '<div class="setting-row"><div class="txt"><small>App ID saved.</small></div><button class="link" data-act="discord-id">Change</button></div>' : ''}
      </div>
      <div class="card panel"><h3>Comfort</h3>
        <div class="setting-row"><div class="txt"><b>Calm mode</b><small>Stops the moving threads and animations. Easier to focus.</small></div><button class="switch ${S.settings.reduceMotion ? 'on' : ''}" data-act="calm"></button></div>
      </div>
      <div class="card panel"><h3>Storage</h3>
        <div class="setting-row"><div class="txt"><b>Trash</b><small>Removed files wait here for 14 days, then go. ${size(S.trashSize)} right now.</small></div><button class="btn btn-soft sm" data-act="trash-empty" ${S.trashSize ? '' : 'disabled'}>Empty now</button></div>
        <div class="setting-row"><div class="txt"><b>SPINDLE’s folder</b><small class="mono ellipsis">${esc(S.dataDir)}</small></div><button class="btn btn-soft sm" data-act="open-folder" data-id="${esc(S.dataDir)}">Open</button></div>
      </div>
      <p class="dim" style="font-size:12px;padding:4px 4px">SPINDLE v2.6.0 · Made by <b class="muted">Seb</b> · Unofficial fan tool, not made by or linked to Team Cherry.</p>
    </div>
  </div>`;
}

// ---------- Key + sign-in guides ----------
const KEY_HELP = {
  vtKey: ['VirusTotal key', '<ol><li>Go to <b>virustotal.com</b> and make a free account.</li><li>Click your name (top right) → <b>API key</b>.</li><li>Copy the key and paste it below.</li></ol>', 'https://www.virustotal.com/gui/join-us'],
  aiKey: ['Anthropic API key', '<ol><li>Go to <b>console.anthropic.com</b> and sign in.</li><li>Open <b>API keys</b> → <b>Create key</b>.</li><li>Copy it and paste it below. Each mod check costs a fraction of a cent.</li></ol>', 'https://console.anthropic.com/settings/keys'],
  steamKey: ['Steam Web API key', '<ol><li>Go to <b>steamcommunity.com/dev/apikey</b>.</li><li>Type any domain name (like <b>localhost</b>) and agree.</li><li>Copy the key and paste it below.</li></ol>', 'https://steamcommunity.com/dev/apikey'],
  msClientId: ['Microsoft app ID', '<ol><li>Go to <b>portal.azure.com</b> → <b>App registrations</b> → <b>New registration</b>.</li><li>Name: SPINDLE. Account type: <b>Personal Microsoft accounts only</b>.</li><li>Redirect URI: pick <b>Public client/native</b>, paste <span class="mono">https://login.live.com/oauth20_desktop.srf</span></li><li>Click Register, copy the <b>Application (client) ID</b>, paste it below.</li><li>For phone sign-in: open <b>Authentication</b> and switch <b>Allow public client flows</b> to <b>Yes</b>.</li></ol><p>You only do this once. SPINDLE works fine without signing in too.</p>', 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade'],
};
async function askKey(id) {
  const [title, html, url] = KEY_HELP[id];
  const v = await modal({ title, html: `${html}<p><a class="link" data-act="url" data-id="${url}">Open the page</a></p>`, input: 'password', placeholder: 'Paste here', ok: 'Save' });
  if (v === false) return;
  if (!v.trim()) return;
  await act('secrets:set', [id, v.trim()], { done: 'Saved. Stored encrypted on this PC.' });
}
async function signIn(type) {
  busy(type === 'xbox' ? 'Waiting for Xbox sign-in…' : 'Waiting for Steam sign-in…');
  const r = await api(type === 'xbox' ? 'auth:xbox' : 'auth:steam');
  busy(null);
  if (!r.ok) {
    if (r.error === 'NEEDS_CLIENT_ID') {
      const go = await modal({ title: 'One-time Xbox setup', html: '<p>Microsoft needs SPINDLE to have its own app ID before Xbox sign-in works. It takes about 2 minutes and you only do it once.</p>', ok: 'Set it up', cancel: 'Not now' });
      if (go) { await askKey('msClientId'); if (S.keys.msClientId) return signIn('xbox'); }
      return;
    }
    if (!/closed/i.test(r.error)) info('Sign-in did not work', `<p>${esc(r.error)}</p>`);
    return;
  }
  toast(`Signed in as ${r.account.name}`, 'good');
  await refresh();
  if (!$('#screen-app').classList.contains('active')) show('app');
}

// ---------- Adding mods ----------
async function importResults(r) {
  if (!r || !r.results || !r.results.length) return;
  const rows = r.results.map((x) => {
    if (!x.ok) return `<div class="finding"><b><span class="tag danger">Not added</span>${esc(x.file)}</b><p>${esc(x.error)}</p></div>`;
    const m = x.mod;
    const [c, l] = m.quarantined ? VERDICT.danger : VERDICT[m.scan.verdict];
    const why = m.quarantined ? 'Quarantined. It cannot reach your game.' : m.scan.verdict === 'caution' ? 'Added. Tap it on the Mods page to see what to check.' : m.updatedFrom ? `Updated from v${m.updatedFrom}.` : 'Added. Switch it on when you want it.';
    return `<div class="finding"><b><span class="tag ${c}">${l}</span>${esc(m.name)}</b><p>${why}</p></div>`;
  }).join('');
  await info(r.results.length === 1 ? 'Mod checked' : `${r.results.length} mods checked`, `<div class="mt">${rows}</div>`);
}
async function addMods() {
  busy('Opening…');
  const r = await act('mods:import', [], { working: 'Checking mods…' });
  busy(null);
  await importResults(r);
  if (page !== 'mods') go('mods');
}

// ---------- Clicks ----------
document.addEventListener('click', async (e) => {
  const navEl = e.target.closest('.nav');
  if (navEl) return go(navEl.dataset.page);
  if (!e.target.closest('#profile-menu') && !e.target.closest('#profile-switch')) $('#profile-menu').classList.remove('show');

  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const a = el.dataset.act, id = el.dataset.id;
  if (a === 'mod-toggle') e.stopPropagation();

  switch (a) {
    case 'go': $('#profile-menu').classList.remove('show'); return go(id);
    case 'url': return api('open:url', id);
    case 'open-folder': return api('open:folder', id);
    case 'refresh': return refresh();
    case 'pick-game': { const r = await act('game:pick', [], {}); if (r && r.game) toast('Silksong found', 'good'); return; }

    case 'play-modded': case 'play-normal': {
      const r = await act('play', [{ modded: a === 'play-modded' }], { working: 'Getting ready…' });
      if (r) toast(r.mode === 'modded' ? 'Silksong is starting with mods. Have fun!' : 'Silksong is starting.', 'good');
      return;
    }

    case 'loader-install': {
      const ok = await confirmBox('Set up the mod loader?', 'SPINDLE will download BepInEx for Silksong from Thunderstore and add it to your game folder. It writes down every file, so it can remove it cleanly later. It stays switched off unless you press Play modded.', 'Set it up');
      if (ok) await act('loader:install', [], { working: 'Setting up the mod loader…', done: 'Mod loader ready' });
      return;
    }
    case 'loader-file': return act('loader:installFile', [], { working: 'Installing…', done: 'Mod loader ready' });
    case 'loader-remove': {
      const ok = await confirmBox('Remove the mod loader?', 'This takes out BepInEx and SPINDLE’s mods and puts your game back exactly how it was. Your mod library and saves stay safe.', 'Remove it', true);
      if (ok) await act('loader:uninstall', [], { working: 'Removing…', done: 'Game is back to normal.' });
      return;
    }

    case 'mods-add': return addMods();
    case 'filter': ui.filter = id; return renderPage();
    case 'mod-open': return openDrawer(id);
    case 'drawer-close': return closeDrawer();
    case 'mod-toggle': {
      const m = modById(id); if (!m || m.quarantined) return;
      await act('mods:toggle', [id, !isOn(m)], { quiet: true });
      if (ui.drawer === id) openDrawer(id);
      return;
    }
    case 'mod-on': return act('mods:toggle', [id, true], { done: 'Switched on' });
    case 'mod-rescan': { const r = await act('mods:rescan', [id], { working: 'Checking again…' }); if (r) { openDrawer(id); toast(`Result: ${VERDICT[r.mod.scan.verdict][1]}`); } return; }
    case 'rescan-all': {
      for (const m of S.mods) { busy(`Checking ${m.name}…`); await api('mods:rescan', m.id); }
      busy(null); await refresh(); return toast('All mods checked again', 'good');
    }
    case 'mod-remove': {
      const m = modById(id);
      if (await confirmBox(`Remove ${m.name}?`, 'It leaves your library and every profile. The files wait in SPINDLE’s trash for 14 days.', 'Remove', true)) {
        closeDrawer(); await act('mods:remove', [id], { done: 'Removed' });
      }
      return;
    }
    case 'mod-allow': {
      const m = modById(id);
      const v = await modal({ title: 'Allow a blocked mod?', html: `<p>SPINDLE thinks <b>${esc(m.name)}</b> could harm your PC, not just your game. Only do this if you made it yourself or 100% trust who did.</p><p>Type <b>ALLOW</b> to continue.</p>`, input: 'text', placeholder: 'ALLOW', ok: 'Allow', danger: true });
      if (v && v.trim().toUpperCase() === 'ALLOW') { await act('mods:allow', [id], { done: 'Allowed. You can switch it on now.' }); openDrawer(id); }
      return;
    }

    case 'profile-switch': return;
    case 'profile-use': $('#profile-menu').classList.remove('show'); return act('profiles:active', [id], { done: 'Modpack switched' });
    case 'profile-new': case 'profile-dup': {
      $('#profile-menu').classList.remove('show');
      const name = await modal({ title: a === 'profile-new' ? 'New modpack' : 'Duplicate modpack', html: '<p>Modpacks are different mod setups, like “Boss rush” or “Easy mode”. Each new one gets its own saves.</p>', input: 'text', placeholder: 'Modpack name', ok: 'Create' });
      if (name) await act('profiles:create', [name.trim(), a === 'profile-dup' ? activeProfile().id : null], { done: 'Modpack made' });
      return;
    }
    case 'profile-rename': {
      $('#profile-menu').classList.remove('show');
      const name = await modal({ title: 'Rename profile', input: 'text', value: activeProfile().name, ok: 'Save' });
      if (name) await act('profiles:update', [activeProfile().id, { name: name.trim() }]);
      return;
    }
    case 'profile-delete': {
      $('#profile-menu').classList.remove('show');
      if (await confirmBox(`Delete “${activeProfile().name}”?`, 'Its mods stay in your library. Its own saves go to SPINDLE’s trash for 14 days.', 'Delete', true)) await act('packs:delete', [activeProfile().id, true], { done: 'Modpack deleted' });
      return;
    }
    case 'profile-share': $('#profile-menu').classList.remove('show'); return sharePack(activeProfile().id);
    case 'profile-import': $('#profile-menu').classList.remove('show'); return importPack();

    // ---- Modpacks
    case 'pack-open': ui.pack = id; if (page !== 'packs') { page = 'packs'; renderChrome(); } renderPage(); $('#page').scrollTop = 0; return;
    case 'pack-back': ui.pack = null; renderPage(); return;
    case 'pack-kind': { const y = $('#page').scrollTop; ui.packKind = id; renderPage(); $('#page').scrollTop = y; return; }
    case 'pack-pick': { const m = $('#profile-menu'); m.classList.add('show'); m.scrollIntoView({ block: 'nearest' }); return; }
    case 'pack-new': {
      const name = await modal({ title: 'New modpack', html: '<p>Start an empty pack, then add mods to it. It gets its own saves, so it can’t touch your other runs.</p>', input: 'text', placeholder: 'e.g. Boss rush, My hard mode', ok: 'Create' });
      if (!name || !name.trim()) return;
      const r = await act('packs:create', [{ name: name.trim() }], { done: 'Modpack made' });
      if (r) { ui.pack = r.pack.id; page = 'packs'; renderChrome(); renderPage(); }
      return;
    }
    case 'pack-play': {
      const pr = packById(id);
      if (!pr) return;
      if (!pr.mods.length && !(await confirmBox('This pack has no mods', 'Play it anyway? You can add mods first from Get mods.', 'Play anyway'))) return;
      return act('packs:play', [id], { working: `Starting ${pr.name}…` });
    }
    case 'pack-mod': { const pr = packById(ui.pack); if (!pr) return; const y = $('#page').scrollTop; await act('packs:setMod', [pr.id, id, !pr.mods.includes(id)], { quiet: false }); $('#page').scrollTop = y; return; }
    case 'pack-add': {
      if (id !== S.profiles.active) await act('profiles:active', [id]);
      toast(`Mods you get now go into “${packById(id).name}”`, 'good');
      return go('browse');
    }
    case 'pack-edit': return editPack(packById(id));
    case 'pack-share': return sharePack(id);
    case 'pack-import': return importPack();
    case 'pack-dup': {
      const pr = packById(id);
      const name = await modal({ title: 'Duplicate modpack', html: '<p>Same mods, fresh saves.</p>', input: 'text', value: `${pr.name} copy`, ok: 'Duplicate' });
      if (!name || !name.trim()) return;
      const r = await act('profiles:create', [name.trim(), id], { done: 'Modpack copied' });
      if (r) { ui.pack = r.id; renderPage(); }
      return;
    }
    case 'pack-delete': {
      const pr = packById(id);
      const own = pr.separateSaves && S.canSwap && pr.saveSlot !== 'modded' && pr.saveInfo && pr.saveInfo.files;
      if (!(await confirmBox(`Delete “${pr.name}”?`, own ? 'Its mods stay in your library. Its own saves go to SPINDLE’s trash for 14 days, so you can still get them back.' : 'Its mods stay in your library.', 'Delete', true))) return;
      const r = await act('packs:delete', [id, true], { done: 'Modpack deleted' });
      if (r) { ui.pack = null; renderPage(); }
      return;
    }
    case 'premade-get': {
      const def = PREMADE.find((x) => x.key === id);
      if (!def) return;
      const refs = def.mods.map(resolveRef).filter(Boolean);
      const ok = await modal({ title: `Get “${def.name}”?`, ok: 'Get pack',
        html: `<p>${esc(def.blurb)}</p><div class="mt">${refs.map((m) => `<div class="finding"><b>${esc(m.title)}</b><p>by ${esc(m.owner)} · ${m.downloads.toLocaleString()} downloads</p></div>`).join('')}</div><p class="dim mt" style="font-size:12px">SPINDLE downloads these from Thunderstore, plus anything they need, and virus-checks every file. Mods you already have aren’t downloaded again.</p>` });
      if (!ok) return;
      const r = await act('packs:install', [refs.map((m) => m.fullName), { name: def.name, desc: def.blurb, color: def.color, premade: def.key }], { working: `Getting ${def.name}…` });
      if (r) { ui.pack = r.pack.id; ui.updatesAt = 0; renderPage(); await importResults(r); }
      return;
    }

    case 'backup-now': {
      const label = await modal({ title: 'Back up now', html: '<p>Give it a name if you like (for example “before final boss”).</p>', input: 'text', placeholder: 'Optional name', ok: 'Back up' });
      if (label !== false) await act('saves:backup', [label.trim()], { working: 'Backing up…', done: 'Backup made and checked' });
      return;
    }
    case 'backup-restore': {
      const b = S.saves.backups.find((x) => x.id === id);
      if (await confirmBox('Restore this backup?', `Your saves go back to ${new Date(b.created).toLocaleString()}. SPINDLE backs up your current saves first, so you can undo this.${S.saves.source === 'gamepass' ? ' If the Xbox app asks which save to keep next time you play, pick the one on this PC.' : ''}`, 'Restore')) {
        await act('saves:restore', [id], { working: 'Restoring…', done: 'Restored (your old saves were backed up first)' });
      }
      return;
    }
    case 'backup-pin': { const b = S.saves.backups.find((x) => x.id === id); return act('saves:pin', [id, !b.pinned], { done: b.pinned ? 'Unpinned' : 'Pinned. This one is kept forever.' }); }
    case 'backup-rename': { const b = S.saves.backups.find((x) => x.id === id); const v = await modal({ title: 'Name this backup', input: 'text', value: b.label, ok: 'Save' }); if (v !== false) await act('saves:rename', [id, v.trim()]); return; }
    case 'backup-verify': { const r = await act('saves:verify', [id], { working: 'Checking…' }); if (r) toast(r.perfect ? 'Backup is perfect' : 'This backup is damaged. Don’t use it.', r.perfect ? 'good' : 'bad'); return; }
    case 'backup-delete': if (await confirmBox('Delete this backup?', 'It goes to SPINDLE’s trash for 14 days first.', 'Delete', true)) await act('saves:delete', [id], { done: 'Deleted' }); return;
    case 'toggle-separate': return act('profiles:update', [activeProfile().id, { separateSaves: !activeProfile().separateSaves }], { done: 'Saved' });

    case 'slot-label': { const s = S.saves.slots.find((x) => x.rel === id); const v = await modal({ title: 'Name this slot', input: 'text', value: s.label, placeholder: 'e.g. Main run, Steel Soul', ok: 'Save' }); if (v !== false) await act('saves:label', [id, v.trim()]); return; }
    case 'slot-copy': {
      const to = await modal({ title: 'Copy to which slot?', html: '<p>Type a slot number (1 to 4). If that slot has a save, it gets backed up first.</p>', input: 'number', placeholder: '1-4', ok: 'Copy' });
      const n = Number(to);
      if (to && n >= 1 && n <= 4 && n !== Number(el.dataset.n)) await act('saves:copySlot', [id, n], { working: 'Copying…', done: `Copied to slot ${n}` });
      return;
    }
    case 'slot-export': return act('saves:exportSlot', [id], { done: 'Exported' });
    case 'slot-import': return act('saves:importSlot', [id, Number(el.dataset.n)], { working: 'Importing…', done: 'Imported' });
    case 'slot-delete': if (await confirmBox('Delete this save slot?', 'SPINDLE backs it up first, so you can bring it back from Backups.', 'Delete', true)) await act('saves:deleteSlot', [id], { done: 'Deleted (backup made first)' }); return;

    case 'store-open': return openStoreDrawer(id);
    case 'g-prev': ui.gallery.i = (ui.gallery.i - 1 + ui.gallery.images.length) % ui.gallery.images.length; return drawGallery();
    case 'g-next': ui.gallery.i = (ui.gallery.i + 1) % ui.gallery.images.length; return drawGallery();
    case 'g-go': ui.gallery.i = Number(id); return drawGallery();
    case 'mod-info': { const x = storeItem(id); if (x) return openStoreDrawer(x.fullName); return; }
    case 'store-tab': ui.storeTab = id; ui.storeQ = ''; return renderPage();
    case 'store-all-picks': { const y = $('#page').scrollTop; ui.allPicks = true; renderPage(); $('#page').scrollTop = y; return; }
    case 'store-pick': { if (ui.picked.has(id)) ui.picked.delete(id); else ui.picked.add(id); const y = $('#page').scrollTop; renderPage(); $('#page').scrollTop = y; return; }
    case 'store-pick-clear': ui.picked.clear(); return renderPage();
    case 'store-pick-all': { const have = new Set(S.mods.map((m) => m.id)); for (const m of featuredItems(ui.storeTab)) if (!have.has(m.id) && !(ui.storeTab === 'all' && m.big)) ui.picked.add(m.fullName); const y = $('#page').scrollTop; renderPage(); $('#page').scrollTop = y; return; }
    case 'store-get-many': {
      const all = { results: [] };
      const risky = [...ui.picked].map((fn) => ui.store.find((x) => x.fullName === fn)).filter((m) => m && m.caution);
      if (risky.length && !(await confirmRisk(risky))) return;
      const names = [...ui.picked];
      for (let i = 0; i < names.length; i++) {
        busy(`Adding ${i + 1} of ${names.length}…`);
        const r = await api('browse:install', names[i]);
        if (r.ok) all.results.push(...r.results); else all.results.push({ ok: false, file: names[i], error: r.error });
      }
      busy(null); ui.picked.clear(); ui.updatesAt = 0; await refresh();
      return importResults(all);
    }
    case 'store-refresh': ui.store = null; renderPage(); return loadStore(true);
    case 'store-sort': ui.storeSort = id; return renderPage();
    case 'store-get': {
      const m = ui.store.find((x) => x.fullName === id);
      if (m && m.caution && !(await confirmRisk([m]))) return;
      const r = await act('browse:install', [id], { working: `Getting ${m ? m.name : 'mod'}…` });
      ui.updatesAt = 0;
      return importResults(r);
    }
    case 'mod-update': {
      const r = await act('mods:update', [id], { working: 'Updating…' });
      if (r) { delete ui.updates[id]; renderPage(); }
      return importResults(r);
    }
    case 'update-all': {
      const ids = Object.keys(ui.updates).filter((x) => modById(x));
      const all = { results: [] };
      for (const x of ids) { busy(`Updating ${modById(x).name}…`); const r = await api('mods:update', x); if (r.ok) { all.results.push(...r.results); delete ui.updates[x]; } }
      busy(null); await refresh(); return importResults(all);
    }
    case 'safe-toggle': return act('safe:set', [!activeProfile().safe], { done: activeProfile().safe ? 'Mods are back on' : 'Safe mode on. All mods are off.' });
    case 'crash-explain': {
      const r = await act('crash:explain', [], { working: 'Reading the log…' });
      if (!r) return;
      const sus = (r.suspects || []).map((x) => modById(x.id)).filter(Boolean)[0];
      const v = await modal({ title: sus ? `Probably ${sus.name}` : 'Here’s what happened', html: `<p>${esc(r.summary)}</p>${r.fix ? `<p><b>What to do:</b> ${esc(r.fix)}</p>` : ''}${r.ai ? '<p class="dim" style="font-size:12px">Explained by AI</p>' : ''}`, ok: sus && isOn(sus) ? `Turn off ${sus.name}` : 'OK', cancel: sus && isOn(sus) ? 'Not now' : false });
      if (v && sus && isOn(sus)) await act('mods:toggle', [sus.id, false], { done: `${sus.name} is off. Try playing again.` });
      return;
    }
    case 'cloud-onedrive': return act('saves:cloud', [true], { done: 'Backups now copy to OneDrive' });
    case 'cloud-pick': { const r = await act('saves:cloud', [false]); if (r && r.folder) toast('Backups now copy to that folder', 'good'); return; }
    case 'cloud-off': return act('saves:cloudOff', [], { done: 'Cloud copy off. Your copies already there stay.' });
    case 'theme': return act('settings:set', [{ theme: id }]);
    case 'clean-toggle': return act('settings:set', [{ cleanGame: S.settings.cleanGame === false }], { done: S.settings.cleanGame === false ? 'Game folder stays clean between sessions' : 'Mods stay in the game folder' });
    case 'discord-toggle': return act('settings:set', [{ discordOn: !S.settings.discordOn }]);
    case 'discord-id': {
      const v = await modal({ title: 'Discord app ID', html: '<ol><li>Go to <b>discord.com/developers/applications</b> → <b>New Application</b>.</li><li>Name it <b>Hollow Knight: Silksong</b> (that’s what your friends will see).</li><li>Copy the <b>Application ID</b> and paste it below.</li></ol><p><a class="link" data-act="url" data-id="https://discord.com/developers/applications">Open the page</a></p>', input: 'text', placeholder: '18-19 digit number', value: S.settings.discordAppId || '', ok: 'Save' });
      if (v === false) return;
      if (v.trim() && !/^\d{15,22}$/.test(v.trim())) return info('That doesn’t look right', '<p>The app ID is a long number, like 1234567890123456789.</p>');
      return act('settings:set', [{ discordAppId: v.trim(), discordOn: !!v.trim() }], { done: v.trim() ? 'Discord status on' : 'Removed' });
    }
    case 'quick-mobile': {
      const r = await act('quick-mobile', [], { working: 'Getting phone play ready…' });
      if (!r) return;
      go('phone');
      if (r.playError) toast(r.playError, 'bad'); else toast('Scan the code with your phone', 'good');
      return;
    }
    case 'phones-list': {
      const r = await api('pad:phones');
      const list = r.ok ? r.list : [];
      const v = await modal({ title: 'Allowed phones', html: list.length ? `<div class="mt">${list.map((x) => `<div class="finding"><b>${esc(x.name)}</b><p>Allowed ${ago(x.at)}</p></div>`).join('')}</div><p>Remove them all and each phone will need your OK again.</p>` : '<p>No phones yet.</p>', ok: list.length ? 'Remove all' : 'OK', danger: !!list.length, cancel: list.length ? 'Close' : false });
      if (v && list.length) await act('pad:forget', [''], { done: 'All phones removed' });
      return;
    }
    case 'pad-on': return act('pad:toggle', [true], { working: 'Turning on…' });
    case 'pad-off': return act('pad:toggle', [false], { done: 'Phone controller off' });
    case 'pad-code': if (await confirmBox('Make a new code?', 'Every phone gets disconnected and has to scan again and be allowed again. Do this if you think someone else got your code.', 'New code')) await act('pad:newCode', [], { done: 'New code ready. Scan it again.' }); return;
    case 'key': return askKey(id);
    case 'key-clear': return act('secrets:set', [id, ''], { done: 'Removed' });
    case 'calm': return act('settings:set', [{ reduceMotion: !S.settings.reduceMotion }]);
    case 'trash-empty': if (await confirmBox('Empty the trash?', 'Files in SPINDLE’s trash are deleted for good.', 'Empty it', true)) await act('trash:empty', [], { done: 'Trash emptied' }); return;
    case 'signin': return signIn(id);
    case 'signout': return act('auth:signOut', [id], { done: 'Signed out' });

    case 'cfg-reload': return loadConfigs();
    case 'cfg-open': {
      if (Object.keys(ui.cfgChanges).length && !(await confirmBox('Leave without saving?', 'Your changes to this file will be lost.', 'Leave'))) return;
      return openCfg(id);
    }
    case 'cfg': if (el.dataset.bool) { const e2 = ui.cfg.entries.find((x) => x.line == id); const cur = id in ui.cfgChanges ? ui.cfgChanges[id] : e2.value; const nv = String(cur).toLowerCase() === 'true' ? 'false' : 'true'; if (nv === e2.value) delete ui.cfgChanges[id]; else ui.cfgChanges[id] = nv; renderPage(); } return;
    case 'cfg-revert': ui.cfgChanges = {}; return renderPage();
    case 'cfg-save': {
      const changes = Object.entries(ui.cfgChanges).map(([line, value]) => ({ line: Number(line), value }));
      const r = await act('loader:writeConfig', [ui.cfgFile, changes], { done: 'Settings saved' });
      if (r) { ui.cfg = r; ui.cfgChanges = {}; renderPage(); }
      return;
    }
    case 'log-reload': return loadLog();
    case 'log-filter': ui.logFilter = id; return renderPage();
    case 'log-copy': try { await navigator.clipboard.writeText(ui.log.lines.join('\n')); toast('Log copied', 'good'); } catch {} return;
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'store-search') {
    ui.storeQ = e.target.value;
    const pos = e.target.selectionStart;
    renderPage();
    const s2 = $('#store-search'); s2.focus(); s2.setSelectionRange(pos, pos);
  }
  if (e.target.id === 'mod-search') {
    ui.search = e.target.value;
    const pos = e.target.selectionStart;
    renderPage();
    const s = $('#mod-search'); s.focus(); s.setSelectionRange(pos, pos);
  }
  if (e.target.dataset.act === 'cfg' && e.target.tagName === 'INPUT') {
    const entry = ui.cfg.entries.find((x) => x.line == e.target.dataset.id);
    if (e.target.value === entry.value) delete ui.cfgChanges[entry.line]; else ui.cfgChanges[entry.line] = e.target.value;
    const row = e.target.closest('.cfg-row'); row.classList.toggle('changed', entry.line in ui.cfgChanges);
    const n = Object.keys(ui.cfgChanges).length;
    const save = document.querySelector('[data-act="cfg-save"]'); save.disabled = !n; save.textContent = n ? `Save ${n} change${n === 1 ? '' : 's'}` : 'Save';
    document.querySelector('[data-act="cfg-revert"]').disabled = !n;
  }
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.act === 'keep') act('settings:set', [{ keep: Number(e.target.value) }], { done: `Keeping the newest ${e.target.value} backups` });
  if (e.target.dataset.act === 'cfg' && e.target.tagName === 'SELECT') {
    const entry = ui.cfg.entries.find((x) => x.line == e.target.dataset.id);
    if (e.target.value === entry.value) delete ui.cfgChanges[entry.line]; else ui.cfgChanges[entry.line] = e.target.value;
    renderPage();
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); $('#profile-menu').classList.remove('show'); } });

$('#more-toggle').addEventListener('click', () => $('#more-toggle').classList.toggle('more-open'));
$('#profile-switch').addEventListener('click', () => $('#profile-menu').classList.toggle('show'));
$('#account-chip').addEventListener('click', async () => {
  const acc = S.accounts.xbox || S.accounts.steam;
  if (!acc) return show('signin');
  go('settings');
});
$$('[data-win]').forEach((b) => b.addEventListener('click', () => { const w = b.dataset.win; if (w === 'min') bridge.minimize(); if (w === 'max') bridge.maximize(); if (w === 'close') bridge.close(); }));
$$('[data-signin]').forEach((b) => b.addEventListener('click', () => signIn(b.dataset.signin)));
$('#continue-offline').addEventListener('click', async () => { await api('settings:set', { skippedSignIn: true }); show('app'); });
$('#recheck').addEventListener('click', refresh);

// ---------- Drag and drop mods ----------
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => { if (!hasFiles(e) || !$('#screen-app').classList.contains('active')) return; dragDepth++; $('#dropzone').classList.add('show'); });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#dropzone').classList.remove('show'); });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; $('#dropzone').classList.remove('show');
  if (!bridge.pathOf) return;
  const paths = [...e.dataTransfer.files].map((f) => bridge.pathOf(f)).filter((p) => /\.(zip|dll)$/i.test(p));
  if (!paths.length) return toast('Only .zip and .dll files can be added as mods.', 'bad');
  const r = await act('mods:importPaths', [paths], { working: 'Checking mods…' });
  await importResults(r);
  if (page !== 'mods') go('mods');
});

// ---------- Live updates from the main process ----------
const approvalsOpen = new Map();
if (bridge.on) {
  bridge.on('approve', async ({ id, name }) => {
    approvalsOpen.set(id, true);
    const ok = await modal({ title: `Allow ${name}?`, html: `<p>A <b>${esc(name)}</b> wants to connect to SPINDLE on this PC.</p><p>Only click Allow if it’s <b>your</b> phone or tablet. If you don’t know it, click Block.</p>`, ok: 'Allow', cancel: 'Block' });
    if (!approvalsOpen.has(id)) return;
    approvalsOpen.delete(id);
    await api('pad:approve', id, !!ok);
    toast(ok ? `${name} allowed` : `${name} blocked`, ok ? 'good' : '');
  });
  bridge.on('approve-gone', (id) => { if (approvalsOpen.delete(id)) $('#modal').classList.remove('show'); });
  bridge.on('progress', (t) => busy(t));
  bridge.on('state-changed', () => refresh());
  bridge.on('notice', (t) => toast(t, 'good'));
  // SPINDLE read more mod info pages in the background: refresh tags (quietly, keeping your place).
  bridge.on('store-learned', () => { if (Array.isArray(ui.store) && !ui.picked.size && !document.activeElement.matches('input')) loadStore(false, true); });
}

// ---------- Start ----------
(async () => {
  await refresh();
  const start = new URLSearchParams(location.search);
  if (start.get('page')) page = start.get('page');
  if (S.settings.skippedSignIn || S.accounts.xbox || S.accounts.steam || start.get('page')) { show('app'); go(page); }
  else show('signin');
  if (start.get('drawer')) openDrawer(start.get('drawer'));
  if (page === 'packs' && start.get('pack')) { ui.pack = start.get('pack'); renderPage(); }
  if (page === 'configs' && start.get('cfg')) { await loadConfigs(); openCfg(start.get('cfg')); }
})();
