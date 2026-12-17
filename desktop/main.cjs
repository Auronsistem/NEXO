const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  dialog,
  shell
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const HOME_URL = "https://duckduckgo.com/";
const SEARCH_ENGINES = new Set(["duckduckgo", "google", "bing", "brave"]);

let mainWindow = null;
let browserSession = null;
let tabs = new Map();
let activeTabId = null;
let nextTabNumber = 1;
let lastPageBounds = { x: 0, y: 0, width: 0, height: 0 };
let store = {
  history: [],
  bookmarks: [],
  downloads: [],
  settings: { searchEngine: "duckduckgo" }
};

function storePath() {
  return path.join(app.getPath("userData"), "nexo-data.json");
}

function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath(), "utf8"));
    store = {
      history: Array.isArray(parsed.history) ? parsed.history : [],
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      downloads: Array.isArray(parsed.downloads) ? parsed.downloads : [],
      settings: {
        searchEngine: SEARCH_ENGINES.has(parsed.settings && parsed.settings.searchEngine)
          ? parsed.settings.searchEngine
          : "duckduckgo"
      }
    };
  } catch {
    // First launch: the empty local profile is expected.
  }
}

function saveStore() {
  try {
    const target = storePath();
    const temporary = target + ".tmp";
    fs.writeFileSync(temporary, JSON.stringify(store, null, 2), "utf8");
    fs.renameSync(temporary, target);
  } catch (error) {
    console.error("NEXO: no se pudieron guardar los datos locales:", error.message);
  }
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(String(value));
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeTarget(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  if (/^(javascript:|data:|file:|vbscript:)/i.test(raw)) return null;

  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    const looksLikeHost =
      /^localhost(:\d+)?(\/|$)/i.test(candidate) ||
      /^([\w-]+\.)+[a-z]{2,}(:\d+)?(\/|$)/i.test(candidate);
    if (looksLikeHost) {
      candidate = "https://" + candidate;
    } else {
      candidate = "https://duckduckgo.com/?q=" + encodeURIComponent(raw);
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function safeTitle(value) {
  return String(value || "").slice(0, 300);
}

function publicTab(tab) {
  const wc = tab.view.webContents;
  const canGoBack = !wc.isDestroyed() && wc.navigationHistory.canGoBack();
  const canGoForward = !wc.isDestroyed() && wc.navigationHistory.canGoForward();
  return {
    id: tab.id,
    title: tab.title || "Nueva pestaña",
    url: tab.url || "",
    loading: Boolean(tab.loading),
    canGoBack,
    canGoForward,
    bookmarked: Boolean(tab.url && store.bookmarks.some((entry) => entry.url === tab.url))
  };
}

function getState() {
  return {
    tabs: Array.from(tabs.values()).map(publicTab),
    activeTabId,
    history: store.history,
    bookmarks: store.bookmarks,
    downloads: store.downloads,
    settings: store.settings
  };
}

function sendState() {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send("nexo:state", getState());
  }
}

function toggleBookmarkForTab(tab) {
  if (!tab || !isHttpUrl(tab.url)) return false;
  const existing = store.bookmarks.find((entry) => entry.url === tab.url);
  if (existing) {
    store.bookmarks = store.bookmarks.filter((entry) => entry.url !== tab.url);
    saveStore();
    sendState();
    return { saved: false, url: tab.url };
  }
  store.bookmarks.unshift({
    id: randomUUID(),
    url: tab.url,
    title: safeTitle(tab.title || tab.url),
    createdAt: Date.now()
  });
  saveStore();
  sendState();
  return { saved: true, url: tab.url };
}

function recordHistory(tab) {
  if (!tab.url || !isHttpUrl(tab.url)) return;
  const entry = {
    id: randomUUID(),
    url: tab.url,
    title: safeTitle(tab.title || tab.url),
    visitedAt: Date.now()
  };
  store.history.unshift(entry);
  store.history = store.history.slice(0, 2000);
  saveStore();
}

function detachTabView(tab) {
  if (!tab || !tab.attached || !mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.contentView.removeChildView(tab.view);
  } catch {
    // The window can be closing while a tab is being removed.
  }
  tab.attached = false;
}

function layoutActiveView() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  for (const tab of tabs.values()) {
    if (tab.id !== activeTabId) detachTabView(tab);
  }

  const active = tabs.get(activeTabId);
  if (!active || !active.url || active.view.webContents.isDestroyed()) {
    if (active) detachTabView(active);
    return;
  }

  const bounds = lastPageBounds;
  if (bounds.width < 1 || bounds.height < 1) return;

  if (!active.attached) {
    mainWindow.contentView.addChildView(active.view);
    active.attached = true;
  }
  active.view.setBounds(bounds);
}

function createTab(initialUrl = "", activate = true) {
  const id = "tab-" + nextTabNumber++;
  const view = new WebContentsView({
    webPreferences: {
      partition: "persist:nexo",
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: true
    }
  });

  const tab = {
    id,
    view,
    title: "Nueva pestaña",
    url: "",
    loading: false,
    attached: false
  };
  tabs.set(id, tab);

  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    const safeUrl = normalizeTarget(url);
    if (safeUrl) createTab(safeUrl, true);
    return { action: "deny" };
  });

  wc.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = String(input.key || "").toLowerCase();
    const command = process.platform === "darwin" ? input.meta : input.control;

    if (input.alt && key === "arrowleft") {
      event.preventDefault();
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      return;
    }
    if (input.alt && key === "arrowright") {
      event.preventDefault();
      if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
      return;
    }
    if (!command) return;

    if (key === "t") {
      event.preventDefault();
      createTab("", true);
    } else if (key === "w") {
      event.preventDefault();
      closeTab(tab.id);
    } else if (key === "l") {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("nexo:focus-address");
    } else if (key === "r") {
      event.preventDefault();
      wc.reload();
    } else if (key === "d") {
      event.preventDefault();
      toggleBookmarkForTab(tab);
    } else if (key === "tab") {
      event.preventDefault();
      const ids = Array.from(tabs.keys());
      if (ids.length > 1) {
        const index = ids.indexOf(activeTabId);
        const offset = input.shift ? -1 : 1;
        const next = ids[(index + offset + ids.length) % ids.length];
        switchTab(next);
      }
    }
  });

  wc.on("will-navigate", (event, url) => {
    if (!isHttpUrl(url)) event.preventDefault();
  });

  wc.on("will-redirect", (event, url) => {
    if (!isHttpUrl(url)) event.preventDefault();
  });

  wc.on("did-start-loading", () => {
    tab.loading = true;
    sendState();
  });

  wc.on("did-stop-loading", () => {
    tab.loading = false;
    try {
      tab.title = safeTitle(wc.getTitle()) || tab.title;
      tab.url = isHttpUrl(wc.getURL()) ? wc.getURL() : tab.url;
    } catch {
      // A navigation may have been cancelled.
    }
    sendState();
  });

  wc.on("page-title-updated", (event, title) => {
    event.preventDefault();
    tab.title = safeTitle(title) || "Nueva pestaña";
    sendState();
  });

  wc.on("did-navigate", (_event, url) => {
    if (!isHttpUrl(url)) return;
    tab.url = url;
    tab.title = safeTitle(wc.getTitle()) || url;
    recordHistory(tab);
    sendState();
  });

  wc.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (!isMainFrame || !isHttpUrl(url)) return;
    tab.url = url;
    sendState();
  });

  wc.on("did-fail-load", (_event, errorCode, description, validatedURL, isMainFrame) => {
    if (isMainFrame && errorCode !== -3) {
      tab.loading = false;
      tab.title = "No se pudo cargar la página";
      console.warn("NEXO navigation:", errorCode, description, validatedURL);
      sendState();
    }
  });

  wc.on("render-process-gone", () => {
    tab.loading = false;
    tab.title = "La pestaña se reinició";
    sendState();
  });

  if (activate) activeTabId = id;
  if (initialUrl) {
    const target = normalizeTarget(initialUrl);
    if (target) {
      tab.url = target;
      tab.title = target;
      wc.loadURL(target).catch((error) => {
        console.warn("NEXO loadURL:", error.message);
      });
    }
  }

  layoutActiveView();
  sendState();
  return id;
}

