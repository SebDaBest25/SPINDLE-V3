// Save tools: find saves, backups, restore, slot manager, separate modded saves.
// Safety: every backup is fingerprint-checked. Restores always make a safety backup first.
// Separate modded saves keep a "journal" so a crash or power cut can always be undone.
const fs = require('fs');
const path = require('path');
const os = require('os');
const S = require('./fsSafe');

const isLog = (rel) => /\.(log|tmp)$/i.test(rel) || /\.tmp-\d+/.test(rel);

function findSaveLocations(homeDir = os.homedir(), platform = process.platform) {
  const out = [];
  const localLow = path.join(homeDir, 'AppData', 'LocalLow', 'Team Cherry', 'Hollow Knight Silksong');
  if (S.exists(localLow)) out.push({ source: 'pc', folder: localLow });
  if (platform === 'linux') {
    const lin = path.join(homeDir, '.config', 'unity3d', 'Team Cherry', 'Hollow Knight Silksong');
    if (S.exists(lin)) out.push({ source: 'pc', folder: lin });
  }
  if (platform === 'darwin') {
    const as = path.join(homeDir, 'Library', 'Application Support');
    let names = [];
    try { names = fs.readdirSync(as); } catch {}
    for (const n of names) if (/^unity\..*silksong/i.test(n)) out.push({ source: 'pc', folder: path.join(as, n) });
  }

  const packages = path.join(homeDir, 'AppData', 'Local', 'Packages');
  if (S.exists(packages)) {
    let names = [];
    try { names = fs.readdirSync(packages); } catch {}
    for (const name of names) {
      if (!/teamcherry|silksong/i.test(name)) continue;
      const wgs = path.join(packages, name, 'SystemAppData', 'wgs');
      if (S.exists(wgs)) out.push({ source: 'gamepass', folder: wgs });
    }
  }
  return out;
}

class Saves {
  constructor({ dataDir, homeDir }) {
    this.dataDir = dataDir;
    this.homeDir = homeDir || os.homedir();
    this.backupDir = S.ensureDir(path.join(dataDir, 'backups'));
    this.vaultDir = S.ensureDir(path.join(dataDir, 'save-vault'));
    this.trashDir = S.ensureDir(path.join(dataDir, 'trash'));
    this.metaFile = path.join(dataDir, 'saves-meta.json');
    this.journalFile = path.join(dataDir, 'save-swap-journal.json');
  }

  meta() { return S.readJson(this.metaFile, { labels: {}, keep: 25 }); }
  setMeta(patch) { const m = { ...this.meta(), ...patch }; S.atomicWriteJson(this.metaFile, m); return m; }

  locations() { return findSaveLocations(this.homeDir); }
  primary() {
    const locs = this.locations();
    // Prefer the location that actually has files in it.
    return locs.find((l) => S.listFiles(l.folder, (r) => !isLog(r)).length) || locs[0] || null;
  }

  // ---------- Overview + slots ----------
  overview() {
    const loc = this.primary();
    if (!loc) return { found: false, locations: [], slots: [], backups: this.listBackups() };
    const files = S.listFiles(loc.folder, (r) => !isLog(r));
    const labels = this.meta().labels;
    let slots = [];
    if (loc.source === 'pc') {
      slots = files
        .filter((r) => /^user(\d+)\.dat$/i.test(path.basename(r)) && r.includes(path.sep))
        .map((rel) => {
          const st = fs.statSync(path.join(loc.folder, rel));
          const n = Number(path.basename(rel).match(/\d+/)[0]);
          return { rel, slot: n, account: rel.split(path.sep)[0], size: st.size, modified: st.mtimeMs, label: labels[rel] || '' };
        })
        .sort((a, b) => a.account.localeCompare(b.account) || a.slot - b.slot);
    }
    return {
      found: files.length > 0,
      source: loc.source,
      folder: loc.folder,
      fileCount: files.length,
      totalSize: S.folderSize(loc.folder),
      slots,
      backups: this.listBackups(),
      swap: this.swapState(),
      keep: this.meta().keep,
      cloudFolder: this.meta().cloudFolder || '',
      cloudLast: this.meta().cloudLast || 0,
      cloudError: this.meta().cloudError || '',
    };
  }

