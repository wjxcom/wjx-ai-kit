import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(packageRoot, "..");
const destination = resolve(packageRoot, "dist/capabilities");
mkdirSync(destination, { recursive: true });
for (const name of ["agent-contract.json", "jsonl-qtypes.json"]) {
  const source = resolve(root, "capabilities", name);
  if (existsSync(source)) cpSync(source, resolve(destination, name));
}
// The Agent API manifest snapshot is the offline fallback for `wjx agent`
// commands and the local MCP server; the package cannot run without it.
const agentManifest = resolve(packageRoot, "manifest", "agent-api.json");
if (!existsSync(agentManifest)) throw new Error(`Agent API manifest snapshot missing: ${agentManifest}`);
cpSync(agentManifest, resolve(destination, "agent-api.json"));
