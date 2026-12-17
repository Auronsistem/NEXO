import "./style.css";
import { supabase, supabaseConfigured } from "./lib/supabase.js";

const app = document.querySelector("#app");
const desktop = Boolean(window.nexoDesktop && window.nexoDesktop.isDesktop);
const STORAGE_KEY = "nexo-web-profile-v1";

const defaultLocal = {
  history: [],
  bookmarks: [],
  downloads: [],
  settings: { searchEngine: "duckduckgo" }
};

let browserState = {
  tabs: [{ id: "web-tab-1", title: "Nueva pestaña", url: "", loading: false, canGoBack: false, canGoForward: false, bookmarked: false }],
  activeTabId: "web-tab-1",
  ...defaultLocal
};
let panel = "";
let session = null;
let userPreferences = { history_sync_enabled: false, search_engine: "duckduckgo" };
let authMode = "signin";
let lastHistoryId = "";
let syncTimer = null;
let statusTimer = null;

function readLocal() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return value && typeof value === "object" ? { ...defaultLocal, ...value } : { ...defaultLocal };
  } catch {
    return { ...defaultLocal };
  }
}

function writeLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      history: browserState.history || [],
      bookmarks: browserState.bookmarks || [],
      downloads: browserState.downloads || [],
      settings: browserState.settings || defaultLocal.settings
    }));
  } catch {
    showToast("No se pudieron guardar los datos en este navegador.");
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function activeTab() {
  return browserState.tabs.find((tab) => tab.id === browserState.activeTabId) || browserState.tabs[0];
}

function showToast(message) {
  const element = document.querySelector("#toast");
  if (!element) return;
  element.textContent = message;
  element.classList.add("visible");
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => element.classList.remove("visible"), 3200);
}

function currentEngine() {
  const engine = browserState.settings && browserState.settings.searchEngine;
  return ["duckduckgo", "google", "bing", "brave"].includes(engine) ? engine : "duckduckgo";
}

function resolveTarget(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^(javascript:|data:|file:|vbscript:)/i.test(raw)) {
    showToast("Por seguridad, NEXO bloquea ese tipo de dirección.");
    return "";
  }
  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    const looksLikeHost =
      /^localhost(:\d+)?(\/|$)/i.test(candidate) ||
      /^([\w-]+\.)+[a-z]{2,}(:\d+)?(\/.*)?$/i.test(candidate);
    if (looksLikeHost) candidate = "https://" + candidate;
    else {
      const query = encodeURIComponent(raw);
      const providers = {
        duckduckgo: "https://duckduckgo.com/?q=",
        google: "https://www.google.com/search?q=",
        bing: "https://www.bing.com/search?q=",
        brave: "https://search.brave.com/search?q="
      };
      candidate = providers[currentEngine()] + query;
    }
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.toString();
  } catch {
    showToast("Escribe una dirección web válida o una búsqueda.");
    return "";
  }
}

async function getSavedData() {
  if (desktop) {
    try {
      return await window.nexoDesktop.getSavedData();
    } catch {
      return { ...defaultLocal };
    }
  }
  return {
    history: browserState.history || [],
    bookmarks: browserState.bookmarks || [],
    downloads: browserState.downloads || [],
    settings: browserState.settings || defaultLocal.settings
  };
}

async function setBookmarks(items) {
  browserState.bookmarks = items;
  if (desktop) await window.nexoDesktop.setBookmarks(items);
  else writeLocal();
  render();
}

async function setHistory(items) {
  browserState.history = items;
  if (desktop) await window.nexoDesktop.setHistory(items);
  else writeLocal();
  render();
}

function requestPageBounds() {
  if (!desktop) return;
  requestAnimationFrame(() => {
    const target = document.querySelector("#page-viewport");
    if (!target) return;
    const rect = target.getBoundingClientRect();
    window.nexoDesktop.setBounds({
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height
    });
  });
}