  setLabel(rel, label) {
    const m = this.meta();
    m.labels[rel] = String(label || '').slice(0, 40);
    S.atomicWriteJson(this.metaFile, m);
  }

  // ---------- Backups ----------
  listBackups() {
    if (!S.exists(this.backupDir)) return [];
    return fs.readdirSync(this.backupDir)
      .map((id) => S.readJson(path.join(this.backupDir, id, 'meta.json'), null))
      .filter(Boolean)
      .sort((a, b) => b.created - a.created);
  }

  async backup(reason = 'manual', label = '') {
    const loc = this.primary();
    if (!loc) throw new Error('No save files found to back up yet.');
    const files = S.listFiles(loc.folder, (r) => !isLog(r));
    if (!files.length) throw new Error('No save files found to back up yet.');
    const id = `${Date.now()}-${reason}`;
    const dir = path.join(this.backupDir, id);
    const manifest = S.verifiedCopyFiles(loc.folder, files, path.join(dir, 'files'));
    const meta = {
      id, created: Date.now(), reason, label, pinned: false,
      source: loc.source, folder: loc.folder,
      files: manifest, size: manifest.reduce((n, f) => n + f.size, 0),
    };
    S.atomicWriteJson(path.join(dir, 'meta.json'), meta); // written last = backup only "exists" once complete
    this.prune();
    this.mirror(meta);
    return meta;
  }

  // Cloud backup: copy each new backup into a folder that OneDrive (or Google Drive, Dropbox...) syncs.
  // SPINDLE only ever adds to that folder. It never deletes anything there.
  mirror(meta) {
    const cloud = this.meta().cloudFolder;
    if (!cloud || !S.exists(cloud)) return;
    try {
      const src = path.join(this.backupDir, meta.id);
      const dest = path.join(cloud, 'SPINDLE Backups', meta.id);
      S.verifiedCopyFiles(src, S.listFiles(src), dest);
      this.setMeta({ cloudLast: Date.now(), cloudError: '' });
    } catch (e) { this.setMeta({ cloudError: e.message }); }
  }

  pin(id, pinned) {
    const f = path.join(this.backupDir, id, 'meta.json');
    const m = S.readJson(f, null);
    if (!m) throw new Error('Backup not found.');
    m.pinned = !!pinned;
    S.atomicWriteJson(f, m);
    return m;
  }

  rename(id, label) {
    const f = path.join(this.backupDir, id, 'meta.json');
    const m = S.readJson(f, null);
    if (!m) throw new Error('Backup not found.');
    m.label = String(label || '').slice(0, 40);
    S.atomicWriteJson(f, m);
    return m;
  }

  verifyBackup(id) {
    const m = S.readJson(path.join(this.backupDir, id, 'meta.json'), null);
    if (!m) return { ok: false, bad: ['meta.json'] };
    const bad = S.verifyManifest(path.join(this.backupDir, id, 'files'), m.files);
    return { ok: bad.length === 0, bad };
  }

  deleteBackup(id) {
    const dir = path.join(this.backupDir, id);
    if (!S.exists(dir)) return;
    const rel = S.listFiles(dir);
    S.moveToTrash(this.trashDir, dir, rel, `backup-${id}`);
    S.removeEmptyDirs(dir);
  }

  // Keep the newest N backups. Pinned backups are never removed.
  prune() {
    const keep = this.meta().keep || 25;
    const unpinned = this.listBackups().filter((b) => !b.pinned);
    for (const b of unpinned.slice(keep)) this.deleteBackup(b.id);
  }

