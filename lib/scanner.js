// Virus check. Three layers, the worst result wins:
//   1. Rules: looks inside every file for things mods should never need (see rules.dat)
//   2. VirusTotal: 70+ scanners check the file's fingerprint (needs a free key)
//   3. AI: Claude reads what the rules found and explains it in plain words (needs an Anthropic key)
// No check can promise 100%, so SPINDLE also keeps mods in their own folder and backs up saves.
const path = require('path');
const { hashBuffer } = require('./fsSafe');

const RANK = { clean: 0, caution: 1, danger: 2 };
const worst = (a, b) => (RANK[b] > RANK[a] ? b : a);

const BLOCKED_TYPES = /\.(exe|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|scr|msi|msp|com|lnk|hta|cpl|reg|jar|sys|inf|pif)$/i;
const OK_TYPES = /\.(dll|json|md|txt|png|jpg|jpeg|cfg|ini|xml|bundle|assets|wav|ogg|mp3|mp4|webm|ttf|otf|csv|yaml|yml|pdb|mdb|bytes|dat|atlas)$/i;

// The list of warning signs lives in rules.dat (plain JSON, base64-packed).
// It's packed only so other security software doesn't mistake SPINDLE's own checklist for the bad things it looks for.
const PACKED = JSON.parse(Buffer.from(require('fs').readFileSync(require('path').join(__dirname, 'rules.dat'), 'utf8').replace(/\s+/g, ''), 'base64').toString('utf8'));
const RULES = PACKED.rules.map((r) => [r.level, r.title, new RegExp(r.p, r.f), r.detail]);
const INFO_RULES = PACKED.info.map((r) => [r.title, new RegExp(r.p, r.f)]);

function extractStrings(buf, min = 5) {
  const out = [];
  let cur = '';
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c >= 32 && c < 127) cur += String.fromCharCode(c);
    else { if (cur.length >= min) out.push(cur); cur = ''; }
  }
  if (cur.length >= min) out.push(cur);
  // UTF-16 strings (how .NET stores text). Check both byte alignments.
  for (const start of [0, 1]) {
    cur = '';
    for (let i = start; i + 1 < buf.length; i += 2) {
      const c = buf[i];
      if (buf[i + 1] === 0 && c >= 32 && c < 127) cur += String.fromCharCode(c);
      else { if (cur.length >= min) out.push(cur); cur = ''; }
    }
    if (cur.length >= min) out.push(cur);
  }
  return out;
}