function renderTabs() {
  const strip = document.querySelector("#tab-strip");
  strip.innerHTML = browserState.tabs.map((tab) => {
    const active = tab.id === browserState.activeTabId ? " active" : "";
    const title = escapeHtml(tab.title || "Nueva pestaña");
    const close = browserState.tabs.length > 1
      ? '<button class="tab-close" data-action="close-tab" data-id="' + escapeHtml(tab.id) + '" aria-label="Cerrar pestaña">×</button>'
      : "";
    return '<div class="tab' + active + '" data-action="activate-tab" data-id="' + escapeHtml(tab.id) + '">' +
      '<span class="tab-mark">N</span><span class="tab-title">' + title + '</span>' + close + '</div>';
  }).join("");
}

function renderFavorites() {
  const target = document.querySelector("#favorites");
  const items = (browserState.bookmarks || []).slice(0, 7);
  target.innerHTML = items.map((item) => {
    let fallbackTitle = item.url;
    try { fallbackTitle = new URL(item.url).hostname; } catch {}
    return '<button class="favorite" data-action="open-url" data-url="' + escapeHtml(item.url) + '" title="' + escapeHtml(item.title || item.url) + '">' +
      '<span class="favorite-dot">★</span><span>' + escapeHtml(item.title || fallbackTitle) + '</span></button>';
  }).join("");
  target.hidden = items.length === 0;
}

function renderMain() {
  const tab = activeTab();
  document.querySelector("#address").value = tab && tab.url ? tab.url : "";
  document.querySelector("#back").disabled = !desktop || !tab || !tab.canGoBack;
  document.querySelector("#forward").disabled = !desktop || !tab || !tab.canGoForward;
  const isBookmarked = desktop
    ? Boolean(tab && tab.bookmarked)
    : Boolean(tab && browserState.bookmarks.some((item) => item.url === tab.url));
  document.querySelector("#bookmark-current").classList.toggle("saved", isBookmarked);
  document.querySelector("#bookmark-current").textContent = isBookmarked ? "★" : "☆";
  document.querySelector("#home-screen").hidden = desktop && Boolean(tab && tab.url);
  document.querySelector("#mode-note").textContent = desktop
    ? "NEXO Desktop · Chromium activo"
    : "NEXO Web · abre sitios en pestañas del navegador";
  renderTabs();
  renderFavorites();
  requestPageBounds();
}

function renderHistoryPanel() {
  const entries = browserState.history || [];
  const rows = entries.slice(0, 150).map((item) => {
    const date = new Date(Number(item.visitedAt || item.visited_at || Date.now())).toLocaleString();
    return '<button class="list-entry" data-action="open-url" data-url="' + escapeHtml(item.url) + '">' +
      '<span class="entry-title">' + escapeHtml(item.title || item.url) + '</span>' +
      '<span class="entry-subtitle">' + escapeHtml(item.url) + '</span>' +
      '<span class="entry-date">' + escapeHtml(date) + '</span></button>';
  }).join("");
  return '<div class="panel-heading"><div><p class="panel-kicker">TU ACTIVIDAD</p><h2>Historial</h2></div>' +
    '<button class="text-button" data-action="clear-history">Borrar</button></div>' +
    (rows || '<p class="empty-state">Todavía no hay páginas en tu historial.</p>');
}

function renderBookmarksPanel() {
  const entries = browserState.bookmarks || [];
  const rows = entries.map((item) =>
    '<div class="saved-entry"><button class="list-entry" data-action="open-url" data-url="' + escapeHtml(item.url) + '">' +
    '<span class="entry-title">' + escapeHtml(item.title || item.url) + '</span>' +
    '<span class="entry-subtitle">' + escapeHtml(item.url) + '</span></button>' +
    '<button class="remove-entry" data-action="remove-bookmark" data-url="' + escapeHtml(item.url) + '" title="Quitar marcador">×</button></div>'
  ).join("");
  return '<div class="panel-heading"><div><p class="panel-kicker">GUARDADOS</p><h2>Marcadores</h2></div></div>' +
    (rows || '<p class="empty-state">Guarda una página con la estrella para verla aquí.</p>');
}

