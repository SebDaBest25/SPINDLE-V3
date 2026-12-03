// Bridge for the hidden streaming window (Mobile mode).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('streamBridge', {
  send: (m) => ipcRenderer.send('stream:send', m),
  on: (fn) => ipcRenderer.on('stream:msg', (_e, m) => fn(m)),
});
