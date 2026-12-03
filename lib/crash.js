// Crash helper: reads the mod loader's log and works out which mod caused trouble.
// Without an AI key it matches error lines to your mods. With one, Claude explains it in plain words.

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

function errorBlocks(lines) {
  const out = [];
  lines.forEach((l, i) => {
    if (/\[(Error|Fatal)\s*:/i.test(l)) out.push({ i, source: (l.match(/\[(?:Error|Fatal)\s*:\s*([^\]]+)\]/i) || [])[1] || '', text: lines.slice(i, i + 6).join('\n') });
  });
  return out;
}

// Match "[Error  :Some Mod]" sources and stack traces to mods you have switched on.
function guess(lines, mods) {
  const blocks = errorBlocks(lines);
  const scores = new Map();
  for (const b of blocks) {
    const src = norm(b.source);
    const body = norm(b.text);
    for (const m of mods) {
      const keys = [norm(m.name), ...m.deploy.filter((d) => /\.dll$/i.test(d.rel)).map((d) => norm(d.rel.split('/').pop().replace(/\.dll$/i, '')))].filter((k) => k.length > 3);
      let s = 0;
      for (const k of keys) { if (src && (src.includes(k) || k.includes(src))) s += 3; else if (body.includes(k)) s += 1; }
      if (s) scores.set(m.id, (scores.get(m.id) || 0) + s);
    }
  }
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id, score]) => ({ id, score }));
  return { errors: blocks.length, suspects: ranked.slice(0, 3), sample: blocks.slice(-8).map((b) => b.text).join('\n---\n').slice(0, 6000) };
}

async function explain(lines, mods, { aiKey, aiModel, fetchFn = fetch }) {
  const g = guess(lines, mods);
  const result = { errors: g.errors, suspects: g.suspects, summary: '', fix: '', ai: false };
  if (!g.errors) { result.summary = 'No errors in the last log. If the game still crashed, it may not be a mod problem.'; return result; }
  const top = g.suspects[0] && mods.find((m) => m.id === g.suspects[0].id);
  result.summary = top ? `The errors point to “${top.name}”.` : 'There are errors, but SPINDLE can’t tell which mod made them.';
  result.fix = top ? `Turn off ${top.name} and play again. If it works, that mod is the problem.` : 'Try Safe mode, then turn mods back on one at a time.';
  if (!aiKey) return result;
  try {
    const prompt = `A player's Hollow Knight: Silksong game (BepInEx mods) had problems. Mods switched on: ${mods.map((m) => `${m.name} (id ${m.id}, v${m.version || '?'})`).join(', ') || 'none'}.
Error lines from the BepInEx log:
${g.sample}

Explain to a teenager in 1-2 short sentences what went wrong, which mod is most likely the cause, and what to do.
Reply ONLY with JSON: {"summary":"...","suspect_id":"<mod id or empty>","fix":"one short step"}`;
    const r = await fetchFn('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': aiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: aiModel, max_tokens: 400, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!r.ok) return result;
    const j = await r.json();
    const m = (j.content || []).map((c) => c.text || '').join('').match(/\{[\s\S]*\}/);
    if (!m) return result;
    const a = JSON.parse(m[0]);
    result.summary = a.summary || result.summary;
    result.fix = a.fix || result.fix;
    if (a.suspect_id && mods.some((x) => x.id === a.suspect_id)) result.suspects = [{ id: a.suspect_id, score: 99 }, ...result.suspects.filter((s) => s.id !== a.suspect_id)];
    result.ai = true;
  } catch {}
  return result;
}

module.exports = { guess, explain };
