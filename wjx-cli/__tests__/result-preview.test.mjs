import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../../wjx-skills/wjx-cli-use/references/preview-result.mjs", import.meta.url));

function prepare(t, html, map) {
  const dir = mkdtempSync(join(tmpdir(), "wjx-static-preview-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "images"));
  writeFileSync(join(dir, "images", "map.json"), JSON.stringify(map));
  writeFileSync(join(dir, "input.html"), html);
  const run = output => spawnSync(process.execPath, [script, "input.html", "images/map.json", output], { cwd: dir, encoding: "utf8" });
  return { dir, run, read: name => readFileSync(join(dir, name), "utf8") };
}

test("result preview embeds mapped CSS and img sources relative to the map and keeps the original intact", t => {
  const html = '<!DOCTYPE html><html><head><style>body{background:url("banner.png")}</style></head>' +
    '<body style="background:url(\'/banner\')"><img alt="A > B" data-src="other" src="https://example.invalid/a?x=1&amp;y=2" ' +
    'srcset="other" onerror="throw 0"><script>alert(1)</script></body></html>';
  const { dir, run, read } = prepare(t, html, { "/banner": "a.png", "banner.png": "a.png", "https://example.invalid/a?x=1&y=2": "a.png" });
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  writeFileSync(join(dir, "images/a.png"), Buffer.from(png, "base64"));
  const result = run("new.html");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { path: join(dir, "new.html"), embedded: 3, missing: [] });
  assert.equal(read("input.html"), html);
  const preview = read("new.html");
  assert.equal(preview.split("data:image/png;base64," + png).length - 1, 3);
  assert.match(preview, /default-src 'none'/);
  assert.match(preview, /data-src="other"/);
  assert.doesNotMatch(preview, /example\.invalid|<script|onerror|srcset/);
  assert.notEqual(run("input.html").status, 0);
  assert.equal(read("input.html"), html);
});

test("browser preview serves only the static snapshot and never reads other local files", { timeout: 12000 }, async t => {
  const { dir, read } = prepare(t, '<h1>报告预览</h1><script>alert(1)</script>', {});
  const child = fork(script, [join(dir, "input.html"), join(dir, "images/map.json"), join(dir, "预览.html"), "--serve-child"],
    { silent: true, windowsHide: true });
  const exited = once(child, "exit");
  try {
    const [reply] = await once(child, "message", { signal: AbortSignal.timeout(5000) });
    child.disconnect();
    assert.match(reply.preview_url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+$/);
    assert.ok(Date.parse(reply.expires_at) > Date.now());
    const page = await fetch(reply.preview_url);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type"), /^text\/html; charset=utf-8/);
    assert.match(page.headers.get("content-security-policy"), /sandbox/);
    assert.equal(await page.text(), read("预览.html"));
    assert.equal((await fetch(new URL("/input.html", reply.preview_url))).status, 404);
    assert.equal((await fetch(reply.preview_url, { method: "POST" })).status, 404);
  } finally {
    child.kill();
    await exited;
  }
});

test("unmapped images are reported without signed query values; a URL cannot be used as a local file", t => {
  const { run, read, dir } = prepare(t, '<img src="https://example.invalid/u.png?sig=omitted"><img src="missing.png">', {});
  const result = run("preview.html");
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout).missing, ["https://example.invalid/u.png", "missing.png"]);
  assert.match(result.stdout, /403/);
  assert.doesNotMatch(result.stdout + read("preview.html"), /omitted/);
  writeFileSync(join(dir, "images/map.json"), JSON.stringify({ "missing.png": "https://example.invalid/b.png" }));
  const rejected = run("rejected.html");
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /本地文件/);
  assert.equal(existsSync(join(dir, "rejected.html")), false);
});
