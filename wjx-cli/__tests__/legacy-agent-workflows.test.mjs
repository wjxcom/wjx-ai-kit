import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { startFixture } from "./fixtures/http-fixture.mjs";

const success = (data) => ({ ok: true, code: "OK", data, request_id: "agent-id" });
const failure = (code, extra = {}) => ({ ok: false, code, message: code, request_id: "failed-id", error_id: "e1", write_state: "not_written", ...extra });
const update = (logic, publish = false) => ["survey", "update", "--vid", "42", "--dsl", JSON.stringify({ logic }), ...(publish ? ["--publish"] : [])];
const prior = 'logic { if "1::1" then show "2"; if "1::2" then show "3"; };';
const patch = 'logic { if "1::2" then show "2"; };';
const state = (version) => success({ survey_id: "42", projection_complete: true, can_set: true, logic: prior, version });

async function setup(t, answer) {
  const f = await startFixture({ response: ({ request, requests }) => answer(request, requests.length) });
  t.after(() => f.close());
  const env = { WJX_TOKEN: "fixture-token", WJX_API_KEY: "", WJX_PROFILE: "default", WJX_PROFILES_PATH: join(f.tempDir, "profiles.json") };
  return { f, run: (args) => f.run(["--non-interactive", ...args], { env }) };
}

test("legacy list translates OpenAPI filters and millisecond bounds, then get joins its two read results", async (t) => {
  const { f, run } = await setup(t, (r) => success(r.path.includes("/content") ? { questions: [] } : { survey_id: "42" }));
  const list = await run(["survey", "list", "--page", "2", "--page_size", "8", "--name_like", "问卷",
    "--status", "5", "--atype", "6", "--sort", "5", "--verify_status", "3", "--is_xingbiao",
    "--time_type", "1", "--begin_time", "1700000000000", "--end_time", "1700086400000", "--query_all"]);
  assert.equal(list.exitCode, 0, list.stderr);
  assert.deepEqual(Object.fromEntries(new URL(f.requests()[0].path, "http://localhost").searchParams), {
    page: "2", page_size: "8", keyword: "问卷", status: "blocked,pending_confirmation", type: "exam", sort: "created_desc",
    review_status: "rejected", owner: "all", starred: "true", time_field: "published",
    from: "2023-11-14T22:13:20.000Z", to: "2023-11-15T22:13:20.000Z",
  });
  const get = await run(["survey", "get", "--vid", "42"]);
  assert.equal(get.exitCode, 0, get.stderr);
  assert.deepEqual(JSON.parse(get.stdout).data, { survey: { survey_id: "42" }, content: { questions: [] } });
  assert.deepEqual(f.requests().slice(1).map(({ path }) => path),
    ["/agent/v1/surveys/42?response_format=detailed", "/agent/v1/surveys/42/content?format=create"]);
});

test("legacy survey get requests full content for page breaks and titles and joins same-version ranges", async t => {
  const title = "人员信息";
  const first = [{ index: 1 }, { qtype: "分页栏", page: 2 }];
  const second = [{ index: 2 }];
  const { f, run } = await setup(t, r => {
    const details = { survey_id: "42", editing: { version: "v1" } };
    if (r.path.endsWith("response_format=detailed")) return success({ survey_id: "42", title });
    if (r.path.endsWith("questions=2-")) return success({ ...details, questions: second, has_more: false });
    return success({ ...details, survey: { title }, questions: first, range: "1-1", has_more: true, next_questions: "2-" });
  });
  const result = await run(["survey", "get", "--vid", "42", "--get_page_cut", "--showtitle"]);
  assert.equal(result.exitCode, 0, result.stderr);
  const { data, channel } = JSON.parse(result.stdout);
  assert.equal(channel, "agent_api");
  assert.equal(data.title, title);
  assert.deepEqual(data.content.questions, [...first, ...second]);
  assert.equal(data.content.has_more, false);
  assert.equal(data.content.next_questions, undefined);
  assert.deepEqual(f.requests().map(r => r.path), [
    "/agent/v1/surveys/42?response_format=detailed", "/agent/v1/surveys/42/content?format=full",
    "/agent/v1/surveys/42/content?format=full&questions=2-",
  ]);
});

