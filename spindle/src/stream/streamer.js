// Mobile mode: sends the Silksong window (picture + sound) to phones on your Wi-Fi.
// Runs in a hidden window. Video goes straight from this PC to the phone, never over the internet.
const bridge = window.streamBridge;
const QUALITY = {
  smooth: { w: 1280, h: 720, fps: 60, kbps: 8000 },
  sharp: { w: 1920, h: 1080, fps: 30, kbps: 12000 },
  saver: { w: 960, h: 540, fps: 30, kbps: 3000 },
};
const peers = new Map(); // phoneId -> RTCPeerConnection
let media = null, mediaQ = null;

async function getMedia(q) {
  const live = media && media.getVideoTracks()[0] && media.getVideoTracks()[0].readyState === 'live';
  if (live && mediaQ === q) return media;
  if (media) media.getTracks().forEach((t) => t.stop());
  const c = QUALITY[q] || QUALITY.smooth;
  media = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { ideal: c.w }, height: { ideal: c.h }, frameRate: { ideal: c.fps, max: c.fps } },
    audio: true,
  });
  const v = media.getVideoTracks()[0];
  if (v) v.contentHint = 'motion';
  mediaQ = q;
  return media;
}

function stop(phone) {
  const pc = peers.get(phone);
  if (pc) { try { pc.close(); } catch {} peers.delete(phone); }
  if (!peers.size && media) { media.getTracks().forEach((t) => t.stop()); media = null; mediaQ = null; }
}

async function start(phone, q) {
  stop(phone);
  const c = QUALITY[q] || QUALITY.smooth;
  let m;
  try { m = await getMedia(q); }
  catch (e) { bridge.send({ t: 'signal', phone, data: { t: 'stream-error', error: 'Couldn’t capture the game. Is Silksong open on the PC?' } }); return; }
  const pc = new RTCPeerConnection({ iceServers: [] });
  peers.set(phone, pc);
  m.getTracks().forEach((t) => pc.addTrack(t, m));
  pc.onicecandidate = (e) => { if (e.candidate) bridge.send({ t: 'signal', phone, data: { t: 'ice', c: e.candidate.toJSON() } }); };
  pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) stop(phone); };
  for (const s of pc.getSenders()) {
    if (!s.track || s.track.kind !== 'video') continue;
    const p = s.getParameters();
    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = c.kbps * 1000;
    p.encodings[0].maxFramerate = c.fps;
    p.degradationPreference = 'maintain-framerate';
    try { await s.setParameters(p); } catch {}
  }
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  bridge.send({ t: 'signal', phone, data: { t: 'offer', sdp: pc.localDescription.sdp } });
}

bridge.on(async (m) => {
  try {
    if (m.t === 'start') await start(m.phone, m.q);
    else if (m.t === 'stop') stop(m.phone);
    else if (m.t === 'signal') {
      const pc = peers.get(m.phone);
      if (!pc) return;
      if (m.data.t === 'answer') await pc.setRemoteDescription({ type: 'answer', sdp: m.data.sdp });
      if (m.data.t === 'ice' && m.data.c) await pc.addIceCandidate(m.data.c).catch(() => {});
    }
  } catch (e) { /* a phone left halfway; ignore */ }
});
bridge.send({ t: 'ready' });
