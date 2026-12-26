import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { patChecksum } from "../dist/lib/agent/credentials.js";
import { createCredentialPrompt } from "../dist/lib/agent/credential-prompt.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

const body = "wjx_pat_" + "A".repeat(43);
const pat = body + patChecksum(body);
const identity = {
  ok: true, code: "OK",
  data: { account: { plan: "Professional", is_sub_account: false }, token: { scopes: ["account:read", "survey:write"], expires_at: "2027-04-01" } },
};
const subIdentity = { ...identity, data: { ...identity.data, account: { ...identity.data.account, is_sub_account: true, company_id: 101 } } };

async function session(t, response = ({ request }) => request.path === "/agent/v1/capabilities" ? identity
  : request.path.startsWith("/agent/v1/surveys") ? { ok: true, code: "OK", data: { surveys: [] } }
    : { result: true, data: { total_count: 2 } }) {
  const fixture = await startFixture({ response });
  t.after(() => fixture.close());
  const env = { WJX_API_KEY: "", WJX_TOKEN: "", WJX_AGENT_TOKEN_PATH: join(fixture.tempDir, "pat.json"),
    WJX_AGENT_BASE_URL: fixture.baseUrl, WJX_PROFILES_PATH: join(fixture.tempDir, "profiles.json") };
  const run = (args, extra) => fixture.run(args, { env: { ...env, ...extra } });
  return { fixture, env, run };
}

test("credential prompts accept a Windows paste after a malformed value without echoing either secret", async (t) => {
  const input = new PassThrough(), output = new PassThrough();
  let text = "";
  output.on("data", chunk => { text += chunk; });
  const prompt = createCredentialPrompt(input, output);
  t.after(() => prompt.close());
  const token = prompt.personalToken();
  input.write("incomplete-credential\r\n");
  await new Promise(resolve => setImmediate(resolve));
  assert.match(text, /重新粘贴/);
  input.write("\x1b[200~  " + pat + "  \x1b[201~");
  assert.match(text, /\*{4}$/);
  input.write("\r\n");
  assert.equal(await token, pat);
  assert.ok(!text.includes(pat) && !text.includes("incomplete-credential"));
  const next = prompt.question("继续？");
  input.write("y\r");
  assert.equal(await next, "y");
});

test("doctor reports both missing credentials, then accepts a single configured channel", async (t) => {
  const { fixture, run } = await session(t);
  const empty = await run(["doctor"]);
  assert.equal(empty.exitCode, 1);
  const data = JSON.parse(empty.stdout).data;
  assert.equal(data.agent_token.status, "fail");
  assert.equal(data.api_key.status, "fail");
  assert.deepEqual(data.checks.filter(c => c.status === "fail").map(c => c.check).sort(), ["WJX_API_KEY", "个人访问令牌"]);
  assert.match(empty.stdout, /主账号建议同时配置 AgentToken 和 ApiKey/);
  assert.equal(fixture.requests().length, 0);
  const single = await run(["doctor"], { WJX_API_KEY: "single-credential" });
  assert.equal(single.exitCode, 0, single.stderr);
  const one = JSON.parse(single.stdout).data;
  assert.equal(one.agent_token.status, "info");
  assert.equal(one.api_key.status, "ok");
});

test("capabilities preserves raw scopes and exposes readable names, including unknown future scopes", async (t) => {
  const scopes = ["survey:write", "points:read", "future:read"];
  const { run } = await session(t, { ...identity, data: { ...identity.data, token: { scopes } } });
  const result = await run(["agent", "capabilities"], { WJX_TOKEN: pat });
  assert.equal(result.exitCode, 0, result.stderr);
  const data = JSON.parse(result.stdout).data;
  assert.deepEqual(data.token.scopes, scopes);
  assert.deepEqual(data.token.scope_names, ["创建和编辑问卷", "查看 AI 点数用量和交易明细", "future:read"]);
});

