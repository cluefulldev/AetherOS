const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  tabs: (list) => ipcRenderer.send('tabs', list),
  pathOf: (file) => webUtils.getPathForFile(file),
  onMessage: (fn) => ipcRenderer.on('app', (_, message) => fn(message)),
});
