import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { startFixture } from "./fixtures/http-fixture.mjs";
import { library, libraryLogic, validSurveys, invalidSurveys } from "./fixtures/survey-acceptance.mjs";

const create = ["agent", "survey", "create", "--file", "survey.json"];
const draft = { survey_id: "42", status: "draft", editing: { version: "v1" } };
const ok = data => ({ ok: true, code: "OK", request_id: "req-1", data });
const reject = (code, extra) => ({ ok: false, code, request_id: "req-2", write_state: "not_written", ...extra });

async function setup(t, response) {
  const f = await startFixture({
    cli: process.env.WJX_ACCEPTANCE_CLI || undefined, timeout: 30_000, response,
    env: { WJX_TOKEN: "fixture-journey-token", WJX_API_KEY: "", WJX_PROFILE: "default" },
  });
  t.after(() => f.close());
  f.env.WJX_PROFILES_PATH = join(f.tempDir, "profiles.json");
  const input = value => writeFile(join(f.tempDir, "survey.json"), JSON.stringify(value));
  await input(library);
  const run = async (args, exit = 0, env = {}) => {
    const result = await f.run(["--non-interactive", "--format", "json", ...args], { cwd: f.tempDir, env });
    assert.equal(result.exitCode, exit, result.stdout + result.stderr);
    return result.stdout ? JSON.parse(result.stdout) : JSON.parse(result.stderr).error;
  };
  return { f, run, input };
}

test("validate-only preserves complete input and field diagnostics for every creation fixture", async t => {
  // This recorder checks the transport, never the service's business rules.
  let reply;
  const { f, run, input } = await setup(t, () => reply);
  for (const [label, survey, ...expected] of [...validSurveys, ...invalidSurveys]) {
    await t.test(label, async () => {
      const valid = typeof expected[0] === "number";
      reply = valid ? { ...ok({ type: survey.survey.type, question_count: expected[0] }), write_state: "not_written" }
        : reject("SURVEY_INVALID", { errors: expected.map(([path, code]) => ({ path, code })) });
      await input(survey);
      const offset = f.requests().length;
      assert.deepEqual(await run([...create, "--validate-only"], valid ? 0 : 2), reply);
      const calls = f.requests().slice(offset);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].path, "/agent/v1/surveys");
      assert.deepEqual(JSON.parse(calls[0].body), { ...survey, dry_run: true });
    });
  }
});

test("three-page JSONL creates the same draft as native JSON and resumes only the failed DSL step", async t => {
  const { title, introduction } = library.survey;
  const rows = [{ qtype: "问卷基础信息", title, introduction, atype: 1 },
    ...library.questions.map(({ required, ...q }) => ({ ...q, requir: required }))];
  const optional = library.questions.filter(q => q.required === false).map(q => q.title);
  const args = ["survey", "create", "--file", "library.jsonl", "--optional_titles", JSON.stringify(optional),
    "--dsl", JSON.stringify({ logic: libraryLogic })];
  const logic = { logic: libraryLogic, if_match: "v1" };
  let denied = true;
  const { f, run } = await setup(t, ({ request }) => {
    if (request.path === "/agent/v1/surveys") return ok(draft);
    if (request.path !== "/agent/v1/surveys/42/logic") return reject("UNEXPECTED_CALL");
    if (request.method === "GET") return ok({ survey_id: "42", version: "v1", can_set: true, projection_complete: true, logic: "logic { };" });
    if (JSON.parse(request.body).dry_run) return ok({ changes: [2, 4, 5, 9, 12], impacts: [] });
    return denied ? reject("INSUFFICIENT_SCOPE") : ok({ editing: { version: "v2" } });
  });
  await writeFile(join(f.tempDir, "library.jsonl"), rows.map(row => JSON.stringify(row)).join("\r\n"));
  const native = await run(["--dry-run", ...create]);
  const preview = await run(["--dry-run", ...args]);
  assert.deepEqual(JSON.parse(native.data.plans[0].body), library);
  const translated = { ...library, survey: { ...library.survey, language: "zh" } };
  assert.deepEqual(JSON.parse(preview.data.plans[0].body), translated);
  assert.deepEqual(preview.data.plans.map(p => p.action), ["survey_create", "survey_logic_set", "survey_logic_set"]);
  assert.equal(f.requests().length, 0);

  assert.equal((await run(args, 3)).code, "CONFIRMATION_REQUIRED");
  assert.equal(f.requests().length, 0, "unconfirmed logic must not leave an orphan draft");
  const failed = await run(["--yes", ...args], 1);
  assert.equal(failed.code, "AUTH_ERROR");
  assert.equal(failed.survey_id, "42");
  assert.equal(failed.pending_step, "survey_logic_set");
  assert.equal(failed.agent_code, "INSUFFICIENT_SCOPE");
  assert.deepEqual(f.requests().map(r => JSON.parse(r.body)), [translated, { ...logic, dry_run: true }, logic]);
  denied = false;
  const resumed = await run(["--yes", "survey", "update", "--vid", failed.survey_id, "--dsl", JSON.stringify({ logic: libraryLogic })]);
  assert.equal(resumed.channel, "agent_api");
  assert.deepEqual(f.requests().map(r => r.method + " " + r.path), [
    "POST /agent/v1/surveys", "PUT /agent/v1/surveys/42/logic", "PUT /agent/v1/surveys/42/logic",
    "GET /agent/v1/surveys/42/logic", "PUT /agent/v1/surveys/42/logic", "PUT /agent/v1/surveys/42/logic",
  ]);
  assert.deepEqual(f.requests().slice(-2).map(r => JSON.parse(r.body)), [{ ...logic, dry_run: true }, logic]);
});

