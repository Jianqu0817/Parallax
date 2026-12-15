// Runs only inside a disposable copy. No debug hooks or command-line automation
// are compiled into the desktop entry.
import { app, dialog } from "electron";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

const data = process.env.PARALLAX_DATA_DIR;
let pick = 0;
dialog.showOpenDialog = async () => {
  if (++pick === 1) return { canceled: true, filePaths: [] };
  return { canceled: false, filePaths: [join(data, "合成资料.md")] };
};
dialog.showErrorBox = (_name, message) => {
  console.error(message);
  app.exit(1);
};
app.on("browser-window-created", (_event, window) => {
  window.show = () => {};
  window.on("page-title-updated", (_event, title) => {
    if (!title.startsWith("probe:")) return;
    writeFileSync(join(data, "status"), title);
    window.close();
  });
  window.webContents.on("preload-error", (_event, _path, error) => console.error(error));
  window.webContents.on("console-message", event => {
    if (event.level === "error") console.error(event.message);
  });
});
await import("./startup.mjs");
