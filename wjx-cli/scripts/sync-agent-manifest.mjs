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
  const saved = JSON.parse(readFileSync(path, "utf8"));
  const old = operations(saved);
  // The bundled catalog also includes extensions absent from the public API.
  // Removing a command or schema requires an explicit review of its bindings.
  const local = saved.operations.filter(op => !next.has(op.name));
  const candidate = {
    ...live,
    operations: [...live.operations, ...local],
    schemas: { ...saved.schemas, ...live.schemas },
  };
  if (local.length) console.log("Operations local-only (kept):", local.map(op => op.name).join(", "));
  if (args[0] === "--check") {
    const added = [...next.keys()].filter(k => !old.has(k));
    const changed = [...next.keys()].filter(k => old.has(k) && !isDeepStrictEqual(next.get(k), old.get(k)));
    const sections = [...new Set([...Object.keys(candidate), ...Object.keys(saved)])]
      .filter(k => k === "operations" ? added.length || changed.length : !isDeepStrictEqual(candidate[k], saved[k]));
    if (sections.length) {
      console.error("Different manifest sections:", sections.join(", "));
      if (added.length) console.error("Operations added:", added.join(", "));
      if (changed.length) console.error("Operations changed:", changed.join(", "));
      throw new Error("Agent API updates available; review the differences before syncing");
    }
    console.log(`Public operations up to date (${next.size} public, ${old.size} bundled)`);
  } else {
    writeFileSync(path, JSON.stringify(candidate, null, 2) + "\n", "utf8");
    console.log(`Updated Agent API manifest (${candidate.operations.length} operations)`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
