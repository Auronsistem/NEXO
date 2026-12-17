const { contextBridge, ipcRenderer } = require("electron");

const listen = (channel, callback) => {
  if (typeof callback !== "function") return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld("nexoDesktop", {
  isDesktop: true,
  platform: process.platform,
  getState: () => ipcRenderer.invoke("nexo:get-state"),
  getSavedData: () => ipcRenderer.invoke("nexo:get-saved-data"),
  newTab: (url) => ipcRenderer.invoke("nexo:new-tab", url),
  switchTab: (id) => ipcRenderer.invoke("nexo:switch-tab", id),
  closeTab: (id) => ipcRenderer.invoke("nexo:close-tab", id),
  navigate: (url) => ipcRenderer.invoke("nexo:navigate", url),
  goBack: () => ipcRenderer.invoke("nexo:back"),
  goForward: () => ipcRenderer.invoke("nexo:forward"),
  reload: () => ipcRenderer.invoke("nexo:reload"),
  home: () => ipcRenderer.invoke("nexo:home"),
  toggleBookmark: () => ipcRenderer.invoke("nexo:toggle-bookmark"),
  setBookmarks: (items) => ipcRenderer.invoke("nexo:set-bookmarks", items),
  setHistory: (items) => ipcRenderer.invoke("nexo:set-history", items),
  clearHistory: () => ipcRenderer.invoke("nexo:clear-history"),
  openDownload: (id) => ipcRenderer.invoke("nexo:open-download", id),
  setSearchEngine: (engine) => ipcRenderer.invoke("nexo:set-search-engine", engine),
  setBounds: (bounds) => ipcRenderer.send("nexo:set-bounds", bounds),
  onState: (callback) => listen("nexo:state", callback),
  onFocusAddress: (callback) => listen("nexo:focus-address", callback)
});