test("legacy survey get never combines pages of different versions", async t => {
  const { f, run } = await setup(t, (r, n) => success(n === 1 ? { survey_id: "42" } : {
    survey_id: "42", editing: { version: n === 2 ? "v1" : "v2" },
    questions: [{ index: n - 1 }], has_more: n === 2, next_questions: "2-",
  }));
  const result = await run(["survey", "get", "--vid", "42", "--get_page_cut"]);
  assert.equal(result.exitCode, 1, result.stderr);
  assert.match(JSON.parse(result.stderr).error.message, /版本有变化/);
  assert.equal(f.requests().length, 3);
});

test("legacy logic sends just the requested target group, previews it and reuses its version for the write", async (t) => {
  const { f, run } = await setup(t, (r) => r.method === "GET" ? state("v1") : success({ changes: ["目标2"], impacts: [] }));
  for (const logic of [patch, "logic { };"]) {
    const since = f.requests().length;
    const result = await run(["--yes", ...update(logic, true)]);
    assert.equal(result.exitCode, 0, result.stderr);
    const calls = f.requests().slice(since);
    assert.deepEqual(calls.map(({ method }) => method), ["GET", "PUT", "PUT", "POST"]);
    const preview = JSON.parse(calls[1].body), write = JSON.parse(calls[2].body);
    assert.deepEqual(preview, { ...write, dry_run: true });
    assert.deepEqual(write, { logic, if_match: "v1" });
    assert.match(calls[3].path, /\/publish$/);
    assert.equal(JSON.parse(result.stdout).channel, "agent_api");
  }
  const since = f.requests().length;
  for (const input of ["", "logic { };", "logic { /* clear */ };"]) {
    const empty = await run(["--yes", ...update(input)]);
    assert.equal(empty.exitCode, 2);
  }
  assert.equal(f.requests().length, since);
});

test("a stale DSL preview is replaced by a new read and preview; original --yes cannot authorize that new version", async (t) => {
  const { f, run } = await setup(t, (r, n) => {
    if (r.method === "GET") return state(n === 1 ? "v1" : "v2");
    return JSON.parse(r.body).dry_run ? success({ changes: [n], impacts: ["需审核"] }) : failure("SURVEY_CHANGED");
  });
  const result = await run(["--yes", ...update(patch, true)]);
  assert.equal(result.exitCode, 3, result.stdout + result.stderr);
  assert.equal(result.stdout, "");
  const error = JSON.parse(result.stderr).error;
  assert.equal(error.code, "CONFIRMATION_REQUIRED");
  assert.deepEqual(error.preview, { changes: [5], impacts: ["需审核"], if_match: "v2" });
  assert.equal(error.version_conflict, true);
  assert.deepEqual(f.requests().map(({ method }) => method), ["GET", "PUT", "PUT", "GET", "PUT"]);
});

test("an unusable logic projection cannot write or publish; a rejected post-create step reports the existing draft", async (t) => {
  const { f, run } = await setup(t, (r) => {
    if (r.method === "GET") return success({ ...state("v1").data, projection_complete: false });
    if (r.path.endsWith("/surveys")) return success({ survey_id: "new-id", editing: { version: "new-version" } });
    return failure("REQUEST_INVALID");
  });
  const bad = await run(["--yes", ...update(patch, true)]);
  assert.equal(bad.exitCode, 2, bad.stderr);
  assert.equal(f.requests().length, 1);
  const jsonl = [
    { qtype: "问卷基础信息", title: "旧标题满意度", introduction: "调查说明", language: "en", atype: 1 },
    { qtype: "单项填空", title: "选填题", requir: "1" },
    { qtype: "AI访谈", title: "默认必答" },
    { qtype: "段落说明", title: "说明" },
  ].map((row) => JSON.stringify(row)).join("\n");
  const create = await run(["--yes", "survey", "create", "--jsonl", jsonl, "--title", "新标题满意度",
    "--optional_titles", '[" 选填题 "]', "--creater", "owner", "--dsl", JSON.stringify({ logic: "logic { };" }), "--publish"]);
  assert.equal(create.exitCode, 2, create.stderr);
  const error = JSON.parse(create.stderr).error;
  assert.equal(error.survey_id, "new-id");
  assert.equal(error.pending_step, "survey_logic_set");
  assert.equal(error.request_id, "failed-id");
  assert.equal(error.error_id, "e1");
  const calls = f.requests().slice(1);
  const request = JSON.parse(calls[0].body);
  assert.deepEqual(request.survey, { title: "新标题满意度", type: "survey", introduction: "调查说明", language: "en", owner: "owner" });
  assert.equal(request.questions[0].required, false);
  assert.ok(!("requir" in request.questions[0]));
  assert.equal(request.questions[1].required, true);
  assert.equal(request.questions[2].required, undefined);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[1].body), { if_match: "new-version", logic: "logic { };", dry_run: true });
});

