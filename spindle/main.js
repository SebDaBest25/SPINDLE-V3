// SPINDLE - main process. Made by Seb.
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, desktopCapturer, session: eSession } = require('electron');
// Let phones on the same Wi-Fi find this PC directly for Mobile mode.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
const path = require('path');
const fs = require('fs');
const S = require('./lib/fsSafe');
const { findGame, checkFolder } = require('./lib/gameFinder');
const { Saves } = require('./lib/saves');
const { Mods } = require('./lib/mods');
const { BepInEx } = require('./lib/bepinex');
const launcher = require('./lib/launcher');
const auth = require('./auth');
const { PadServer } = require('./lib/padServer');
const { Thunderstore } = require('./lib/thunderstore');
const crash = require('./lib/crash');
const { DiscordStatus } = require('./lib/discord');
const crypto = require('crypto');

let win;
let dataDir, saves, mods, loader;
let session = { running: false, mode: null, stopWatch: null };
let pad, ts;
const discord = new DiscordStatus();

// ---------- Settings + secret keys ----------
const settingsFile = () => path.join(dataDir, 'settings.json');
const secretsFile = () => path.join(dataDir, 'secrets.json');
const getSettings = () => ({ cleanGame: true, ...S.readJson(settingsFile(), { keep: 25, aiModel: 'claude-sonnet-5-5', theme: 'silk', separateSaves: true }) });
const setSettings = (patch) => { const s = { ...getSettings(), ...patch }; S.atomicWriteJson(settingsFile(), s); return s; };

function getSecret(name) {
  const all = S.readJson(secretsFile(), {});
  if (!all[name]) return '';
  try {
    return safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(all[name], 'base64'))
      : Buffer.from(all[name], 'base64').toString('utf8');
  } catch { return ''; }
}
function setSecret(name, value) {
  const all = S.readJson(secretsFile(), {});
  if (!value) delete all[name];
  else all[name] = (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(value) : Buffer.from(value)).toString('base64');
  S.atomicWriteJson(secretsFile(), all);
}
const scanOpts = (onStep) => ({ vtKey: getSecret('vtKey'), aiKey: getSecret('aiKey'), aiModel: getSettings().aiModel, onStep });

const game = () => findGame(getSettings().gameFolder);
const progress = (text) => win && win.webContents.send('progress', text);
const pushState = () => win && win.webContents.send('state-changed');

// ---------- Phone safety: key, approved phones, approval prompt ----------
let padKeyCache = null;
function padKeyBytes() {
  if (!padKeyCache) padKeyCache = new Uint8Array(Buffer.from(getSecret('padKey'), 'base64url'));
  return padKeyCache;
}
const devicesFile = () => path.join(dataDir, 'phones.json');
const approvals = new Map();
function askApproval({ id, name }) {
  return new Promise((resolve) => {
    approvals.set(id, resolve);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.flashFrame(true);
      win.webContents.send('approve', { id, name });
    }
    setTimeout(() => { if (approvals.has(id)) { approvals.delete(id); resolve(false); if (win) win.webContents.send('approve-gone', id); } }, 60000);
  });
}
ipcMain.handle('pad:approve', (_e, id, ok) => {
  const r = approvals.get(id);
  if (r) { approvals.delete(id); r(!!ok); }
  if (win) win.flashFrame(false);
  return { ok: true };
});

// ---------- Mobile mode (hidden streaming window) ----------
let streamWin = null, streamReady = false, streamQueue = [];
function streamer() {
  if (streamWin && !streamWin.isDestroyed()) return streamWin;
  streamReady = false;
  const part = eSession.fromPartition('spindle-stream');
  part.setDisplayMediaRequestHandler(async (_req, cb) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 } });
      const src = sources.find((x) => /silksong/i.test(x.name)) || sources.find((x) => x.id.startsWith('screen:'));
      cb(src ? { video: src, audio: process.platform === 'win32' ? 'loopback' : undefined } : {});
    } catch { cb({}); }
  });
  streamWin = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'preload-stream.js'), contextIsolation: true, backgroundThrottling: false, partition: 'spindle-stream' } });
  streamWin.loadFile(path.join(__dirname, 'src', 'stream', 'streamer.html'));
  streamWin.on('closed', () => { streamWin = null; streamReady = false; });
  return streamWin;
}
function streamSend(m) {
  const w = streamer();
  if (!streamReady) { streamQueue.push(m); return; }
  w.webContents.send('stream:msg', m);
}
ipcMain.on('stream:send', (e, m) => {
  if (!streamWin || e.sender !== streamWin.webContents) return;
  if (m.t === 'ready') { streamReady = true; for (const q of streamQueue.splice(0)) streamWin.webContents.send('stream:msg', q); return; }
  if (m.t === 'signal' && pad) pad.sendTo(m.phone, m.data);
});