  // Replace the live save folder with a backup. Always makes a safety backup first.
  async restore(id) {
    await S.mustBeClosed('restore a backup');
    if (this.swapState().active) throw new Error('Modded saves are swapped in right now. Close the game and wait a moment.');
    const m = S.readJson(path.join(this.backupDir, id, 'meta.json'), null);
    if (!m) throw new Error('Backup not found.');
    const check = this.verifyBackup(id);
    if (!check.ok) throw new Error('This backup is damaged, so SPINDLE will not use it. Your current saves were not touched.');

    let safety = null;
    try { safety = await this.backup('before-restore'); } catch { /* nothing live to protect */ }

    const target = m.folder;
    S.ensureDir(target);
    const live = S.listFiles(target, (r) => !isLog(r));
    if (live.length) S.moveToTrash(this.trashDir, target, live, 'replaced-by-restore');
    S.verifiedCopyFiles(path.join(this.backupDir, id, 'files'), m.files.map((f) => f.rel), target);
    const bad = S.verifyManifest(target, m.files);
    if (bad.length) throw new Error('Restore check failed. Your previous saves are in the safety backup.');
    return { ok: true, safety: safety && safety.id };
  }

  // ---------- Slot tools (Steam/PC saves only) ----------
  async copySlot(fromRel, toSlot) {
    await S.mustBeClosed('copy a save slot');
    const loc = this.primary();
    if (!loc || loc.source !== 'pc') throw new Error('Slot copying works with Steam/PC saves only.');
    const dest = path.join(path.dirname(fromRel), `user${toSlot}.dat`);
    await this.backup('before-slot-copy');
    S.verifiedCopy(path.join(loc.folder, fromRel), path.join(loc.folder, dest));
    return { ok: true, dest };
  }

  async deleteSlot(rel) {
    await S.mustBeClosed('delete a save slot');
    const loc = this.primary();
    if (!loc || loc.source !== 'pc') throw new Error('Slot tools work with Steam/PC saves only.');
    await this.backup('before-slot-delete');
    S.moveToTrash(this.trashDir, loc.folder, [rel], 'deleted-slot');
    return { ok: true };
  }

  exportSlot(rel, destFile) {
    const loc = this.primary();
    S.verifiedCopy(path.join(loc.folder, rel), destFile);
  }

  async importSlot(srcFile, account, slot) {
    await S.mustBeClosed('import a save');
    const loc = this.primary();
    if (!loc || loc.source !== 'pc') throw new Error('Importing works with Steam/PC saves only.');
    if (fs.statSync(srcFile).size > 50 * 1024 * 1024) throw new Error('That file is too big to be a save.');
    await this.backup('before-import');
    S.verifiedCopy(srcFile, path.join(loc.folder, account, `user${slot}.dat`));
    return { ok: true };
  }

  // ---------- Separate modded saves ----------
  // Steam/PC: real swap. Game Pass: not allowed, because Xbox cloud sync could overwrite the wrong save.
  canSwap() {
    const loc = this.primary();
    return !!loc && loc.source === 'pc';
  }

  swapState() {
    const j = S.readJson(this.journalFile, null);
    return { active: !!j, step: j && j.step, since: j && j.since };
  }

  swapFiles(folder) {
    // Only files inside account subfolders, never logs.
    return S.listFiles(folder, (r) => r.includes(path.sep) && !isLog(r));
  }

