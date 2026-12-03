// Starts Silksong and tells us when it closes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { isGameRunning } = require('./fsSafe');

// Game Pass fallback: ask Windows to open the app by its package name.
// The package name is the game's folder name in AppData\Local\Packages, and the app ID is in appxmanifest.xml.
function launchGamePassFallback(game) {
  const pkgRoot = path.join(os.homedir(), 'AppData', 'Local', 'Packages');
  let family = '';
  try { family = fs.readdirSync(pkgRoot).find((n) => /teamcherry|silksong/i.test(n)) || ''; } catch {}
  let appId = 'Game';
  try {
    const xml = fs.readFileSync(path.join(game.folder, 'appxmanifest.xml'), 'utf8');
    appId = (xml.match(/<Application[^>]*\sId="([^"]+)"/) || [])[1] || appId;
  } catch {}
  if (!family) throw new Error('Windows could not start the Game Pass copy. Try starting it once from the Xbox app.');
  spawn('explorer.exe', [`shell:AppsFolder\\${family}!${appId}`], { detached: true, stdio: 'ignore' }).unref();
}

async function start(game) {
  if (!game || !game.found) throw new Error('Silksong was not found yet.');
  try {
    const child = spawn(game.exe, [], { cwd: game.folder, detached: true, stdio: 'ignore' });
    await new Promise((resolve, reject) => { child.once('error', reject); setTimeout(resolve, 800); });
    child.unref();
  } catch (e) {
    if (game.source === 'gamepass') launchGamePassFallback(game);
    else throw e;
  }
}

// Calls onExit once the game has started and then closed.
// If it never starts within startTimeout, calls onExit({ neverStarted: true }).
function watch(onExit, { startTimeout = 120000, every = 4000 } = {}) {
  let seen = false;
  const began = Date.now();
  const timer = setInterval(async () => {
    const running = await isGameRunning();
    if (running) seen = true;
    if (seen && !running) { clearInterval(timer); onExit({}); }
    else if (!seen && Date.now() - began > startTimeout) { clearInterval(timer); onExit({ neverStarted: true }); }
  }, every);
  return () => clearInterval(timer);
}

module.exports = { start, watch };