// ---------- Window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 800, minWidth: 1100, minHeight: 680,
    frame: process.platform === 'darwin', titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : undefined,
    backgroundColor: '#0b0809', title: 'SPINDLE', icon: path.join(__dirname, 'src', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function cleanTrash(days = 14) {
  const t = path.join(dataDir, 'trash');
  if (!S.exists(t)) return;
  const cutoff = Date.now() - days * 86400000;
  for (const name of fs.readdirSync(t)) {
    const ts = Number(name.split('-')[0]);
    if (ts && ts < cutoff) fs.rmSync(path.join(t, name), { recursive: true, force: true });
  }
  fs.rmSync(path.join(dataDir, 'staging'), { recursive: true, force: true });
}

app.whenReady().then(async () => {
  dataDir = S.ensureDir(path.join(app.getPath('userData'), 'data'));
  saves = new Saves({ dataDir });
  mods = new Mods({ dataDir });
  loader = new BepInEx({ dataDir });
  ts = new Thunderstore({ dataDir });
  try { cleanTrash(); } catch {}
  if (!getSecret('padKey')) setSecret('padKey', crypto.randomBytes(32).toString('base64url'));
  pad = new PadServer({
    getKey: () => padKeyBytes(),
    isAllowed: (dev) => !!dev && !!(S.readJson(devicesFile(), {})[dev]),
    allowDevice: (dev, name) => { if (!dev) return; const d = S.readJson(devicesFile(), {}); d[dev] = { name, at: Date.now() }; S.atomicWriteJson(devicesFile(), d); pushState(); },
    askApproval: (req) => askApproval(req),
    onIdleOff: () => { setSettings({ padOn: false }); if (win) win.webContents.send('notice', 'Phone play turned itself off after 20 minutes with no phone.'); },
    isGameRunning: S.isGameRunning,
    onChange: () => pushState(),
    getAccounts: () => getSettings().accounts || {},
    getXboxClientId: () => getSecret('msClientId'),
    auth,
    onSignal: (phone, j) => streamSend(j.t === 'watch' ? { t: 'start', phone, q: j.q } : { t: 'signal', phone, data: j }),
    onPhoneGone: (phone) => streamSend({ t: 'stop', phone }),
  });
  if (getSettings().padOn) pad.start();
  createWindow();

  // Tidy up after a crash: take mods back out of the game folder if "keep game folder clean" is on.
  try {
    const g0 = game();
    if (getSettings().cleanGame && g0.found && loader.status(g0.folder).installed && !(await S.isGameRunning())) { loader.setEnabled(g0.folder, false); await mods.deploy(g0.folder, null, []); }
  } catch {}
  // Crash recovery: if modded saves were left swapped in, put normal saves back.
  if (saves.swapState().active && !(await S.isGameRunning())) {
    try { await saves.swapBack(); win.webContents.once('did-finish-load', () => win.webContents.send('notice', 'Your normal saves were put back after the last modded session.')); } catch {}
  }
});
app.on('window-all-closed', () => { if (pad) pad.stop(); discord.close(); app.quit(); });

// Small wrapper: every action returns { ok, ... } or { ok:false, error }
const handle = (name, fn) => ipcMain.handle(name, async (_e, ...args) => {
  try { const r = await fn(...args); return { ok: true, ...(r && typeof r === 'object' && !Array.isArray(r) ? r : { value: r }) }; }
  catch (e) { return { ok: false, error: e.message || String(e) }; }
});

ipcMain.on('win:min', () => win.minimize());
ipcMain.on('win:max', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.on('win:close', () => win.close());
handle('open:url', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
handle('open:folder', (p) => shell.openPath(p));

// ---------- Everything the window needs to draw ----------
handle('state', async () => {
  const g = game();
  const s = getSettings();
  const list = mods.list();
  return {
    settings: s,
    keys: { vtKey: !!getSecret('vtKey'), aiKey: !!getSecret('aiKey'), steamKey: !!getSecret('steamKey'), msClientId: !!getSecret('msClientId') },
    accounts: s.accounts || {},
    game: g,
    loader: loader.status(g.found ? g.folder : null),
    saves: saves.overview(),
    canSwap: saves.canSwap(),
    mods: list,
    profiles: withSaveInfo(mods.profiles()),
    problems: mods.problems(),
    session: { running: session.running, mode: session.mode },
    trashSize: S.folderSize(path.join(dataDir, 'trash')),
    pad: pad ? pad.status() : { on: false },
    stats: S.readJson(path.join(dataDir, 'stats.json'), { profiles: {}, total: 0 }),
    platform: process.platform,
    oneDrive: oneDriveFolder(),
    dataDir,
  };
});
handle('mods:icon', (id) => ({ icon: mods.icon(id) }));
function withSaveInfo(p) {
  return { ...p, list: p.list.map((x) => ({ ...x, saveSlot: mods.saveSlotOf(x), saveInfo: saves.packSaveInfo(mods.saveSlotOf(x)) })) };
}

// ---------- Mod browser + updates ----------
function oneDriveFolder() {
  const c = [process.env.OneDrive, process.env.OneDriveConsumer, path.join(app.getPath('home'), 'OneDrive')].filter(Boolean);
  return c.find((p) => S.exists(p)) || '';
}
handle('browse:list', async (force) => {
  const items = await ts.list(!!force);
  // In the background, read the info pages of popular mods so tags and search know what each one does.
  if (!ts.learning && !learnedThisSession) {
    learnedThisSession = true;
    ts.learn({ onBatch: () => win && win.webContents.send('store-learned') }).catch(() => {});
  }
  return { items };
});
let learnedThisSession = false;
async function installFromStore(fullName) {
  const have = new Set(mods.list().filter((m) => !m.quarantined).map((m) => m.id));
  const plan = await ts.plan(fullName, have);
  const results = [];
  for (const item of plan.order) {
    progress(`Downloading ${item.name}…`);
    try {
      const file = await ts.download(item);
      progress(`Checking ${item.name}…`);
      const mod = await mods.import(file, scanOpts(progress));
      if (!mod.quarantined) mods.toggleMod(mod.id, true);
      results.push({ ok: true, mod });
    } catch (e) { results.push({ ok: false, file: item.name, error: e.message }); }
  }
  for (const m of plan.missing) results.push({ ok: false, file: m, error: 'Needed by this mod, but not found on Thunderstore.' });
  pushState();
  return { results };
}
handle('browse:install', (fullName) => installFromStore(fullName));

// ---------- Modpacks ----------
const FULLNAME = /^[A-Za-z0-9_]+-[A-Za-z0-9_]+$/;
function cleanNames(list) {
  if (!Array.isArray(list)) throw new Error('No mods given.');
  const out = list.filter((x) => typeof x === 'string' && FULLNAME.test(x)).slice(0, 60);
  if (!out.length) throw new Error('No mods given.');
  return out;
}
// Download every mod a pack needs (only once each, dependencies first). Nothing is switched on here:
// the mods only go into the pack they were downloaded for.
async function installMany(fullNames) {
  const have = new Set(mods.list().filter((m) => !m.quarantined).map((m) => m.id));
  const plan = await ts.planMany(fullNames, have);
  const results = [], alias = {};
  for (let i = 0; i < plan.order.length; i++) {
    const item = plan.order[i];
    progress(`Downloading ${item.name} (${i + 1} of ${plan.order.length})…`);
    try {
      const file = await ts.download(item);
      progress(`Checking ${item.name}…`);
      const mod = await mods.import(file, scanOpts(progress));
      if (mod.id !== item.id) alias[item.id] = mod.id; // the mod's own manifest named it differently
      results.push({ ok: true, mod });
    } catch (e) { results.push({ ok: false, file: item.name, error: e.message }); }
  }
  for (const m of plan.missing) results.push({ ok: false, file: m, error: 'Not found on Thunderstore.' });
  const nowOk = new Set(mods.list().filter((m) => !m.quarantined).map((m) => m.id));
  return { results, ids: [...new Set(plan.need.map((id) => alias[id] || id))].filter((id) => nowOk.has(id)) };
}
handle('packs:install', async (fullNames, meta = {}) => {
  const names = cleanNames(fullNames);
  const r = await installMany(names);
  if (!r.ids.length) throw new Error('None of the mods could be added, so no modpack was made.');
  const pack = mods.createPack({ name: String(meta.name || 'Modpack'), desc: String(meta.desc || ''), color: meta.color, premade: meta.premade || null, mods: r.ids });
  pushState();
  return { results: r.results, pack };
});
handle('packs:fill', async (packId, fullNames) => {
  const r = await installMany(cleanNames(fullNames));
  mods.addModsTo(packId, r.ids);
  pushState();
  return { results: r.results };
});
handle('packs:create', (meta = {}) => ({ pack: mods.createPack({ name: String(meta.name || 'New modpack'), desc: String(meta.desc || ''), color: meta.color }) }));
handle('packs:setMod', (packId, modId, on) => { mods.setModIn(String(packId), String(modId), !!on); });
handle('packs:delete', (id, dropSaves) => {
  const pr = mods.profiles().list.find((x) => x.id === id);
  if (!pr) throw new Error('Modpack not found.');
  if (session.running && mods.activeProfile().id === id) throw new Error('Close Silksong first. This modpack is being played.');
  if (dropSaves) saves.dropPackSaves(mods.saveSlotOf(pr));
  mods.deleteProfile(id);
});
handle('packs:play', async (id) => {
  if (!mods.profiles().list.some((x) => x.id === id)) throw new Error('Modpack not found.');
  mods.setActive(id);
  return playGame({ modded: true });
});
handle('browse:readme', async (fullName, version) => ({ markdown: await ts.readme(fullName, version) }));
handle('mods:updates', async () => ({ updates: await ts.updates(mods.list().filter((m) => !m.quarantined)) }));
handle('mods:update', async (id) => {
  const u = (await ts.updates(mods.list()))[id];
  if (!u) throw new Error('No update found.');
  return installFromStore(u.fullName);
});

// ---------- Crash helper + safe mode ----------
handle('crash:explain', async () => {
  const log = loader.readLog(game().folder, 600);
  if (!log.found) throw new Error('No log yet. Play modded once first.');
  const on = mods.activeProfile().mods.map((id) => mods.get(id)).filter(Boolean);
  progress('Reading the log…');
  return crash.explain(log.lines, on.length ? on : mods.list(), { aiKey: getSecret('aiKey'), aiModel: getSettings().aiModel });
});
handle('safe:set', (on) => { mods.setSafeMode(!!on); });

// ---------- Cloud backup folder ----------
handle('saves:cloud', async (useOneDrive) => {
  let folder = useOneDrive ? oneDriveFolder() : '';
  if (!folder) {
    const r = await dialog.showOpenDialog(win, { title: 'Pick a folder that syncs to the cloud (OneDrive, Google Drive, Dropbox…)', properties: ['openDirectory'] });
    if (r.canceled) return { canceled: true };
    folder = r.filePaths[0];
  }
  saves.setMeta({ cloudFolder: folder, cloudError: '' });
  const latest = saves.listBackups()[0];
  if (latest) saves.mirror(latest);
  return { folder };
});
handle('saves:cloudOff', () => { saves.setMeta({ cloudFolder: '' }); });

// ---------- Playtime + Discord ----------
const statsFile = () => path.join(dataDir, 'stats.json');
function addPlaytime(profileId, ms) {
  const st = S.readJson(statsFile(), { profiles: {}, total: 0 });
  const p = st.profiles[profileId] || { ms: 0, runs: 0, last: 0 };
  p.ms += ms; p.runs += 1; p.last = Date.now();
  st.profiles[profileId] = p; st.total = (st.total || 0) + ms;
  S.atomicWriteJson(statsFile(), st);
}
function discordStart(modded, count) {
  const s = getSettings();
  if (!s.discordOn || !s.discordAppId) return;
  discord.set(s.discordAppId, { details: 'Playing Hollow Knight: Silksong', state: modded ? `Modded · ${count} mod${count === 1 ? '' : 's'}` : 'No mods', timestamps: { start: Date.now() } }).catch(() => {});
}
function discordStop() { const s = getSettings(); if (s.discordAppId) discord.clear(s.discordAppId); }

// ---------- Phone controller ----------
handle('pad:toggle', (on) => { setSettings({ padOn: !!on }); if (on) pad.start(); else pad.stop(); return { pad: pad.status() }; });
// New code = new secret key. Every phone has to scan again and be approved again.
handle('pad:newCode', () => {
  setSecret('padKey', crypto.randomBytes(32).toString('base64url')); padKeyCache = null;
  S.atomicWriteJson(devicesFile(), {});
  const was = !!pad.server; pad.stop(); if (was) pad.start();
  return { pad: pad.status() };
});
handle('pad:phones', () => ({ list: Object.entries(S.readJson(devicesFile(), {})).map(([dev, v]) => ({ dev, ...v })) }));
handle('pad:forget', (dev) => { const d = S.readJson(devicesFile(), {}); if (dev) delete d[dev]; else for (const k of Object.keys(d)) delete d[k]; S.atomicWriteJson(devicesFile(), d); pad.kickAll(); });

// ---------- Settings ----------
handle('settings:set', (patch) => {
  const allowed = {};
  for (const k of ['keep', 'aiModel', 'skippedSignIn', 'separateSaves', 'reduceMotion', 'theme', 'discordOn', 'discordAppId', 'cleanGame']) if (k in patch) allowed[k] = patch[k];
  if ('discordOn' in allowed && !allowed.discordOn) discord.clear();
  if ('keep' in allowed) saves.setMeta({ keep: Math.max(5, Math.min(200, Number(allowed.keep) || 25)) });
  return { settings: setSettings(allowed) };
});
handle('secrets:set', (name, value) => {
  if (!['vtKey', 'aiKey', 'steamKey', 'msClientId'].includes(name)) throw new Error('Unknown key.');
  setSecret(name, String(value || '').trim());
});
handle('trash:empty', () => { fs.rmSync(path.join(dataDir, 'trash'), { recursive: true, force: true }); S.ensureDir(path.join(dataDir, 'trash')); });

// ---------- Game ----------
handle('game:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Pick your Hollow Knight Silksong folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  if (!checkFolder(r.filePaths[0])) throw new Error('That folder does not have "Hollow Knight Silksong.exe" in it. On Game Pass it is usually C:\\XboxGames\\Hollow Knight- Silksong.');
  setSettings({ gameFolder: r.filePaths[0] });
  return { game: game() };
});

// ---------- Mod loader ----------
handle('loader:install', async () => {
  if (process.platform !== 'win32') throw new Error('Setting up the mod loader works on Windows for now.');
  const g = game(); if (!g.found) throw new Error('Find Silksong first.');
  progress('Downloading the mod loader from Thunderstore…');
  const dl = await loader.download(fetch, path.join(dataDir, 'downloads'));
  progress('Installing the mod loader…');
  const st = await loader.installFromZip(dl.file, g.folder, dl.version);
  pushState();
  return { status: st };
});
handle('loader:installFile', async () => {
  const g = game(); if (!g.found) throw new Error('Find Silksong first.');
  const r = await dialog.showOpenDialog(win, { title: 'Pick the BepInEx .zip', filters: [{ name: 'Zip', extensions: ['zip'] }], properties: ['openFile'] });
  if (r.canceled) return { canceled: true };
  const st = await loader.installFromZip(r.filePaths[0], g.folder, path.basename(r.filePaths[0]));
  pushState();
  return { status: st };
});
handle('loader:uninstall', async () => {
  const g = game();
  // Take SPINDLE's mods out first, then the loader.
  await mods.deploy(g.folder, null, []);
  const st = await loader.uninstall(g.folder);
  pushState();
  return { status: st };
});
handle('loader:log', () => loader.readLog(game().folder));
handle('loader:configs', () => ({ list: loader.listConfigs(game().folder) }));
handle('loader:readConfig', (name) => loader.readConfig(game().folder, name));
handle('loader:writeConfig', async (name, changes) => { await S.mustBeClosed('change mod settings'); return loader.writeConfig(game().folder, name, changes); });

// ---------- Mods ----------
async function importPaths(paths) {
  const results = [];
  for (const p of paths) {
    progress(`Checking ${path.basename(p)}…`);
    try { results.push({ ok: true, mod: await mods.import(p, scanOpts(progress)) }); }
    catch (e) { results.push({ ok: false, file: path.basename(p), error: e.message }); }
  }
  pushState();
  return { results };
}
handle('mods:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Add mods', filters: [{ name: 'Mods', extensions: ['zip', 'dll'] }], properties: ['openFile', 'multiSelections'] });
  if (r.canceled) return { results: [] };
  return importPaths(r.filePaths);
});
handle('mods:importPaths', (paths) => importPaths((paths || []).filter((p) => /\.(zip|dll)$/i.test(p))));
handle('mods:remove', (id) => { mods.remove(id); pushState(); });
handle('mods:allow', (id) => { mods.allowAnyway(id); pushState(); });
handle('mods:rescan', async (id) => { const m = await mods.rescan(id, scanOpts(progress)); pushState(); return { mod: m }; });
handle('mods:toggle', (id, on) => { mods.toggleMod(id, on); });
handle('mods:note', (id, note) => mods.setNote(id, note));