function renderDownloadsPanel() {
  const entries = browserState.downloads || [];
  const rows = entries.map((item) => {
    const received = Number(item.receivedBytes || 0);
    const total = Number(item.totalBytes || 0);
    const size = total > 0 ? Math.round(received / total * 100) + "%" : "—";
    return '<button class="list-entry download-entry" data-action="open-download" data-id="' + escapeHtml(item.id) + '">' +
      '<span class="entry-title">' + escapeHtml(item.fileName || item.filename || "Archivo") + '</span>' +
      '<span class="entry-subtitle">' + escapeHtml(item.state || "guardado") + ' · ' + escapeHtml(size) + '</span></button>';
  }).join("");
  return '<div class="panel-heading"><div><p class="panel-kicker">ARCHIVOS</p><h2>Descargas</h2></div></div>' +
    (rows || '<p class="empty-state">Las descargas aparecerán aquí en NEXO Desktop.</p>');
}

function renderSettingsPanel() {
  const syncChecked = userPreferences.history_sync_enabled ? " checked" : "";
  const selected = currentEngine();
  return '<div class="panel-heading"><div><p class="panel-kicker">PREFERENCIAS</p><h2>Configuración</h2></div></div>' +
    '<section class="setting-block"><label for="search-engine">Motor de búsqueda</label>' +
    '<select id="search-engine" class="setting-select">' +
    '<option value="duckduckgo"' + (selected === "duckduckgo" ? " selected" : "") + '>DuckDuckGo · predeterminado</option>' +
    '<option value="google"' + (selected === "google" ? " selected" : "") + '>Google</option>' +
    '<option value="bing"' + (selected === "bing" ? " selected" : "") + '>Bing</option>' +
    '<option value="brave"' + (selected === "brave" ? " selected" : "") + '>Brave Search</option></select></section>' +
    '<section class="setting-block"><div class="setting-row"><div><strong>Sincronizar historial</strong>' +
    '<p>Sube las páginas visitadas a tu cuenta NEXO. Desactivado inicialmente.</p></div>' +
    '<input type="checkbox" id="history-sync"' + (session ? "" : " disabled") + syncChecked + '></div></section>' +
    '<p class="privacy-note">Tus marcadores se sincronizan al iniciar sesión. El historial solo se sincroniza cuando activas esta opción. El historial local se guarda en este dispositivo.</p>' +
    '<button class="secondary-action" data-action="clear-history">Borrar historial local</button>' +
    '<p class="privacy-note">NEXO bloquea permisos de sitios hasta que los autorices. El contenido de las páginas se ejecuta aislado del proceso de la aplicación.</p>';
}

function renderAccountPanel() {
  if (session && session.user) {
    return '<div class="panel-heading"><div><p class="panel-kicker">CUENTA NEXO</p><h2>Tu cuenta</h2></div></div>' +
      '<div class="account-avatar">' + escapeHtml((session.user.email || "N").slice(0, 1).toUpperCase()) + '</div>' +
      '<p class="account-email">' + escapeHtml(session.user.email || "Cuenta conectada") + '</p>' +
      '<p class="privacy-note">Los marcadores se sincronizan con esta cuenta. El historial permanece local salvo que actives su sincronización.</p>' +
      '<button class="secondary-action" data-action="signout">Cerrar sesión</button>';
  }
  return '<div class="panel-heading"><div><p class="panel-kicker">CUENTA NEXO</p><h2>' +
    (authMode === "signin" ? "Iniciar sesión" : "Crear cuenta") + '</h2></div></div>' +
    '<form id="auth-form" class="auth-form">' +
    '<label for="auth-email">Correo electrónico</label><input id="auth-email" name="email" type="email" autocomplete="email" required placeholder="tu@correo.com">' +
    '<label for="auth-password">Contraseña</label><input id="auth-password" name="password" type="password" autocomplete="' +
    (authMode === "signin" ? "current-password" : "new-password") + '" minlength="6" required placeholder="Mínimo 6 caracteres">' +
    '<button class="primary-action" type="submit">' + (authMode === "signin" ? "Entrar" : "Crear cuenta") + '</button></form>' +
    '<button class="text-button auth-switch" data-action="toggle-auth">' +
    (authMode === "signin" ? "¿No tienes cuenta? Regístrate" : "Ya tengo cuenta · Iniciar sesión") + '</button>' +
    '<p class="privacy-note">NEXO usa Supabase para autenticar tu cuenta. Nunca compartas tu contraseña.</p>';
}