function switchTab(id) {
  if (!tabs.has(id)) return false;
  activeTabId = id;
  layoutActiveView();
  sendState();
  return true;
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return false;

  const wasActive = activeTabId === id;
  detachTabView(tab);
  tabs.delete(id);

  if (!tab.view.webContents.isDestroyed()) {
    tab.view.webContents.close();
  }

  if (wasActive) {
    const remaining = Array.from(tabs.keys());
    activeTabId = remaining.length ? remaining[remaining.length - 1] : null;
  }

  if (!tabs.size) createTab("", true);
  else layoutActiveView();

  sendState();
  return true;
}

function activeTab() {
  return tabs.get(activeTabId) || null;
}

function navigateActive(raw) {
  const tab = activeTab();
  if (!tab) return false;
  const target = normalizeTarget(raw);
  if (!target) return false;

  tab.url = target;
  tab.title = target;
  tab.loading = true;
  layoutActiveView();
  sendState();
  tab.view.webContents.loadURL(target).catch((error) => {
    tab.loading = false;
    console.warn("NEXO navigate:", error.message);
    sendState();
  });
  return true;
}

function goHome() {
  const tab = activeTab();
  if (!tab) return;
  tab.url = "";
  tab.title = "Nueva pestaña";
  tab.loading = false;
  detachTabView(tab);
  sendState();
}

