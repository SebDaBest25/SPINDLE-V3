// Safe file helpers. Rules SPINDLE follows everywhere:
//  1. Write to a temp file first, then rename (a crash can never leave half a file).
//  2. Every copy is checked with a SHA-256 fingerprint before it counts.
//  3. Nothing is deleted straight away. It goes to SPINDLE's trash folder first.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const GAME_EXE = 'Hollow Knight Silksong.exe';

function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }

function hashFile(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}
const hashBuffer = (b) => crypto.createHash('sha256').update(b).digest('hex');

function atomicWrite(file, data) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
const atomicWriteJson = (file, obj) => atomicWrite(file, JSON.stringify(obj, null, 2));
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// Copy one file and prove the copy matches. Returns the hash.
function verifiedCopy(src, dest) {
  ensureDir(path.dirname(dest));
  const tmp = `${dest}.tmp-${Date.now()}`;
  fs.copyFileSync(src, tmp);
  const a = hashFile(src);
  const b = hashFile(tmp);
  if (a !== b) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`Copy check failed for ${path.basename(src)}. Nothing was changed.`);
  }
  fs.renameSync(tmp, dest);
  return a;
}

// List every file in a folder (relative paths).
function listFiles(root, filter) {
  const out = [];
  if (!exists(root)) return out;
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        const rel = path.relative(root, full);
        if (!filter || filter(rel, e.name)) out.push(rel);
      }
    }
  })(root);
  return out;
}

// Copy chosen files from one folder to another, verifying each one.
function verifiedCopyFiles(srcRoot, relFiles, destRoot) {
  const manifest = [];
  for (const rel of relFiles) {
    const src = path.join(srcRoot, rel);
    const size = fs.statSync(src).size;
    const sha256 = verifiedCopy(src, path.join(destRoot, rel));
    manifest.push({ rel, size, sha256 });
  }
  return manifest;
}

// Check a folder still matches a manifest made earlier.
function verifyManifest(root, manifest) {
  const bad = [];
  for (const f of manifest) {
    const p = path.join(root, f.rel);
    if (!exists(p) || hashFile(p) !== f.sha256) bad.push(f.rel);
  }
  return bad;
}

// "Delete" = move into SPINDLE's trash, keeping the folder layout.
function moveToTrash(trashRoot, baseRoot, relFiles, label) {
  const bin = ensureDir(path.join(trashRoot, `${Date.now()}-${label || 'removed'}`));
  for (const rel of relFiles) {
    const src = path.join(baseRoot, rel);
    if (!exists(src)) continue;
    const dest = path.join(bin, rel);
    ensureDir(path.dirname(dest));
    try { fs.renameSync(src, dest); }
    catch { verifiedCopy(src, dest); fs.rmSync(src, { force: true }); } // different drive
  }
  atomicWriteJson(path.join(bin, '.from.json'), { from: baseRoot, files: relFiles, at: new Date().toISOString() });
  return bin;
}

function removeEmptyDirs(root) {
  if (!exists(root)) return;
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (e.isDirectory()) removeEmptyDirs(path.join(root, e.name));
  }
  if (fs.readdirSync(root).length === 0) { try { fs.rmdirSync(root); } catch {} }
}

// Is Silksong running right now?
function isGameRunning() {
  if (process.platform !== 'win32') {
    // Mac: .../Contents/MacOS/Hollow Knight Silksong · Linux: Hollow Knight Silksong.x86_64 · Proton: Hollow Knight Silksong.exe
    return new Promise((resolve) => execFile('ps', ['-A', '-o', 'args='], { maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve(false);
      resolve(String(out).split('\n').some((l) => /^(\S.*\/)?(Contents\/MacOS\/Hollow Knight Silksong|Hollow Knight Silksong\.(x86_64|exe))(\s|$)/.test(l.trim())));
    }));
  }
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${GAME_EXE}`, '/NH'], { windowsHide: true }, (err, out) => {
      resolve(!err && String(out).toLowerCase().includes(GAME_EXE.toLowerCase()));
    });
  });
}
async function mustBeClosed(what) {
  if (await isGameRunning()) throw new Error(`Close Silksong first, then ${what}.`);
}

function folderSize(root) {
  return listFiles(root).reduce((n, rel) => { try { return n + fs.statSync(path.join(root, rel)).size; } catch { return n; } }, 0);
}

module.exports = {
  GAME_EXE, exists, ensureDir, hashFile, hashBuffer, atomicWrite, atomicWriteJson, readJson,
  verifiedCopy, verifiedCopyFiles, verifyManifest, listFiles, moveToTrash, removeEmptyDirs,
  isGameRunning, mustBeClosed, folderSize,
};
