// Sign-in for Xbox (Microsoft account) and Steam.
// You always type your password on Microsoft's or Steam's own page. SPINDLE only receives a sign-in token.
const { BrowserWindow, session } = require('electron');

const PARTITION = 'persist:spindle-auth';
const MS_REDIRECT = 'https://login.live.com/oauth20_desktop.srf';
const STEAM_RETURN = 'https://spindle.local/steam-return';
const SILKSONG_STEAM_APPID = 1030300;

// Opens a small sign-in window and waits until it lands on a URL we recognise.
function popup(parent, url, title, isDone) {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      parent, modal: true, width: 520, height: 720, title,
      backgroundColor: '#ffffff', autoHideMenuBar: true,
      webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false },
    });
    let done = false;
    const check = (e, next) => {
      if (done || !isDone(next)) return;
      done = true;
      if (e && e.preventDefault) e.preventDefault();
      resolve(next);
      setImmediate(() => win.destroy());
    };
    win.webContents.on('will-redirect', check);
    win.webContents.on('will-navigate', check);
    win.webContents.on('did-navigate', (e, u) => check(null, u));
    win.webContents.on('did-redirect-navigation', (e, u) => check(null, u));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => { if (!done) reject(new Error('Sign-in window was closed.')); });
    win.loadURL(url);
  });
}

// ---------------- Xbox ----------------
async function msToken(clientId, params) {
  const r = await fetch('https://login.live.com/oauth20_token.srf', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, redirect_uri: MS_REDIRECT, scope: 'XboxLive.signin offline_access', ...params }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || 'Microsoft sign-in failed.');
  return j;
}

