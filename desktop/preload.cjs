const { contextBridge } = require("electron");

// Puente mínimo y seguro. Las funciones del navegador se añadirán por etapas.
contextBridge.exposeInMainWorld("nexoDesktop", {
  isDesktop: true,
  platform: process.platform
});