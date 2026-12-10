import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { patChecksum } from "../dist/lib/agent/credentials.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
test("the opt-in PAT read smoke compares legacy survey reads and routes every request to Agent API", async t => {
  const title = "fixture-read-survey-42";
  const detail = { survey_id: "42", title, status: "paused", response_count: 2, response_total: 3 };
  const content = {
    survey: { title, type: "survey" },
    questions: [{ qtype: "单选", title: "问题", select: ["甲", "乙"] }],
  };
  const settings = {
    time: { start_at: null, end_at: null }, after_submit: {}, data_push: {}, url_params: {}, partner_limits: {},
    versions: { time: "t1", after_submit: "a1", data_push: "d1", url_params: "u1", partner_limits: "p1" },
  };
  const requests = [];
  const fixture = await startFixture({ response: ({ request }) => {
    requests.push(request);
    const path = request.path.split("?")[0];
    let data;
    if (path === "/agent/v1/capabilities") data = { token: { auth_type: "pat", scopes: ["account:read", "survey:read", "survey:settings"] } };
    else if (path === "/agent/v1/surveys") data = { items: [{ survey_id: "42", title, type: "survey", status: "paused" }] };
    else if (path === "/agent/v1/surveys/42") data = detail;
    else if (path === "/agent/v1/surveys/42/content") data = content;
    else if (path === "/agent/v1/surveys/42/settings") data = settings;
    else return { ok: false, code: "UNEXPECTED_ROUTE", request_id: "fixture-" + requests.length };
    return { ok: true, code: "OK", request_id: "fixture-" + requests.length, data };
  } });
  t.after(() => fixture.close());

  const configDir = await mkdtemp(join(tmpdir(), "wjx-read-migration-"));
  t.after(() => rm(configDir, { recursive: true, force: true }));
  const tokenBody = "wjx_pat_" + "Q".repeat(43);
  const token = tokenBody + patChecksum(tokenBody);
  const profiles = join(configDir, "profiles.json");
  await writeFile(profiles, JSON.stringify({
    version: 1, defaultProfile: "default", profiles: {
      default: {},
      other: { credentialRef: "READ_MIGRATION_OTHER" },
    },
  }));
  const env = {
    ...process.env,
    WJX_AGENT_E2E: "0",
    WJX_AGENT_BASE_URL: fixture.baseUrl,
    WJX_AGENT_E2E_SURVEY_ID: "42",
    WJX_TOKEN: token,
    WJX_API_KEY: "",
    WJX_CREDENTIAL_READ_MIGRATION_OTHER: "deliberately-wrong-profile-key",
    WJX_CONFIG_PATH: join(configDir, ".wjxrc"),
    WJX_PROFILES_PATH: profiles,
    WJX_AGENT_TOKEN_PATH: join(configDir, "agent-token.json"),
    WJX_BASE_URL: "http://127.0.0.1:1",
  };
  const runCli = args => new Promise(resolveResult => execFile(process.execPath, [
    join(packageRoot, "dist", "index.js"), ...args,
  ], { cwd: packageRoot, encoding: "utf8", timeout: 90_000, env },
  (error, stdout, stderr) => resolveResult({ code: error ? error.code ?? 1 : 0, stdout, stderr })));
  const read = async (label, args) => {
    const result = await runCli(["--non-interactive", "--format", "json", ...args]);
    assert.equal(result.code, 0, label + ": " + result.stderr + result.stdout);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.ok, true, label);
    if (args[0] !== "agent") assert.equal(envelope.channel, "agent_api", label);
    assert.ok(typeof envelope.request_id === "string" && envelope.request_id, label + " request_id");
    return envelope.data;
  };
  assert.equal((await read("capabilities", ["agent", "capabilities"])).token.auth_type, "pat");
  const agentDetail = await read("agent survey get", ["agent", "survey", "get", "42", "--detailed"]);
  const agentList = await read("agent survey list", ["agent", "survey", "list", "--keyword", title,
    "--status", "paused", "--sort", "id_asc", "--page-size", "2"]);
  const oldList = await read("survey list", ["survey", "list", "--name_like", title,
    "--status", "2", "--sort", "0", "--page_size", "2"]);
  assert.deepEqual(oldList.items.map(item => item.survey_id), agentList.items.map(item => item.survey_id));
  const agentContent = await read("agent survey content", ["agent", "survey", "content", "get", "42", "--content-format", "create"]);
  const oldGet = await read("survey get", ["survey", "get", "--vid", "42"]);
  assert.deepEqual(oldGet.content, agentContent);
  assert.equal(oldGet.survey.title, agentDetail.title);
  const modernSettings = await read("agent survey settings", [
    "agent", "survey", "settings", "get", "42", "--sections", "time,after_submit,data_push,url_params,partner_limits",
  ]);
  assert.deepEqual(await read("survey settings", ["survey", "settings", "--vid", "42"]), modernSettings);
  const count = await read("response count", ["response", "count", "--vid", "42"]);
  assert.equal(count.response_count, agentDetail.response_count);
  assert.equal(count.response_total, agentDetail.response_total);
  assert.ok(!requests.some(request => !request.headers.authorization?.startsWith("Bearer ") ||
    request.headers.authorization === "Bearer deliberately-wrong-key"));
  assert.equal(requests.length, 10);
  assert.ok(requests.every(request => request.method === "GET" &&
    request.headers.authorization === "Bearer " + token &&
    new URL(request.path, fixture.baseUrl).pathname.startsWith("/agent/v1/")));
  assert.deepEqual(requests.map(request => new URL(request.path, fixture.baseUrl).pathname), [
    "/agent/v1/capabilities",
    "/agent/v1/surveys/42",
    "/agent/v1/surveys",
    "/agent/v1/surveys",
    "/agent/v1/surveys/42/content",
    "/agent/v1/surveys/42",
    "/agent/v1/surveys/42/content",
    "/agent/v1/surveys/42/settings",
    "/agent/v1/surveys/42/settings",
    "/agent/v1/surveys/42",
  ]);
});
