import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, "..");
const isWindows = process.platform === "win32";

const commands = [
  {
    name: "convex",
    command: "npx convex dev",
  },
  {
    name: "vite",
    command: "bun run --cwd frontend dev -- --host 127.0.0.1 --port 5173",
  },
];

const children = new Set();
let shuttingDown = false;

function pipeWithPrefix(stream, prefix) {
  const lines = createInterface({ input: stream });
  lines.on("line", (line) => {
    console.log(`[${prefix}] ${line}`);
  });
}

function stopChild(child) {
  if (child.killed || child.exitCode !== null) {
    return;
  }

  if (isWindows) {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    });
    return;
  }

  child.kill("SIGTERM");
}

function shutdown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  for (const child of children) {
    stopChild(child);
  }

  setTimeout(() => process.exit(exitCode), 250);
}

for (const item of commands) {
  const child = spawn(item.command, {
    cwd: rootDir,
    env: {
      ...process.env,
      FORCE_COLOR: "1",
    },
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  children.add(child);
  pipeWithPrefix(child.stdout, item.name);
  pipeWithPrefix(child.stderr, item.name);

  child.on("error", (error) => {
    console.error(`[${item.name}] ${error.message}`);
    shutdown(1);
  });

  child.on("exit", (code, signal) => {
    children.delete(child);
    if (!shuttingDown) {
      const reason = signal ? `signal ${signal}` : `exit code ${code ?? 0}`;
      console.log(`[dev] ${item.name} stopped with ${reason}; shutting down.`);
      shutdown(code ?? 0);
    }
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log("[dev] Starting Convex and Vite. Press Ctrl+C to stop both.");