test("legacy create returns the content version after applying its DSL", async (t) => {
  const { f, run } = await setup(t, (request) => {
    if (request.method === "POST") return success({
      survey_id: "42", status: "draft", editing: { version: "before", mode: "free" },
    });
    if (JSON.parse(request.body).dry_run) return success({ changes: ["目标2"] });
    return success({ editing: { version: "after", previous_version: "before" } });
  });
  const jsonl = [
    { qtype: "问卷基础信息", title: "逻辑版本测试" },
    { qtype: "单选", title: "选择", select: ["A", "B"] },
    { qtype: "单项填空", title: "说明" },
  ].map((row) => JSON.stringify(row)).join("\n");
  const result = await run(["--yes", "survey", "create", "--jsonl", jsonl, "--dsl", JSON.stringify({ logic: patch })]);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).data, {
    survey_id: "42", status: "draft", editing: { version: "after", mode: "free", previous_version: "before" },
  });
  assert.equal(JSON.parse(f.requests()[2].body).if_match, "before");
});

test("legacy exam JSONL uses full Agent API answer text and fails closed on unmappable IDs", async (t) => {
  const { f, run } = await setup(t, () => success({ survey_id: "642", status: "draft" }));
  const make = ({ correctselect, score, quizscore = "10", answer } = {}) => [
    { qtype: "问卷基础信息", title: "考试答案" },
    { qtype: "考试单选", title: "选择", select: ["A.错误", "B.正确"], correctselect, score, quizscore, isquiz: "1" },
    { qtype: "考试单项填空", title: "填空", correctselect: ["问卷星"], ...(answer === undefined ? {} : { answer }) },
  ].map(JSON.stringify).join("\n");

  const mismatch = await run(["survey", "create", "--jsonl", make({ correctselect: ["C"] })]);
  assert.equal(mismatch.exitCode, 2);
  assert.match(JSON.parse(mismatch.stderr).error.message, /无法对应题目选项/);
  assert.equal(f.requests().length, 0);

  const conflicting = await run(["survey", "create", "--jsonl", make({ correctselect: ["B"], quizscore: "10", score: "9" })]);
  assert.equal(conflicting.exitCode, 2);
  assert.match(JSON.parse(conflicting.stderr).error.message, /score 与 quizscore 冲突/);
  assert.equal(f.requests().length, 0);

  const fullText = await run(["survey", "create", "--jsonl", make({ correctselect: ["B.正确"], answer: "问卷星" })]);
  assert.equal(fullText.exitCode, 0, fullText.stderr);
  const questions = JSON.parse(f.requests()[0].body).questions;
  assert.deepEqual(questions[0].correctselect, ["B.正确"]);
  assert.equal(questions[1].answer, "问卷星");
  assert.ok(!("correctselect" in questions[1]));
});

