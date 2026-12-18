import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildUnlocked } from "./build.mjs";
import { withBuildLock } from "./build-lock.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function runTests(args) {
  // An empty WJX_TOKEN alone falls back to the user's saved token. Keep
  // default tests independent of the developer's account and deployment.
  const env = { ...process.env };
  if (!Object.keys(env).some(key => /^WJX_.*E2E$/.test(key) && env[key] === "1")) {
    const config = join(tmpdir(), "wjx-cli-test-" + randomUUID());
    for (const key of ["WJX_API_KEY", "WJX_TOKEN", "WJX_BASE_URL", "WJX_API_URL", "WJX_AGENT_BASE_URL", "WJX_PROFILE", "WJX_CORP_ID"]) delete env[key];
    env.WJX_CONFIG_PATH = join(config, ".wjxrc");
    env.WJX_PROFILES_PATH = join(config, "profiles.json");
    env.WJX_AGENT_TOKEN_PATH = join(config, "agent-token.json");
  }
  const testFiles = readdirSync(join(packageRoot, "__tests__"))
    .filter((name) => name.endsWith(".test.mjs"))
    .sort()
    .map((name) => join("__tests__", name));
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, ["--test", ...args, ...testFiles], {
      cwd: packageRoot,
      env,
      stdio: "inherit",
      shell: false,
    });
    child.once("error", rejectRun);
    child.once("exit", (code, signal) => {
      if (signal) return resolveRun(1);
      resolveRun(code ?? 1);
    });
  });
}

try {
  const exitCode = await withBuildLock(async () => {
    buildUnlocked();
    return runTests(process.argv.slice(2));
  });
  process.exitCode = exitCode;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
}
