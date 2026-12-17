# NEXO

NEXO es un proyecto de navegador con dos superficies:

- **NEXO Web:** portal y experiencia web complementaria.
- **NEXO Desktop:** aplicación instalable para Windows basada en Electron, que utiliza Chromium.

## Requisitos

- Node.js LTS
- npm

## Desarrollo

```bash
npm install
npm run dev
```

Para iniciar la ventana de escritorio durante el desarrollo:

```bash
npm run dev:desktop
```

Para compilar la versión web:

```bash
npm run build
```

## Arquitectura y seguridad

- La interfaz compartida vive en `src/`.
- El proceso principal de Electron vive en `desktop/main.cjs`.
- Electron usa `contextIsolation`, `sandbox` y `nodeIntegration: false`.
- No se guardan claves secretas en el frontend.
- La conexión con el proyecto Supabase independiente de NEXO y la sincronización de datos se añadirán en etapas posteriores.

## Estado

Etapa inicial: estructura del proyecto e interfaz de nueva pestaña. La navegación interna real, pestañas, historial, marcadores, sincronización y empaquetado se implementarán en etapas siguientes.