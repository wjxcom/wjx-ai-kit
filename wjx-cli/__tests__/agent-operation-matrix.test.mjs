import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { cases, inputs } from "./fixtures/agent-operations.mjs";
import { startFixture } from "./fixtures/http-fixture.mjs";

const manifest = JSON.parse(await readFile(new URL("../manifest/agent-api.json", import.meta.url), "utf8"));
const token = "fixture-matrix-token";
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

test("each bundled Agent operation has exactly one CLI scenario", () => {
  const names = cases.map(([name]) => name);
  assert.equal(names.length, new Set(names).size);
  assert.deepEqual(names.sort(), manifest.operations.map(op => op.name).sort());
});

test("CLI → Agent HTTP contract", async t => {
  const fixture = await startFixture({
    cli: process.env.WJX_ACCEPTANCE_CLI || undefined,
    timeout: 30_000,
    env: { WJX_TOKEN: token, WJX_API_KEY: "", WJX_PROFILE: "default" },
    response: ({ requests }) => ({
      ok: true, code: "OK", request_id: "req-" + requests.length, data: { marker: "loopback" },
    }),
  });
  t.after(() => fixture.close());
  fixture.env.WJX_PROFILES_PATH = join(fixture.tempDir, "profiles.json");
  for (const [filename, value] of Object.entries(inputs)) {
    await writeFile(join(fixture.tempDir, filename), typeof value === "string" ? value : "\uFEFF" + JSON.stringify(value));
  }
  const run = async (args, exit = 0) => {
    const result = await fixture.run(["--non-interactive", "--format", "json", ...args], { cwd: fixture.tempDir });
    assert.equal(result.exitCode, exit, result.stdout + result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /fixture-matrix-token/);
    return JSON.parse(result.stdout);
  };

  for (const [name, command, flags, route, expected = {}] of cases) {
    await t.test(name, async () => {
      const operation = manifest.operations.find(op => op.name === name);
      const args = ["agent", ...command.split(" "), ...flags.split(" ").filter(Boolean)];
      const [method, path] = route.split(" ");
      const before = fixture.requests().length;
      const schema = await run(["schema", "agent." + command.replaceAll(" ", ".")]);
      for (const field of ["name", "method", "path", "scope", "risk", "idempotency", "supports_dry_run"]) {
        assert.deepEqual(schema.data[field], operation[field], field);
      }
      assert.deepEqual(schema.data.params, { path: [], query: [], body: [], ...operation.params });
      const declared = manifest.schemas[operation.input_schema.$ref.split("/").at(-1)];
      assert.deepEqual(Object.keys(schema.data.input_schema.properties).sort(), Object.keys(declared.properties).sort());
      assert.deepEqual(schema.data.input_schema.required, declared.required);

      const preview = await run(["--dry-run", ...args]);
      assert.equal(preview.data.kind, "dry-run");
      assert.equal(preview.data.operation, name);
      const [plan] = preview.data.plans;
      assert.equal(plan.method, method);
      assert.match(plan.headers.Authorization, /^Bearer .*\*\*\*\*/);
      assert.equal(fixture.requests().length, before, "introspection must be offline");

      if (["destructive", "write_outward"].includes(operation.risk)) {
        const refused = await run(args, 1);
        assert.equal(refused.code, "CONFIRMATION_REQUIRED");
        assert.equal(fixture.requests().length, before, "no write without confirmation");
      }

      async function send(argv, payload) {
        const offset = fixture.requests().length;
        const result = await run([...argv, "--client-request-id", name]);
        const requests = fixture.requests().slice(offset);
        assert.equal(requests.length, 1);
        const [request] = requests;
        assert.equal(request.method, method);
        const url = new URL(request.path, fixture.url);
        assert.equal(url.pathname, "/agent/v1" + path);
        assert.deepEqual([...url.searchParams].sort(), method === "GET" ? Object.entries(payload).sort() : []);
        if (method === "GET") assert.equal(request.body, "");
        else assert.deepEqual(JSON.parse(request.body || "{}"), payload);
        assert.equal(request.headers.authorization, "Bearer " + token);
        assert.equal(request.headers["x-client-request-id"], name);
        const key = request.headers["idempotency-key"];
        if (operation.idempotency.startsWith("key")) assert.match(key, uuid);
        else assert.equal(key, undefined);
        assert.equal(result.ok, true);
        assert.equal(result.request_id, "req-" + (offset + 1));
        assert.equal(result.data.marker, "loopback");
        return url.href;
      }

      if (operation.supports_dry_run) {
        const validate = [...args];
        const payload = { ...expected, dry_run: true };
        if (name === "survey_delete") {
          validate.splice(validate.indexOf("--confirm-token"), 2);
          delete payload.confirm_token;
        }
        await send([...validate, "--validate-only"], payload);
      }
      const sent = await send(["--yes", ...args], expected);
      assert.equal(plan.url, sent);
      assert.doesNotMatch(JSON.stringify(preview), /mock-private-/);
    });
  }
});
