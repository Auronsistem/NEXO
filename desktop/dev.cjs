const { spawn } = require("node:child_process");
const http = require("node:http");

const isWindows = process.platform === "win32";
const npm = isWindows ? "npm.cmd" : "npm";
const npx = isWindows ? "npx.cmd" : "npx";
const shell = isWindows;

const vite = spawn(npm, ["run", "dev", "--", "--host", "127.0.0.1"], {
  stdio: "inherit",
  shell
});

let electron = null;
let stopped = false;

function stop() {
  if (stopped) return;
  stopped = true;
  if (electron && !electron.killed) electron.kill();
  if (!vite.killed) vite.kill();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

function waitForVite(attempt = 0) {
  if (stopped || attempt > 80) {
    console.error("No se pudo iniciar Vite en http://127.0.0.1:5173");
    stop();
    process.exitCode = 1;
    return;
  }

  const request = http.get("http://127.0.0.1:5173", (response) => {
    response.resume();
    electron = spawn(npx, ["electron", "desktop/main.cjs"], {
      stdio: "inherit",
      shell,
      env: { ...process.env, NEXO_DEV_URL: "http://127.0.0.1:5173" }
    });
    electron.on("exit", (code) => {
      if (!stopped) {
        stop();
        process.exitCode = code || 0;
      }
    });
  });

  request.on("error", () => setTimeout(() => waitForVite(attempt + 1), 500));
}
vite.on("exit", (code) => {
  if (!stopped && code !== 0) {
    console.error("Vite terminó con un error.");
    stop();
    process.exitCode = code || 1;
  }
});
waitForVite();