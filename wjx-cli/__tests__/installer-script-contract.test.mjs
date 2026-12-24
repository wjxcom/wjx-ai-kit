import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

/**
 * A Bash that actually starts. On Windows the default Git install can be missing or
 * be a leftover launcher whose usr/bin/bash.exe is gone, so also try the Git on PATH.
 * WSL's bash.exe is not a candidate: it does not see Windows paths the same way.
 */
function findBash() {
  const candidates = ["bash"];
  if (process.platform === "win32") {
    candidates[0] = resolve(process.env.ProgramFiles || "C:/Program Files", "Git/bin/bash.exe");
    const git = spawnSync("git", ["--exec-path"], { encoding: "utf8" });
    if (git.status === 0) candidates.push(resolve(git.stdout.trim(), "../../../bin/bash.exe"));
  }
  return candidates.find((bash) => spawnSync(bash, ["-c", "exit 0"]).status === 0);
}

test("core skill installer fails closed when wjx version probing fails", async () => {
  const source = await readFile(resolve(ROOT, "..", "wjx-skills", "wjx-cli-use", "setup.sh"), "utf8");
  assert.match(source, /if ! WJX_VERSION=/);
  assert.match(source, /wjx --version/);
  assert.doesNotMatch(source, /wjx --version[^\n]*\|\| true/);
});

test("skill installers validate a non-empty API key instead of file presence alone", async () => {
  const core = await readFile(resolve(ROOT, "..", "wjx-skills", "wjx-cli-use", "setup.sh"), "utf8");
  const ppt = await readFile(resolve(ROOT, "..", "wjx-skills", "wjx-survey-ppt", "setup.sh"), "utf8");
  for (const source of [core, ppt]) {
    assert.match(source, /has_nonblank\(\)/);
    assert.match(source, /config_has_api_key\(\)/);
    assert.match(source, /value\.apiKey.*trim\(\)/s);
  }
  assert.doesNotMatch(core, /-f \"\$CONFIG_PATH\"\)/);
  assert.doesNotMatch(ppt, /-f \"\$config_path\"\)/);
});

test("atomic installer preserves transaction roots when a backup cannot be restored", async () => {
  const source = await readFile(resolve(ROOT, "src", "lib", "install-transaction.ts"), "utf8");
  assert.match(source, /const backupsRemain = staged\.some\(\(entry\) => pathExists\(entry\.backupPath\)\)/);
  assert.match(source, /if \(rollbackErrors\.length > 0 \|\| backupsRemain\)/);
});

test("shell installer distinguishes stale PATH from a missing runtime", async () => {
  const source = await readFile(resolve(ROOT, "..", "wjx-skills", "wjx-cli-use", "setup.sh"), "utf8");
  assert.match(source, /resolve_node_bin\(\)/);
  assert.match(source, /where\.exe/);
  assert.match(source, /Program Files\/nodejs\/node\.exe/);
  assert.match(source, /resolve_npm_bin\(\)/);
  assert.match(source, /resolve_wjx_bin\(\)/);
  assert.match(source, /PATH 未刷新/);
  assert.match(source, /"\$NODE_BIN" --version/);
  assert.match(source, /node_modules\/wjx-cli\/dist\/index\.js/);
  assert.match(source, /"\$NPM_BIN" install -g wjx-cli@latest/);
  assert.doesNotMatch(source, /(?:^|\n)\s*winget install OpenJS\.NodeJS/m);
});

test("core setup checks Agent support, accepts a saved or environment token and never asks for a key", async (t) => {
  const bash = findBash();
  if (!bash) return t.skip("requires Bash");
  const dir = await mkdtemp(resolve(tmpdir(), "wjx-setup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const name of ["skills/wjx-cli-use/SKILL.md", ".claude/skills/wjx-cli-use/SKILL.md", ".claude/agents/wjx-cli-expert.md"]) {
    await mkdir(resolve(dir, name, ".."), { recursive: true });
    await writeFile(resolve(dir, name), "fixture");
  }
  const script = await readFile(resolve(ROOT, "../wjx-skills/wjx-cli-use/setup.sh"), "utf8");
  await writeFile(resolve(dir, "setup.sh"), script.replace(/\r\n/g, "\n"));
  await writeFile(resolve(dir, "npm"), '#!/bin/bash\ncase "$*" in\n--version) echo 10;;\n"root -g") echo "$PWD/empty";;\n*) exit 1;;\nesac\n', { mode: 0o755 });
  await writeFile(resolve(dir, "wjx"), [
    "#!/bin/bash",
    'case "$*" in',
    '  --version) echo "$CLI_VERSION";;',
    '  "agent --help") exit "$HELP_STATUS";;',
    '  "skill install "*|doctor|"survey list --format table") echo "$1";;',
    '  *) echo unexpected-command; exit 1;;',
    "esac",
  ].join("\n"), { mode: 0o755 });
  const run = (flag, env = {}) => spawnSync(bash, ["-c", 'export PATH="$PWD:/usr/bin:/bin:$(dirname "$(command -v node)")"; [[ $(command -v npm) == "$PWD/npm" && $(command -v wjx) == "$PWD/wjx" ]] || exit 90; exec bash setup.sh "$1"', "test", flag], {
    cwd: dir, encoding: "utf8", timeout: 90000,
    env: { ...process.env, WJX_INSTALL_ROOT: ".", WJX_CONFIG_PATH: "./config", WJX_AGENT_TOKEN_PATH: "./token",
      WJX_TOKEN: "", WJX_API_KEY: "", CLI_VERSION: "0.4.9", HELP_STATUS: "0", ...env },
  });
  const old = run("--check", { CLI_VERSION: "0.4.6", WJX_API_KEY: "fixture" });
  assert.equal(old.status, 1, old.stderr + old.stdout);
  assert.match(old.stdout, /0\.4\.9/);
  assert.equal(run("--check", { HELP_STATUS: "1", WJX_API_KEY: "fixture" }).status, 1);
  assert.equal(run("--check", { WJX_API_KEY: "fixture" }).status, 0);
  await writeFile(resolve(dir, "token"), '{"token":"  "}');
  assert.equal(run("--check").status, 1);
  const automatic = run("--yes", { WJX_TOKEN: "fixture-secret" });
  assert.equal(automatic.status, 0, automatic.stderr + automatic.stdout);
  assert.match(automatic.stdout, /\nsurvey\r?\n/);
  assert.doesNotMatch(automatic.stdout + automatic.stderr, /fixture-secret|unexpected-command/);
  await writeFile(resolve(dir, "config"), '{"apiKey":"saved-key","baseUrl":"https://tenant.example"}');
  const existing = run("--yes");
  assert.equal(existing.status, 0, existing.stderr + existing.stdout);
  assert.doesNotMatch(existing.stdout + existing.stderr, /saved-key|unexpected-command/);
  await rm(resolve(dir, "config"));
  await writeFile(resolve(dir, "token"), '{"token":"saved-secret"}');
  const saved = run("--check");
  assert.equal(saved.status, 0, saved.stderr + saved.stdout);
  assert.doesNotMatch(saved.stdout + saved.stderr, /saved-secret/);
});
