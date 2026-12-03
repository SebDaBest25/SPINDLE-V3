// Preview data, used ONLY when SPINDLE is opened in a normal web browser (for screenshots).
// The real app never loads any of this.
if (!window.spindle) {
  const now = Date.now();
  const h = 3600000;
  const scan = (verdict, extra = {}) => ({
    scannedAt: now - 2 * h, verdict, tags: [], hashes: [],
    layers: { rules: verdict === 'danger' ? 'danger' : verdict, virustotal: verdict === 'danger' ? 'danger' : 'clean', ai: verdict },
    findings: [], ...extra,
  });
  const mod = (id, name, version, desc, verdict, extra = {}) => ({
    id, name, author: 'preview', version, description: desc, website: '', dependencies: [], fileName: `${id}.zip`,
    size: 184000, added: now - 30 * h, updated: now - 30 * h, deploy: [{ kind: 'plugin', rel: `${id}.dll` }],
    steamOnly: false, userOverride: false, note: '', quarantined: false, scan: scan(verdict), ...extra,
  });
  const sid = (o, n) => `${o}-${n}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  // Preview store: the trusted mods, with download counts from Thunderstore (Dec 2026).
  const STORE = [['cometcake575','Architect',257967,'Architect'],['silksong_modding','ModMenu',210673,'ModMenu'],['XiaohaiMod','ShowDamage_HealthBar',168413,'ShowDamage'],['BatAtVideoGames','CrestWheel',15576,'CrestWheel'],['jakobhellermann','BepInExConfigurationManager',74884,'BepInExConfigurationManager'],['alexkiri','BackgroundBlurImproved',10831,'BackgroundBlurImproved','Cosmetic'],['SilksongSkinCreators','Stitchwork',32945,'Stitchwork','Cosmetic'],['Bigfootmech','Silksong_Remove_Atmosphere_Aka_Myopia_Filter',18000,''],['MorningRain','NightmareHornet',26712,'NightmareHornet','Cosmetic'],['Michael4d45','HornetCloakColor',17090,'HornetCloakColor','Cosmetic'],['Dalias','OriSkinForHornet',7138,'OriSkinForHornet','Cosmetic'],['SSMP','SSMP',70510,'SSMP'],
    ['Vitaxses','QoL',50353,'QoL'],['x753','FreeCompass',48866,'FreeCompass'],['DemoJameson','Return_to_Bench',16921,'Return_to_Bench'],['jakobhellermann','MapWarp',9244,'MapWarp'],['flibber','RecentItemsDisplay',15271,'RecentItemsDisplay'],['DemoJameson','ScreenshotMarker',2301,'ScreenshotMarker'],['capitalists','GamepadUISwitcher',2208,'GamepadUISwitcher'],['DemoJameson','Make_Float_Great_Again',2381,'Make_Float_Great_Again'],['BlueRaja','rosaries_never_permanently_lost',26559,'rosaries_never_permanently_lost'],['Kokomi','Silken_Impact',17627,'Silken_Impact'],
    ['NarrowsProjects','ReplenishTools',2204,'ReplenishTools'],['BlueRaja','double_silk',27578,'double_silk'],['jadedbay','NeedleArts',6544,'NeedleArts'],['danielstegink','NeedolinArsenal',5252,'NeedolinArsenal'],['danielstegink','SilkAndSong',11648,'SilkAndSong'],['Clazex','BetterReaper',5855,'BetterReaper'],['Cmdpro','CrossStitchMadness',6710,'CrossStitchMadness'],['Esper89','PlasteelSoul',6280,'PlasteelSoul'],['Ruttie','PetDatDawg',9488,'PetDatDawg'],
    ['chunniunai','Radiance',13642,'Radiance'],['Samihamer1','LostAndChained',6971,'LostAndChained'],['MicheliniDev','KarmelitaPrime',7222,'KarmelitaPrime'],['CC_Collection','WhiteKnightLace',2836,'WhiteKnightLace'],['adwamogus','DoubleEnemiesMod',11824,'DoubleEnemiesMod'],['spacemonkeyy','MasterMode',2057,'MasterMode'],['Norrie_Boy','Pharlooms_Glory',18933,'Pharlooms_Glory','Cosmetic'],['Maskedcreeper10_RYS','MetalOST',3372,'MetalOST','Audio'],['Syncinfl0ow','HornetSings',12096,'HornetSings','Audio']];
  const lib = (o, n, v) => ({ id: sid(o, n), name: n.replace(/_/g, ' '), author: o, version: v || '1.0.0', description: 'Added from Thunderstore.', website: '', dependencies: [], fileName: `${o}-${n}.zip`,
    size: 184000, added: now - 30 * h, updated: now - 30 * h, deploy: [], steamOnly: false, userOverride: false, note: '', quarantined: false, scan: scan('clean') });
  const VPLUS = [['Vitaxses','QoL'],['x753','FreeCompass'],['DemoJameson','Return_to_Bench'],['BlueRaja','rosaries_never_permanently_lost'],['flibber','RecentItemsDisplay'],['silksong_modding','ModMenu'],['jakobhellermann','BepInExConfigurationManager']];
  const BOSS = [['chunniunai','Radiance'],['Samihamer1','LostAndChained'],['MicheliniDev','KarmelitaPrime'],['CC_Collection','WhiteKnightLace'],['XiaohaiMod','ShowDamage_HealthBar']];
  const HARD = [['spacemonkeyy','MasterMode'],['adwamogus','DoubleEnemiesMod'],['XiaohaiMod','ShowDamage_HealthBar']];
  const mods = [
    mod('example-map', 'Example Map Mod', '1.4.0', 'Preview row: this is where your mod’s description shows.', 'clean', {
      scan: scan('clean', { ai: { verdict: 'clean', summary: 'This looks like a normal map mod. It only changes how the in-game map draws pins and does nothing outside the game.', reasons: ['Uses Harmony to patch the map screen', 'No internet, no file access outside the game'] } }),
    }),
    mod('example-timer', 'Example Timer', '2.0.1', 'Preview row: a second example so you can see the list.', 'clean'),
    mod('example-arena', 'Example Arena', '0.9.0', 'Preview row: a mod that got a “check this” result.', 'caution', {
      steamOnly: true,
      scan: scan('caution', { tags: ['Uses the internet', 'Needs Steam'], findings: [{ level: 'caution', title: 'Downloads things', detail: 'Downloads or uploads files. Fine for update checks, risky otherwise.', file: 'Arena.dll' }],
        ai: { verdict: 'caution', summary: 'Mostly a normal arena mod, but it downloads a file from the internet when it starts. Probably an update check, still worth knowing.', reasons: ['Downloads a text file on start'] } }),
    }),
    mod('example-blocked', 'Example Blocked Mod', '', 'Preview row: what a blocked mod looks like.', 'danger', {
      quarantined: true,
      scan: scan('danger', { findings: [
        { level: 'danger', title: 'Reaches outside the game', detail: 'Example finding for the preview.', file: 'Blocked.dll' },
      ], ai: { verdict: 'danger', summary: 'Example: this is not a real game mod, and it tries to read files that have nothing to do with Silksong.', reasons: ['No game code at all', 'Reads files outside the game'] } }),
    }),
  ];
  const seen = new Set(mods.map((m) => m.id));
  for (const [o, n] of [...VPLUS, ...BOSS, ...HARD]) if (!seen.has(sid(o, n))) { seen.add(sid(o, n)); mods.push(lib(o, n)); }
  const backups = [
    { id: 'b1', created: now - 1.2 * h, reason: 'before-modded-run', label: '', pinned: false, size: 412000 },
    { id: 'b2', created: now - 26 * h, reason: 'manual', label: 'Before final boss', pinned: true, size: 409000 },
    { id: 'b3', created: now - 50 * h, reason: 'after-modded-run', label: '', pinned: false, size: 398000 },
  ];
  const state = {
    settings: { keep: 25, skippedSignIn: false, reduceMotion: false },
    keys: { vtKey: true, aiKey: true, steamKey: false, msClientId: true },
    accounts: {},
    game: { found: true, source: 'gamepass', folder: 'C:\\XboxGames\\Hollow Knight- Silksong\\Content', bepinex: true },
    loader: { installed: true, enabled: false, managedBySpindle: true, installedAt: now - 30 * h },
    saves: { found: true, source: 'gamepass', folder: 'C:\\Users\\Seb\\AppData\\Local\\Packages\\…\\wgs', fileCount: 6, totalSize: 412000, slots: [], backups },
    canSwap: false,
    mods,
    profiles: { active: 'vanilla', list: [
      { id: 'default', name: 'Default', color: '#c32a3a', mods: ['example-map', 'example-timer'], separateSaves: true, saveSlot: 'modded', saveInfo: { files: 0 } },
      { id: 'vanilla', name: 'Vanilla+', desc: 'The normal game, just smoother. Faster menus, a free compass, a bench button and more.', premade: 'vanilla-plus', color: '#8fbf8a', mods: VPLUS.map(([o, n]) => sid(o, n)), separateSaves: true, saveSlot: 'vanilla', saveInfo: { files: 4, last: now - 3 * h } },
      { id: 'boss', name: 'Boss Rush', desc: 'New and harder boss fights, with health bars so you can see your damage.', premade: 'boss-rush', color: '#d8a657', mods: BOSS.map(([o, n]) => sid(o, n)), separateSaves: true, saveSlot: 'boss', saveInfo: { files: 2, last: now - 28 * h } },
      { id: 'hard', name: 'My hard mode', desc: 'Master Mode and double enemies. Do not touch my main save!', color: '#a68bd1', mods: HARD.map(([o, n]) => sid(o, n)), separateSaves: true, saveSlot: 'hard', saveInfo: { files: 0 } },
    ] },
    problems: [],
    session: { running: false, mode: null },
    trashSize: 1240000,
    stats: { profiles: { default: { ms: 26 * 3600000 + 14 * 60000, runs: 41 }, vanilla: { ms: 12 * 3600000 + 40 * 60000, runs: 9 }, boss: { ms: 3 * 3600000 + 5 * 60000, runs: 14 } }, total: 42 * 3600000 },
    platform: 'win32', oneDrive: 'C:\\Users\\Seb\\OneDrive',
    pad: { on: true, phones: 1, watching: 1, names: ['iPhone'], gameRunning: true, canPress: true, qr: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="M2,2h1v1h-1zM3,2h1v1h-1zM4,2h1v1h-1zM5,2h1v1h-1zM6,2h1v1h-1zM7,2h1v1h-1zM8,2h1v1h-1zM10,2h1v1h-1zM11,2h1v1h-1zM15,2h1v1h-1zM16,2h1v1h-1zM17,2h1v1h-1zM19,2h1v1h-1zM22,2h1v1h-1zM24,2h1v1h-1zM25,2h1v1h-1zM26,2h1v1h-1zM27,2h1v1h-1zM28,2h1v1h-1zM29,2h1v1h-1zM30,2h1v1h-1zM2,3h1v1h-1zM8,3h1v1h-1zM10,3h1v1h-1zM11,3h1v1h-1zM15,3h1v1h-1zM16,3h1v1h-1zM17,3h1v1h-1zM19,3h1v1h-1zM21,3h1v1h-1zM24,3h1v1h-1zM30,3h1v1h-1zM2,4h1v1h-1zM4,4h1v1h-1zM5,4h1v1h-1zM6,4h1v1h-1zM8,4h1v1h-1zM10,4h1v1h-1zM11,4h1v1h-1zM12,4h1v1h-1zM14,4h1v1h-1zM15,4h1v1h-1zM16,4h1v1h-1zM24,4h1v1h-1zM26,4h1v1h-1zM27,4h1v1h-1zM28,4h1v1h-1zM30,4h1v1h-1zM2,5h1v1h-1zM4,5h1v1h-1zM5,5h1v1h-1zM6,5h1v1h-1zM8,5h1v1h-1zM11,5h1v1h-1zM12,5h1v1h-1zM14,5h1v1h-1zM16,5h1v1h-1zM17,5h1v1h-1zM18,5h1v1h-1zM19,5h1v1h-1zM20,5h1v1h-1zM24,5h1v1h-1zM26,5h1v1h-1zM27,5h1v1h-1zM28,5h1v1h-1zM30,5h1v1h-1zM2,6h1v1h-1zM4,6h1v1h-1zM5,6h1v1h-1zM6,6h1v1h-1zM8,6h1v1h-1zM10,6h1v1h-1zM12,6h1v1h-1zM14,6h1v1h-1zM15,6h1v1h-1zM17,6h1v1h-1zM19,6h1v1h-1zM21,6h1v1h-1zM22,6h1v1h-1zM24,6h1v1h-1zM26,6h1v1h-1zM27,6h1v1h-1zM28,6h1v1h-1zM30,6h1v1h-1zM2,7h1v1h-1zM8,7h1v1h-1zM13,7h1v1h-1zM14,7h1v1h-1zM15,7h1v1h-1zM16,7h1v1h-1zM22,7h1v1h-1zM24,7h1v1h-1zM30,7h1v1h-1zM2,8h1v1h-1zM3,8h1v1h-1zM4,8h1v1h-1zM5,8h1v1h-1zM6,8h1v1h-1zM7,8h1v1h-1zM8,8h1v1h-1zM10,8h1v1h-1zM12,8h1v1h-1zM14,8h1v1h-1zM16,8h1v1h-1zM18,8h1v1h-1zM20,8h1v1h-1zM22,8h1v1h-1zM24,8h1v1h-1zM25,8h1v1h-1zM26,8h1v1h-1zM27,8h1v1h-1zM28,8h1v1h-1zM29,8h1v1h-1zM30,8h1v1h-1zM11,9h1v1h-1zM13,9h1v1h-1zM14,9h1v1h-1zM16,9h1v1h-1zM17,9h1v1h-1zM18,9h1v1h-1zM2,10h1v1h-1zM5,10h1v1h-1zM6,10h1v1h-1zM7,10h1v1h-1zM8,10h1v1h-1zM9,10h1v1h-1zM10,10h1v1h-1zM11,10h1v1h-1zM12,10h1v1h-1zM14,10h1v1h-1zM15,10h1v1h-1zM16,10h1v1h-1zM17,10h1v1h-1zM19,10h1v1h-1zM20,10h1v1h-1zM21,10h1v1h-1zM22,10h1v1h-1zM23,10h1v1h-1zM26,10h1v1h-1zM28,10h1v1h-1zM29,10h1v1h-1zM30,10h1v1h-1zM2,11h1v1h-1zM3,11h1v1h-1zM9,11h1v1h-1zM10,11h1v1h-1zM11,11h1v1h-1zM14,11h1v1h-1zM16,11h1v1h-1zM17,11h1v1h-1zM19,11h1v1h-1zM20,11h1v1h-1zM21,11h1v1h-1zM22,11h1v1h-1zM23,11h1v1h-1zM26,11h1v1h-1zM28,11h1v1h-1zM29,11h1v1h-1zM6,12h1v1h-1zM7,12h1v1h-1zM8,12h1v1h-1zM10,12h1v1h-1zM11,12h1v1h-1zM14,12h1v1h-1zM16,12h1v1h-1zM17,12h1v1h-1zM18,12h1v1h-1zM22,12h1v1h-1zM26,12h1v1h-1zM28,12h1v1h-1zM5,13h1v1h-1zM6,13h1v1h-1zM9,13h1v1h-1zM11,13h1v1h-1zM14,13h1v1h-1zM16,13h1v1h-1zM19,13h1v1h-1zM21,13h1v1h-1zM25,13h1v1h-1zM26,13h1v1h-1zM30,13h1v1h-1zM2,14h1v1h-1zM3,14h1v1h-1zM6,14h1v1h-1zM8,14h1v1h-1zM11,14h1v1h-1zM12,14h1v1h-1zM13,14h1v1h-1zM15,14h1v1h-1zM16,14h1v1h-1zM17,14h1v1h-1zM18,14h1v1h-1zM20,14h1v1h-1zM23,14h1v1h-1zM24,14h1v1h-1zM30,14h1v1h-1zM3,15h1v1h-1zM4,15h1v1h-1zM5,15h1v1h-1zM12,15h1v1h-1zM14,15h1v1h-1zM17,15h1v1h-1zM18,15h1v1h-1zM19,15h1v1h-1zM22,15h1v1h-1zM23,15h1v1h-1zM24,15h1v1h-1zM26,15h1v1h-1zM27,15h1v1h-1zM29,15h1v1h-1zM30,15h1v1h-1zM2,16h1v1h-1zM3,16h1v1h-1zM8,16h1v1h-1zM10,16h1v1h-1zM13,16h1v1h-1zM16,16h1v1h-1zM17,16h1v1h-1zM19,16h1v1h-1zM21,16h1v1h-1zM23,16h1v1h-1zM27,16h1v1h-1zM28,16h1v1h-1zM30,16h1v1h-1zM4,17h1v1h-1zM5,17h1v1h-1zM9,17h1v1h-1zM11,17h1v1h-1zM12,17h1v1h-1zM15,17h1v1h-1zM16,17h1v1h-1zM18,17h1v1h-1zM22,17h1v1h-1zM24,17h1v1h-1zM25,17h1v1h-1zM28,17h1v1h-1zM30,17h1v1h-1zM2,18h1v1h-1zM3,18h1v1h-1zM4,18h1v1h-1zM5,18h1v1h-1zM6,18h1v1h-1zM8,18h1v1h-1zM12,18h1v1h-1zM13,18h1v1h-1zM14,18h1v1h-1zM23,18h1v1h-1zM25,18h1v1h-1zM2,19h1v1h-1zM3,19h1v1h-1zM5,19h1v1h-1zM6,19h1v1h-1zM7,19h1v1h-1zM9,19h1v1h-1zM11,19h1v1h-1zM13,19h1v1h-1zM14,19h1v1h-1zM17,19h1v1h-1zM19,19h1v1h-1zM20,19h1v1h-1zM21,19h1v1h-1zM25,19h1v1h-1zM26,19h1v1h-1zM27,19h1v1h-1zM28,19h1v1h-1zM29,19h1v1h-1zM2,20h1v1h-1zM3,20h1v1h-1zM5,20h1v1h-1zM7,20h1v1h-1zM8,20h1v1h-1zM9,20h1v1h-1zM10,20h1v1h-1zM11,20h1v1h-1zM12,20h1v1h-1zM13,20h1v1h-1zM15,20h1v1h-1zM16,20h1v1h-1zM17,20h1v1h-1zM18,20h1v1h-1zM20,20h1v1h-1zM21,20h1v1h-1zM22,20h1v1h-1zM25,20h1v1h-1zM30,20h1v1h-1zM2,21h1v1h-1zM3,21h1v1h-1zM4,21h1v1h-1zM6,21h1v1h-1zM12,21h1v1h-1zM14,21h1v1h-1zM15,21h1v1h-1zM17,21h1v1h-1zM18,21h1v1h-1zM22,21h1v1h-1zM24,21h1v1h-1zM26,21h1v1h-1zM27,21h1v1h-1zM28,21h1v1h-1zM2,22h1v1h-1zM3,22h1v1h-1zM6,22h1v1h-1zM8,22h1v1h-1zM11,22h1v1h-1zM14,22h1v1h-1zM15,22h1v1h-1zM17,22h1v1h-1zM19,22h1v1h-1zM20,22h1v1h-1zM21,22h1v1h-1zM22,22h1v1h-1zM23,22h1v1h-1zM24,22h1v1h-1zM25,22h1v1h-1zM26,22h1v1h-1zM27,22h1v1h-1zM28,22h1v1h-1zM29,22h1v1h-1zM10,23h1v1h-1zM12,23h1v1h-1zM13,23h1v1h-1zM15,23h1v1h-1zM17,23h1v1h-1zM19,23h1v1h-1zM21,23h1v1h-1zM22,23h1v1h-1zM26,23h1v1h-1zM27,23h1v1h-1zM2,24h1v1h-1zM3,24h1v1h-1zM4,24h1v1h-1zM5,24h1v1h-1zM6,24h1v1h-1zM7,24h1v1h-1zM8,24h1v1h-1zM10,24h1v1h-1zM12,24h1v1h-1zM13,24h1v1h-1zM14,24h1v1h-1zM15,24h1v1h-1zM17,24h1v1h-1zM18,24h1v1h-1zM19,24h1v1h-1zM21,24h1v1h-1zM22,24h1v1h-1zM24,24h1v1h-1zM26,24h1v1h-1zM27,24h1v1h-1zM2,25h1v1h-1zM8,25h1v1h-1zM10,25h1v1h-1zM11,25h1v1h-1zM14,25h1v1h-1zM15,25h1v1h-1zM19,25h1v1h-1zM22,25h1v1h-1zM26,25h1v1h-1zM29,25h1v1h-1zM2,26h1v1h-1zM4,26h1v1h-1zM5,26h1v1h-1zM6,26h1v1h-1zM8,26h1v1h-1zM10,26h1v1h-1zM15,26h1v1h-1zM17,26h1v1h-1zM18,26h1v1h-1zM21,26h1v1h-1zM22,26h1v1h-1zM23,26h1v1h-1zM24,26h1v1h-1zM25,26h1v1h-1zM26,26h1v1h-1zM29,26h1v1h-1zM30,26h1v1h-1zM2,27h1v1h-1zM4,27h1v1h-1zM5,27h1v1h-1zM6,27h1v1h-1zM8,27h1v1h-1zM10,27h1v1h-1zM11,27h1v1h-1zM12,27h1v1h-1zM14,27h1v1h-1zM15,27h1v1h-1zM16,27h1v1h-1zM17,27h1v1h-1zM18,27h1v1h-1zM21,27h1v1h-1zM25,27h1v1h-1zM27,27h1v1h-1zM28,27h1v1h-1zM30,27h1v1h-1zM2,28h1v1h-1zM4,28h1v1h-1zM5,28h1v1h-1zM6,28h1v1h-1zM8,28h1v1h-1zM11,28h1v1h-1zM15,28h1v1h-1zM17,28h1v1h-1zM18,28h1v1h-1zM20,28h1v1h-1zM22,28h1v1h-1zM26,28h1v1h-1zM29,28h1v1h-1zM30,28h1v1h-1zM2,29h1v1h-1zM8,29h1v1h-1zM14,29h1v1h-1zM15,29h1v1h-1zM16,29h1v1h-1zM17,29h1v1h-1zM18,29h1v1h-1zM20,29h1v1h-1zM24,29h1v1h-1zM25,29h1v1h-1zM26,29h1v1h-1zM28,29h1v1h-1zM30,29h1v1h-1zM2,30h1v1h-1zM3,30h1v1h-1zM4,30h1v1h-1zM5,30h1v1h-1zM6,30h1v1h-1zM7,30h1v1h-1zM8,30h1v1h-1zM10,30h1v1h-1zM11,30h1v1h-1zM12,30h1v1h-1zM13,30h1v1h-1zM15,30h1v1h-1zM16,30h1v1h-1zM17,30h1v1h-1zM18,30h1v1h-1zM22,30h1v1h-1zM25,30h1v1h-1zM27,30h1v1h-1z" fill="#0b0809"/></svg>` },
    dataDir: 'C:\\Users\\Seb\\AppData\\Roaming\\SPINDLE\\data',
  };
  const q = new URLSearchParams(location.search);
  if (q.get('fresh')) { state.mods = []; state.loader = { installed: false }; state.profiles.list[0].mods = []; state.saves.backups = []; }
  if (q.get('theme')) state.settings.theme = q.get('theme');
  if (q.get('steam')) { state.canSwap = true; state.game.source = 'steam'; }
  if (q.get('pack')) state.openPack = q.get('pack');
  if (q.get('signed')) state.accounts.xbox = { type: 'xbox', name: 'SebSilk', avatar: '' };
  const cfg = { name: 'example.map.cfg', entries: [
    { line: 3, section: 'General', key: 'ShowPins', value: 'true', type: 'Boolean', def: 'true', note: 'Show your pins on the map.' },
    { line: 8, section: 'General', key: 'PinSize', value: '1.0', type: 'Single', def: '1.0', note: 'How big the pins are.' },
    { line: 13, section: 'Colours', key: 'PinColour', value: 'Red', type: 'PinColour', def: 'Red', options: ['Red', 'White', 'Gold'], note: 'Colour of the pins.' },
  ] };
  const log = { found: true, modified: now - 1.2 * h, errors: 1, warnings: 2, lines: [
    '[Message:   BepInEx] BepInEx 5.4.23 - Hollow Knight Silksong',
    '[Info   :   BepInEx] Loading [Example Map Mod 1.4.0]',
    '[Info   :   BepInEx] Loading [Example Timer 2.0.1]',
    '[Warning:Example Timer] Could not find split file, using defaults',
    '[Info   :Example Map Mod] Map pins ready',
    '[Error  :Example Timer] NullReferenceException: Object reference not set to an instance of an object',
    '[Warning:   BepInEx] Plugin took 812 ms to load',
    '[Message:   BepInEx] Chainloader startup complete',
  ] };
  window.mockSpindle = {
    call: async (name, ...a) => {
      if (name === 'state') return { ok: true, ...JSON.parse(JSON.stringify(state)) };
      if (name === 'loader:configs') return { ok: true, list: [{ name: 'example.map.cfg' }, { name: 'example.timer.cfg' }, { name: 'BepInEx.cfg' }] };
      if (name === 'loader:readConfig') return { ok: true, ...cfg };
      if (name === 'loader:log') return { ok: true, ...log };
      if (name === 'mods:icon') return { ok: true, icon: null };
      if (name === 'browse:readme') return { ok: true, markdown: `# ${a[0].split('-').slice(1).join(' ').replace(/_/g, ' ')}\n\n![shot](https://preview.spindle/shot1.png)\n![shot](https://preview.spindle/shot2.png)\n![shot](https://preview.spindle/shot3.png)\n\nThis is a **preview** of a mod's info page. On your PC this shows the mod's real description and photos from Thunderstore.\n\n## Features\n- Works with the latest Silksong update\n- Settings in the in-game Mods menu\n- No gameplay changes\n\n## Install\n1. Click **Get this mod** in SPINDLE\n2. Switch it on\n3. Press **Play modded**\n\n[Source code](https://github.com/)` };
      if (name === 'mods:updates') return { ok: true, updates: { 'example-timer': { version: '2.1.0' } } };
      if (name === 'browse:list') return { ok: true, items: Array.from({ length: 12 }, (_, i) => ({
        id: `store-${i}`, fullName: `Preview-Example_${i}`, name: `Example store mod ${i + 1}`, owner: 'preview', version: `1.${i}.0`,
        description: 'Preview card. Real mods from Thunderstore show here with their own icon and description.', icon: '',
        downloads: 50000 - i * 3700, rating: 40 - i * 3, updated: now - i * h * 20, categories: [], dependencies: i % 3 ? [] : ['Some-Lib-1.0.0'] })).concat(STORE.map(([o,n,d,ic,cat]) => ({ id: sid(o,n), fullName: `${o}-${n}`, name: n.replace(/_/g,' '), owner: o, version: '1.0.0', description: '', icon: ic ? `https://preview.spindle/icon/${ic}.png` : '', page: 'https://thunderstore.io/', size: 412000, downloads: d, rating: 9, updated: now, categories: cat ? [cat] : [], dependencies: [] }))).concat([{ id: 'example-map', fullName: 'preview-Example_Map', name: 'Example Map Mod', owner: 'preview', version: '1.4.0', description: 'Already in your library.', icon: '', downloads: 1200, rating: 4, updated: now, categories: [], dependencies: [] }]) };
      if (name === 'profiles:active') { state.profiles.active = a[0]; return { ok: true }; }
      if (name === 'packs:setMod') { const p = state.profiles.list.find((x) => x.id === a[0]); p.mods = p.mods.filter((x) => x !== a[1]); if (a[2]) p.mods.push(a[1]); return { ok: true }; }
      if (name === 'packs:install') { const ids = a[0].map((fn) => fn.toLowerCase().replace(/[^a-z0-9]+/g, '-')); for (const id of ids) if (!state.mods.some((m) => m.id === id)) { const [o, ...r] = a[0][ids.indexOf(id)].split('-'); state.mods.push(lib(o, r.join('-'))); } const pk = { id: 'new-' + now, name: a[1].name, desc: a[1].desc, color: a[1].color, premade: a[1].premade, mods: ids, separateSaves: true, saveSlot: 'new', saveInfo: { files: 0 } }; state.profiles.list.push(pk); state.profiles.active = pk.id; return { ok: true, pack: pk, results: ids.map((id) => ({ ok: true, mod: state.mods.find((m) => m.id === id) })) }; } { Object.assign(state.settings, a[0]); return { ok: true }; }
      if (name === 'mods:toggle') { const p = state.profiles.list[0]; p.mods = p.mods.filter((x) => x !== a[0]); if (a[1]) p.mods.push(a[0]); return { ok: true }; }
      return { ok: false, error: 'This is a preview. Open SPINDLE on your PC to do this.' };
    },
    minimize() {}, maximize() {}, close() {},
  };
}
