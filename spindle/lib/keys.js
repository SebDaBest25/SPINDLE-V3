// Presses keyboard keys on this PC for the phone controller (Windows only).
// Safety: keys are ONLY pressed while the Silksong window is in front.
// If you click away to another app, the phone stops pressing anything.
let koffi = null;
try { koffi = require('koffi'); } catch {}

// Hardware scan codes (what a real keyboard sends). [code, extended]
const SCAN = {
  Up: [0x48, 1], Down: [0x50, 1], Left: [0x4b, 1], Right: [0x4d, 1],
  Esc: [0x01, 0], Tab: [0x0f, 0], Enter: [0x1c, 0], Space: [0x39, 0], Shift: [0x2a, 0], Ctrl: [0x1d, 0],
  Q: [0x10, 0], W: [0x11, 0], E: [0x12, 0], R: [0x13, 0], T: [0x14, 0], Y: [0x15, 0], U: [0x16, 0], I: [0x17, 0], O: [0x18, 0], P: [0x19, 0],
  A: [0x1e, 0], S: [0x1f, 0], D: [0x20, 0], F: [0x21, 0], G: [0x22, 0], H: [0x23, 0], J: [0x24, 0], K: [0x25, 0], L: [0x26, 0],
  Z: [0x2c, 0], X: [0x2d, 0], C: [0x2e, 0], V: [0x2f, 0], B: [0x30, 0], N: [0x31, 0], M: [0x32, 0],
  1: [0x02, 0], 2: [0x03, 0], 3: [0x04, 0], 4: [0x05, 0], 5: [0x06, 0], 6: [0x07, 0], 7: [0x08, 0], 8: [0x09, 0], 9: [0x0a, 0], 0: [0x0b, 0],
};

let sendInput = null, inputSize = 0, getFg = null, getText = null;
if (koffi && process.platform === 'win32') {
  try {
    const user32 = koffi.load('user32.dll');
    const KEYBDINPUT = koffi.struct('KEYBDINPUT', { wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t' });
    const MOUSEINPUT = koffi.struct('MOUSEINPUT', { dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t' });
    const INPUT = koffi.struct('INPUT', { type: 'uint32', u: koffi.union('INPUT_UNION', { mi: MOUSEINPUT, ki: KEYBDINPUT }) });
    inputSize = koffi.sizeof(INPUT);
    sendInput = user32.func('uint32 __stdcall SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');
    getFg = user32.func('void * __stdcall GetForegroundWindow()');
    getText = user32.func('int __stdcall GetWindowTextW(void *hWnd, _Out_ uint8_t *lpString, int nMaxCount)');
  } catch { sendInput = null; }
}

const available = () => !!sendInput;

// Is the Silksong window the one in front right now?
let fgCache = { at: 0, ok: false };
function gameInFront() {
  if (!getFg) return false;
  if (Date.now() - fgCache.at < 250) return fgCache.ok;
  let ok = false;
  try {
    const buf = Buffer.alloc(512);
    const n = getText(getFg(), buf, 256);
    ok = /silksong/i.test(buf.toString('utf16le', 0, n * 2));
  } catch {}
  fgCache = { at: Date.now(), ok };
  return ok;
}

const held = new Set();
function press(key, down) {
  const sc = SCAN[key];
  if (!sc || !sendInput) return false;
  if (down && !gameInFront()) return false;
  if (down === held.has(key)) return true;
  const flags = 0x0008 | (sc[1] ? 0x0001 : 0) | (down ? 0 : 0x0002); // SCANCODE | EXTENDED | KEYUP
  sendInput(1, { type: 1, u: { ki: { wVk: 0, wScan: sc[0], dwFlags: flags, time: 0, dwExtraInfo: 0 } } }, inputSize);
  if (down) held.add(key); else held.delete(key);
  return true;
}

// Let go of everything (phone disconnected, app closing, etc.)
function releaseAll() { for (const k of [...held]) press(k, false); }

module.exports = { press, releaseAll, available, gameInFront, KEYS: Object.keys(SCAN) };
