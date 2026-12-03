// Mod browser: reads the Silksong mod list from Thunderstore (the site most Silksong mods live on).
// Every download still goes through SPINDLE's virus check before it reaches your game.
const path = require('path');
const S = require('./fsSafe');
const { plainText } = require('../src/tagger');

const LIST_URL = 'https://thunderstore.io/c/hollow-knight-silksong/api/v1/package/';
const LOADER = /bepinexpack|^bepinex-/i;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

class Thunderstore {
  constructor({ dataDir, fetchFn = fetch }) {
    this.cacheFile = path.join(dataDir, 'thunderstore-cache.json');
    this.dlDir = path.join(dataDir, 'downloads');
    this.aboutFile = path.join(dataDir, 'thunderstore-about.json'); // what each mod's info page says (plain words)
    this.fetch = fetchFn;
  }

  // Full list, cached for 15 minutes so the app stays fast.
  async list(force = false) {
    const cache = S.readJson(this.cacheFile, null);
    if (!force && cache && Date.now() - cache.at < 15 * 60 * 1000) return this.withAbout(cache.items);
    const r = await this.fetch(LIST_URL, { headers: { accept: 'application/json' } });
    if (!r.ok) {
      if (cache) return this.withAbout(cache.items); // offline: use the last list we had
      throw new Error('Could not reach Thunderstore. Check your internet.');
    }
    const raw = await r.json();
    const items = raw
      .filter((p) => !p.is_deprecated && !LOADER.test(p.full_name) && p.versions && p.versions.length)
      .map((p) => {
        const v = p.versions[0];
        return {
          id: slug(`${p.owner}-${p.name}`),
          fullName: p.full_name,
          name: p.name.replace(/_/g, ' '),
          owner: p.owner,
          version: v.version_number,
          description: v.description || '',
          icon: v.icon || '',
          downloads: p.versions.reduce((n, x) => n + (x.downloads || 0), 0),
          rating: p.rating_score || 0,
          updated: Date.parse(p.date_updated) || 0,
          categories: (p.categories || []).filter((c) => !/mods?$/i.test(c)),
          dependencies: (v.dependencies || []).filter((d) => !LOADER.test(d)),
          url: v.download_url,
          page: p.package_url,
          size: v.file_size || 0,
          nsfw: !!p.has_nsfw_content,
        };
      })
      .filter((m) => !m.nsfw);
    S.atomicWriteJson(this.cacheFile, { at: Date.now(), items });
    return this.withAbout(items);
  }

  // Add the saved info-page text to each mod, so the app can tag and search by what a mod really does.
  withAbout(items) {
    const about = S.readJson(this.aboutFile, {});
    return items.map((m) => ({ ...m, about: about[`${m.fullName}@${m.version}`] || '' }));
  }

  // Read the info pages of the most popular mods in the background (a few at a time, saved for next time).
  learn({ limit = 160, parallel = 3, also = [], onBatch } = {}) {
    if (this.learning) return this.learning;
    this.learning = (async () => {
      const items = await this.list();
      const about = S.readJson(this.aboutFile, {});
      const want = new Set(also.map((x) => String(x).toLowerCase()));
      const todo = items
        .filter((m) => !(`${m.fullName}@${m.version}` in about))
        .sort((a, b) => (want.has(b.fullName.toLowerCase()) - want.has(a.fullName.toLowerCase())) || b.downloads - a.downloads)
        .slice(0, limit);
      let done = 0;
      const next = async () => {
        while (todo.length) {
          const m = todo.shift();
          let text = '';
          try { text = plainText(await this.readme(m.fullName, m.version)).slice(0, 2500); } catch {}
          about[`${m.fullName}@${m.version}`] = text;
          if (++done % 15 === 0) { S.atomicWriteJson(this.aboutFile, about); if (onBatch) onBatch(done); }
        }
      };
      await Promise.all(Array.from({ length: parallel }, next));
      // Forget pages of old versions so the file stays small.
      const live = new Set(items.map((m) => `${m.fullName}@${m.version}`));
      for (const k of Object.keys(about)) if (!live.has(k)) delete about[k];
      S.atomicWriteJson(this.aboutFile, about);
      if (onBatch) onBatch(done);
      return done;
    })().finally(() => { this.learning = null; });
    return this.learning;
  }