// ---------- Profiles ----------
handle('profiles:create', (name, copyFrom) => mods.createProfile(name, copyFrom));
handle('profiles:update', (id, patch) => mods.updateProfile(id, patch));
handle('profiles:delete', (id) => mods.deleteProfile(id));
handle('profiles:active', (id) => mods.setActive(id));
handle('profiles:code', async (id) => {
  let items = [];
  try { items = await ts.list(); } catch {}
  const byId = new Map(items.map((m) => [m.id, m.fullName]));
  return { code: mods.shareCode(id, (modId) => byId.get(modId)) };
});
handle('profiles:importCode', (code) => mods.importCode(code));

// ---------- Saves ----------
handle('saves:backup', async (label) => ({ backup: await saves.backup('manual', label) }));
handle('saves:restore', async (id) => saves.restore(id));
handle('saves:pin', (id, on) => saves.pin(id, on));
handle('saves:rename', (id, label) => saves.rename(id, label));
handle('saves:delete', (id) => saves.deleteBackup(id));
handle('saves:verify', (id) => { const r = saves.verifyBackup(id); return { perfect: r.ok, bad: r.bad }; });
handle('saves:label', (rel, label) => saves.setLabel(rel, label));
handle('saves:copySlot', (rel, to) => saves.copySlot(rel, to));
handle('saves:deleteSlot', (rel) => saves.deleteSlot(rel));
handle('saves:exportSlot', async (rel) => {
  const r = await dialog.showSaveDialog(win, { title: 'Export save slot', defaultPath: path.basename(rel) });
  if (r.canceled) return { canceled: true };
  saves.exportSlot(rel, r.filePath);
});
handle('saves:importSlot', async (account, slot) => {
  const r = await dialog.showOpenDialog(win, { title: 'Pick a save file (.dat)', filters: [{ name: 'Save', extensions: ['dat'] }], properties: ['openFile'] });
  if (r.canceled) return { canceled: true };
  return saves.importSlot(r.filePaths[0], account, slot);
});

