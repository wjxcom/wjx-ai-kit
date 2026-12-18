import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { patChecksum, personalAccessTokenProblem } from "../dist/lib/agent/credentials.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const firstRule = 'if "1::1" then show "2";';
const changedRule = 'if "1::2" then show "2";';
const retainedRule = 'if "1::1" then show "3";';
const moduleOf = (...rules) => "logic { " + rules.join(" ") + " };";
const sortedRules = logic => {
  const block = /^logic\s*\{([\s\S]*)\}\s*;\s*$/.exec(logic.trim());
  assert.ok(block, "expected a complete logic module");
  return block[1].split(";").map(r => r.trim().replace(/\s+/g, " ")).filter(Boolean).sort();
};

function stderrDiagnostic(stderr) {
  let error;
  try { error = JSON.parse(stderr)?.error; } catch { return ""; }
  // Legacy CLI errors can carry full survey data, preview payloads and messages.
  const fields = [
    ["code", error?.code, /^[A-Z][A-Z0-9_]{0,63}$/],
    ["agent_code", error?.agent_code, /^[A-Z][A-Z0-9_]{0,63}$/],
    ["request_id", error?.request_id, /^(?:ag-\d{8}-[a-f0-9]{8}|req-\d{1,10})$/i],
  ];
  return fields.filter(([, value, pattern]) => typeof value === "string" && pattern.test(value))
    .map(([key, value]) => ", " + key + "=" + value).join("");
}

test("draft CLI error diagnostic includes only recognized codes and request IDs", () => {
  const error = { code: "API_ERROR", agent_code: "REQUEST_INVALID", request_id: "ag-20261210-abcdef01",
    message: "private", data: { survey: "private" } };
  assert.equal(stderrDiagnostic(JSON.stringify({ error })),
    ", code=API_ERROR, agent_code=REQUEST_INVALID, request_id=ag-20261210-abcdef01");
  assert.equal(stderrDiagnostic(JSON.stringify({ error: { request_id: "private", agent_code: { raw: "private" } } })), "");
  assert.equal(stderrDiagnostic("private"), "");
});

async function runScenario(t, base, token, dir, { logic, settings }) {
  const url = new URL(base);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  assert.ok(!url.username && !url.password && !url.search && !url.hash &&
    (url.protocol === "https:" || (url.protocol === "http:" && local)) &&
    !/(^|\.)wjx\.cn\.?$/i.test(url.hostname), "explicit HTTPS test host (or loopback) required");
  assert.ok(token && !personalAccessTokenProblem(token), "a valid test-site WJX_TOKEN is required");
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^WJX_/i.test(key))),
    WJX_AGENT_BASE_URL: base, WJX_TOKEN: token, WJX_BASE_URL: "http://127.0.0.1:1",
    WJX_CONFIG_PATH: join(dir, ".wjxrc"), WJX_PROFILES_PATH: join(dir, "profiles.json"),
    WJX_AGENT_TOKEN_PATH: join(dir, "token.json"),
  };
  async function call(label, args, expectedError) {
    const result = await new Promise(resolve => execFile(process.execPath,
      [cli, "--non-interactive", "--format", "json", ...args], { env, timeout: 90_000 },
      (error, stdout, stderr) => resolve({ exit: error ? error.code : 0, stdout, stderr })));
    if (expectedError === "INPUT_ERROR") {
      assert.equal(result.exit, 2, label);
      assert.equal(JSON.parse(result.stderr).error.code, expectedError);
      return;
    }
    let response;
    try { response = JSON.parse(result.stdout); } catch {
      assert.fail(label + " returned no JSON on stdout (exit " + result.exit + stderrDiagnostic(result.stderr) + ")");
    }
    assert.ok(typeof response.request_id === "string" && response.request_id, label + " missing request_id");
    t.diagnostic(label + ": " + response.request_id);
    if (expectedError) {
      assert.ok(Number.isInteger(result.exit) && result.exit !== 0 && response.ok === false && response.code === expectedError &&
        response.write_state === "not_written", label + " did not reject the outdated version without a write");
    } else {
      assert.ok(result.exit === 0 && response.ok === true, label + " failed: " + response.code);
      if (args[0] !== "agent") assert.equal(response.channel, "agent_api");
    }
    return response.data;
  }
  const title = "CLI草稿验收-" + randomUUID().slice(0, 12);
  const input = join(dir, "create.json");
  await writeFile(input, JSON.stringify({ survey: { type: "survey", title }, questions: [
    { qtype: "单选", title: "选择分支", select: ["路径一", "路径二"] },
    { qtype: "简答题", title: "变更目标" }, { qtype: "简答题", title: "保留目标" },
  ] }));
  const created = await call("create disposable draft", ["agent", "survey", "create", "--file", input]);
  assert.match(created.survey_id, /^[1-9]\d*$/);
  const id = created.survey_id;
  t.diagnostic("disposable draft survey_id=" + id);
  assert.equal(created.status, "draft");
  async function verifyDraft() {
    const survey = await call("verify draft", ["agent", "survey", "get", id]);
    assert.ok(survey.survey_id === id && survey.status === "draft" && survey.title === title,
      "the target is not the new test draft");
  }
  await verifyDraft();
  if (logic) await checkLogic(call, id, dir);
  if (settings) await checkSettings(call, id, dir);
  await verifyDraft();
}

