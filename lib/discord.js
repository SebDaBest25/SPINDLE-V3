// Discord status ("Playing Silksong · 5 mods") using Discord's local connection.
// Talks only to the Discord app on this PC. Nothing is sent anywhere else.
const net = require('net');
const path = require('path');

function pipePath(i) {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || '/tmp';
  return path.join(base, `discord-ipc-${i}`);
}

function frame(op, data) {
  const json = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

class DiscordStatus {
  constructor() { this.sock = null; this.ready = false; this.clientId = ''; }

  connect(clientId) {
    if (!clientId) return Promise.resolve(false);
    if (this.sock && this.clientId === clientId && this.ready) return Promise.resolve(true);
    this.close();
    this.clientId = clientId;
    return new Promise((resolve) => {
      let i = 0;
      const tryNext = () => {
        if (i > 9) return resolve(false);
        const sock = net.createConnection(pipePath(i++));
        sock.once('error', () => { sock.destroy(); tryNext(); });
        sock.once('connect', () => {
          this.sock = sock;
          sock.on('error', () => this.close());
          sock.on('close', () => { this.sock = null; this.ready = false; });
          sock.on('data', () => { if (!this.ready) { this.ready = true; resolve(true); } });
          sock.write(frame(0, { v: 1, client_id: clientId }));
          setTimeout(() => { if (!this.ready) resolve(false); }, 3000);
        });
      };
      tryNext();
    });
  }

  async set(clientId, activity) {
    if (!(await this.connect(clientId))) return false;
    this.sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: String(Date.now()) }));
    return true;
  }

  async clear(clientId) {
    if (!this.sock) return;
    try { this.sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: null }, nonce: String(Date.now()) })); } catch {}
  }

  close() { try { if (this.sock) this.sock.destroy(); } catch {} this.sock = null; this.ready = false; }
}

module.exports = { DiscordStatus };
