#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const path = new URL("../manifest/agent-api.json", import.meta.url);
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const args = process.argv.slice(2);

function operations(manifest) {
  if (!Array.isArray(manifest?.operations) || !manifest.operations.length || !manifest.schemas || typeof manifest.schemas !== "object" || Array.isArray(manifest.schemas))
    throw new Error("Invalid Agent API manifest: operations and schemas are required");
  const byName = new Map();
  for (const operation of manifest.operations) {
    if (!operation?.name || typeof operation.name !== "string" || byName.has(operation.name))
      throw new Error("Invalid or duplicate Agent API operation name");
    byName.set(operation.name, operation);
  }
  return byName;
}

try {
  if (args.length && !(args.length === 1 && args[0] === "--check")) throw new Error("Usage: node scripts/sync-agent-manifest.mjs [--check]");
  const base = new URL(process.env.WJX_AGENT_BASE_URL?.trim() || "https://agent-api.wjx.cn");
  if (!["https:", "http:"].includes(base.protocol) || base.username || base.password || base.search || base.hash)
    throw new Error("WJX_AGENT_BASE_URL must be an HTTP(S) base URL without credentials, query or fragment");
  base.pathname = base.pathname.replace(/\/+$/, "") + "/agent/v1/manifest";
  const response = await fetch(base, {
    headers: { Accept: "application/json", "X-WJX-Client": "wjx-cli", "X-WJX-Client-Version": version },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Agent API manifest: HTTP ${response.status}`);
  const live = await response.json();
  const next = operations(live);
  if (args[0] !== "--check") {
    writeFileSync(path, JSON.stringify(live, null, 2) + "\n", "utf8");
    console.log(`Updated Agent API manifest (${next.size} operations)`);
  } else {
    const saved = JSON.parse(readFileSync(path, "utf8"));
    if (!isDeepStrictEqual(live, saved)) {
      const old = operations(saved);
      const sections = [...new Set([...Object.keys(live), ...Object.keys(saved)])].filter(k => !isDeepStrictEqual(live[k], saved[k]));
      console.error("Different manifest sections:", sections.join(", "));
      for (const [label, names] of [
        ["added", [...next.keys()].filter(k => !old.has(k))],
        ["removed", [...old.keys()].filter(k => !next.has(k))],
        ["changed", [...next.keys()].filter(k => old.has(k) && !isDeepStrictEqual(next.get(k), old.get(k)))],
      ]) if (names.length) console.error(`Operations ${label}: ${names.join(", ")}`);
      throw new Error("Bundled Agent API manifest differs; sync it and review the changes");
    }
    console.log(`Agent API manifest matches (${next.size} operations)`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
