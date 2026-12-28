/**
 * Prepares what the packaged desktop app ships next to the Electron shell (run from packages/desktop):
 *
 *   stage/ui/                            the built UI
 *   stage/<arch>/daemon/daemon.js        the daemon and all its dependencies, bundled for Bun
 *   stage/<arch>/daemon/voice-worker.js  the process that writes down what people dictate
 *   stage/<arch>/daemon/node_modules/    its speech engine (a native library), and the Claude adapter (a Node program, spawned as a separate process) with its dependencies
 *   stage/<arch>/bin/bun[.exe]           the Bun runtime
 *
 * CI builds each OS natively, but one macOS machine packages both architectures: the adapter and Bun are native programs, so each has its own.
 *
 * electron-builder then copies these into the app's resources/ (see "build.extraResources").
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const stage = path.resolve("stage");
const run = (cmd: string[], cwd = root) => {
  const r = Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")} failed`);
};

if (!existsSync(path.join(root, "packages/ui/dist/index.html"))) run(["bun", "run", "build:ui"]);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const archs = process.platform === "darwin" ? ["arm64", "x64"] : [process.arch];

// 1. the daemon. The adapter stays external: it is spawned as its own process from node_modules.
const ADAPTER = "@agentclientprotocol/claude-agent-acp";
run(["bun", "build", "packages/daemon/src/main.ts", "--target=bun", `--external=${ADAPTER}`, "--outfile", path.join(stage, "daemon.js")]);

const ENGINE = "sherpa-onnx-node";
run(["bun", "build", "extensions/voice/src/worker.ts", "--target=bun", `--external=${ENGINE}`, "--outfile", path.join(stage, "voice-worker.js")]);

// 2. the adapter and the speech engine, installed on their own at the versions their extensions pin
const pinned = (extension: string, name: string) => JSON.parse(readFileSync(path.join(root, "extensions", extension, "package.json"), "utf8")).dependencies[name] as string;
for (const arch of archs) {
  const dir = path.join(stage, arch);
  mkdirSync(path.join(dir, "bin"), { recursive: true });
  const install = (to: string, name: string, dependencies: Record<string, string>) => {
    mkdirSync(to, { recursive: true });
    writeFileSync(path.join(to, "package.json"), JSON.stringify({ name, private: true, dependencies }));
    run(["bun", "install", "--production", "--ignore-scripts", `--os=${process.platform}`, `--cpu=${arch}`], to);
  };
  install(path.join(dir, "daemon"), "maalem-daemon-runtime", { [ADAPTER]: pinned("claude-code", ADAPTER), [ENGINE]: pinned("voice", ENGINE) });
  // The adapter is started by its path, never through a command of `.bin`. Those links break once the app is packed (macOS `xattr` and codesign choke on them).
  rmSync(path.join(dir, "daemon/node_modules/.bin"), { recursive: true, force: true });
  for (const f of ["daemon.js", "voice-worker.js"]) cpSync(path.join(stage, f), path.join(dir, "daemon", f));

  // 3. the runtime: this machine's own, or the same version for the other architecture from Bun's npm package
  const exe = process.platform === "win32" ? "bun.exe" : "bun";
  if (arch === process.arch) cpSync(process.execPath, path.join(dir, "bin", exe));
  else {
    const name = `@oven/bun-${process.platform}-${arch}`;
    const tmp = path.join(dir, "runtime");
    install(tmp, "maalem-bun-runtime", { [name]: Bun.version });
    cpSync(path.join(tmp, "node_modules", name, "bin", exe), path.join(dir, "bin", exe));
    rmSync(tmp, { recursive: true, force: true });
  }
}
for (const f of ["daemon.js", "voice-worker.js"]) rmSync(path.join(stage, f));

// 4. the UI
cpSync(path.join(root, "packages/ui/dist"), path.join(stage, "ui"), { recursive: true });
console.log(`staged in ${stage}`);
