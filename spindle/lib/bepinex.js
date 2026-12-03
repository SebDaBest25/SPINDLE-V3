// The mod loader (BepInEx): install, remove, on/off switch, logs and config files.
// SPINDLE writes down every file it adds, so "Remove mod loader" puts the game back exactly as it was.
const fs = require('fs');
const path = require('path');
const S = require('./fsSafe');
const { readZip } = require('./zip');

const THUNDERSTORE_API = 'https://thunderstore.io/api/experimental/package/silksong_modding/BepInExPack_Silksong/';

class BepInEx {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.manifestFile = path.join(dataDir, 'bepinex-install.json');
    this.origDir = path.join(dataDir, 'bepinex-originals');
    this.trashDir = S.ensureDir(path.join(dataDir, 'trash'));
    this.cfgBackupDir = path.join(dataDir, 'config-backups');
  }

  status(gameFolder) {
    if (!gameFolder) return { installed: false };
    const core = S.listFiles(path.join(gameFolder, 'BepInEx', 'core'), (r) => /^BepInEx.*\.dll$/i.test(path.basename(r))).length > 0;
    const loader = S.exists(path.join(gameFolder, 'winhttp.dll'));
    const ini = path.join(gameFolder, 'doorstop_config.ini');
    let enabled = null;
    if (S.exists(ini)) {
      const m = fs.readFileSync(ini, 'utf8').match(/^\s*enabled\s*=\s*(true|false)/im);
      enabled = m ? m[1].toLowerCase() === 'true' : null;
    }
    const manifest = S.readJson(this.manifestFile, null);
    return {
      installed: core && loader,
      partial: core !== loader,
      enabled,
      managedBySpindle: !!manifest,
      version: manifest && manifest.version,
      installedAt: manifest && manifest.at,
    };
  }

  setEnabled(gameFolder, on) {
    const ini = path.join(gameFolder, 'doorstop_config.ini');
    if (!S.exists(ini)) return false;
    const text = fs.readFileSync(ini, 'utf8');
    if (!/^\s*enabled\s*=/im.test(text)) return false;
    S.atomicWrite(ini, text.replace(/^(\s*enabled\s*=\s*)(true|false)/im, `$1${on ? 'true' : 'false'}`));
    return true;
  }

  // Ask Thunderstore for the newest BepInEx pack made for Silksong.
  async latestInfo(fetchFn = fetch) {
    const r = await fetchFn(THUNDERSTORE_API);
    if (!r.ok) throw new Error('Could not reach Thunderstore. Check your internet.');
    const j = await r.json();
    return { version: j.latest.version_number, url: j.latest.download_url };
  }

  async download(fetchFn = fetch, tmpDir) {
    const info = await this.latestInfo(fetchFn);
    const r = await fetchFn(info.url);
    if (!r.ok) throw new Error('Download failed. Try again in a minute.');
    const buf = Buffer.from(await r.arrayBuffer());
    const file = path.join(S.ensureDir(tmpDir), `BepInExPack_Silksong-${info.version}.zip`);
    S.atomicWrite(file, buf);
    return { file, version: info.version };
  }

  async installFromZip(zipFile, gameFolder, version = 'unknown') {
    await S.mustBeClosed('install the mod loader');
    if (!gameFolder || !S.exists(path.join(gameFolder, S.GAME_EXE))) throw new Error('Silksong folder not found.');
    const entries = readZip(zipFile);
    const loader = entries.find((e) => path.posix.basename(e.name).toLowerCase() === 'winhttp.dll');
    if (!loader) throw new Error('That .zip does not look like BepInEx (no winhttp.dll inside).');
    const prefix = path.posix.dirname(loader.name);
    const pick = entries.filter((e) => prefix === '.' || e.name.startsWith(prefix + '/'));
    const relOf = (e) => (prefix === '.' ? e.name : e.name.slice(prefix.length + 1));
    const allowed = (rel) => /^(BepInEx\/|winhttp\.dll$|doorstop_config\.ini$|\.doorstop_version$|changelog\.txt$)/i.test(rel);

    const prior = S.readJson(this.manifestFile, null);
    const added = prior ? prior.files.slice() : [];
    const originals = prior ? prior.originals.slice() : [];

    for (const e of pick) {
      const rel = relOf(e);
      if (!allowed(rel)) continue;
      const dest = path.join(gameFolder, ...rel.split('/'));
      // If a file is already there and SPINDLE didn't put it there, keep the original safe.
      if (S.exists(dest) && !added.includes(rel) && !originals.includes(rel)) {
        S.verifiedCopy(dest, path.join(this.origDir, ...rel.split('/')));
        originals.push(rel);
      }
      const data = e.read();
      S.atomicWrite(dest, data);
      if (S.hashFile(dest) !== S.hashBuffer(data)) throw new Error(`Writing ${rel} failed its check.`);
      if (!added.includes(rel)) added.push(rel);
    }
    S.atomicWriteJson(this.manifestFile, { version, at: Date.now(), gameFolder, files: added, originals });
    this.setEnabled(gameFolder, false); // Normal play stays normal until you press "Play modded".
    return this.status(gameFolder);
  }

  async uninstall(gameFolder) {
    await S.mustBeClosed('remove the mod loader');
    const m = S.readJson(this.manifestFile, null);
    if (!m) throw new Error('SPINDLE did not install this mod loader, so it will not remove it. You can delete it by hand.');
    const present = m.files.filter((rel) => S.exists(path.join(gameFolder, ...rel.split('/'))));
    S.moveToTrash(this.trashDir, gameFolder, present.map((r) => r.split('/').join(path.sep)), 'mod-loader');
    S.removeEmptyDirs(path.join(gameFolder, 'BepInEx', 'core'));
    for (const rel of m.originals) {
      const src = path.join(this.origDir, ...rel.split('/'));
      if (S.exists(src)) S.verifiedCopy(src, path.join(gameFolder, ...rel.split('/')));
    }
    fs.rmSync(this.manifestFile, { force: true });
    return this.status(gameFolder);
  }

  readLog(gameFolder, maxLines = 400) {
    const f = path.join(gameFolder || '', 'BepInEx', 'LogOutput.log');
    if (!gameFolder || !S.exists(f)) return { found: false, lines: [] };
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    const tail = lines.slice(-maxLines);
    return {
      found: true,
      path: f,
      modified: fs.statSync(f).mtimeMs,
      errors: tail.filter((l) => /\[(Error|Fatal)/i.test(l)).length,
      warnings: tail.filter((l) => /\[Warning/i.test(l)).length,
      lines: tail,
    };
  }

  // ---------- Mod settings (.cfg files) ----------
  listConfigs(gameFolder) {
    const dir = path.join(gameFolder || '', 'BepInEx', 'config');
    if (!gameFolder || !S.exists(dir)) return [];
    return fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.cfg')).map((name) => ({
      name, modified: fs.statSync(path.join(dir, name)).mtimeMs,
    }));
  }

  readConfig(gameFolder, name) {
    const file = this.cfgPath(gameFolder, name);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const entries = [];
    let section = '', notes = [], type = '', def = '', options = null;
    lines.forEach((line, i) => {
      const t = line.trim();
      const sec = t.match(/^\[(.+)\]$/);
      if (sec) { section = sec[1]; notes = []; return; }
      if (t.startsWith('## ')) { notes.push(t.slice(3)); return; }
      if (/^# Setting type:/i.test(t)) { type = t.split(':').slice(1).join(':').trim(); return; }
      if (/^# Default value:/i.test(t)) { def = t.split(':').slice(1).join(':').trim(); return; }
      if (/^# Acceptable values:/i.test(t)) { options = t.split(':').slice(1).join(':').split(',').map((s) => s.trim()); return; }
      const kv = line.match(/^\s*([^#=][^=]*?)\s*=\s*(.*)$/);
      if (kv) {
        entries.push({ line: i, section, key: kv[1], value: kv[2], type, def, options, note: notes.join(' ') });
        notes = []; type = ''; def = ''; options = null;
      }
    });
    return { name, entries };
  }

  writeConfig(gameFolder, name, changes) {
    const file = this.cfgPath(gameFolder, name);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    // Keep the old version first.
    S.verifiedCopy(file, path.join(this.cfgBackupDir, `${Date.now()}-${name}`));
    for (const c of changes) {
      const line = lines[c.line];
      const kv = line && line.match(/^(\s*[^#=][^=]*?\s*=\s*)(.*)$/);
      if (!kv) throw new Error('The settings file changed while you were editing. Reopen it and try again.');
      const value = String(c.value).replace(/[\r\n]/g, ' ');
      lines[c.line] = kv[1] + value;
    }
    S.atomicWrite(file, lines.join('\r\n'));
    return this.readConfig(gameFolder, name);
  }

  cfgPath(gameFolder, name) {
    if (!/^[^\\/]+\.cfg$/i.test(name)) throw new Error('Bad settings file name.');
    return path.join(gameFolder, 'BepInEx', 'config', name);
  }
}

module.exports = { BepInEx, THUNDERSTORE_API };