function setupBrowserSession() {
  browserSession = session.fromPartition("persist:nexo");

  browserSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const origin = (details && details.requestingUrl) || webContents.getURL();
    if (!/^https:\/\//i.test(origin) || !mainWindow || mainWindow.isDestroyed()) {
      callback(false);
      return;
    }

    const labels = {
      media: "cámara o micrófono",
      geolocation: "ubicación",
      notifications: "notificaciones",
      "clipboard-read": "portapapeles"
    };
    if (!Object.prototype.hasOwnProperty.call(labels, permission)) {
      callback(false);
      return;
    }

    let hostname = "este sitio";
    try { hostname = new URL(origin).hostname; } catch {}
    dialog.showMessageBox(mainWindow, {
      type: "question",
      title: "Permiso solicitado",
      message: hostname + " solicita acceso a " + labels[permission] + ".",
      detail: "Puedes bloquearlo y seguir navegando.",
      buttons: ["Permitir", "Bloquear"],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    }).then((result) => callback(result.response === 0)).catch(() => callback(false));
  });

  browserSession.on("will-download", (_event, item) => {
    const originalName = item.getFilename() || "archivo";
    const safeName = path.basename(originalName).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").slice(0, 160) || "archivo";
    const downloadsFolder = app.getPath("downloads");
    const extension = path.extname(safeName);
    const base = path.basename(safeName, extension);
    let candidate = path.join(downloadsFolder, safeName);
    let suffix = 1;
    while (fs.existsSync(candidate)) {
      candidate = path.join(downloadsFolder, base + " (" + suffix++ + ")" + extension);
    }

    item.setSavePath(candidate);
    const record = {
      id: randomUUID(),
      fileName: path.basename(candidate),
      filePath: candidate,
      url: item.getURL(),
      receivedBytes: 0,
      totalBytes: item.getTotalBytes(),
      state: "downloading",
      startedAt: Date.now()
    };
    store.downloads.unshift(record);
    store.downloads = store.downloads.slice(0, 100);
    saveStore();
    sendState();

    item.on("updated", (_event, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes();
      record.state = state === "interrupted" ? "interrupted" : "downloading";
      saveStore();
      sendState();
    });

    item.once("done", (_event, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes();
      record.state = state;
      record.finishedAt = Date.now();
      saveStore();
      sendState();
    });
  });
}

