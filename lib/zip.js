// Small, careful .zip reader (no extra installs needed).
// Blocks "zip slip" tricks (files trying to escape with ../ or C:\) and zip bombs.
const fs = require('fs');
const zlib = require('zlib');

const MAX_FILES = 5000;
const MAX_TOTAL = 800 * 1024 * 1024; // 800 MB unpacked

function safeName(name) {
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[a-zA-Z]:/.test(n)) return null;
  const parts = n.split('/').filter((p) => p && p !== '.');
  if (parts.some((p) => p === '..')) return null;
  if (parts.some((p) => /[<>:"|?*\x00-\x1f]/.test(p))) return null;
  return parts.join('/');
}

function readZip(file) {
  const buf = fs.readFileSync(file);
  // Find the "end of central directory" record.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This is not a valid .zip file.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('This .zip is too big (ZIP64) for SPINDLE to read.');
  if (count > MAX_FILES) throw new Error('This .zip has too many files.');

  const entries = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('This .zip looks damaged.');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const rawName = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;

    if (rawName.endsWith('/') || rawName.endsWith('\\')) continue; // folder
    if (flags & 0x1) throw new Error('This .zip is password-locked. SPINDLE cannot check it.');
    const name = safeName(rawName);
    if (!name) throw new Error(`Unsafe file path inside the .zip: "${rawName}". Blocked.`);
    total += usize;
    if (total > MAX_TOTAL) throw new Error('This .zip unpacks to over 800 MB. Blocked as a possible zip bomb.');
    entries.push({ name, method, csize, usize, local });
  }

  return entries.map((e) => ({
    name: e.name,
    size: e.usize,
    read() {
      if (buf.readUInt32LE(e.local) !== 0x04034b50) throw new Error('This .zip looks damaged.');
      const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
      const raw = buf.subarray(start, start + e.csize);
      let data;
      if (e.method === 0) data = Buffer.from(raw);
      else if (e.method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(e.usize, 1) });
      else throw new Error(`Unsupported packing in .zip (${e.method}).`);
      if (data.length !== e.usize) throw new Error('A file inside the .zip is damaged.');
      return data;
    },
  }));
}

module.exports = { readZip, safeName };
