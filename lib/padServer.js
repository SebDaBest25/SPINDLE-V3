// Phone server. Phones on the same Wi-Fi can be a controller, or (Mobile mode) show the game too.
//
// SAFE ON ANY WI-FI (even cafés, hotels, school):
//  • Everything between phone and PC is encrypted (XSalsa20-Poly1305). People on the same Wi-Fi only see scrambled data.
//  • The secret key lives in the QR code's "#" part, which phones never send over the network.
//  • A new phone must be approved on the PC before it can do anything.
//  • Video is encrypted too (WebRTC), and its security info travels inside the encrypted channel.
//  • The server can only press game keys (only while Silksong is in front) and send the game picture.
//    It has no way to read files, passwords or anything else on the PC.
//  • Turns itself off after 20 minutes with no phone connected.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const nacl = require('./nacl/nacl-fast.min.js');
const keys = require('./keys');
const QRCode = require('./qr');
const QRErrorCorrectLevel = require('./qr/QRErrorCorrectLevel');

const PORT = 7377;
const PAD_DIR = path.join(__dirname, '..', 'src', 'pad');
const IDLE_OFF_MS = 20 * 60 * 1000;
const b64 = (u8) => Buffer.from(u8).toString('base64url');
const unb64 = (s) => new Uint8Array(Buffer.from(String(s || ''), 'base64url'));

function lanIp() {
  const all = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) all.push(a.address);
  }
  return all.find((ip) => /^192\.168\./.test(ip)) || all.find((ip) => /^10\./.test(ip)) || all.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) || all[0] || '';
}

function qrSvg(text) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2},${r + 2}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#0b0809"/></svg>`;
}

// ---------- Encryption helpers (same format as the phone page) ----------
function seal(obj, key) {
  const nonce = nacl.randomBytes(24);
  const box = nacl.secretbox(new Uint8Array(Buffer.from(JSON.stringify(obj))), nonce, key);
  return 'e:' + b64(Buffer.concat([Buffer.from(nonce), Buffer.from(box)]));
}
function open(text, key) {
  if (!text.startsWith('e:')) return null;
  const raw = unb64(text.slice(2));
  if (raw.length < 40) return null;
  const out = nacl.secretbox.open(raw.subarray(24), raw.subarray(0, 24), key);
  if (!out) return null;
  try { return JSON.parse(Buffer.from(out).toString('utf8')); } catch { return null; }
}

// ---------- Tiny WebSocket (text messages only) ----------
function wsSend(sock, text) {
  const data = Buffer.from(text);
  let head;
  if (data.length < 126) head = Buffer.from([0x81, data.length]);
  else if (data.length < 65536) head = Buffer.from([0x81, 126, data.length >> 8, data.length & 255]);
  else return;
  try { sock.write(Buffer.concat([head, data])); } catch {}
}
function wsReader(onText, onClose) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > 256 * 1024) { onClose(); return; }
    while (buf.length >= 2) {
      const op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { onClose(); return; }
      if (!(buf[1] & 0x80)) { onClose(); return; }
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (op === 1) onText(data.toString('utf8'));
      else if (op === 8) { onClose(); return; }
    }
  };
}

const htmlPage = (title, body) => `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>SPINDLE</title></head>
<body style="background:#0b0809;color:#efe6dc;font:17px system-ui,sans-serif;padding:36px;line-height:1.5"><h2 style="font-family:Georgia,serif;font-weight:400">${title}</h2><p style="color:#9a8c84">${body}</p>
<p><a href="/" style="color:#e0414f">Back</a></p></body></html>`;

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self' ws:; frame-ancestors 'none'",
};

class PadServer {
  // opts: getKey() -> Uint8Array(32), isGameRunning, onChange, onSignal(phoneId, msg), onPhoneGone(phoneId),
  //       getAccounts(), getXboxClientId(), auth {...}, isAllowed(devId), allowDevice(devId, name), askApproval({ id, name }) -> Promise<bool>
  constructor(opts) {
    this.o = { onChange() {}, onSignal() {}, onPhoneGone() {}, getAccounts: () => ({}), getXboxClientId: () => '', isAllowed: () => false, allowDevice() {}, askApproval: async () => false, ...opts };
    this.server = null;
    this.phones = new Map(); // id -> { sock, authed, watching, name, dev, sendSeq, recvSeq }
    this.gameRunning = false;
    this.error = '';
    this.pending = new Map(); // sign-in attempts: id -> {...}
    this.fails = new Map();   // ip -> { n, until }
    this.lastActive = Date.now();
  }