function registerIpc() {
  function trusted(event) {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
      throw new Error("Acción no autorizada.");
    }
  }

  function handle(channel, callback) {
    ipcMain.handle(channel, (event, ...args) => {
      trusted(event);
      return callback(...args);
    });
  }

  handle("nexo:get-state", () => getState());
  handle("nexo:get-saved-data", () => ({
    history: store.history,
    bookmarks: store.bookmarks,
    downloads: store.downloads,
    settings: store.settings
  }));
  handle("nexo:new-tab", (url) => createTab(url || "", true));
  handle("nexo:switch-tab", (id) => switchTab(String(id)));
  handle("nexo:close-tab", (id) => closeTab(String(id)));
  handle("nexo:navigate", (url) => navigateActive(url));
  handle("nexo:back", () => {
    const tab = activeTab();
    if (tab && tab.view.webContents.navigationHistory.canGoBack()) tab.view.webContents.navigationHistory.goBack();
    return true;
  });
  handle("nexo:forward", () => {
    const tab = activeTab();
    if (tab && tab.view.webContents.navigationHistory.canGoForward()) tab.view.webContents.navigationHistory.goForward();
    return true;
  });
  handle("nexo:reload", () => {
    const tab = activeTab();
    if (tab && tab.url) tab.view.webContents.reload();
    else goHome();
    return true;
  });
  handle("nexo:home", () => {
    goHome();
    return true;
  });
  handle("nexo:toggle-bookmark", () => toggleBookmarkForTab(activeTab()));
  handle("nexo:set-bookmarks", (items) => {
    if (!Array.isArray(items)) return false;
    const clean = [];
    const seen = new Set();
    for (const item of items.slice(0, 500)) {
      if (!item || !isHttpUrl(item.url) || seen.has(item.url)) continue;
      seen.add(item.url);
      clean.push({
        id: String(item.id || randomUUID()),
        url: item.url,
        title: safeTitle(item.title || item.url),
        createdAt: Number(item.createdAt || Date.now())
      });
    }
    store.bookmarks = clean;
    saveStore();
    sendState();
    return true;
  });
  handle("nexo:set-history", (items) => {
    if (!Array.isArray(items)) return false;
    store.history = items.slice(0, 2000).filter((item) => item && isHttpUrl(item.url)).map((item) => ({
      id: String(item.id || randomUUID()),
      url: item.url,
      title: safeTitle(item.title || item.url),
      visitedAt: Number(item.visitedAt || Date.now())
    }));
    saveStore();
    sendState();
    return true;
  });
  handle("nexo:clear-history", () => {
    store.history = [];
    saveStore();
    sendState();
    return true;
  });
  handle("nexo:open-download", async (id) => {
    const download = store.downloads.find((entry) => entry.id === String(id));
    if (!download || !download.filePath || !fs.existsSync(download.filePath)) return false;
    const error = await shell.openPath(download.filePath);
    return !error;
  });
  handle("nexo:set-search-engine", (engine) => {
    if (!SEARCH_ENGINES.has(engine)) return false;
    store.settings.searchEngine = engine;
    saveStore();
    sendState();
    return true;
  });

  ipcMain.on("nexo:set-bounds", (event, bounds) => {
    trusted(event);
    if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return;
    lastPageBounds = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height))
    };
    layoutActiveView();
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 620,
    title: "NEXO",
    backgroundColor: "#f4f6fa",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });

  const devUrl = process.env.NEXO_DEV_URL;
  if (devUrl) await mainWindow.loadURL(devUrl);
  else await mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));

  createTab("", true);
  mainWindow.on("resize", () => sendState());
  mainWindow.on("closed", () => {
    mainWindow = null;
    for (const tab of tabs.values()) {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    }
    tabs.clear();
    activeTabId = null;
  });
}

app.whenReady().then(async () => {
  app.setName("NEXO");
  loadStore();
  setupBrowserSession();
  registerIpc();
  await createWindow();

  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) await createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