test("init checks both credential types, saves them separately and never prints them", async (t) => {
  const { fixture, env, run } = await session(t);
  const key = "openapi-private-test";
  const args = ["--api-key", key, "init", "--token", pat, "--no-install-skill"];
  const preview = await run(["--dry-run", ...args]);
  assert.equal(preview.exitCode, 0, preview.stderr);
  assert.ok(!preview.stdout.includes(key) && !preview.stdout.includes(pat));
  assert.equal(fixture.requests().length, 0);
  await assert.rejects(readFile(env.WJX_AGENT_TOKEN_PATH), { code: "ENOENT" });
  const result = await run(args);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.match(result.stderr, /Professional/);
  assert.match(result.stderr, /account:read/);
  assert.ok(!result.stderr.includes(key) && !result.stderr.includes(pat));
  assert.deepEqual(fixture.requests().map(r => [new URL(r.path, fixture.baseUrl).pathname, r.headers.authorization]), [
    ["/agent/v1/capabilities", "Bearer " + pat], ["/openapi/default.aspx", "Bearer " + key],
  ]);
  assert.deepEqual(JSON.parse(await readFile(env.WJX_AGENT_TOKEN_PATH, "utf8")), { token: pat });
  const config = JSON.parse(await readFile(fixture.env.WJX_CONFIG_PATH, "utf8"));
  assert.equal(config.apiKey, key);
  assert.equal(config.token, undefined);
  const diagnostics = JSON.parse((await run(["whoami"])).stdout).data;
  assert.equal(diagnostics.legacy_command_channel, "agent_api");
  assert.equal(diagnostics.agent_token.source, "file");
  assert.ok(diagnostics.api_key.source);
});

test("subaccounts never configure or probe ApiKey, including environment and saved tokens", async (t) => {
  const { fixture, env, run } = await session(t, subIdentity);
  const key = "subaccount-test-key";
  const add = ["--api-key", key, "init", "--no-install-skill"];
  const both = await run([...add, "--token", pat]);
  assert.equal(both.exitCode, 1, both.stderr);
  assert.equal(JSON.parse(both.stderr).error.agent_token_saved, true);
  assert.deepEqual(JSON.parse(await readFile(env.WJX_AGENT_TOKEN_PATH, "utf8")), { token: pat });
  for (const extra of [{}, { WJX_TOKEN: pat }]) {
    const result = await run(add, extra);
    assert.equal(result.exitCode, 1);
    assert.match(JSON.parse(result.stderr).error.message, /主账号/);
    assert.ok(!result.stderr.includes(key));
  }
  await assert.rejects(readFile(fixture.env.WJX_CONFIG_PATH), { code: "ENOENT" });
  await writeFile(fixture.env.WJX_CONFIG_PATH, JSON.stringify({ apiKey: key }));
  const login = await run(["agent", "login", "--token", pat]);
  assert.equal(login.exitCode, 0, login.stdout);
  const init = await run(["--non-interactive", "init"]);
  assert.equal(init.exitCode, 0, init.stderr);
  assert.doesNotMatch(init.stderr, /ApiKey|WJX_API_KEY/);
  for (const name of ["whoami", "doctor"]) {
    const result = await run([name], { WJX_API_KEY: key });
    assert.equal(result.exitCode, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.agent_token.account.is_sub_account, true);
    assert.equal(data.legacy_command_channel, "agent_api");
    assert.deepEqual(data.api_key, { source: null, status: "skip" });
    assert.doesNotMatch(result.stdout, /--api-key|WJX_API_KEY/);
  }
  assert.ok(fixture.requests().every(r => r.path === "/agent/v1/capabilities" && r.headers.authorization === "Bearer " + pat));
});

test("an active environment subaccount prevents init from probing a key for a different main-account PAT", async (t) => {
  const active = "fixture-site-token";
  const main = { ...identity, data: { ...identity.data, account: { ...identity.data.account, company_id: 101 } } };
  const { fixture, run } = await session(t, ({ request }) => request.headers.authorization === "Bearer " + active ? subIdentity : main);
  const env = { WJX_TOKEN: active, WJX_API_KEY: "inactive-key" };
  const init = await run(["init", "--token", pat, "--api-key", "new-key", "--no-install-skill"], env);
  assert.equal(init.exitCode, 1);
  assert.match(JSON.parse(init.stderr).error.message, /主账号/);
  assert.equal(JSON.parse(init.stderr).error.agent_token_saved, false);
  const current = await run(["--non-interactive", "init"], env);
  assert.equal(current.exitCode, 0, current.stderr);
  assert.doesNotMatch(current.stderr, /ApiKey|WJX_API_KEY/);
  const who = await run(["whoami"], env);
  assert.equal(who.exitCode, 0, who.stderr);
  assert.equal(JSON.parse(who.stdout).data.agent_token.account.is_sub_account, true);
  assert.ok(fixture.requests().every(r => r.path === "/agent/v1/capabilities"));
  await assert.rejects(readFile(fixture.env.WJX_CONFIG_PATH), { code: "ENOENT" });
});

