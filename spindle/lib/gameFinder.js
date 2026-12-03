// Finds Hollow Knight: Silksong on this PC (Game Pass, Steam, or a folder you pick).
const fs = require('fs');
const path = require('path');

const os = require('os');
const EXE_NAME = 'Hollow Knight Silksong.exe';
const EXE_NAMES = [EXE_NAME, 'Hollow Knight Silksong.app', 'Hollow Knight Silksong.x86_64', 'Hollow Knight Silksong'];

function exists(p) {
  try { return fs.existsSync(p); } catch { return false; }
}

// A game folder counts if the .exe is inside it (or inside its "Content" subfolder, which Game Pass uses).
function checkFolder(folder) {
  if (!folder) return null;
  const candidates = [folder, path.join(folder, 'Content')];
  for (const dir of candidates) {
    for (const exe of EXE_NAMES) {
      const p = path.join(dir, exe);
      if (exists(p) && (exe !== 'Hollow Knight Silksong' || !fs.statSync(p).isDirectory())) return dir;
    }
  }
  return null;
}
function exeIn(dir) {
  return EXE_NAMES.map((e) => path.join(dir, e)).find((p) => exists(p) && !(p.endsWith('Silksong') && fs.statSync(p).isDirectory())) || path.join(dir, EXE_NAME);
}

function gamePassFolders() {
  const out = [];
  // Game Pass installs to <Drive>:\XboxGames\<Game> by default. Check every drive letter.
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\XboxGames`;
    if (!exists(root)) continue;
    let names = [];
    try { names = fs.readdirSync(root); } catch { continue; }
    for (const name of names) {
      if (/silksong/i.test(name)) out.push(path.join(root, name));
    }
  }
  return out;
}

function steamFolders() {
  const out = [];
  const home = os.homedir();
  const steamRoots = process.platform === 'win32'
    ? ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']
    : process.platform === 'darwin'
      ? [path.join(home, 'Library', 'Application Support', 'Steam')]
      : [path.join(home, '.local', 'share', 'Steam'), path.join(home, '.steam', 'steam'), path.join(home, '.var', 'app', 'com.valvesoftware.Steam', 'data', 'Steam')];
  const libraries = new Set();
  for (const root of steamRoots) {
    if (!exists(root)) continue;
    libraries.add(root);
    // libraryfolders.vdf lists every Steam library (other drives too).
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (exists(vdf)) {
      const text = fs.readFileSync(vdf, 'utf8');
      for (const m of text.matchAll(/"path"\s+"([^"]+)"/g)) {
        libraries.add(m[1].replace(/\\\\/g, '\\'));
      }
    }
  }
  for (const lib of libraries) {
    out.push(path.join(lib, 'steamapps', 'common', 'Hollow Knight Silksong'));
  }
  return out;
}

// Returns { found, source, folder, exe, bepinex }
function findGame(customFolder) {
  const tries = [];
  if (customFolder) tries.push({ source: 'custom', folder: customFolder });
  if (process.platform === 'win32') for (const f of gamePassFolders()) tries.push({ source: 'gamepass', folder: f });
  for (const f of steamFolders()) tries.push({ source: 'steam', folder: f });

  for (const t of tries) {
    const dir = checkFolder(t.folder);
    if (dir) {
      return {
        found: true,
        source: t.source,
        folder: dir,
        exe: exeIn(dir),
        platform: process.platform,
        bepinex: exists(path.join(dir, 'BepInEx', 'core')),
      };
    }
  }
  return { found: false };
}

module.exports = { findGame, checkFolder };