async function xboxChain(accessToken) {
  const u = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${accessToken}` }, RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT' }),
  });
  if (!u.ok) throw new Error('Xbox Live sign-in failed.');
  const user = await u.json();

  const x = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ Properties: { SandboxId: 'RETAIL', UserTokens: [user.Token] }, RelyingParty: 'http://xboxlive.com', TokenType: 'JWT' }),
  });
  const xsts = await x.json();
  if (!x.ok) {
    if (xsts.XErr === 2148916233) throw new Error('This Microsoft account has no Xbox profile yet. Make one at xbox.com first.');
    if (xsts.XErr === 2148916238) throw new Error('This is a child account. An adult needs to add it to a Microsoft family first.');
    throw new Error('Xbox sign-in was refused.');
  }
  const claims = xsts.DisplayClaims.xui[0];
  let avatar = '';
  try {
    const p = await fetch('https://profile.xboxlive.com/users/me/profile/settings?settings=GameDisplayPicRaw,Gamertag', {
      headers: { Authorization: `XBL3.0 x=${claims.uhs};${xsts.Token}`, 'x-xbl-contract-version': '2', accept: 'application/json' },
    });
    const pj = await p.json();
    const s = pj.profileUsers[0].settings;
    avatar = (s.find((v) => v.id === 'GameDisplayPicRaw') || {}).value || '';
  } catch {}
  return { gamertag: claims.gtg, xuid: claims.xid, avatar };
}

async function xboxSignIn(parent, clientId) {
  if (!clientId) throw new Error('NEEDS_CLIENT_ID');
  const url = 'https://login.live.com/oauth20_authorize.srf?' + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: MS_REDIRECT,
    scope: 'XboxLive.signin offline_access', prompt: 'select_account',
  });
  const final = await popup(parent, url, 'Sign in with Xbox', (u) => u.startsWith(MS_REDIRECT) && /[?&](code|error)=/.test(u));
  const q = new URL(final).searchParams;
  if (q.get('error')) throw new Error(q.get('error_description') || 'Sign-in was cancelled.');
  const tok = await msToken(clientId, { grant_type: 'authorization_code', code: q.get('code') });
  const profile = await xboxChain(tok.access_token);
  return { type: 'xbox', name: profile.gamertag, id: profile.xuid, avatar: profile.avatar, refresh: tok.refresh_token, at: Date.now() };
}

async function xboxRefresh(clientId, refresh) {
  const tok = await msToken(clientId, { grant_type: 'refresh_token', refresh_token: refresh });
  const profile = await xboxChain(tok.access_token);
  return { type: 'xbox', name: profile.gamertag, id: profile.xuid, avatar: profile.avatar, refresh: tok.refresh_token || refresh, at: Date.now() };
}

// Xbox sign-in with a short code (used by the phone: go to microsoft.com/link and type the code).
// Needs "Allow public client flows" switched on in the Microsoft app settings.
async function xboxDeviceStart(clientId) {
  if (!clientId) throw new Error('NEEDS_CLIENT_ID');
  const r = await fetch('https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, scope: 'XboxLive.signin offline_access' }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || 'Microsoft would not start the sign-in.');
  return { userCode: j.user_code, deviceCode: j.device_code, url: j.verification_uri, interval: j.interval || 5, expires: Date.now() + (j.expires_in || 900) * 1000 };
}
async function xboxDevicePoll(clientId, deviceCode) {
  const r = await fetch('https://login.microsoftonline.com/consumers/oauth2/v2.0/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: deviceCode }),
  });
  const j = await r.json();
  if (j.error === 'authorization_pending' || j.error === 'slow_down') return { pending: true };
  if (!r.ok) throw new Error(j.error === 'expired_token' ? 'The code ran out. Try again.' : (j.error_description || 'Sign-in failed.'));
  const profile = await xboxChain(j.access_token);
  return { account: { type: 'xbox', name: profile.gamertag, id: profile.xuid, avatar: profile.avatar } };
}

// Steam check for a phone: verifies a Steam OpenID answer and returns the SteamID.
async function steamVerify(params) {
  if (params.get('openid.mode') !== 'id_res') throw new Error('Steam sign-in was cancelled.');
  const verify = new URLSearchParams(params);
  verify.set('openid.mode', 'check_authentication');
  const v = await fetch('https://steamcommunity.com/openid/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: verify });
  if (!/is_valid\s*:\s*true/.test(await v.text())) throw new Error('Steam could not confirm the sign-in.');
  const id = (params.get('openid.claimed_id') || '').match(/(\d{17})$/);
  if (!id) throw new Error('Steam did not send an account ID.');
  return id[1];
}
function steamLoginUrl(returnTo, realm) {
  return 'https://steamcommunity.com/openid/login?' + new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo, 'openid.realm': realm,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
}

// ---------------- Steam ----------------
async function steamSignIn(parent, webApiKey) {
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': STEAM_RETURN,
    'openid.realm': 'https://spindle.local',
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  const final = await popup(parent, `https://steamcommunity.com/openid/login?${params}`, 'Sign in with Steam', (u) => u.startsWith(STEAM_RETURN));
  const back = new URL(final).searchParams;
  if (back.get('openid.mode') !== 'id_res') throw new Error('Steam sign-in was cancelled.');

  // Ask Steam to confirm the answer is real (stops faked sign-ins).
  const verify = new URLSearchParams(back);
  verify.set('openid.mode', 'check_authentication');
  const v = await fetch('https://steamcommunity.com/openid/login', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: verify,
  });
  if (!/is_valid\s*:\s*true/.test(await v.text())) throw new Error('Steam could not confirm the sign-in.');
  const steamId = (back.get('openid.claimed_id') || '').match(/(\d{17})$/)?.[1];
  if (!steamId) throw new Error('Steam did not send an account ID.');

  let name = `Steam user`, avatar = '';
  try {
    const xml = await (await fetch(`https://steamcommunity.com/profiles/${steamId}?xml=1`)).text();
    name = (xml.match(/<steamID><!\[CDATA\[(.*?)\]\]>/) || [])[1] || name;
    avatar = (xml.match(/<avatarMedium><!\[CDATA\[(.*?)\]\]>/) || [])[1] || '';
  } catch {}

  let ownsSilksong = null;
  if (webApiKey) {
    try {
      const r = await fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(webApiKey)}&steamid=${steamId}&appids_filter[0]=${SILKSONG_STEAM_APPID}`);
      const j = await r.json();
      ownsSilksong = (j.response.games || []).some((g) => g.appid === SILKSONG_STEAM_APPID);
    } catch {}
  }
  const accountId = String(BigInt(steamId) - 76561197960265728n); // matches the number folder in your save path
  return { type: 'steam', name, id: steamId, accountId, avatar, ownsSilksong, at: Date.now() };
}

async function signOutAll() {
  await session.fromPartition(PARTITION).clearStorageData();
}

module.exports = { xboxSignIn, xboxRefresh, steamSignIn, signOutAll, xboxDeviceStart, xboxDevicePoll, steamVerify, steamLoginUrl };
