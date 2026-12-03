// Safe bridge between the window and the PC. The window can only use these functions.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
const names = [
  'state', 'mods:icon', 'settings:set', 'secrets:set', 'trash:empty', 'open:url', 'open:folder',
  'game:pick', 'loader:install', 'loader:installFile', 'loader:uninstall', 'loader:log', 'loader:configs', 'loader:readConfig', 'loader:writeConfig',
  'mods:import', 'mods:importPaths', 'mods:remove', 'mods:allow', 'mods:rescan', 'mods:toggle', 'mods:note',
  'profiles:create', 'profiles:update', 'profiles:delete', 'profiles:active', 'profiles:code', 'profiles:importCode',
  'packs:install', 'packs:fill', 'packs:create', 'packs:setMod', 'packs:delete', 'packs:play',
  'saves:backup', 'saves:restore', 'saves:pin', 'saves:rename', 'saves:delete', 'saves:verify', 'saves:label', 'saves:copySlot', 'saves:deleteSlot', 'saves:exportSlot', 'saves:importSlot',
  'auth:xbox', 'auth:steam', 'auth:signOut', 'play', 'pad:toggle', 'pad:newCode', 'quick-mobile', 'pad:approve', 'pad:phones', 'pad:forget', 'browse:list', 'browse:install', 'browse:readme', 'mods:updates', 'mods:update', 'crash:explain', 'safe:set', 'saves:cloud', 'saves:cloudOff',
];
const api = {};
for (const n of names) api[n] = call(n);

contextBridge.exposeInMainWorld('spindle', {
  call: (name, ...args) => (api[name] ? api[name](...args) : Promise.resolve({ ok: false, error: 'Unknown action' })),
  minimize: () => ipcRenderer.send('win:min'),
  maximize: () => ipcRenderer.send('win:max'),
  close: () => ipcRenderer.send('win:close'),
  pathOf: (file) => webUtils.getPathForFile(file),
  on: (channel, fn) => {
    if (!['progress', 'state-changed', 'notice', 'approve', 'approve-gone', 'store-learned'].includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => fn(data));
  },
});