test("rate limit, same-key replay, changed payload and uncertain writes have distinct outcomes", async t => {
  const seen = new Map();
  const { f, run, input } = await setup(t, ({ request, requests }) => {
    if (requests.length === 1) return reject("RATE_LIMITED", { retryable: true, retry_after_seconds: 0 });
    const key = request.headers["idempotency-key"];
    if (key === "outcome-unknown") return reject("WRITE_OUTCOME_UNKNOWN", { write_state: "unknown", retryable: true });
    if (seen.has(key) && seen.get(key) !== request.body) return reject("IDEMPOTENCY_KEY_REUSED");
    seen.set(key, request.body);
    return ok(draft);
  });
  const first = await run(create);
  assert.deepEqual(first.data, draft);
  const [initial, retry] = f.requests();
  const key = initial.headers["idempotency-key"];
  assert.ok(key);
  assert.equal(retry.headers["idempotency-key"], key);
  assert.equal(retry.body, initial.body);
  const replay = [...create, "--idempotency-key", key];
  assert.deepEqual((await run(replay)).data, draft);
  await input({ ...library, survey: { ...library.survey, title: "内容已变化" } });
  assert.equal((await run(replay, 2)).code, "IDEMPOTENCY_KEY_REUSED");
  assert.equal(seen.size, 1);
  assert.equal((await run([...create, "--idempotency-key", "outcome-unknown"], 5)).write_state, "unknown");
  assert.equal(f.requests().length, 5, "unknown write cannot be automatically resubmitted");
});

test("legacy NPS needs explicit string labels even when native creation allows defaults", async t => {
  const { f, run } = await setup(t, reject("UNEXPECTED_CALL"));
  const nps = library.questions.find(q => q.qtype === "NPS量表");
  const args = ["--dry-run", "survey", "create", "--file", "nps.jsonl"];
  for (const select of [undefined, nps.select.map(Number), nps.select]) {
    const rows = [{ qtype: "问卷基础信息", title: "推荐意愿调查", atype: 1 },
      { qtype: nps.qtype, title: nps.title, select }];
    await writeFile(join(f.tempDir, "nps.jsonl"), rows.map(row => JSON.stringify(row)).join("\n"));
    if (select === nps.select) {
      const plan = (await run(args)).data.plans[0];
      assert.deepEqual(JSON.parse(plan.body).questions[0].select, nps.select);
    } else {
      const failure = await run(args, 2);
      assert.equal(failure.code, "INPUT_ERROR");
      assert.match(failure.message, /NPS量表/);
    }
  }
  assert.equal(f.requests().length, 0);
});

test("missing authorization and malformed create files stop locally", async t => {
  const { f, run } = await setup(t, reject("UNEXPECTED_CALL"));
  assert.equal((await run(create, 3, { WJX_TOKEN: "" })).code, "AUTH_REQUIRED");
  for (const source of ["{broken", "[]", "null", ""]) {
    await writeFile(join(f.tempDir, "survey.json"), source);
    assert.equal((await run([...create, "--validate-only"], 2)).code, "REQUEST_INVALID");
  }
  assert.equal(f.requests().length, 0);
});

test("--validate-only overrides a file that explicitly requests a write", async t => {
  const { f, run, input } = await setup(t, { ...ok({ question_count: 12 }), write_state: "not_written" });
  await input({ ...library, dry_run: false });
  assert.equal((await run([...create, "--validate-only"])).write_state, "not_written");
  assert.deepEqual(f.requests().map(r => JSON.parse(r.body)), [{ ...library, dry_run: true }]);
});

test("online validation guard rejects writes, other sites and unrelated surveys before fetch", async t => {
  const original = globalThis.fetch;
  const id = process.env.WJX_ACCEPTANCE_DRAFT_ID;
  t.after(() => {
    globalThis.fetch = original;
    if (id === undefined) delete process.env.WJX_ACCEPTANCE_DRAFT_ID;
    else process.env.WJX_ACCEPTANCE_DRAFT_ID = id;
  });
  const calls = [];
  globalThis.fetch = (url, init) => calls.push({ url, init });
  process.env.WJX_ACCEPTANCE_DRAFT_ID = "42";
  await import("./fixtures/validate-only.mjs");
  const surveys = "https://agent-api.wjx.cn/agent/v1/surveys";
  const post = dry_run => ({ method: "POST", body: JSON.stringify({ dry_run }) });
  const get = { method: "GET" };
  for (const [url, init] of [
    [surveys, post(false)], [surveys, post()], [surveys, post("true")],
    [surveys + "/42/publish", post(true)], [surveys + "/42/logic", { method: "PUT" }],
    [surveys, get], [surveys + "/43", get], [surveys + "?survey_id=42&survey_id=43", get],
    [surveys.replace("agent-api.wjx.cn", "example.test"), post(true)],
  ]) assert.throws(() => fetch(url, init), /Unexpected request/);
  assert.equal(calls.length, 0);
  fetch(surveys, post(true));
  fetch(surveys + "/42/content?format=full", get);
  fetch(surveys + "?survey_id=42", get);
  assert.deepEqual(calls.map(c => c.init.redirect), ["error", "error", "error"]);
});