test("legacy exam JSONL is translated to the strict Agent API field names", async (t) => {
  const jsonl = [
    { qtype: "问卷基础信息", title: "旧考试模板", atype: 6 },
    { qtype: "考试单选", title: "单选", select: ["A.错误", "B.正确"], correctselect: ["B"], quizscore: "10", isquiz: "1" },
    { qtype: "考试多选", title: "多选", select: ["A.一", "B.二", "C.三"], correctselect: ["A", "C"], quizscore: "8", isquiz: "1" },
    { qtype: "考试判断", title: "判断", select: ["对", "错"], correctselect: ["对"], quizscore: "5", isquiz: "1" },
    { qtype: "考试单项填空", title: "填空", correctselect: ["问卷星"], quizscore: "4", isquiz: "1" },
    { qtype: "考试简答", title: "简答", quizscore: "20", isquiz: "1" },
  ].map(JSON.stringify).join("\n");
  const { f, run } = await setup(t, () => success({ survey_id: "642", status: "draft" }));
  const result = await run(["--yes", "survey", "create", "--jsonl", jsonl]);
  assert.equal(result.exitCode, 0, result.stderr);
  const requests = f.requests();
  assert.equal(requests.length, 1);
  const payload = JSON.parse(requests[0].body);
  assert.deepEqual(payload.survey, { title: "旧考试模板", type: "exam", language: "zh" });
  assert.deepEqual(payload.questions.map(({ qtype, ...fields }) => fields), [
    { title: "单选", select: ["A.错误", "B.正确"], correctselect: ["B.正确"], required: true, score: "10" },
    { title: "多选", select: ["A.一", "B.二", "C.三"], correctselect: ["A.一", "C.三"], required: true, score: "8" },
    { title: "判断", select: ["对", "错"], correctselect: ["对"], required: true, score: "5" },
    { title: "填空", required: true, score: "4", answer: "问卷星" },
    { title: "简答", required: true, score: "20" },
  ]);
  assert.ok(payload.questions.every(question => !("quizscore" in question) && !("isquiz" in question)));

  const conflict = jsonl.replace('"quizscore":"10"', '"quizscore":"10","score":"9"');
  const rejected = await run(["survey", "create", "--jsonl", conflict]);
  assert.equal(rejected.exitCode, 2);
  assert.match(JSON.parse(rejected.stderr).error.message, /score 与 quizscore 冲突/);
  assert.equal(f.requests().length, 1);
});

test("settings map only supplied fields while retaining unmodified daily windows and carrying the actual section versions", async (t) => {
  const { f, run } = await setup(t, (r) => r.method === "GET" ? success({
    versions: { time: "vt", data_push: "vd", partner_limits: "vp" },
    time: { daily_windows: [{ start: "08:00", end: "11:00" }, { start: "13:00", end: "17:00" }] },
  }) : success({}));
  const result = await run(["--yes", "survey", "update-settings", "--vid", "42",
    "--time_setting", '{"daily_end_time1":"12:00"}', "--msg_setting", '{"post_url":"https://example.test/post","retry":true}',
    "--api_setting", '{"limit_type":-9999,"passing_score":75}']);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(f.requests().length, 2);
  assert.deepEqual(JSON.parse(f.requests()[1].body), {
    time: { daily_windows: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }] },
    data_push: { url: "https://example.test/post", retry: true },
    partner_limits: { per_api_joiner: null, block_after_passing: { passing_score: 75 } },
    if_match: { time: "vt", data_push: "vd", partner_limits: "vp" },
  });
  const beforeRejected = f.requests().length;
  const rejected = await run(["--yes", "survey", "update-settings", "--vid", "42", "--msg_setting", '{"post_url_global":"https://example.test"}']);
  assert.equal(rejected.exitCode, 1);
  assert.match(JSON.parse(rejected.stderr).error.message, /主账号.*ApiKey/);
  // 没有 ApiKey：只读一次账号能力选文案，没有发出开放接口请求
  assert.deepEqual(f.requests().slice(beforeRejected).map(r => `${r.method} ${r.path.split("?")[0]}`), ["GET /agent/v1/capabilities"]);
});

test("the legacy exam timer checks applicability and carries the time version on the write", async (t) => {
  let current = { time: { daily_windows: [] }, anti_cheat: null, versions: { time: "v1" } };
  const { f, run } = await setup(t, r => success(r.method === "GET" ? current : { changed: true }));
  const args = ["--yes", "survey", "update-settings", "--vid", "42", "--time_setting", '{"max_answer_seconds":60}'];
  const nonExam = await run(args);
  assert.equal(nonExam.exitCode, 2);
  assert.equal(JSON.parse(nonExam.stderr).error.field, "time_setting.max_answer_seconds");
  assert.deepEqual(f.requests().map(r => r.method), ["GET"]);
  assert.equal(new URL(f.requests()[0].path, f.baseUrl).searchParams.get("sections"), "time,anti_cheat");

  current = { ...current, anti_cheat: { max_idle_seconds: null, max_tab_switches: null } };
  const exam = await run(args);
  assert.equal(exam.exitCode, 0, exam.stderr);
  assert.deepEqual(JSON.parse(f.requests().at(-1).body), { time: { time_limit: { seconds: 60 } }, if_match: { time: "v1" } });

  current.versions = {};
  const missingVersion = await run(args);
  assert.equal(missingVersion.exitCode, 1, missingVersion.stdout);
  assert.equal(JSON.parse(missingVersion.stderr).error.code, "API_ERROR");
  assert.deepEqual(f.requests().map(r => r.method), ["GET", "GET", "PATCH", "GET"]);
});