async function checkLogic(call, id, dir) {
  const staleFile = join(dir, "stale.dsl");
  const update = (label, logic) => call(label, ["survey", "update", "--vid", id, "--yes", "--dsl", JSON.stringify({ logic })]);
  async function read(...expected) {
    const state = await call("read draft logic", ["agent", "survey", "logic", "get", id]);
    assert.ok(state.can_set === true && state.projection_complete === true && typeof state.logic === "string");
    assert.deepEqual(sortedRules(state.logic), sortedRules(moduleOf(...expected)));
    assert.match(state.version, /^[0-9a-f]{16}$/i);
    return state.version;
  }
  await read();
  await update("set two targets", moduleOf(firstRule, retainedRule));
  const before = await read(firstRule, retainedRule);
  await update("replace one target", moduleOf(changedRule));
  const after = await read(changedRule, retainedRule);
  assert.notEqual(after, before);
  await call("reject empty module", ["survey", "update", "--vid", id, "--yes", "--dsl",
    JSON.stringify({ logic: moduleOf() })], "INPUT_ERROR");
  assert.equal(await read(changedRule, retainedRule), after);
  await writeFile(staleFile, moduleOf(firstRule));
  await call("reject stale preview", ["agent", "survey", "logic", "set", id, "--file", staleFile,
    "--if-match", before, "--validate-only"], "SURVEY_CHANGED");
  assert.equal(await read(changedRule, retainedRule), after);
}

const start = "2035-03-05T08:00:00+08:00", end = "2035-03-07T08:00:00+08:00", laterEnd = "2035-03-09T08:00:00+08:00";
const legacySections = "time,after_submit,data_push,url_params,partner_limits";

async function checkSettings(call, id, dir) {
  const read = () => call("read legacy draft settings", ["survey", "settings", "--vid", id]);
  const patch = fields => call("update legacy draft schedule", ["survey", "update-settings", "--vid", id,
    "--yes", "--time_setting", JSON.stringify(fields)]);
  const initial = await read();
  assert.ok(initial.versions?.time, "legacy settings did not return the time section version");
  const seeded = await patch({ begin_time: start, end_time: end });
  const before = await read();
  assert.equal(before.versions.time, seeded.versions.time);
  assert.notEqual(before.versions.time, initial.versions.time);
  assert.equal(Date.parse(before.time.start_at), Date.parse(start));
  assert.equal(Date.parse(before.time.end_at), Date.parse(end));

  const changed = await patch({ end_time: laterEnd });
  const after = await read();
  assert.equal(after.versions.time, changed.versions.time);
  assert.notEqual(after.versions.time, before.versions.time);
  assert.equal(Date.parse(after.time.end_at), Date.parse(laterEnd));
  assert.deepEqual(after.time, { ...before.time, end_at: after.time.end_at }, "updating the deadline changed another time setting");
  assert.deepEqual(after.versions, { ...before.versions, time: after.versions.time }, "another section changed");

  const stale = join(dir, "stale-settings.json");
  await writeFile(stale, JSON.stringify({ time: { end_at: end }, if_match: { time: before.versions.time } }));
  const conflict = await call("reject stale settings write", ["agent", "survey", "settings", "update", id, "--file", stale, "--yes"], "SURVEY_CHANGED");
  assert.equal(conflict.versions.time, after.versions.time);
  const final = await read();
  assert.deepEqual(final.versions, after.versions);
  assert.deepEqual(final.time, after.time);
}