function renderPanel() {
  const aside = document.querySelector("#side-panel");
  const content = document.querySelector("#panel-content");
  if (!panel) {
    aside.hidden = true;
    document.querySelector("#browser-body").classList.remove("panel-open");
    requestPageBounds();
    return;
  }
  aside.hidden = false;
  document.querySelector("#browser-body").classList.add("panel-open");
  const panelMap = {
    history: renderHistoryPanel,
    bookmarks: renderBookmarksPanel,
    downloads: renderDownloadsPanel,
    settings: renderSettingsPanel,
    account: renderAccountPanel
  };
  content.innerHTML = (panelMap[panel] || renderHistoryPanel)();
  requestPageBounds();
}

function setPanel(name) {
  panel = panel === name ? "" : name;
  renderPanel();
}

async function refreshSavedData() {
  const data = await getSavedData();
  browserState.history = data.history || [];
  browserState.bookmarks = data.bookmarks || [];
  browserState.downloads = data.downloads || [];
  browserState.settings = data.settings || defaultLocal.settings;
  renderMain();
  if (panel && panel !== "account") renderPanel();
}

async function navigate(raw) {
  const target = resolveTarget(raw);
  if (!target) return;
  if (desktop) {
    await window.nexoDesktop.navigate(target);
  } else {
    const tab = activeTab();
    if (tab) {
      tab.url = target;
      tab.title = target;
      tab.loading = false;
      recordWebHistory(target);
      window.open(target, "_blank", "noopener,noreferrer");
      renderMain();
      showToast("NEXO Web abre la página en una pestaña nueva. Para navegar dentro de NEXO usa la versión Windows.");
    }
  }
}

function recordWebHistory(url) {
  if (desktop || !url) return;
  browserState.history.unshift({
    id: crypto.randomUUID(),
    url,
    title: url,
    visitedAt: Date.now()
  });
  browserState.history = browserState.history.slice(0, 1000);
  writeLocal();
  if (userPreferences.history_sync_enabled) queueHistorySync();
}

async function openNewTab(url = "") {
  if (desktop) {
    await window.nexoDesktop.newTab(url ? resolveTarget(url) : "");
    return;
  }
  const id = "web-tab-" + Date.now();
  browserState.tabs.push({
    id,
    title: "Nueva pestaña",
    url: "",
    loading: false,
    canGoBack: false,
    canGoForward: false,
    bookmarked: false
  });
  browserState.activeTabId = id;
  if (url) await navigate(url);
  renderMain();
}

async function toggleCurrentBookmark() {
  const tab = activeTab();
  if (!tab || !tab.url) {
    showToast("Abre una página antes de guardarla.");
    return;
  }
  if (desktop) {
    await window.nexoDesktop.toggleBookmark();
    await refreshSavedData();
  } else {
    const existing = browserState.bookmarks.find((entry) => entry.url === tab.url);
    if (existing) {
      browserState.bookmarks = browserState.bookmarks.filter((entry) => entry.url !== tab.url);
      if (session) await deleteRemoteBookmark(tab.url);
      showToast("Marcador eliminado.");
    } else {
      browserState.bookmarks.unshift({
        id: crypto.randomUUID(),
        url: tab.url,
        title: tab.title || tab.url,
        createdAt: Date.now()
      });
      if (session) await saveRemoteBookmark(browserState.bookmarks[0]);
      showToast("Página guardada en marcadores.");
    }
    writeLocal();
    render();
  }
  if (session && desktop) await syncBookmarks();
}

async function removeBookmark(url) {
  browserState.bookmarks = browserState.bookmarks.filter((item) => item.url !== url);
  if (desktop) await window.nexoDesktop.setBookmarks(browserState.bookmarks);
  else writeLocal();
  if (session) await deleteRemoteBookmark(url);
  render();
  renderPanel();
}

