// SPINDLE mod tagger: works out what a mod does from its name, description,
// Thunderstore categories and its info page (README). Used by the app window and by tests.
(function (root) {
  // Each tag: Thunderstore categories that count strongly, and words that count.
  const TAGS = [
    { key: 'visuals', label: 'Visuals', cats: [], words: /\b(blur|vignette|bloom|lighting|shaders?|filters?|hdr|brightness|particles?|atmosphere|graphics|visuals?|weather|colou?r grading|retextur\w*|textures?|resolution|looks? better|prettier|scenery|backgrounds?|game assets|assets?|effects)\b/g },
    { key: 'skins', label: 'Skins', cats: [], words: /\b(skins?|sprite ?packs?|sprites|replaces? hornet|hornet'?s? (look|appearance|cloak|outfit|colou?r)|recolou?r\w*|cloak colou?r|outfits?|costumes?|reskin\w*)\b/g },
    { key: 'qol', label: 'QoL', cats: ['utility', 'accessibility', 'quality of life'], words: /\b(quality of life|qol|skip(pable)? (the )?(cutscenes?|intros?)|faster|quicker|convenien\w*|pause menu|menu option|counters?|tracker|hud|keybinds?|rebind\w*|controller|gamepad|health ?bars?|damage numbers|config\w*|return to (the )?bench|bench(es)?|keys?|recently obtained|on-?screen|counts?|menus?)\b/g },
    { key: 'maps', label: 'Maps & travel', cats: [], words: /\b(maps?|map pins?|pins|teleport\w*|warp\w*|fast travel|bellway|compass|explore (the )?(world|map|pharloom)|waypoints?|travel)\b/g },
    { key: 'moves', label: 'New moves', cats: ['custom tools', 'custom crests'], words: /\b(crests?|needle (arts?|strikes?)|new (tools?|moves?|attacks?|abilit\w*|skills?)|abilit(y|ies)|combos?|parry\w*|silk (skills?|arts?)|level(ling|ing)?[ -]?up|rpg|float|dash|synerg\w*|strengthens?|stronger)\b/g },
    { key: 'bosses', label: 'Bosses', cats: ['boss'], words: /\b(boss(es)?|fights?|rematch\w*|boss rush|godhome|pantheon|arenas?|phases?)\b/g },
    { key: 'harder', label: 'Challenge', cats: [], words: /\b(harder|difficult\w*|master mode|steel soul|challeng\w*|double enemies|buff(s|ed)? (the )?\w+|brutal|hard mode|no[ -]hit|tougher|more damage|hard enough|randomi[sz]\w*|gauntlets?)\b/g },
    { key: 'easier', label: 'Easier', cats: [], words: /\b(easier|easy mode|infinite|invincib\w*|double (silk|rosar\w*)|god ?mode|cheats?|unlock(s|ed)? (all|every)|refill\w*|replenish\w*|never (permanently )?los\w*|damage reduction|checkpoints?|free (compass|equip)|(all|every) \w+ (to be )?unlock\w*|costs? 0|without needing)\b/g },
    { key: 'content', label: 'New content', cats: ['expansion'], words: /\b(new (areas?|rooms?|levels\b|quests?|story|zones?|npcs?|characters?|content|kingdom)|expansions?|custom levels?|level editor|campaign|playable character|play as|control (the )?(little )?knight|exclusive (game )?content|kingdoms?)\b/g },
    { key: 'audio', label: 'Audio', cats: ['audio'], words: /\b(music|soundtracks?|ost|sounds?|sound effects?|audio|voices?|sings?|singing|sing along|sherma'?s? bell)\b/g },
    { key: 'multiplayer', label: 'Multiplayer', cats: [], words: /\b(multiplayer|co-?op|ssmp|online|pvp|split ?screen|with friends|join (your|their) (game|world)|host (a )?games?)\b/g },
    { key: 'fun', label: 'Just for fun', cats: [], words: /\b(meme|joke|silly|funny|pet(ting)?|slap\w*|faah|for fun|chaos|chicken|dies)\b/g },
    { key: 'libraries', label: 'Libraries', cats: ['libraries'], words: /\b(librar(y|ies)|api (for|to)|framework|dependenc\w*|helper functions?|preloader|patcher|for (other )?mods|mod developers|modders)\b/g },
    { key: 'devtools', label: 'Dev tools', cats: [], words: /\b(debug\w*|unity explorer|inspector|fsms?|animation clip|dev(eloper)? tools?|savestates?)\b/g },
  ];

  // Strip a README down to readable words: no code, links, pictures or install steps.
  function plainText(md) {
    return String(md || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/<img[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, ' ')
      // Install / changelog sections talk about BepInEx, folders and versions, not about the mod.
      .replace(/#+\s*(install\w*|how to install|changelog|change log|credits|thanks|license|building|compil\w*)[\s\S]*?(?=\n#|$)/gi, ' ')
      .replace(/[#>*_|~-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function clean(text) {
    // "Silksong" and "Hollow Knight" are in almost every mod and contain words like "song".
    return ` ${String(text || '').toLowerCase().replace(/hollow knight:?\s*silksong|silksong|hollow knight|team cherry/g, ' ')} `;
  }
  const count = (re, text) => { re.lastIndex = 0; let n = 0; while (re.exec(text) && n < 6) n++; return n; };

  // Returns tags best-first, e.g. ['bosses', 'harder']. At most 4.
  function tagMod(m) {
    const cats = (m.categories || []).map((c) => String(c).toLowerCase().replace(/\(deprecated category\)\s*/, '').trim());
    const name = clean(String(m.name || '').replace(/[_-]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'));
    const desc = clean(m.description);
    const about = clean(String(m.about || '').slice(0, 2500));
    const scores = [];
    for (const t of TAGS) {
      let s = 0;
      if (t.cats.some((c) => cats.includes(c))) s += 4;
      if (t.key === 'skins' && cats.includes('cosmetic')) s += /skin|sprite|cloak|replaces? hornet|hornet'?s? (appearance|look)/.test(name + desc) ? 3 : 1;
      if (t.key === 'visuals' && cats.includes('cosmetic')) s += /skin|sprite|replaces hornet/.test(name + desc) ? 0 : 2;
      s += count(t.words, name) * 4 + count(t.words, desc) * 3 + Math.min(count(t.words, about), 4);
      if (s >= 3) scores.push([t.key, s]);
    }
    scores.sort((a, b) => b[1] - a[1]);
    // Keep only tags that are close to the strongest one, so passing mentions don't count.
    const top = scores.length ? scores[0][1] : 0;
    let keys = scores.filter((x) => x[1] >= top * 0.4).map((x) => x[0]);
    // A library is a library: it doesn't belong in the player-facing tabs.
    if (cats.includes('libraries') || (keys[0] === 'libraries' && !keys.includes('skins'))) keys = ['libraries', ...keys.filter((k) => k === 'devtools')];
    if (keys[0] === 'devtools') keys = keys.filter((k) => k === 'devtools' || k === 'libraries');
    return keys.slice(0, 4);
  }

  const aiMade = (m) => (m.categories || []).some((c) => /ai generated/i.test(c));
  const api = { TAGS, tagMod, plainText, aiMade, labelOf: (k) => (TAGS.find((t) => t.key === k) || {}).label || k };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpindleTagger = api;
})(typeof window !== 'undefined' ? window : globalThis);