test("unknown account role is insufficient to configure a second credential", async (t) => {
  const unknown = { ...identity, data: { ...identity.data, account: { plan: "Professional" } } };
  const { fixture, run } = await session(t, unknown);
  const result = await run(["init", "--api-key", "key", "--no-install-skill"], { WJX_TOKEN: pat });
  assert.equal(result.exitCode, 1, result.stderr);
  assert.deepEqual(fixture.requests().map(r => r.path), ["/agent/v1/capabilities"]);
  await assert.rejects(readFile(fixture.env.WJX_CONFIG_PATH), { code: "ENOENT" });
});

test("a restricted main-account ApiKey does not invalidate the independently verified PAT", async (t) => {
  const { fixture, env, run } = await session(t, ({ request }) =>
    request.path === "/agent/v1/capabilities" ? identity : { result: false, errorcode: 403, errormsg: "操作权限不足" });
  const key = "restricted-key";
  const init = await run(["init", "--api-key", key, "--token", pat, "--no-install-skill"]);
  assert.equal(init.exitCode, 1);
  assert.equal(JSON.parse(init.stderr).error.agent_token_saved, true);
  assert.deepEqual(JSON.parse(await readFile(env.WJX_AGENT_TOKEN_PATH, "utf8")), { token: pat });
  await assert.rejects(readFile(fixture.env.WJX_CONFIG_PATH), { code: "ENOENT" });
  for (const name of ["whoami", "doctor"]) {
    const result = await run([name], { WJX_API_KEY: key });
    assert.equal(result.exitCode, name === "doctor" ? 1 : 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.api_key.status, "fail");
    assert.equal(data.agent_token.status, "ok");
    assert.equal(data.legacy_command_channel, "agent_api");
    assert.ok(data.checks.some(check => check.status === "fail" && check.detail.includes("操作权限不足")));
  }
});

test("a malformed or expired PAT cannot replace an already saved PAT", async (t) => {
  const { fixture, env, run } = await session(t, { ok: false, code: "TOKEN_EXPIRED" });
  await writeFile(env.WJX_AGENT_TOKEN_PATH, JSON.stringify({ token: "old" }));
  const bad = await run(["init", "--token", pat.slice(0, -1), "--no-install-skill"]);
  assert.equal(bad.exitCode, 2);
  assert.equal(fixture.requests().length, 0);
  const expired = await run(["init", "--token", pat, "--no-install-skill"]);
  assert.equal(expired.exitCode, 1);
  assert.equal(JSON.parse(expired.stderr).error.agent_code, "TOKEN_EXPIRED");
  const login = await run(["agent", "login", "--token", pat], { WJX_API_KEY: "test-key" });
  assert.equal(login.exitCode, 3, login.stdout);
  assert.equal(JSON.parse(login.stdout).code, "TOKEN_EXPIRED");
  assert.equal(fixture.requests().length, 2);
  assert.deepEqual(JSON.parse(await readFile(env.WJX_AGENT_TOKEN_PATH, "utf8")), { token: "old" });
});