async function clearHistory() {
  if (desktop) await window.nexoDesktop.clearHistory();
  browserState.history = [];
  if (!desktop) writeLocal();
  if (session) {
    const { error } = await supabase.from("browser_history").delete().eq("user_id", session.user.id);
    if (error) showToast("El historial local se borró, pero no se pudo borrar el historial sincronizado: " + error.message);
  }
  await refreshSavedData();
  showToast("Historial borrado.");
}

async function openDownload(id) {
  if (!desktop) return;
  const result = await window.nexoDesktop.openDownload(id);
  if (!result) showToast("No se pudo abrir ese archivo.");
}

async function saveRemoteBookmark(item) {
  if (!session) return;
  const { error } = await supabase.from("browser_bookmarks").upsert({
    id: item.id,
    user_id: session.user.id,
    url: item.url,
    title: item.title || item.url,
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id,url" });
  if (error) showToast("No se pudo sincronizar el marcador: " + error.message);
}

async function deleteRemoteBookmark(url) {
  if (!session) return;
  const { error } = await supabase.from("browser_bookmarks")
    .delete().eq("user_id", session.user.id).eq("url", url);
  if (error) showToast("No se pudo borrar el marcador de la nube: " + error.message);
}

async function syncBookmarks() {
  if (!session) return;
  try {
    const { data: remote, error } = await supabase.from("browser_bookmarks")
      .select("id,url,title,created_at,updated_at")
      .eq("user_id", session.user.id);
    if (error) throw error;
    const merged = new Map();
    (remote || []).forEach((item) => merged.set(item.url, {
      id: item.id,
      url: item.url,
      title: item.title || item.url,
      createdAt: item.created_at ? Date.parse(item.created_at) : Date.now()
    }));
    (browserState.bookmarks || []).forEach((item) => merged.set(item.url, item));
    const items = Array.from(merged.values()).slice(0, 500);
    if (items.length) {
      const rows = items.map((item) => ({
        id: item.id,
        user_id: session.user.id,
        url: item.url,
        title: item.title || item.url,
        updated_at: new Date().toISOString()
      }));
      const { error: upsertError } = await supabase.from("browser_bookmarks")
        .upsert(rows, { onConflict: "user_id,url" });
      if (upsertError) throw upsertError;
    }
    browserState.bookmarks = items;
    if (desktop) await window.nexoDesktop.setBookmarks(items);
    else writeLocal();
    renderMain();
    if (panel === "bookmarks") renderPanel();
  } catch (error) {
    showToast("La sincronización de marcadores no terminó: " + error.message);
  }
}

async function saveCloudPreferences() {
  if (!session) return;
  const { error } = await supabase.from("browser_preferences").upsert({
    user_id: session.user.id,
    search_engine: currentEngine(),
    history_sync_enabled: Boolean(userPreferences.history_sync_enabled),
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id" });
  if (error) throw error;
}

async function syncHistory() {
  if (!session || !userPreferences.history_sync_enabled) return;
  try {
    const { data: remote, error } = await supabase.from("browser_history")
      .select("id,url,title,visited_at")
      .eq("user_id", session.user.id)
      .order("visited_at", { ascending: false })
      .limit(500);
    if (error) throw error;

    const merged = new Map();
    (remote || []).forEach((item) => merged.set(item.id, {
      id: item.id,
      url: item.url,
      title: item.title || item.url,
      visitedAt: Date.parse(item.visited_at) || Date.now()
    }));
    (browserState.history || []).forEach((item) => merged.set(item.id, {
      id: item.id,
      url: item.url,
      title: item.title || item.url,
      visitedAt: Number(item.visitedAt || item.visited_at || Date.now())
    }));
    const entries = Array.from(merged.values())
      .sort((a, b) => b.visitedAt - a.visitedAt)
      .slice(0, 500);
    if (entries.length) {
      const rows = entries.map((item) => ({
        id: item.id,
        user_id: session.user.id,
        url: item.url,
        title: item.title || item.url,
        visited_at: new Date(item.visitedAt).toISOString()
      }));
      const { error: upsertError } = await supabase.from("browser_history")
        .upsert(rows, { onConflict: "id" });
      if (upsertError) throw upsertError;
    }
    browserState.history = entries;
    if (desktop) await window.nexoDesktop.setHistory(entries);
    else writeLocal();
    lastHistoryId = entries[0] ? entries[0].id : "";
    if (panel === "history") renderPanel();
  } catch (error) {
    showToast("No se pudo sincronizar el historial: " + error.message);
  }
}

function queueHistorySync() {
  if (!session || !userPreferences.history_sync_enabled) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncHistory(), 1400);
}

async function setupCloudSession(nextSession) {
  session = nextSession;
  if (!session || !session.user) {
    userPreferences = { history_sync_enabled: false, search_engine: currentEngine() };
    renderPanel();
    return;
  }

  try {
    let { data: prefs, error } = await supabase.from("browser_preferences")
      .select("search_engine,history_sync_enabled")
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!prefs) {
      const insert = await supabase.from("browser_preferences")
        .insert({ user_id: session.user.id }).select("search_engine,history_sync_enabled").single();
      if (insert.error) throw insert.error;
      prefs = insert.data;
    }
    userPreferences = {
      history_sync_enabled: Boolean(prefs.history_sync_enabled),
      search_engine: prefs.search_engine || "duckduckgo"
    };
    browserState.settings = { searchEngine: userPreferences.search_engine };
    if (desktop) await window.nexoDesktop.setSearchEngine(userPreferences.search_engine);
    else writeLocal();
    renderMain();
    await syncBookmarks();
    if (userPreferences.history_sync_enabled) await syncHistory();
    renderPanel();
    showToast("Cuenta NEXO conectada.");
  } catch (error) {
    showToast("No se pudo preparar la sincronización: " + error.message);
    renderPanel();
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!supabaseConfigured) {
    showToast("Falta configurar Supabase.");
    return;
  }
  const form = event.currentTarget;
  const email = String(new FormData(form).get("email") || "").trim();
  const password = String(new FormData(form).get("password") || "");
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = "Conectando...";
  try {
    const result = authMode === "signin"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    if (result.error) throw result.error;
    if (authMode === "signup" && !result.data.session) {
      showToast("Cuenta creada. Revisa tu correo para confirmar el registro.");
    } else {
      showToast("Operación de cuenta completada.");
    }
  } catch (error) {
    showToast(error.message || "No se pudo completar el acceso.");
  } finally {
    button.disabled = false;
    button.textContent = authMode === "signin" ? "Entrar" : "Crear cuenta";
  }
}

async function onHistorySyncChanged(enabled) {
  if (!session) {
    showToast("Inicia sesión para sincronizar tu historial.");
    renderPanel();
    return;
  }
  userPreferences.history_sync_enabled = enabled;
  try {
    await saveCloudPreferences();
    if (enabled) await syncHistory();
    showToast(enabled ? "Sincronización del historial activada." : "Sincronización del historial desactivada.");
  } catch (error) {
    userPreferences.history_sync_enabled = !enabled;
    showToast("No se pudo guardar la preferencia: " + error.message);
    renderPanel();
  }
}

function render() {
  renderMain();
  if (panel) renderPanel();
}

app.innerHTML = [
  '<div class="browser-shell">',
  '<header class="topbar"><div class="brand"><span class="brand-mark">N</span><span>NEXO</span></div><span class="build-label">NAVEGADOR</span><div class="top-actions"><button class="top-action" data-action="open-panel" data-panel="account" id="account-shortcut">Cuenta</button></div></header>',
  '<nav class="tabs-row" aria-label="Pestañas"><div id="tab-strip" class="tab-strip"></div><button class="new-tab" data-action="new-tab" aria-label="Nueva pestaña">+</button></nav>',
  '<section class="toolbar"><div class="nav-controls">',
  '<button class="tool-button" id="back" data-action="back" aria-label="Atrás" disabled>←</button>',
  '<button class="tool-button" id="forward" data-action="forward" aria-label="Adelante" disabled>→</button>',
  '<button class="tool-button" data-action="reload" aria-label="Recargar">↻</button>',
  '<button class="tool-button" data-action="home" aria-label="Inicio">⌂</button></div>',
  '<form id="address-form" class="address-form"><span class="address-icon">⌕</span><input id="address" type="text" autocomplete="off" spellcheck="false" placeholder="Buscar o escribir una dirección web" aria-label="Barra de direcciones"><button class="go-button" type="submit">Ir</button></form>',
  '<div class="toolbar-right"><button id="bookmark-current" class="tool-button bookmark-button" data-action="bookmark" title="Guardar marcador" aria-label="Guardar marcador">☆</button>',
  '<button class="tool-button utility-button" data-action="open-panel" data-panel="history" title="Historial">◷</button>',
  '<button class="tool-button utility-button" data-action="open-panel" data-panel="bookmarks" title="Marcadores">★</button>',
  '<button class="tool-button utility-button" data-action="open-panel" data-panel="downloads" title="Descargas">↓</button>',
  '<button class="tool-button utility-button" data-action="open-panel" data-panel="settings" title="Configuración">⚙</button></div></section>',
  '<div id="favorites" class="favorites" hidden></div>',
  '<main id="browser-body" class="browser-body"><aside id="side-panel" class="side-panel" hidden><div id="panel-content" class="panel-content"></div></aside>',
  '<section id="page-viewport" class="page-viewport"><div id="home-screen" class="home-screen">',
  '<div class="hero-mark">N</div><p class="eyebrow">TU ESPACIO PARA EXPLORAR</p><h1>Todo empieza con<br><span>una búsqueda.</span></h1>',
  '<form id="home-form" class="hero-search"><span>⌕</span><input id="home-query" type="text" placeholder="¿Qué quieres encontrar?" aria-label="Buscar en la web" autocomplete="off"><button type="submit">→</button></form>',
  '<div class="quick-links">',
  '<button data-action="open-url" data-url="https://www.wikipedia.org"><span class="quick-icon wiki">W</span>Wikipedia</button>',
  '<button data-action="open-url" data-url="https://www.youtube.com"><span class="quick-icon video">▶</span>YouTube</button>',
  '<button data-action="open-url" data-url="https://www.google.com"><span class="quick-icon search">⌕</span>Google</button>',
  '<button data-action="open-url" data-url="https://duck-ia.vercel.app"><span class="quick-icon duck">D</span>Duck-IA</button></div>',
  '<p class="home-note">NEXO Search usa el proveedor elegido en Configuración. El índice propio de búsqueda queda para una etapa futura.</p>',
  '<button class="duckia-link" data-action="open-url" data-url="https://duck-ia.vercel.app">Abrir Duck-IA ↗</button>',
  '</div></section></main>',
  '<footer class="footer"><span id="mode-note">NEXO</span><span>Privacidad y control, desde el principio.</span></footer>',
  '<div id="toast" class="toast" role="status"></div></div>'
].join("");

document.addEventListener("click", async (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const action = actionButton.dataset.action;

  try {
    if (action === "new-tab") await openNewTab();
    else if (action === "activate-tab") {
      if (desktop) await window.nexoDesktop.switchTab(actionButton.dataset.id);
      else browserState.activeTabId = actionButton.dataset.id;
      renderMain();
    } else if (action === "close-tab") {
      if (desktop) await window.nexoDesktop.closeTab(actionButton.dataset.id);
      else {
        browserState.tabs = browserState.tabs.filter((tab) => tab.id !== actionButton.dataset.id);
        if (!browserState.tabs.length) await openNewTab();
        else if (browserState.activeTabId === actionButton.dataset.id) browserState.activeTabId = browserState.tabs[browserState.tabs.length - 1].id;
      }
      renderMain();
    } else if (action === "back" && desktop) await window.nexoDesktop.goBack();
    else if (action === "forward" && desktop) await window.nexoDesktop.goForward();
    else if (action === "reload" && desktop) await window.nexoDesktop.reload();
    else if (action === "home" && desktop) await window.nexoDesktop.home();
    else if (action === "home" && !desktop) {
      const tab = activeTab();
      if (tab) {
        tab.url = "";
        tab.title = "Nueva pestaña";
      }
      renderMain();
    }
    else if (action === "bookmark") await toggleCurrentBookmark();
    else if (action === "open-url") await navigate(actionButton.dataset.url);
    else if (action === "open-panel") setPanel(actionButton.dataset.panel);
    else if (action === "remove-bookmark") await removeBookmark(actionButton.dataset.url);
    else if (action === "clear-history") await clearHistory();
    else if (action === "open-download") await openDownload(actionButton.dataset.id);
    else if (action === "toggle-auth") {
      authMode = authMode === "signin" ? "signup" : "signin";
      renderPanel();
    } else if (action === "signout") {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      showToast("Sesión cerrada.");
    }
  } catch (error) {
    showToast(error.message || "No se pudo completar la acción.");
  }
});

document.querySelector("#address-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await navigate(document.querySelector("#address").value);
});
document.querySelector("#home-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#home-query");
  await navigate(input.value);
});
document.addEventListener("submit", (event) => {
  if (event.target.id === "auth-form") handleAuthSubmit(event);
});

