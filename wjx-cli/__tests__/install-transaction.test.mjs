import { test } from "node:test";
import assert from "node:assert/strict";
import fs, { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

import { replaceTargetsAtomically } from "../dist/lib/install-transaction.js";

test("atomic installation restores earlier targets when a later replacement fails", () => {
  const root = join(tmpdir(), `wjx-install-transaction-${randomUUID()}`);
  const first = join(root, "first");
  const second = join(root, "second");
  mkdirSync(first, { recursive: true });
  writeFileSync(join(first, "content.txt"), "original", "utf8");

  try {
    assert.throws(
      () => replaceTargetsAtomically(root, [
        {
          destination: first,
          stage: (stagingPath) => {
            mkdirSync(stagingPath, { recursive: true });
            const file = join(stagingPath, "content.txt");
            writeFileSync(file, "replacement", "utf8");
            return [file];
          },
        },
        {
          destination: second,
          stage: () => [],
        },
      ]),
      /ENOENT|no such file/i,
    );
    assert.equal(readFileSync(join(first, "content.txt"), "utf8"), "original");
    assert.equal(existsSync(second), false);
    assert.deepEqual(readdirSync(root), ["first"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

for (const [name, code, failures] of [
  ["recovers from a single Windows sharing error", "EPERM", 1],
  ["restores the original skill after a persistent Windows sharing error", "EPERM", Infinity],
  ["immediately reports a non-retryable rename error", "EXDEV", Infinity],
]) {
  test(`atomic skill installation ${name}`, { skip: code === "EPERM" && process.platform !== "win32" }, (t) => {
    const root = fs.mkdtempSync(join(tmpdir(), "wjx-install-rename-"));
    const destination = join(root, "skill");
    const installed = join(destination, "SKILL.md");
    t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
    fs.mkdirSync(destination);
    fs.writeFileSync(installed, "original");

    const realRename = fs.renameSync;
    const error = Object.assign(new Error("simulated rename failure"), { code });
    let attempts = 0;
    const mock = t.mock.method(fs, "renameSync", (from, to) => {
      if (to === destination && from.endsWith("stage-0") && ++attempts <= failures) {
        assert.ok(attempts <= 50, "rename retries must be bounded");
        throw error;
      }
      return realRename(from, to);
    });
    syncBuiltinESMExports();
    try {
      const install = () => replaceTargetsAtomically(root, [{ destination, stage(path) {
        fs.mkdirSync(path);
        const file = join(path, "SKILL.md");
        fs.writeFileSync(file, "replacement");
        return [file];
      } }]);
      if (failures === 1) {
        assert.deepEqual(install(), [installed]);
        assert.equal(attempts, 2);
        assert.equal(fs.readFileSync(installed, "utf8"), "replacement");
      } else {
        assert.throws(install, (thrown) => thrown === error);
        if (code === "EXDEV") assert.equal(attempts, 1);
        else assert.ok(attempts > 1);
        assert.equal(fs.readFileSync(installed, "utf8"), "original");
      }
      assert.deepEqual(fs.readdirSync(root), ["skill"]);
    } finally {
      mock.mock.restore();
      syncBuiltinESMExports();
    }
  });
}
