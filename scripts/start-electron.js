const path = require("path");
const { spawn } = require("child_process");

const electronBinary = require("electron");
const appRoot = path.resolve(__dirname, "..");
const env = { ...process.env };

// Some shells inherit Electron's Node-only mode, which breaks `require("electron")`
// inside the main process by turning the desktop runtime into plain Node.
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBinary, [appRoot], {
  cwd: appRoot,
  env,
  stdio: "inherit"
});

child.on("error", (error) => {
  console.error("Unable to launch Electron:", error);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