// ---------- Accounts ----------
handle('auth:xbox', async () => {
  const clientId = getSecret('msClientId');
  const acc = await auth.xboxSignIn(win, clientId);
  setSecret('xboxRefresh', acc.refresh); delete acc.refresh;
  const s = getSettings(); setSettings({ accounts: { ...(s.accounts || {}), xbox: acc }, skippedSignIn: true });
  return { account: acc };
});
handle('auth:steam', async () => {
  const acc = await auth.steamSignIn(win, getSecret('steamKey'));
  const s = getSettings(); setSettings({ accounts: { ...(s.accounts || {}), steam: acc }, skippedSignIn: true });
  return { account: acc };
});
handle('auth:signOut', async (type) => {
  const s = getSettings(); const accounts = { ...(s.accounts || {}) }; delete accounts[type];
  if (type === 'xbox') setSecret('xboxRefresh', '');
  setSettings({ accounts });
  if (!Object.keys(accounts).length) await auth.signOutAll();
});

// ---------- PLAY ----------
async function playGame({ modded }) {
  if (session.running) throw new Error('Silksong is already running from SPINDLE.');
  await S.mustBeClosed('press Play');
  const g = game(); if (!g.found) throw new Error('Silksong was not found yet.');
  const st = loader.status(g.folder);
  const profile = mods.activeProfile();
  let swapped = false;

  if (modded) {
    if (process.platform !== 'win32') throw new Error('Modded play works on Windows for now. On Mac and Linux, SPINDLE can still manage saves, check mods and start the normal game.');
    if (!st.installed) throw new Error('Install the mod loader first (Mods page → Set up mod loader).');
    progress('Putting your mods in place…');
    await mods.deploy(g.folder);
    if (profile.separateSaves && saves.canSwap()) {
      progress('Switching to your modded saves…');
      const r = await saves.swapInModded(mods.saveSlotOf(profile));
      swapped = true;
      if (r.firstModdedRun) win.webContents.send('notice', `First time playing “${profile.name}”: it starts with fresh saves of its own. Your normal saves are safe.`);
    } else {
      progress('Backing up your saves…');
      try { await saves.backup('before-modded-run'); } catch {}
    }
    loader.setEnabled(g.folder, true);
  } else if (st.installed) {
    loader.setEnabled(g.folder, false);
  }

  progress(modded ? 'Starting Silksong with mods…' : 'Starting Silksong…');
  try {
    if (process.platform === 'win32') await launcher.start(g);
    else await shell.openExternal('steam://rungameid/1030300');
  }
  catch (e) { if (swapped) await saves.swapBack(); if (modded) loader.setEnabled(g.folder, false); throw e; }

  session = { running: true, mode: modded ? 'modded' : 'normal', stopWatch: null };
  const started = Date.now();
  discordStart(modded, profile.mods.length);
  pushState();
  session.stopWatch = launcher.watch(async (info) => {
    session.running = false;
    if (!info.neverStarted) addPlaytime(profile.id, Date.now() - started);
    discordStop();
    try {
      if (modded) {
        loader.setEnabled(g.folder, false); // starting from the Xbox app later = clean normal game
        // Like Modrinth: mods only sit in the game folder while you play. Afterwards they go back to SPINDLE.
        if (getSettings().cleanGame) { try { await mods.deploy(g.folder, null, []); } catch {} }
        if (swapped) { await saves.swapBack(); win.webContents.send('notice', 'Game closed. Your normal saves are back.'); }
        else { try { await saves.backup('after-modded-run'); } catch {} }
      }
    } catch (e) { win.webContents.send('notice', `Heads up: ${e.message}`); }
    session.mode = null;
    pushState();
  });
  return { mode: session.mode };
}
handle('play', (opts) => playGame(opts));

// Quick mobile play: phone server on + start the game (modded if it's set up), all in one click.
handle('quick-mobile', async () => {
  setSettings({ padOn: true });
  pad.start();
  let playError = '';
  if (!session.running && !(await S.isGameRunning())) {
    const g = game();
    const modded = process.platform === 'win32' && g.found && loader.status(g.folder).installed && mods.activeProfile().mods.length > 0;
    try { await playGame({ modded }); } catch (e) { playError = e.message; }
  }
  pushState();
  return { pad: pad.status(), playError };
});
