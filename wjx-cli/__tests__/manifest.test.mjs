import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
test("manifest is deterministic and contains unique command ids", () => {
  const path = resolve(fileURLToPath(new URL("..", import.meta.url)), "manifest", "commands.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const ids = manifest.commands.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [...ids].sort());
});

const root = fileURLToPath(new URL("..", import.meta.url));

test("publishing uses local checks without fetching the public Agent API manifest", () => {
  const { scripts } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  assert.match(scripts.prepublishOnly, /npm run release:check/);
  assert.match(scripts["release:check"], /npm run manifest:check/);
  assert.doesNotMatch(scripts.prepublishOnly + scripts["release:check"], /agent-manifest/);
});

test("periodic sync keeps local operations and schemas, updates shared ones and rejects invalid snapshots", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "wjx-manifest-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = resolve(dir, "manifest/agent-api.json");
  for (const path of ["scripts/sync-agent-manifest.mjs", "package.json", "manifest/agent-api.json"]) {
    cpSync(resolve(root, path), resolve(dir, path));
  }
  const local = { name: "extension", input_schema: { $ref: "#/schemas/Local" } };
  const saved = { operations: [{ name: "shared" }, local], schemas: { Local: { type: "string" }, Shared: {} } };
  writeFileSync(file, JSON.stringify(saved));
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  const run = (snapshot, ...args) => spawnSync(process.execPath, [
    "--input-type=module", "-e",
    'globalThis.fetch = async () => Response.json(' + JSON.stringify(snapshot) + '); await import("./scripts/sync-agent-manifest.mjs");',
    "sync", ...args,
  ], { cwd: dir, encoding: "utf8", env: { ...process.env, WJX_AGENT_BASE_URL: "http://127.0.0.1" } });
  const live = { operations: [{ name: "shared", title: "updated" }, { name: "new" }], schemas: { Shared: { type: "object" } } };
  const check = run(live, "--check");
  assert.equal(check.status, 1);
  assert.match(check.stderr, /Operations changed: shared/);
  assert.deepEqual(read(), saved);
  assert.equal(run(live).status, 0);
  const expected = { operations: [...live.operations, local], schemas: { ...saved.schemas, ...live.schemas } };
  assert.deepEqual(read(), expected);
  assert.equal(run(live, "--check").status, 0);
  assert.equal(run({ ...live, operations: [...live.operations].reverse() }, "--check").status, 0);
  assert.equal(run({ ...live, schemas: { Shared: { type: "number" } } }, "--check").status, 1);
  assert.equal(run({ ...live, operations: [local, local] }).status, 1);
  assert.deepEqual(read(), expected);
});