test("draft logic and settings acceptance exercises incremental changes and stale versions through the real CLI on loopback", async t => {
  const modes = [{ logic: true, settings: true }, { logic: false, settings: true }];
  for (const mode of modes) {
  const routes = [], writes = [];
  const rules = new Map(), versions = ["0000000000000000", "0000000000000001", "0000000000000002"];
  let title, rev = 0;
  const time = { start_at: null, end_at: null, daily_windows: [], time_limit: null, late_entry_minutes: null };
  const settingsWrites = [], settingsReads = [];
  const timeVersions = ["49098a942a0a", "ce3548bc37de", "4a9a4df7345a"];
  let timeRev = 0;
  const body = "wjx_pat_" + "x".repeat(43), token = body + patChecksum(body);
  const fixture = await startFixture({ response: ({ request }) => {
    const route = request.method + " " + request.path;
    routes.push(route);
    const args = request.body ? JSON.parse(request.body) : {};
    const ok = data => ({ ok: true, code: "OK", request_id: "req-" + routes.length, data });
    const fail = (code, data) => ({ ok: false, code, data, write_state: "not_written", request_id: "req-" + routes.length });
    if (request.headers.authorization !== "Bearer " + token) return fail("AUTH_REQUIRED");
    if (route === "POST /agent/v1/surveys" && !title) {
      title = args.survey?.title;
      return ok({ survey_id: "42", status: "draft" });
    }
    if (route === "GET /agent/v1/surveys/42") return ok({ survey_id: "42", status: "draft", title });
    const path = new URL(request.path, "http://localhost");
    if (path.pathname === "/agent/v1/surveys/42/settings") {
      const snapshot = () => ({ time: { ...time }, versions: { time: timeVersions[timeRev] } });
      if (request.method === "GET") {
        const sections = path.searchParams.get("sections");
        settingsReads.push(sections);
        return ok(sections === legacySections ? { ...snapshot(), after_submit: {}, versions: { ...snapshot().versions, after_submit: "00a89a111c36" } } : snapshot());
      }
      if (request.method !== "PATCH") return fail("UNEXPECTED_ROUTE");
      settingsWrites.push(args);
      if (args.if_match?.time !== timeVersions[timeRev]) return fail("SURVEY_CHANGED", snapshot());
      Object.assign(time, args.time);
      timeRev++;
      return ok(snapshot());
    }
    if (route === "GET /agent/v1/surveys/42/logic") return ok({
      survey_id: "42", projection_complete: true, can_set: true, logic: moduleOf(...rules.values()), version: versions[rev],
    });
    if (route !== "PUT /agent/v1/surveys/42/logic") return fail("UNEXPECTED_ROUTE");
    writes.push(args);
    if (args.if_match !== versions[rev]) return fail("SURVEY_CHANGED");
    const statements = sortedRules(args.logic);
    if (!args.dry_run && statements.length) {
      for (const statement of statements) rules.set(statement.split(" then show ")[1], statement + ";");
      rev++;
    }
    return ok({ changed: statements.length > 0, version: versions[rev], changes: {}, impacts: [] });
  } });
  t.after(() => fixture.close());
  t.diagnostic("local draft acceptance mode: " + JSON.stringify(mode));
  await runScenario(t, fixture.baseUrl, token, fixture.tempDir, mode);
  assert.equal(routes.filter(route => route.startsWith("POST ")).length, 1);
  const modules = [moduleOf(firstRule, retainedRule), moduleOf(changedRule)];
  if (mode.logic) {
    assert.deepEqual(writes, [...modules.flatMap((logic, n) => [
      { logic, if_match: versions[n], dry_run: true }, { logic, if_match: versions[n] },
    ]), { logic: moduleOf(firstRule), if_match: versions[1], dry_run: true }]);
  } else {
    assert.deepEqual(writes, []);
  }
  assert.deepEqual(settingsReads, [legacySections, "time", legacySections, "time", legacySections, legacySections]);
  assert.deepEqual(settingsWrites, [
    { time: { start_at: start, end_at: end }, if_match: { time: timeVersions[0] } },
    { time: { end_at: laterEnd }, if_match: { time: timeVersions[1] } },
    { time: { end_at: end }, if_match: { time: timeVersions[1] } },
  ]);
  }
});

const logic = process.env.WJX_AGENT_LOGIC_E2E === "1", settings = process.env.WJX_AGENT_SETTINGS_E2E === "1";
test("explicit test-site draft logic or settings acceptance", { skip: !logic && !settings }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "wjx-draft-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await runScenario(t, process.env.WJX_AGENT_BASE_URL, process.env.WJX_TOKEN?.trim(), dir, { logic, settings });
});