  // Where a modpack keeps its own saves. Old profiles (no saveSlot) share the original 'modded' folder.
  packSaveDir(slot) {
    const name = String(slot || 'modded');
    if (name === 'modded') return path.join(this.vaultDir, 'modded');
    if (!/^[a-z0-9-]{1,80}$/.test(name)) throw new Error('Bad modpack save name.');
    return path.join(this.vaultDir, 'packs', name);
  }
  packSaveInfo(slot) {
    let dir; try { dir = this.packSaveDir(slot); } catch { return { files: 0 }; }
    if (!S.exists(dir)) return { files: 0 };
    const files = S.listFiles(dir);
    let last = 0;
    for (const f of files) { try { last = Math.max(last, fs.statSync(path.join(dir, f)).mtimeMs); } catch {} }
    return { files: files.length, last };
  }
  // Deleting a modpack: its saves go to trash (14 days), never straight to deletion.
  dropPackSaves(slot) {
    if (!slot || slot === 'modded') return;
    const j = S.readJson(this.journalFile, null);
    if (j && (j.pack || 'modded') === slot) throw new Error('That modpack is being played right now.');
    const dir = this.packSaveDir(slot);
    if (S.exists(dir) && S.listFiles(dir).length) S.moveToTrash(this.trashDir, dir, S.listFiles(dir), `modpack-saves-${slot}`);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Before a modded run: park normal saves in the vault, bring this modpack's saves in.
  async swapInModded(slot = 'modded') {
    await S.mustBeClosed('switch to modded saves');
    if (!this.canSwap()) throw new Error('Separate modded saves only works with Steam/PC saves.');
    if (this.swapState().active) await this.swapBack();
    const loc = this.primary();
    const safety = await this.backup('before-modded-run');
    const moddedDir = this.packSaveDir(slot);
    const journal = { step: 'parking-normal', since: Date.now(), folder: loc.folder, safety: safety.id, pack: slot };
    S.atomicWriteJson(this.journalFile, journal);

    const normalDir = path.join(this.vaultDir, 'normal');
    if (S.exists(normalDir) && S.listFiles(normalDir).length) {
      // Leftover from an old run: keep it safe in trash rather than overwrite.
      S.moveToTrash(this.trashDir, normalDir, S.listFiles(normalDir), 'old-normal-vault');
    }
    const live = this.swapFiles(loc.folder);
    const normalManifest = S.verifiedCopyFiles(loc.folder, live, normalDir);
    S.atomicWriteJson(path.join(this.vaultDir, 'normal.json'), normalManifest);
    S.atomicWriteJson(this.journalFile, { ...journal, step: 'bringing-modded' });

    S.moveToTrash(this.trashDir, loc.folder, live, 'swapped-out-normal');
    const modded = S.exists(moddedDir) ? S.listFiles(moddedDir) : [];
    if (modded.length) S.verifiedCopyFiles(moddedDir, modded, loc.folder);
    S.atomicWriteJson(this.journalFile, { ...journal, step: 'modded-active' });
    return { ok: true, firstModdedRun: modded.length === 0 };
  }

  // After the game closes (or on startup after a crash): put everything back.
  async swapBack() {
    const j = S.readJson(this.journalFile, null);
    if (!j) return { ok: true, nothing: true };
    await S.mustBeClosed('switch back to normal saves');
    const folder = j.folder;
    const normalDir = path.join(this.vaultDir, 'normal');
    const moddedDir = this.packSaveDir(j.pack || 'modded'); // old journals have no pack: they used 'modded'

    if (j.step === 'parking-normal') {
      // Crashed before anything in the live folder changed. Just clear the journal.
      fs.rmSync(this.journalFile, { force: true });
      return { ok: true, recovered: true };
    }

    // 1. Save the modded progress (only if modded saves are actually live).
    if (j.step === 'modded-active') {
      const live = this.swapFiles(folder);
      if (S.exists(moddedDir) && S.listFiles(moddedDir).length) {
        S.moveToTrash(this.trashDir, moddedDir, S.listFiles(moddedDir), `old-saves-${j.pack || 'modded'}`);
      }
      S.verifiedCopyFiles(folder, live, moddedDir);
      S.moveToTrash(this.trashDir, folder, live, 'swapped-out-modded');
    } else {
      // Crashed halfway through bringing modded in: clear partial files safely.
      const live = this.swapFiles(folder);
      if (live.length) S.moveToTrash(this.trashDir, folder, live, 'partial-swap');
    }

    // 2. Bring normal saves back and prove they match.
    const manifest = S.readJson(path.join(this.vaultDir, 'normal.json'), []);
    S.verifiedCopyFiles(normalDir, manifest.map((f) => f.rel), folder);
    const bad = S.verifyManifest(folder, manifest);
    if (bad.length) throw new Error(`Normal saves did not copy back cleanly. They are safe in backup ${j.safety}.`);

    fs.rmSync(this.journalFile, { force: true });
    return { ok: true };
  }
}

module.exports = { Saves, findSaveLocations, isLog };