test("PAT setup and diagnostics preserve the server's CLI upgrade instructions", async (t) => {
  const data = { min_client_version: "0.5.0", upgrade_command: "npm install -g wjx-cli@latest" };
  const { fixture, env, run } = await session(t, { ok: false, code: "UPGRADE_REQUIRED", data });
  for (const args of [["init", "--token", pat, "--no-install-skill"], ["whoami"]]) {
    const result = await run(args, { WJX_TOKEN: pat });
    assert.equal(result.exitCode, 1);
    const { error } = JSON.parse(result.stderr);
    assert.equal(error.code, "UPGRADE_REQUIRED");
    assert.equal(error.min_client_version, data.min_client_version);
    assert.equal(error.upgrade_command, data.upgrade_command);
  }
  const doctor = await run(["doctor"], { WJX_TOKEN: pat });
  assert.equal(doctor.exitCode, 1);
  const { checks } = JSON.parse(doctor.stdout).data;
  assert.ok(checks.some((check) => check.status === "fail" && check.detail.includes(data.upgrade_command)));
  assert.deepEqual(fixture.requests().map((r) => r.path), Array(3).fill("/agent/v1/capabilities"));
  await assert.rejects(readFile(env.WJX_AGENT_TOKEN_PATH), { code: "ENOENT" });
});

test("non-interactive init checks the configured PAT and dry-run never checks or saves it", async (t) => {
  const { fixture, env, run } = await session(t);
  const args = ["--non-interactive", "init"];
  const without = await run(args);
  assert.equal(without.exitCode, 1);
  assert.match(JSON.parse(without.stderr).error.message, /AgentTokens\.aspx/);
  const preview = await run(["--dry-run", ...args], { WJX_TOKEN: pat });
  assert.equal(preview.exitCode, 0);
  assert.equal(fixture.requests().length, 0);
  const configured = await run(args, { WJX_TOKEN: pat });
  assert.equal(configured.exitCode, 0, configured.stderr);
  assert.match(configured.stderr, /Professional/);
  assert.ok(!configured.stderr.includes(pat));
  assert.deepEqual(fixture.requests().map(r => r.path), ["/agent/v1/capabilities"]);
  await assert.rejects(readFile(env.WJX_AGENT_TOKEN_PATH), { code: "ENOENT" });
  await writeFile(env.WJX_AGENT_TOKEN_PATH, "{");
  const invalid = await run(args);
  assert.equal(JSON.parse(invalid.stderr).error.code, "AUTH_ERROR");
  assert.match(invalid.stderr, /令牌文件格式无效/);
  assert.equal(fixture.requests().length, 1);
});

test("PAT-only diagnostics show source, scopes, affected commands and selected channel", async (t) => {
  const { fixture, run } = await session(t);
  for (const name of ["whoami", "doctor"]) {
    const result = await run([name], { WJX_TOKEN: pat });
    assert.equal(result.exitCode, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.legacy_command_channel, "agent_api");
    assert.equal(data.agent_token.source, "env");
    assert.equal(data.agent_token.format, "pat");
    assert.deepEqual(data.agent_token.account, identity.data.account);
    assert.equal(data.agent_token.expires_at, identity.data.token.expires_at);
    assert.deepEqual(data.agent_token.scopes, identity.data.token.scopes);
    assert.deepEqual(data.agent_token.scope_names, ["查看账号能力和 AI 点数余额", "创建和编辑问卷"]);
    assert.ok(data.agent_token.missing_scopes.find(x => x.scope === "survey:publish").commands.includes("wjx agent survey publish"));
    assert.ok(!data.agent_token.missing_scopes.some(x => x.scope === "survey:read"));
    assert.ok(!result.stdout.includes(pat));
  }
  assert.deepEqual(fixture.requests().map(x => x.path), ["/agent/v1/capabilities", "/agent/v1/capabilities"]);
});

test("diagnostics do not probe a PAT when the selected tenant's credentialRef is unresolved", async (t) => {
  const { fixture, env, run } = await session(t);
  await writeFile(env.WJX_PROFILES_PATH, JSON.stringify({ version: 1, profiles: { tenant: { credentialRef: "TENANT_TEST" } } }));
  for (const name of ["whoami", "doctor"]) {
    const result = await run(["--profile", "tenant", name], { WJX_TOKEN: pat, WJX_CREDENTIAL_TENANT_TEST: "" });
    assert.equal(result.exitCode, 1);
    assert.match(result.stdout + result.stderr, /WJX_CREDENTIAL_TENANT_TEST/);
  }
  assert.equal(fixture.requests().length, 0);
});