function ruleScan(files) {
  const findings = [];
  const tags = new Set();
  const urls = new Set();
  let verdict = 'clean';
  const add = (level, title, detail, file) => {
    findings.push({ level, title, detail, file });
    verdict = worst(verdict, level === 'info' ? 'clean' : level);
  };

  if (!files.some((f) => /\.dll$/i.test(f.name))) add('caution', 'No mod code found', 'There is no .dll file, so this may not be a BepInEx mod.', '');

  for (const f of files) {
    const base = path.posix.basename(f.name);
    if (BLOCKED_TYPES.test(base)) { add('danger', 'Contains a program or script', `"${base}" can run on its own. Silksong mods never need this.`, f.name); continue; }
    if (f.data.length >= 2 && f.data[0] === 0x4d && f.data[1] === 0x5a && !/\.dll$/i.test(base)) {
      add('danger', 'Hidden program', `"${base}" is really a program pretending to be another file type.`, f.name);
      continue;
    }
    if (base.includes('.') && !OK_TYPES.test(base)) add('caution', 'Unusual file type', `"${base}" is not a normal mod file.`, f.name);
    if (!/\.dll$/i.test(base)) continue; // only code files can do harm

    const text = extractStrings(f.data).join('\n');
    if (/\.dll$/i.test(base)) {
      if (!(f.data[0] === 0x4d && f.data[1] === 0x5a)) add('danger', 'Fake .dll', `"${base}" is not a real .dll file.`, f.name);
      else if (!f.data.includes('BSJB')) add('caution', 'Not a normal mod .dll', `"${base}" is a native .dll, not a C# mod. These can do more to your PC.`, f.name);
    }
    for (const [level, title, re, detail] of RULES) if (re.test(text)) add(level, title, detail, f.name);
    for (const [tag, re] of INFO_RULES) if (re.test(text)) tags.add(tag);
    for (const m of text.matchAll(/https?:\/\/[^\s"'<>]{4,120}/g)) urls.add(m[0]);
  }
  if (urls.size) findings.push({ level: 'info', title: 'Web addresses inside', detail: [...urls].slice(0, 8).join('  '), file: '' });
  return { verdict, findings, tags: [...tags], urls: [...urls], sample: interestingStrings(files) };
}

// A short list of the most telling strings, for the AI to read.
function interestingStrings(files) {
  const keep = [];
  for (const f of files) {
    if (!/\.dll$/i.test(f.name)) continue;
    const s = extractStrings(f.data, 6).filter((x) => /[a-z]/i.test(x) && !/^[A-Za-z0-9+/=]{40,}$/.test(x));
    keep.push(`--- ${f.name} ---`, ...s.slice(0, 600));
  }
  return keep.join('\n').slice(0, 14000);
}

// ---------- VirusTotal ----------
async function virusTotal(files, key, fetchFn = fetch, onStep = () => {}) {
  const results = [];
  for (const f of files.filter((x) => /\.(dll|exe|bat|cmd|ps1|vbs|js|scr|msi)$/i.test(x.name))) {
    const sha = hashBuffer(f.data);
    onStep(`VirusTotal: checking ${path.posix.basename(f.name)}`);
    let r = await fetchFn(`https://www.virustotal.com/api/v3/files/${sha}`, { headers: { 'x-apikey': key } });
    let stats;
    if (r.status === 404) {
      if (f.data.length > 32 * 1024 * 1024) { results.push({ file: f.name, sha, unknown: true }); continue; }
      onStep(`VirusTotal: uploading ${path.posix.basename(f.name)} (first time anyone checked it)`);
      const form = new FormData();
      form.append('file', new Blob([f.data]), path.posix.basename(f.name));
      const up = await fetchFn('https://www.virustotal.com/api/v3/files', { method: 'POST', headers: { 'x-apikey': key }, body: form });
      if (!up.ok) throw new Error(`VirusTotal upload failed (${up.status}).`);
      const analysisId = (await up.json()).data.id;
      for (let i = 0; i < 20; i++) {
        await new Promise((res) => setTimeout(res, 6000));
        const a = await fetchFn(`https://www.virustotal.com/api/v3/analyses/${analysisId}`, { headers: { 'x-apikey': key } });
        const j = await a.json();
        if (j.data.attributes.status === 'completed') { stats = j.data.attributes.stats; break; }
      }
      if (!stats) { results.push({ file: f.name, sha, pending: true }); continue; }
    } else if (r.status === 401 || r.status === 403) {
      throw new Error('Your VirusTotal key was not accepted. Check it in Settings.');
    } else if (r.status === 429) {
      throw new Error('VirusTotal says too many checks right now (free keys allow 4 a minute). Try again soon.');
    } else {
      stats = (await r.json()).data.attributes.last_analysis_stats;
    }
    results.push({ file: f.name, sha, malicious: stats.malicious || 0, suspicious: stats.suspicious || 0, engines: Object.values(stats).reduce((a, b) => a + b, 0) });
  }
  let verdict = 'clean';
  for (const r of results) {
    if (r.malicious >= 3) verdict = worst(verdict, 'danger');
    else if (r.malicious >= 1 || r.suspicious >= 2) verdict = worst(verdict, 'caution');
  }
  return { verdict, results };
}

// ---------- AI (Claude) ----------
async function aiReview(modName, rules, files, key, model, fetchFn = fetch) {
  const prompt = `You are checking a Hollow Knight: Silksong BepInEx mod called "${modName}" for malware before a player installs it.
Files: ${files.map((f) => `${f.name} (${f.data.length} bytes)`).join(', ')}
Rule findings: ${JSON.stringify(rules.findings.filter((f) => f.level !== 'info'))}
Web addresses: ${rules.urls.slice(0, 20).join(', ') || 'none'}
Readable strings from the .dll files (type names, method names, text):
${rules.sample}

Judge whether this looks like a normal game mod or like something harmful.
Normal mods use Harmony, UnityEngine, BepInEx, game classes like HeroController, PlayerData, and so on.
Reply with ONLY JSON: {"verdict":"clean"|"caution"|"danger","summary":"one or two short plain sentences for a teenager","reasons":["short reason", "..."]}`;

  const r = await fetchFn('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 600, messages: [{ role: 'user', content: prompt }] }),
  });
  if (r.status === 401) throw new Error('Your Anthropic key was not accepted. Check it in Settings.');
  if (!r.ok) throw new Error(`AI check failed (${r.status}).`);
  const j = await r.json();
  const text = (j.content || []).map((c) => c.text || '').join('');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI gave an unreadable answer.');
  const out = JSON.parse(m[0]);
  if (!RANK.hasOwnProperty(out.verdict)) out.verdict = 'caution';
  return out;
}

// files: [{ name, data(Buffer) }]
async function scan(modName, files, opts = {}) {
  const { vtKey, aiKey, aiModel = 'claude-sonnet-5-5', fetchFn = fetch, onStep = () => {} } = opts;
  onStep('Looking inside the files…');
  const rules = ruleScan(files);
  const report = {
    scannedAt: Date.now(),
    verdict: rules.verdict,
    findings: rules.findings,
    tags: rules.tags,
    layers: { rules: rules.verdict, virustotal: 'skipped', ai: 'skipped' },
    hashes: files.map((f) => ({ file: f.name, sha256: hashBuffer(f.data) })),
  };

  if (vtKey) {
    try {
      const vt = await virusTotal(files, vtKey, fetchFn, onStep);
      report.virustotal = vt.results;
      report.layers.virustotal = vt.verdict;
      report.verdict = worst(report.verdict, vt.verdict);
      for (const r of vt.results) {
        if (r.malicious) report.findings.push({ level: r.malicious >= 3 ? 'danger' : 'caution', title: `${r.malicious} scanners flagged it`, detail: `VirusTotal: ${r.malicious} of ${r.engines} engines say "${path.posix.basename(r.file)}" is harmful.`, file: r.file });
      }
    } catch (e) { report.layers.virustotal = 'error'; report.vtError = e.message; }
  }

  if (aiKey) {
    onStep('AI is reading the mod…');
    try {
      const ai = await aiReview(modName, rules, files, aiKey, aiModel, fetchFn);
      report.ai = ai;
      report.layers.ai = ai.verdict;
      report.verdict = worst(report.verdict, ai.verdict);
    } catch (e) { report.layers.ai = 'error'; report.aiError = e.message; }
  }
  return report;
}

module.exports = { scan, ruleScan, extractStrings, RANK, worst };