document.addEventListener("change", async (event) => {
  if (event.target.id === "search-engine") {
    const engine = event.target.value;
    browserState.settings = { searchEngine: engine };
    if (desktop) await window.nexoDesktop.setSearchEngine(engine);
    else writeLocal();
    userPreferences.search_engine = engine;
    if (session) {
      try { await saveCloudPreferences(); } catch (error) { showToast(error.message); }
    }
    showToast("Motor de búsqueda actualizado.");
  }
  if (event.target.id === "history-sync") await onHistorySyncChanged(event.target.checked);
});

document.addEventListener("keydown", async (event) => {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === "l") {
    event.preventDefault();
    document.querySelector("#address").focus();
    document.querySelector("#address").select();
  } else if ((event.ctrlKey || event.metaKey) && key === "t") {
    event.preventDefault();
    await openNewTab();
  } else if ((event.ctrlKey || event.metaKey) && key === "w" && desktop) {
    event.preventDefault();
    const tab = activeTab();
    if (tab) await window.nexoDesktop.closeTab(tab.id);
  } else if (event.altKey && event.key === "ArrowLeft" && desktop) {
    event.preventDefault();
    await window.nexoDesktop.goBack();
  } else if (event.altKey && event.key === "ArrowRight" && desktop) {
    event.preventDefault();
    await window.nexoDesktop.goForward();
  }
});