  key() { return this.o.getKey(); }

  status() {
    const ip = lanIp();
    const url = ip ? `http://${ip}:${PORT}/#k=${b64(this.key())}` : '';
    const list = [...this.phones.values()].filter((p) => p.authed);
    return {
      on: !!this.server, error: this.error, url, ip, port: PORT,
      qr: url ? qrSvg(url) : '', phones: list.length, watching: list.filter((p) => p.watching).length,
      names: list.map((p) => p.name), canPress: keys.available(), gameRunning: this.gameRunning,
    };
  }

  statusMsg() {
    const acc = this.o.getAccounts() || {};
    return { t: 'status', game: this.gameRunning, front: keys.gameInFront(), canPress: keys.available(),
      acct: { xbox: acc.xbox ? acc.xbox.name : '', steam: acc.steam ? acc.steam.name : '' } };
  }

  sendTo(phoneId, obj) {
    const p = this.phones.get(phoneId);
    if (!p || !p.authed) return;
    wsSend(p.sock, seal({ ...obj, s: ++p.sendSeq }, this.key()));
  }

  blocked(ip) { const f = this.fails.get(ip); return f && f.until > Date.now(); }
  failed(ip) {
    const f = this.fails.get(ip) || { n: 0, until: 0 };
    f.n += 1;
    if (f.n >= 5) { f.until = Date.now() + 5 * 60 * 1000; f.n = 0; }
    this.fails.set(ip, f);
  }

  // Seal the key for a phone that proved it owns the same Xbox/Steam account as this PC.
  sealKeyFor(phonePkB64) {
    const eph = nacl.box.keyPair();
    const nonce = nacl.randomBytes(24);
    const box = nacl.box(this.key(), nonce, unb64(phonePkB64), eph.secretKey);
    return { spk: b64(eph.publicKey), sealed: b64(Buffer.concat([Buffer.from(nonce), Buffer.from(box)])) };
  }