  async find(fullNameNoVersion) {
    const items = await this.list();
    const want = fullNameNoVersion.toLowerCase();
    return items.find((m) => m.fullName.toLowerCase() === want);
  }

  // Download one mod's .zip. The filename carries owner + name so SPINDLE gives it the right ID.
  async download(item) {
    if (!/^https:\/\/([a-z0-9-]+\.)*thunderstore\.io\//i.test(item.url)) throw new Error('Unexpected download address. Blocked.');
    const r = await this.fetch(item.url);
    if (!r.ok) throw new Error(`Download failed for ${item.name}.`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 300 * 1024 * 1024) throw new Error(`${item.name} is too big.`);
    const file = path.join(S.ensureDir(this.dlDir), `${item.owner}-${item.fullName.split('-').slice(1).join('-')}-${item.version}.zip`.replace(/[^\w.-]/g, '_'));
    S.atomicWrite(file, buf);
    return file;
  }

  // Everything a mod needs, in install order (dependencies first), skipping ones you already have.
  async plan(fullName, haveIds) {
    const items = await this.list();
    const byName = new Map(items.map((m) => [m.fullName.toLowerCase(), m]));
    const order = [], seen = new Set(), missing = [];
    const visit = (fn) => {
      const key = fn.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const m = byName.get(key);
      if (!m) { missing.push(fn); return; }
      for (const d of m.dependencies) visit(d.replace(/-\d+\.\d+\.\d+$/, ''));
      if (!haveIds.has(m.id) || key === fullName.toLowerCase()) order.push(m);
    };
    visit(fullName);
    return { order, missing };
  }

  // Several mods at once (a modpack): one combined list, each mod only once, dependencies first.
  // 'need' = every mod the pack uses (including dependencies), 'order' = only the ones to download.
  async planMany(fullNames, haveIds) {
    const items = await this.list();
    const byName = new Map(items.map((m) => [m.fullName.toLowerCase(), m]));
    const order = [], need = [], seen = new Set(), missing = [];
    const visit = (fn, depth) => {
      const key = String(fn).toLowerCase();
      if (seen.has(key) || depth > 20) return;
      seen.add(key);
      const m = byName.get(key);
      if (!m) { missing.push(fn); return; }
      for (const d of m.dependencies) visit(d.replace(/-\d+\.\d+\.\d+$/, ''), depth + 1);
      need.push(m.id);
      if (!haveIds.has(m.id)) order.push(m);
    };
    for (const fn of fullNames.slice(0, 100)) visit(fn, 0);
    return { order, need, missing };
  }

  // A mod's README (its info page), for the details panel. Cached for this session.
  async readme(fullName, version) {
    this.readmes = this.readmes || new Map();
    const key = `${fullName}@${version}`;
    if (this.readmes.has(key)) return this.readmes.get(key);
    const m = String(fullName).match(/^([A-Za-z0-9_]+)-([A-Za-z0-9_]+)$/);
    if (!m || !/^\d+\.\d+\.\d+$/.test(String(version))) throw new Error('Bad mod name.');
    let markdown = '';
    try {
      const r = await this.fetch(`https://thunderstore.io/api/experimental/package/${m[1]}/${m[2]}/${version}/readme/`, { headers: { accept: 'application/json' } });
      if (r.ok) markdown = String((await r.json()).markdown || '').slice(0, 200000);
    } catch {}
    this.readmes.set(key, markdown);
    return markdown;
  }

  // Which of your mods have a newer version on Thunderstore?
  async updates(installed) {
    const items = await this.list();
    const byId = new Map(items.map((m) => [m.id, m]));
    const newer = (a, b) => {
      const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
      for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
      return false;
    };
    const out = {};
    for (const m of installed) {
      const t = byId.get(m.id);
      if (t && m.version && newer(t.version, m.version)) out[m.id] = { version: t.version, fullName: t.fullName };
    }
    return out;
  }
}

module.exports = { Thunderstore, LIST_URL };