test("legacy reads translate server failures to the old stderr envelope and exit codes", async (t) => {
  const upgrade = { min_client_version: "0.5.0", upgrade_command: "npm install -g wjx-cli@latest" };
  const cases = [
    [failure("FIELD_NOT_ALLOWED"), 2, "INPUT_ERROR"], [failure("CONFIRMATION_REQUIRED"), 3, "CONFIRMATION_REQUIRED"],
    [failure("TOKEN_EXPIRED"), 1, "AUTH_ERROR"], [failure("UPGRADE_REQUIRED", { data: upgrade }), 1, "UPGRADE_REQUIRED"],
    [failure("SERVICE_UNAVAILABLE", { retryable: true, retry_after_seconds: 120 }), 1, "API_ERROR"],
    [failure("WRITE_OUTCOME_UNKNOWN", { write_state: "unknown" }), 1, "API_ERROR"],
  ];
  const { run } = await setup(t, (_r, n) => cases[n - 1][0]);
  for (const [upstream, code, expected] of cases) {
    const result = await run(["survey", "list"]);
    assert.equal(result.exitCode, code, result.stderr);
    assert.equal(result.stdout, "");
    const error = JSON.parse(result.stderr).error;
    assert.deepEqual([error.code, error.agent_code, error.write_state, error.request_id, error.error_id],
      [expected, upstream.code, upstream.write_state, "failed-id", "e1"]);
    if (expected === "UPGRADE_REQUIRED") {
      assert.equal(error.upgrade_required, true);
      assert.equal(error.min_client_version, upgrade.min_client_version);
      assert.equal(error.upgrade_command, upgrade.upgrade_command);
      assert.deepEqual(error.data, upgrade);
    }
  }
});

test("a saved version on an unpublished AI homepage still edits the draft; editing a paused page publishes a new version", async (t) => {
  const { f, run } = await setup(t, (r, n) => r.method === "GET" ? success(n === 1
    ? { if_match: "draft-v", status: "draft", updatable: true, current_version_id: "incomplete-publish" }
    : { if_match: "live-v", status: "paused", updatable: false, current_version_id: null }) : success({}));
  const args = ["--yes", "survey", "update-ai-page", "--vid", "42", "--html_content", "<html><body>新版页面</body></html>"];
  assert.equal((await run(args)).exitCode, 0);
  assert.equal((await run(args)).exitCode, 0);
  const writes = f.requests().filter((r) => r.method !== "GET");
  assert.deepEqual(writes.map(({ method, path, body }) => [method, path, JSON.parse(body).if_match]), [
    ["PATCH", "/agent/v1/ai-homepages/42", "draft-v"], ["POST", "/agent/v1/ai-homepages/42/publish", "live-v"],
  ]);
});