  async readBody(req) {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 4096) throw new Error('too big'); }
    return JSON.parse(body || '{}');
  }

  async handleHttp(req, res) {
    const u = new URL(req.url, 'http://x');
    const ip = req.socket.remoteAddress;
    const send = (code, type, body, extra = {}) => { res.writeHead(code, { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body); };
    const json = (code, obj) => send(code, 'application/json', JSON.stringify(obj));

    if (/^\/icon-(192|512)\.png$/.test(u.pathname)) return send(200, 'image/png', fs.readFileSync(path.join(PAD_DIR, u.pathname.slice(1))), { 'cache-control': 'max-age=86400' });
    if (u.pathname === '/nacl.min.js') return send(200, 'text/javascript', fs.readFileSync(path.join(PAD_DIR, 'nacl.min.js')), { 'cache-control': 'max-age=86400' });
    if (u.pathname === '/manifest.webmanifest') {
      return send(200, 'application/manifest+json', JSON.stringify({
        name: 'SPINDLE', short_name: 'SPINDLE', start_url: '/', display: 'fullscreen', orientation: 'any', background_color: '#0b0809', theme_color: '#0b0809',
        icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
      }));
    }
    if (u.pathname === '/') return send(200, 'text/html; charset=utf-8', fs.readFileSync(path.join(PAD_DIR, 'pad.html')));

    if (this.blocked(ip)) return send(429, 'text/html; charset=utf-8', htmlPage('Too many tries', 'Wait 5 minutes and try again.'));

    // ---- Steam: phone proves it's the same Steam account as this PC ----
    if (u.pathname === '/auth/steam') {
      const pk = u.searchParams.get('pk') || '';
      if (unb64(pk).length !== 32) return send(400, 'text/html; charset=utf-8', htmlPage('Something went wrong', 'Go back and try again.'));
      const st = crypto.randomBytes(12).toString('hex');
      if (this.pending.size > 50) this.pending.clear();
      this.pending.set(st, { kind: 'steam', pk, dev: (u.searchParams.get('dev') || '').slice(0, 40), name: (u.searchParams.get('name') || 'Phone').slice(0, 40), at: Date.now() });
      const host = `http://${req.headers.host}`;
      return send(302, 'text/plain', '', { location: this.o.auth.steamLoginUrl(`${host}/auth/steam-return?st=${st}`, host) });
    }
    if (u.pathname === '/auth/steam-return') {
      const p = this.pending.get(u.searchParams.get('st'));
      this.pending.delete(u.searchParams.get('st'));
      try {
        if (!p || p.kind !== 'steam' || Date.now() - p.at > 10 * 60 * 1000) throw new Error('That sign-in ran out. Try again.');
        const pc = (this.o.getAccounts() || {}).steam;
        if (!pc) throw new Error('Sign in with Steam on the PC first (SPINDLE → Settings → Accounts).');
        const id = await this.o.auth.steamVerify(u.searchParams);
        if (id !== pc.id) { this.failed(ip); throw new Error('That Steam account is not the one signed in on the PC.'); }
        if (p.dev) this.o.allowDevice(p.dev, p.name);
        const s = this.sealKeyFor(p.pk);
        return send(302, 'text/plain', '', { location: `/#spk=${s.spk}&sealed=${s.sealed}` });
      } catch (e) { return send(403, 'text/html; charset=utf-8', htmlPage('Couldn’t sign in', e.message)); }
    }

    // ---- Xbox: short code at microsoft.com/link ----
    if (u.pathname === '/auth/xbox/start' && req.method === 'POST') {
      try {
        const b = await this.readBody(req);
        if (unb64(b.pk).length !== 32) throw new Error('Something went wrong. Try again.');
        const pc = (this.o.getAccounts() || {}).xbox;
        if (!pc) throw new Error('Sign in with Xbox on the PC first (SPINDLE → Settings → Accounts).');
        const d = await this.o.auth.xboxDeviceStart(this.o.getXboxClientId());
        const id = crypto.randomBytes(12).toString('hex');
        if (this.pending.size > 50) this.pending.clear();
        this.pending.set(id, { kind: 'xbox', ...d, pk: b.pk, dev: String(b.dev || '').slice(0, 40), name: String(b.name || 'Phone').slice(0, 40), next: Date.now() + d.interval * 1000 });
        return json(200, { id, userCode: d.userCode, url: d.url });
      } catch (e) { return json(400, { error: e.message === 'NEEDS_CLIENT_ID' ? 'Xbox sign-in isn’t set up on the PC yet (Settings → Keys → Microsoft app ID).' : e.message }); }
    }
    if (u.pathname === '/auth/xbox/poll') {
      const id = u.searchParams.get('id');
      const l = this.pending.get(id);
      if (!l || l.kind !== 'xbox') return json(400, { error: 'Start again.' });
      if (Date.now() > l.expires) { this.pending.delete(id); return json(400, { error: 'The code ran out. Try again.' }); }
      if (Date.now() < l.next) return json(200, { pending: true });
      l.next = Date.now() + l.interval * 1000;
      try {
        const r = await this.o.auth.xboxDevicePoll(this.o.getXboxClientId(), l.deviceCode);
        if (r.pending) return json(200, { pending: true });
        this.pending.delete(id);
        const pc = (this.o.getAccounts() || {}).xbox;
        if (!pc || r.account.id !== pc.id) { this.failed(ip); return json(403, { error: 'That Xbox account is not the one signed in on the PC.' }); }
        if (l.dev) this.o.allowDevice(l.dev, l.name);
        return json(200, { ...this.sealKeyFor(l.pk), name: r.account.name });
      } catch (e) { return json(400, { error: e.message }); }
    }

    send(404, 'text/plain', '');
  }

  start() {
    if (this.server) return;
    this.error = '';
    this.lastActive = Date.now();
    const srv = http.createServer((req, res) => { this.handleHttp(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }); });

    srv.on('upgrade', (req, sock) => {
      const ip = req.socket.remoteAddress;
      const key = req.headers['sec-websocket-key'];
      if (new URL(req.url, 'http://x').pathname !== '/ws' || !key || this.blocked(ip) || this.phones.size >= 8) { sock.destroy(); return; }
      const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      sock.setNoDelay(true);

      const id = crypto.randomBytes(6).toString('hex');
      const challenge = b64(nacl.randomBytes(24));
      const phone = { sock, authed: false, watching: false, name: 'Phone', dev: '', sendSeq: 0, recvSeq: 0 };
      this.phones.set(id, phone);
      wsSend(sock, JSON.stringify({ t: 'hello', n: challenge })); // the only plain message: a random number
      const authTimer = setTimeout(() => { if (!phone.authed && !phone.waiting) close(); }, 15000);

      let closed = false;
      const close = () => {
        if (closed) return; closed = true;
        clearTimeout(authTimer);
        if (phone.authed) keys.releaseAll();
        this.phones.delete(id);
        if (phone.watching) this.o.onPhoneGone(id);
        try { sock.destroy(); } catch {}
        this.lastActive = Date.now();
        this.o.onChange();
      };

      sock.on('data', wsReader(async (text) => {
        const m = open(text, this.key());
        if (!m) { this.failed(ip); close(); return; }          // wrong key or tampered: hang up
        if (typeof m.s !== 'number' || m.s <= phone.recvSeq) { close(); return; } // replayed message
        phone.recvSeq = m.s;

        if (!phone.authed) {
          if (m.t !== 'auth' || m.ch !== challenge || phone.waiting) return;
          phone.dev = String(m.dev || '').slice(0, 40);
          phone.name = String(m.name || 'Phone').slice(0, 40);
          if (!this.o.isAllowed(phone.dev)) {
            phone.waiting = true;
            wsSend(sock, seal({ t: 'waiting', s: ++phone.sendSeq }, this.key()));
            const ok = await this.o.askApproval({ id, name: phone.name });
            phone.waiting = false;
            if (closed) return;
            if (!ok) { wsSend(sock, seal({ t: 'denied', s: ++phone.sendSeq }, this.key())); setTimeout(close, 300); return; }
            this.o.allowDevice(phone.dev, phone.name);
          }
          phone.authed = true;
          clearTimeout(authTimer);
          this.sendTo(id, { t: 'welcome' });
          this.sendTo(id, this.statusMsg());
          this.o.onChange();
          return;
        }

        this.lastActive = Date.now();
        if (m.t === 'k') {
          const ok = keys.press(String(m.k), !!m.d);
          if (m.d && !ok) this.sendTo(id, this.statusMsg());
        } else if (m.t === 'ping') this.sendTo(id, this.statusMsg());
        else if (m.t === 'watch') { phone.watching = true; this.o.onChange(); this.o.onSignal(id, m); }
        else if (m.t === 'unwatch') { phone.watching = false; this.o.onPhoneGone(id); this.o.onChange(); }
        else if (m.t === 'answer' || m.t === 'ice') this.o.onSignal(id, m);
      }, close));
      sock.on('close', close);
      sock.on('error', close);
    });

    srv.on('error', (e) => {
      this.error = e.code === 'EADDRINUSE' ? 'Another program is using port 7377. Close it and try again.' : e.message;
      this.server = null;
      this.o.onChange();
    });
    srv.listen(PORT, '0.0.0.0');
    this.server = srv;

    this.timer = setInterval(async () => {
      const running = await this.o.isGameRunning();
      if (running !== this.gameRunning) { this.gameRunning = running; if (!running) keys.releaseAll(); this.o.onChange(); }
      for (const [pid, p] of this.phones) if (p.authed) this.sendTo(pid, this.statusMsg());
      const anyone = [...this.phones.values()].some((p) => p.authed);
      if (anyone) this.lastActive = Date.now();
      else if (Date.now() - this.lastActive > IDLE_OFF_MS) { this.stop(); if (this.o.onIdleOff) this.o.onIdleOff(); }
    }, 2000);
    this.o.onChange();
  }

  kickAll() { for (const p of this.phones.values()) { try { p.sock.destroy(); } catch {} } }

  stop() {
    keys.releaseAll();
    clearInterval(this.timer);
    for (const [id, p] of this.phones) { if (p.watching) this.o.onPhoneGone(id); try { p.sock.destroy(); } catch {} }
    this.phones.clear();
    if (this.server) this.server.close();
    this.server = null;
    this.o.onChange();
  }
}

module.exports = { PadServer, qrSvg, lanIp, PORT, seal, open };
