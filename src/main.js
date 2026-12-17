import "./style.css";

const app = document.querySelector("#app");

app.innerHTML = `
  <div class="browser-shell">
    <header class="topbar">
      <div class="brand"><span class="brand-mark">N</span><span>NEXO</span></div>
      <div class="window-actions" aria-hidden="true"><span></span><span></span><span></span></div>
    </header>

    <nav class="tabs" aria-label="Pestañas">
      <button class="tab active" type="button"><span class="tab-favicon">N</span><span>Nueva pestaña</span><span class="tab-close">×</span></button>
      <button class="new-tab" type="button" aria-label="Nueva pestaña">+</button>
    </nav>

    <section class="toolbar" aria-label="Controles de navegación">
      <div class="nav-controls">
        <button class="tool-button" type="button" aria-label="Atrás" disabled>←</button>
        <button class="tool-button" type="button" aria-label="Adelante" disabled>→</button>
        <button class="tool-button" type="button" aria-label="Recargar" id="reload">↻</button>
        <button class="tool-button home-button" type="button" aria-label="Inicio" id="home">⌂</button>
      </div>
      <form class="address-form" id="address-form">
        <span class="address-icon">⌕</span>
        <input id="address" type="text" autocomplete="off" spellcheck="false" placeholder="Buscar en la web o escribir una dirección" aria-label="Barra de direcciones" />
        <button class="go-button" type="submit">Ir</button>
      </form>
      <div class="toolbar-right">
        <button class="tool-button" type="button" aria-label="Marcadores" title="Marcadores">☆</button>
        <button class="profile-button" type="button" title="Cuenta">●</button>
      </div>
    </section>

    <main class="start-page">
      <div class="start-content">
        <div class="hero-mark">N</div>
        <p class="eyebrow">TU ESPACIO PARA EXPLORAR</p>
        <h1>Todo empieza<br /><span>con una búsqueda.</span></h1>
        <form class="hero-search" id="hero-form">
          <span>⌕</span>
          <input id="hero-input" type="text" autocomplete="off" placeholder="¿Qué quieres encontrar?" aria-label="Buscar en la web" />
          <button type="submit" aria-label="Buscar">→</button>
        </form>
        <div class="quick-links">
          <button type="button" data-url="https://www.wikipedia.org"><span class="quick-icon wiki">W</span>Wikipedia</button>
          <button type="button" data-url="https://www.youtube.com"><span class="quick-icon video">▶</span>YouTube</button>
          <button type="button" data-url="https://www.google.com"><span class="quick-icon search">⌕</span>Google</button>
          <button type="button" data-url="https://duck-ia.vercel.app"><span class="quick-icon duck">D</span>Duck-IA</button>
        </div>
        <p class="status-note">NEXO está comenzando. Más funciones llegarán por etapas.</p>
      </div>
    </main>
    <footer class="footer"><span>NEXO · Versión inicial</span><span>Privacidad y control, desde el principio.</span></footer>
  </div>
`;

function navigate(raw) {
  const value = raw.trim();
  if (!value) return;
  const looksLikeUrl = /^(https?:\/\/)|^localhost(:\d+)?|^[\w-]+(\.[\w-]+)+(\/.*)?$/i.test(value);
  const url = looksLikeUrl
    ? (value.startsWith("http") ? value : `https://${value}`)
    : `https://www.google.com/search?q=${encodeURIComponent(value)}`;
  // La navegación real dentro de pestañas se incorporará con el motor de escritorio.
  window.open(url, "_blank", "noopener,noreferrer");
}

document.querySelector("#address-form").addEventListener("submit", (event) => {
  event.preventDefault();
  navigate(document.querySelector("#address").value);
});
document.querySelector("#hero-form").addEventListener("submit", (event) => {
  event.preventDefault();
  navigate(document.querySelector("#hero-input").value);
});
document.querySelectorAll("[data-url]").forEach((button) => {
  button.addEventListener("click", () => navigate(button.dataset.url));
});
document.querySelector("#home").addEventListener("click", () => {
  document.querySelector("#address").value = "";
  document.querySelector("#hero-input").focus();
});
document.querySelector("#reload").addEventListener("click", () => window.location.reload());