window.addEventListener("resize", requestPageBounds);
document.querySelector("#side-panel").addEventListener("transitionend", requestPageBounds);

if (desktop) {
  window.nexoDesktop.onFocusAddress(() => {
    const address = document.querySelector("#address");
    address.focus();
    address.select();
  });

  window.nexoDesktop.onState((state) => {
    const previousId = lastHistoryId;
    browserState = state;
    renderMain();
    if (panel && panel !== "account") renderPanel();
    const newest = state.history && state.history[0] ? state.history[0].id : "";
    if (newest && newest !== previousId) {
      lastHistoryId = newest;
      if (userPreferences.history_sync_enabled) queueHistorySync();
    }
  });
  window.nexoDesktop.getState().then((state) => {
    browserState = state;
    render();
    lastHistoryId = state.history && state.history[0] ? state.history[0].id : "";
  }).catch(() => render());
} else {
  const data = readLocal();
  browserState.history = data.history || [];
  browserState.bookmarks = data.bookmarks || [];
  browserState.downloads = data.downloads || [];
  browserState.settings = data.settings || defaultLocal.settings;
  render();
}

if (supabaseConfigured) {
  supabase.auth.getSession().then(({ data }) => {
    if (data && data.session) setupCloudSession(data.session);
  }).catch((error) => showToast("No se pudo comprobar la sesión: " + error.message));
  supabase.auth.onAuthStateChange((_event, nextSession) => {
    session = nextSession;
    renderPanel();
    Promise.resolve().then(() => setupCloudSession(nextSession));
  });
} else {
  showToast("La conexión con Supabase necesita configuración.");
}

setTimeout(requestPageBounds, 100);
