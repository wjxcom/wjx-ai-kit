import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { CLI_CLIENT_VERSION } from "../dist/lib/client-info.js";
import { AGENT_MANIFEST_PATH, fetchAgentManifest } from "../dist/lib/agent/manifest.js";

// AgentClientVersion.Check normalizes the configured minimum to at least three
// components and drops a fourth zero, v prefix and prerelease/build suffix.
function versionParts(text) {
  const match = /^v?(\d+(?:\.\d+){0,3})(?:[-+ ].*)?$/i.exec(text?.trim());
  assert.ok(match, "test site manifest must contain a valid min_client_version");
  return [...match[1].split(".").map(Number), 0, 0, 0].slice(0, 4);
}

async function checkVersionGate(baseUrl) {
  // Use the shipped manifest client: a bundled/offline fallback must not pass.
  const manifest = await fetchAgentManifest({ baseUrl, timeoutMs: 20_000 });
  assert.ok(manifest.operations.some(op => op.name === "capabilities_get"), "current CLI did not receive the test site manifest");
  const minimum = versionParts(manifest.min_client_version);
  assert.ok(minimum.some(part => part > 0), "configure a nonzero minimum supported by the current CLI on the test site");
  const current = versionParts(CLI_CLIENT_VERSION);
  const differing = current.findIndex((part, i) => part !== minimum[i]);
  assert.ok(differing < 0 || current[differing] > minimum[differing], "the site admitted a CLI below its advertised minimum");

  const old = await fetch(baseUrl + AGENT_MANIFEST_PATH, {
    headers: { Accept: "application/json", "X-WJX-Client": "wjx-cli", "X-WJX-Client-Version": "0.0.0" },
    redirect: "error", signal: AbortSignal.timeout(20_000),
  });
  assert.equal(old.status, 400, "the obsolete version must be rejected on the same manifest endpoint");
  const result = await old.json();
  assert.equal(result.ok, false);
  assert.equal(result.code, "UPGRADE_REQUIRED");
  assert.deepEqual(versionParts(result.data?.min_client_version), minimum, "upgrade response and manifest disagree");
  assert.equal(result.data?.upgrade_command, "npm install -g wjx-cli@latest");
  return manifest.min_client_version;
}

test("the manifest version gate admits the packaged CLI and gives an obsolete client the configured upgrade", async t => {
  const requests = [];
  const server = createServer((req, res) => {
    const version = req.headers["x-wjx-client-version"];
    requests.push([req.method, req.url, req.headers["x-wjx-client"], version, req.headers.authorization]);
    const obsolete = version === "0.0.0";
    res.writeHead(obsolete ? 400 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obsolete
      ? { ok: false, code: "UPGRADE_REQUIRED", data: { min_client_version: "0.1.0", upgrade_command: "npm install -g wjx-cli@latest" } }
      : { min_client_version: "0.1", operations: [{ name: "capabilities_get", path: "/agent/v1/capabilities", method: "GET" }] }));
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await checkVersionGate("http://127.0.0.1:" + server.address().port);
  assert.deepEqual(requests, [CLI_CLIENT_VERSION, "0.0.0"].map(version =>
    ["GET", AGENT_MANIFEST_PATH, "wjx-cli", version, undefined]));
});

test("verify the configured test site's CLI version gate", { skip: process.env.WJX_AGENT_VERSION_E2E !== "1" }, async t => {
  const url = new URL(process.env.WJX_AGENT_BASE_URL);
  assert.ok(["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash &&
    !/(^|\.)wjx\.cn\.?$/i.test(url.hostname), "set WJX_AGENT_BASE_URL to the test site");
  const minimum = await checkVersionGate(url.href.replace(/\/+$/, ""));
  t.diagnostic("wjx-cli " + CLI_CLIENT_VERSION + " accepted; 0.0.0 rejected; site minimum " + minimum);
});