test("create-and-publish confirmation resumes on the retained draft without creating a duplicate", async (t) => {
  const jsonl = [
    { qtype: "问卷基础信息", title: "创建后发布的草稿" },
    { qtype: "单选", title: "选择", select: ["A", "B"] },
  ].map(JSON.stringify).join("\n");
  const creates = { survey: 0, homepage: 0 };
  const confirmations = { survey: 0, homepage: 0 };
  const { f, run } = await setup(t, (request) => {
    if (request.method === "POST" && request.path === "/agent/v1/surveys") {
      creates.survey += 1;
      return success({ survey_id: "42", status: "draft", editing: { version: "content-v1" } });
    }
    if (request.method === "POST" && request.path === "/agent/v1/ai-homepages") {
      creates.homepage += 1;
      return success({ survey_id: "43", status: "draft" });
    }
    const target = request.path.endsWith("/43/publish") ? "homepage"
      : request.path.endsWith("/42/publish") ? "survey" : undefined;
    if (!target) return failure("UNEXPECTED_ROUTE");
    if (request.body && JSON.parse(request.body).confirm_token) return success({ survey_id: target === "survey" ? "42" : "43", status: "collecting" });
    confirmations[target] += 1;
    return failure("CONFIRMATION_REQUIRED", {
      data: { survey_id: target === "survey" ? "42" : "43", confirm_token: "fixture-token", confirmation: { in_browser: true, url: "https://test.example/confirm" } },
      next_actions: [{ type: "user_action", url: "https://test.example/confirm", hint: "confirm in browser" }],
    });
  });

  for (const [family, args, id, resume] of [
    ["survey", ["survey", "create", "--jsonl", jsonl, "--publish"], "42",
      ["agent", "survey", "publish", "42", "--confirm-token", "fixture-token"]],
    ["homepage", ["survey", "create-ai-page", "--title", "fixture page", "--page_type", "0", "--html_content", "<html><body>fixture</body></html>", "--publish"], "43",
      ["agent", "homepage", "publish", "43", "--confirm-token", "fixture-token"]],
  ]) {
    const pending = await run(["--yes", ...args]);
    assert.equal(pending.exitCode, 3, pending.stderr);
    const error = JSON.parse(pending.stderr).error;
    assert.equal(error.code, "CONFIRMATION_REQUIRED");
    assert.equal(error.survey_id, id);
    assert.equal(error.pending_step, family === "survey" ? "survey_publish" : "ai_homepage_publish");
    assert.equal(error.draft_retained, true);
    assert.deepEqual(error.resume_command_args, resume);
    assert.match(error.message, /test\.example\/confirm/);
    assert.match(error.message, /不要重跑创建命令/);
    const completed = await run(["--yes", ...resume]);
    assert.equal(completed.exitCode, 0, completed.stderr);
  }
  assert.deepEqual(creates, { survey: 1, homepage: 1 });
  assert.deepEqual(confirmations, { survey: 1, homepage: 1 });
});

test("non-interactive logic creation stops before leaving an unconfirmed draft", async t => {
  const { f, run } = await setup(t, () => success({ survey_id: "42", editing: { version: "v1" } }));
  const jsonl = '{"qtype":"问卷基础信息","title":"逻辑测试"}\n{"qtype":"单项填空","title":"Q"}';
  const result = await run(["survey", "create", "--jsonl", jsonl, "--dsl", JSON.stringify({ logic: 'logic { hide "1"; };' })]);
  assert.equal(result.exitCode, 3, result.stderr);
  assert.equal(f.requests().length, 0);
});

test("PAT creation enforces optional titles before sending any explicit optional question", async t => {
  const { f, run } = await setup(t, () => success({}));
  for (const fields of [{ requir: false }, { requir: 0 }, { requir: "0" }, { requir: "false" }, { required: false }]) {
    const jsonl = '{"qtype":"问卷基础信息","title":"选填测试"}\n' + JSON.stringify({ qtype: "单选", title: "Q", select: ["A","B"], ...fields });
    const command = ["--dry-run", "survey", "create", "--jsonl", jsonl];
    const rejected = await run(command);
    assert.equal(rejected.exitCode, 2, rejected.stderr);
    assert.match(rejected.stderr, /optionalTitles/);
    const accepted = await run([...command, "--optional_titles", '[" Q "]']);
    assert.equal(accepted.exitCode, 0, accepted.stderr);
    const [question] = JSON.parse(JSON.parse(accepted.stdout).data.plans[0].body).questions;
    assert.equal(question.required, false);
    assert.ok(!("requir" in question));
  }
  assert.equal(f.requests().length, 0);
});

test("push updates omit preserved fields, keep false and allow explicit disable", async t => {
  const { f, run } = await setup(t, () => success({ versions: { data_push: "v1" } }));
  const updatePush = patch => run(["--yes", "survey", "update-settings", "--vid", "42", "--msg_setting", JSON.stringify(patch)]);
  for (const patch of [{ post_url: null }, { retry: null }, { quick_post: null }, { post_url_global: null }]) {
    assert.equal((await updatePush(patch)).exitCode, 2);
  }
  assert.equal(f.requests().length, 0);
  for (const [patch, expected] of [
    [{ post_url: null, retry: false }, { retry: false }],
    [{ retry: null, post_url: "https://example.test/push" }, { url: "https://example.test/push" }],
    [{ retry: null, post_url: "" }, null],
  ]) {
    const result = await updatePush(patch);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(f.requests().at(-1).method, "PATCH");
    assert.deepEqual(JSON.parse(f.requests().at(-1).body), { data_push: expected, if_match: { data_push: "v1" } });
  }
});