test("a blank WJX_API_KEY preserves the saved key for diagnostics while migrated commands prefer AgentToken", async (t) => {
  const { fixture, run } = await session(t);
  const key = "saved-default-key";
  await writeFile(fixture.env.WJX_CONFIG_PATH, JSON.stringify({ apiKey: key }));
  const env = { WJX_API_KEY: "   ", WJX_TOKEN: pat };
  for (const name of ["whoami", "doctor"]) {
    const result = await run([name], env);
    assert.equal(result.exitCode, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.api_key.source, fixture.env.WJX_CONFIG_PATH);
    assert.equal(data.legacy_command_channel, "agent_api");
  }
  const result = await run(["survey", "list"], env);
  assert.equal(result.exitCode, 0, result.stderr);
  const last = fixture.requests().at(-1);
  assert.equal(new URL(last.path, fixture.baseUrl).pathname, "/agent/v1/surveys");
  assert.equal(last.headers.authorization, "Bearer " + pat);
});

test("an unreadable PAT file prevents an unverified switch to ApiKey", async (t) => {
  const { fixture, run } = await session(t);
  const env = { WJX_API_KEY: "diagnostic-key", WJX_AGENT_TOKEN_PATH: fixture.tempDir };
  for (const name of ["whoami", "doctor"]) {
    const result = await run([name], env);
    assert.equal(result.exitCode, 1);
    const info = name === "doctor" ? JSON.parse(result.stdout).data : JSON.parse(result.stderr).error;
    assert.equal(info.legacy_command_channel, null);
    assert.deepEqual(info.api_key, { source: null, status: "skip" });
    assert.equal(info.agent_token.source, "unreadable-file");
    assert.equal(info.agent_token.status, "fail");
    assert.ok(info.checks.some(x => x.status === "fail" && x.detail.includes("WJX_AGENT_TOKEN_PATH")));
  }
  assert.equal(fixture.requests().length, 0);
});

test("a damaged token file is not a missing credential or an OpenAPI dry-run route", async (t) => {
  const { fixture, env, run } = await session(t);
  const native = ["agent", "survey", "pause", "42"];
  const legacy = ["survey", "list"];
  for (const args of [native, legacy]) {
    const preview = await run(["--dry-run", ...args]);
    assert.equal(preview.exitCode, 0, preview.stderr);
  }
  await writeFile(env.WJX_AGENT_TOKEN_PATH, '{"token":"sensitive-truncated');
  for (const [path, reason] of [[env.WJX_AGENT_TOKEN_PATH, /令牌文件格式无效/], [fixture.tempDir, /无法读取个人访问令牌文件/]]) {
    const creds = { WJX_AGENT_TOKEN_PATH: path };
    for (const flags of [[], ["--dry-run"]]) {
      const old = await run([...flags, ...legacy], creds);
      assert.equal(old.exitCode, 1);
      assert.equal(old.stdout, "");
      const error = JSON.parse(old.stderr).error;
      assert.equal(error.code, "AUTH_ERROR");
      assert.match(error.message, reason);
      const agent = await run([...flags, ...native], creds);
      assert.equal(agent.exitCode, 3);
      const envelope = JSON.parse(agent.stdout);
      assert.equal(envelope.code, "AUTH_REQUIRED");
      assert.equal(envelope.write_state, "not_written");
      assert.match(envelope.message, reason);
      assert.ok(!(old.stderr + agent.stdout + agent.stderr).includes("sensitive-truncated"));
    }
    const init = await run(["--non-interactive", "init"], creds);
    assert.equal(JSON.parse(init.stderr).error.code, "AUTH_ERROR");
    assert.match(JSON.parse(init.stderr).error.message, reason);
  }
  assert.equal(fixture.requests().length, 0);
  const key = await run(legacy, { WJX_API_KEY: "configured-key" });
  assert.equal(key.exitCode, 1, key.stderr);
  const token = await run(["agent", "capabilities"], { WJX_TOKEN: pat });
  assert.equal(token.exitCode, 0, token.stdout);
  assert.deepEqual(fixture.requests().map(r => new URL(r.path, fixture.baseUrl).pathname),
    ["/agent/v1/capabilities"]);
});
