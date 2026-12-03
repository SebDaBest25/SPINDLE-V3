// Mod library + profiles.
// Your mods live in SPINDLE's library. The game only ever gets copies in BepInEx/plugins/SPINDLE,
// so SPINDLE never touches mods you added by hand, and switching profiles can't break anything.
const fs = require('fs');
const path = require('path');
const S = require('./fsSafe');
const { readZip } = require('./zip');
const { scan } = require('./scanner');

const SKIP = /^(manifest\.json|icon\.png|readme\.md|changelog\.md|license(\.txt|\.md)?)$/i;
const IS_LOADER_DEP = /bepinex|bepinexpack/i;

function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'mod'; }

// Where each file in a mod package should end up.
function targetFor(name) {
  const n = name.replace(/^BepInEx\//i, '');
  if (/^plugins\//i.test(n)) return { kind: 'plugin', rel: n.slice(8) };
  if (/^patchers\//i.test(n)) return { kind: 'patcher', rel: n.slice(9) };
  if (/^config\//i.test(n)) return { kind: 'config', rel: n.slice(7) };
  if (/^(core|cache)\//i.test(n)) return null; // loader files: never let a mod replace them
  return { kind: 'plugin', rel: n };
}

class Mods {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.libDir = S.ensureDir(path.join(dataDir, 'mods'));
    this.quarDir = S.ensureDir(path.join(dataDir, 'quarantine'));
    this.trashDir = S.ensureDir(path.join(dataDir, 'trash'));
    this.profilesFile = path.join(dataDir, 'profiles.json');
  }

  // ---------- Library ----------
  list() {
    const read = (root, blocked) => (S.exists(root) ? fs.readdirSync(root) : [])
      .map((id) => S.readJson(path.join(root, id, 'info.json'), null))
      .filter(Boolean)
      .map((m) => ({ ...m, quarantined: blocked }));
    return [...read(this.libDir, false), ...read(this.quarDir, true)].sort((a, b) => a.name.localeCompare(b.name));
  }

  get(id) {
    return S.readJson(path.join(this.libDir, id, 'info.json'), null) || S.readJson(path.join(this.quarDir, id, 'info.json'), null);
  }

  icon(id) {
    for (const root of [this.libDir, this.quarDir]) {
      const p = path.join(root, id, 'icon.png');
      if (S.exists(p)) return `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
    }
    return null;
  }

  // Read a .dll or .zip into a list of files. Nothing is installed yet.
  readPackage(file) {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.dll') return [{ name: path.basename(file), data: fs.readFileSync(file) }];
    if (ext === '.zip') return readZip(file).map((e) => ({ name: e.name, data: e.read() }));
    throw new Error('SPINDLE takes .dll or .zip mod files.');
  }

  async import(file, scanOpts = {}) {
    if (fs.statSync(file).size > 300 * 1024 * 1024) throw new Error('That file is over 300 MB, too big for a mod.');
    let files = this.readPackage(file);

    // Some zips put everything inside one top folder. Unwrap it.
    const tops = new Set(files.map((f) => f.name.split('/')[0]));
    if (tops.size === 1 && files.every((f) => f.name.includes('/')) && !/^(bepinex|plugins|config|patchers)$/i.test([...tops][0])) {
      const top = [...tops][0] + '/';
      files = files.map((f) => ({ ...f, name: f.name.slice(top.length) }));
    }

    const manifestFile = files.find((f) => /^manifest\.json$/i.test(f.name));
    let man = {};
    if (manifestFile) { try { man = JSON.parse(manifestFile.data.toString('utf8').replace(/^﻿/, '')); } catch {} }
    const author = man.author || (path.basename(file).match(/^([^-]+)-/) || [])[1] || '';
    const name = man.name ? man.name.replace(/_/g, ' ') : path.basename(file, path.extname(file)).replace(/[-_]/g, ' ');
    const id = slug(author ? `${author}-${man.name || name}` : name);

    const report = await scan(name, files, scanOpts);
    const blocked = report.verdict === 'danger';

    const deploy = [];
    for (const f of files) {
      if (SKIP.test(f.name)) continue;
      const t = targetFor(f.name);
      if (t && t.rel) deploy.push({ ...t, sha256: S.hashBuffer(f.data), size: f.data.length });
    }
    if (!deploy.length) throw new Error('No mod files found inside.');

    const old = this.get(id);
    const info = {
      id, name, author,
      version: man.version_number || man.version || '',
      description: man.description || '',
      website: man.website_url || '',
      dependencies: (man.dependencies || []).filter((d) => !IS_LOADER_DEP.test(d)),
      fileName: path.basename(file),
      size: files.reduce((n, f) => n + f.data.length, 0),
      added: old ? old.added : Date.now(),
      updated: Date.now(),
      deploy,
      scan: report,
      steamOnly: report.tags.includes('Needs Steam'),
      userOverride: false,
      note: old ? old.note || '' : '',
    };

    // Write to a staging folder first, then swap it in (an update never half-replaces a mod).
    const stage = path.join(this.dataDir, 'staging', `${id}-${Date.now()}`);
    for (const f of files) {
      const t = SKIP.test(f.name) ? { kind: 'meta', rel: f.name } : targetFor(f.name);
      if (!t || !t.rel) continue;
      const dest = t.kind === 'meta' ? path.join(stage, path.basename(f.name).toLowerCase()) : path.join(stage, 'files', t.kind, ...t.rel.split('/'));
      S.atomicWrite(dest, f.data);
    }
    S.atomicWriteJson(path.join(stage, 'info.json'), info);

    if (old) this.removeFiles(id, 'replaced-by-update');
    const finalDir = path.join(blocked ? this.quarDir : this.libDir, id);
    S.ensureDir(path.dirname(finalDir));
    fs.renameSync(stage, finalDir);
    return { ...info, quarantined: blocked, updatedFrom: old && old.version };
  }

  removeFiles(id, label) {
    for (const root of [this.libDir, this.quarDir]) {
      const dir = path.join(root, id);
      if (!S.exists(dir)) continue;
      S.moveToTrash(this.trashDir, dir, S.listFiles(dir), `${label}-${id}`);
      S.removeEmptyDirs(dir);
    }
  }

  remove(id) {
    this.removeFiles(id, 'removed-mod');
    const p = this.profiles();
    for (const pr of p.list) pr.mods = pr.mods.filter((m) => m !== id);
    this.saveProfiles(p);
  }

  // Player chose to trust a quarantined mod anyway.
  allowAnyway(id) {
    const from = path.join(this.quarDir, id);
    if (!S.exists(from)) throw new Error('That mod is not in quarantine.');
    const info = S.readJson(path.join(from, 'info.json'), null);
    info.userOverride = true;
    S.atomicWriteJson(path.join(from, 'info.json'), info);
    fs.renameSync(from, path.join(this.libDir, id));
    return info;
  }

  setNote(id, note) {
    const f = path.join(this.libDir, id, 'info.json');
    const info = S.readJson(f, null);
    if (!info) return;
    info.note = String(note).slice(0, 200);
    S.atomicWriteJson(f, info);
  }

  // Re-check a mod already in the library (for example after adding a VirusTotal key).
  async rescan(id, scanOpts) {
    const inLib = S.exists(path.join(this.libDir, id));
    const root = path.join(inLib ? this.libDir : this.quarDir, id);
    const info = S.readJson(path.join(root, 'info.json'), null);
    if (!info) throw new Error('Mod not found.');
    const files = S.listFiles(path.join(root, 'files')).map((rel) => ({ name: rel.split(path.sep).slice(1).join('/'), data: fs.readFileSync(path.join(root, 'files', rel)) }));
    info.scan = await scan(info.name, files, scanOpts);
    info.steamOnly = info.scan.tags.includes('Needs Steam');
    S.atomicWriteJson(path.join(root, 'info.json'), info);
    const blocked = info.scan.verdict === 'danger' && !info.userOverride;
    if (blocked && inLib) fs.renameSync(root, path.join(this.quarDir, id));
    return { ...info, quarantined: blocked || (!inLib && info.scan.verdict === 'danger') };
  }

  // ---------- Profiles ----------
  profiles() {
    const p = S.readJson(this.profilesFile, null);
    if (p && p.list && p.list.length) return p;
    const fresh = { active: 'default', list: [{ id: 'default', name: 'Default', color: '#c32a3a', mods: [], created: Date.now(), separateSaves: true }] };
    S.atomicWriteJson(this.profilesFile, fresh);
    return fresh;
  }
  saveProfiles(p) { S.atomicWriteJson(this.profilesFile, p); return p; }
  activeProfile() { const p = this.profiles(); return p.list.find((x) => x.id === p.active) || p.list[0]; }

  createProfile(name, copyFrom) {
    const p = this.profiles();
    const base = copyFrom && p.list.find((x) => x.id === copyFrom);
    return this.createPack({ name, mods: base ? base.mods : [], desc: base ? base.desc : '', separateSaves: base ? base.separateSaves : true });
  }
  // A modpack = a profile with its own mod list and (on Steam/PC) its own saves.
  createPack({ name, desc = '', color, mods = [], premade = null, separateSaves = true, activate = true }) {
    const p = this.profiles();
    const id = `${slug(name)}-${Date.now().toString(36)}`;
    const colors = ['#c32a3a', '#d8a657', '#7fb0c9', '#a68bd1', '#8fbf8a', '#e0899a'];
    const have = new Set(this.list().filter((m) => !m.quarantined).map((m) => m.id));
    p.list.push({
      id, name: String(name).slice(0, 30) || 'New modpack', desc: String(desc).slice(0, 200),
      color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : colors[p.list.length % colors.length],
      mods: [...new Set(mods)].filter((m) => have.has(m)), created: Date.now(), separateSaves: !!separateSaves,
      saveSlot: id, premade: premade ? String(premade).slice(0, 40) : null,
    });
    if (activate) p.active = id;
    this.saveProfiles(p);
    return p.list.find((x) => x.id === id);
  }
  saveSlotOf(pr) { return (pr && pr.saveSlot) || 'modded'; }
  setModIn(packId, modId, on) {
    const p = this.profiles();
    const pr = p.list.find((x) => x.id === packId);
    if (!pr) throw new Error('Modpack not found.');
    if (on && !S.exists(path.join(this.libDir, modId, 'info.json'))) throw new Error('That mod is not in your library.');
    if (pr.safe) { pr.safe = false; delete pr.safeMods; }
    pr.mods = pr.mods.filter((m) => m !== modId);
    if (on) pr.mods.push(modId);
    return this.saveProfiles(p);
  }
  addModsTo(packId, ids) {
    const p = this.profiles();
    const pr = p.list.find((x) => x.id === packId);
    if (!pr) throw new Error('Modpack not found.');
    const have = new Set(this.list().filter((m) => !m.quarantined).map((m) => m.id));
    for (const id of ids) if (have.has(id) && !pr.mods.includes(id)) pr.mods.push(id);
    return this.saveProfiles(p);
  }
  updateProfile(id, patch) {
    const p = this.profiles();
    const pr = p.list.find((x) => x.id === id);
    if (!pr) throw new Error('Profile not found.');
    if ('name' in patch) pr.name = String(patch.name).slice(0, 30) || pr.name;
    if ('desc' in patch) pr.desc = String(patch.desc).slice(0, 200);
    if ('color' in patch && /^#[0-9a-f]{6}$/i.test(patch.color)) pr.color = patch.color;
    if ('separateSaves' in patch) pr.separateSaves = !!patch.separateSaves;
    return this.saveProfiles(p);
  }
  deleteProfile(id) {
    const p = this.profiles();
    if (p.list.length === 1) throw new Error('You need at least one modpack.');
    p.list = p.list.filter((x) => x.id !== id);
    if (p.active === id) p.active = p.list[0].id;
    return this.saveProfiles(p);
  }
  setActive(id) { const p = this.profiles(); if (p.list.some((x) => x.id === id)) p.active = id; return this.saveProfiles(p); }
  toggleMod(modId, on) {
    const p = this.profiles();
    const pr = p.list.find((x) => x.id === p.active);
    if (pr.safe) { pr.safe = false; delete pr.safeMods; } // touching a switch ends safe mode
    pr.mods = pr.mods.filter((m) => m !== modId);
    if (on) pr.mods.push(modId);
    return this.saveProfiles(p);
  }

  // Safe mode: switch every mod off in one tap, and back on again exactly as they were.
  setSafeMode(on) {
    const p = this.profiles();
    const pr = p.list.find((x) => x.id === p.active);
    if (on && !pr.safe) { pr.safeMods = pr.mods.slice(); pr.mods = []; pr.safe = true; }
    if (!on && pr.safe) { pr.mods = (pr.safeMods || []).filter((id) => S.exists(path.join(this.libDir, id, 'info.json'))); delete pr.safeMods; pr.safe = false; }
    return this.saveProfiles(p);
  }

  // Share code: friends paste it to copy your modpack. Mods from Thunderstore carry their name,
  // so SPINDLE can download any the friend is missing (each one still gets the full virus check).
  shareCode(id, storeName = () => null) {
    const pr = this.profiles().list.find((x) => x.id === id);
    if (!pr) throw new Error('Modpack not found.');
    const mods = pr.mods.map((m) => this.get(m)).filter(Boolean).map((m) => ({ id: m.id, n: m.name, v: m.version, t: storeName(m.id) || undefined }));
    return 'SPINDLE-' + Buffer.from(JSON.stringify({ v: 2, name: pr.name, desc: pr.desc || '', mods })).toString('base64url');
  }
  importCode(code) {
    const m = String(code).trim().match(/^SPINDLE-([A-Za-z0-9_-]{1,20000})$/);
    if (!m) throw new Error('That is not a SPINDLE modpack code.');
    let data;
    try { data = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { throw new Error('That code is damaged.'); }
    if (!data || !Array.isArray(data.mods)) throw new Error('That code is damaged.');
    const list = data.mods.slice(0, 200).filter((x) => x && typeof x.id === 'string');
    const have = new Set(this.list().filter((x) => !x.quarantined).map((x) => x.id));
    const pr = this.createPack({ name: `${String(data.name || 'Shared').slice(0, 20)} (shared)`, desc: data.desc || '', mods: list.filter((x) => have.has(x.id)).map((x) => x.id) });
    const missing = list.filter((x) => !have.has(x.id)).map((x) => ({
      id: x.id, name: String(x.n || x.id).slice(0, 60),
      fullName: typeof x.t === 'string' && /^[A-Za-z0-9_]+-[A-Za-z0-9_]+$/.test(x.t) ? x.t : null,
    }));
    return { profile: pr, missing };
  }

  // ---------- Health check for the active profile ----------
  problems(profileId) {
    const p = this.profiles();
    const pr = p.list.find((x) => x.id === (profileId || p.active));
    const all = this.list();
    const enabled = pr.mods.map((id) => all.find((m) => m.id === id)).filter(Boolean);
    const out = [];
    const ids = new Set(all.filter((m) => !m.quarantined).map((m) => m.id));
    for (const m of enabled) {
      if (m.quarantined) out.push({ level: 'danger', mod: m.id, text: `${m.name} is quarantined and will not load.` });
      for (const dep of m.dependencies || []) {
        const depId = slug(dep.replace(/-\d+\.\d+\.\d+$/, ''));
        if (!ids.has(depId)) out.push({ level: 'caution', mod: m.id, text: `${m.name} needs "${dep.replace(/-\d+\.\d+\.\d+$/, '')}", which you haven't added.` });
        else if (!pr.mods.includes(depId)) out.push({ level: 'caution', mod: m.id, text: `${m.name} needs "${dep.replace(/-\d+\.\d+\.\d+$/, '')}" switched on too.`, fix: depId });
      }
    }
    // Same .dll in two mods = BepInEx loads it twice.
    const seen = {};
    for (const m of enabled) for (const d of m.deploy.filter((x) => /\.dll$/i.test(x.rel))) {
      const b = path.posix.basename(d.rel).toLowerCase();
      if (seen[b] && seen[b] !== m.name) out.push({ level: 'caution', mod: m.id, text: `${m.name} and ${seen[b]} both contain ${b}. Turn one off.` });
      seen[b] = m.name;
    }
    return out;
  }

  // ---------- Put the active profile's mods into the game ----------
  async deploy(gameFolder, profileId, onlyThese) {
    await S.mustBeClosed('change mods');
    const p = this.profiles();
    const pr = p.list.find((x) => x.id === (profileId || p.active));
    const want = (onlyThese || pr.mods).filter((id) => S.exists(path.join(this.libDir, id, 'info.json')));
    const roots = {
      plugin: path.join(gameFolder, 'BepInEx', 'plugins', 'SPINDLE'),
      patcher: path.join(gameFolder, 'BepInEx', 'patchers', 'SPINDLE'),
      config: path.join(gameFolder, 'BepInEx', 'config'),
    };
    const stateFile = path.join(roots.plugin, '.spindle-deployed.json');
    const state = S.readJson(stateFile, { mods: {} });

    // 1. Take out mods that are switched off. (Only SPINDLE's own copies; configs are kept.)
    for (const id of Object.keys(state.mods)) {
      if (want.includes(id)) continue;
      // Move the whole folder to trash (it may hold files the mod wrote itself).
      for (const kind of ['plugin', 'patcher']) {
        const dir = path.join(roots[kind], id);
        const files = S.listFiles(dir);
        if (files.length) S.moveToTrash(this.trashDir, dir, files, `switched-off-${id}`);
      }
      S.removeEmptyDirs(path.join(roots.plugin, id));
      S.removeEmptyDirs(path.join(roots.patcher, id));
      delete state.mods[id];
    }

    // 2. Copy in mods that are switched on (skip files that are already identical).
    let copied = 0;
    for (const id of want) {
      const info = S.readJson(path.join(this.libDir, id, 'info.json'), null);
      const placed = [];
      for (const f of info.deploy) {
        const src = path.join(this.libDir, id, 'files', f.kind, ...f.rel.split('/'));
        const dest = f.kind === 'config'
          ? path.join(roots.config, ...f.rel.split('/'))
          : path.join(roots[f.kind], id, ...f.rel.split('/'));
        if (f.kind === 'config' && S.exists(dest)) { placed.push(f); continue; } // never overwrite your settings
        if (!S.exists(dest) || S.hashFile(dest) !== f.sha256) { S.verifiedCopy(src, dest); copied++; }
        placed.push(f);
      }
      state.mods[id] = placed;
      S.atomicWriteJson(stateFile, state); // saved after every mod, so a crash leaves an accurate record
    }
    S.atomicWriteJson(stateFile, state);
    return { ok: true, active: want.length, copied };
  }
}

module.exports = { Mods, slug, targetFor };
