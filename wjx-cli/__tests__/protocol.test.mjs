import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startFixture } from "./fixtures/http-fixture.mjs";
import { handleError, CliErrorHandled } from "../dist/lib/errors.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);
const { version: CLI_VERSION } = require("../package.json");
const CLI = resolve(ROOT, "dist", "index.js");

function run(args) {
  return new Promise((resolveResult) => execFile(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    env: { ...process.env, WJX_CONFIG_PATH: resolve(ROOT, "__missing__"), WJX_API_KEY: "" },
    encoding: "utf8",
  }, (error, stdout, stderr) => resolveResult({ code: error?.code ?? 0, stdout, stderr })));
}

test("default structured output is an ok/data envelope", async () => {
  const result = await run(["survey", "url", "--mode", "create"]);
  assert.equal(result.code, 0);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, true);
  assert.ok(parsed.data.url);
});

test("format options and record formats preserve data", async () => {
  const json = JSON.parse((await run(["survey", "url", "--format", "json"])).stdout);
  const ndjson = (await run(["survey", "url", "--format", "ndjson"])).stdout.trim().split("\n");
  assert.equal(JSON.parse(ndjson[0]).url, json.data.url);
});

test("errors are ProblemEnvelope on stderr and stdout remains empty", async () => {
  const result = await run(["survey", "get"]);
  assert.notEqual(result.code, 0);
  assert.equal(result.stdout, "");
  const parsed = JSON.parse(result.stderr);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.error.type, "validation");
});

test("init treats an explicitly blank API key as input validation", async () => {
  const result = await run(["init", "--api-key", ""]);
  assert.equal(result.code, 2);
  assert.equal(result.stdout, "");
  const problem = JSON.parse(result.stderr);
  assert.equal(problem.ok, false);
  assert.equal(problem.error.code, "INPUT_ERROR");
  assert.match(problem.error.message, /不能为空/);
});

test("API response failures never become successful stdout envelopes", async () => {
  const fixture = await startFixture({
    response: { result: false, errormsg: "无效凭据", errorcode: 40102, traceid: "trace-whoami" },
    env: { WJX_API_KEY: "bad-key" },
  });
  try {
    const result = await fixture.run(["whoami"]);
    assert.equal(result.exitCode, 1);
    assert.equal(result.stdout, "");
    const problem = JSON.parse(result.stderr);
    assert.equal(problem.ok, false);
    assert.equal(problem.error.code, "API_ERROR");
    assert.equal(problem.error.errorcode, 40102);
    assert.equal(problem.error.traceid, "trace-whoami");
  } finally {
    await fixture.close();
  }
});

test("survey create reports a structured upgrade requirement from the backend", async () => {
  const fixture = await startFixture({
    response: {
      result: false,
      errorcode: "CLIENT_VERSION_TOO_OLD",
      errormsg: "客户端版本过低",
      data: {
        min_client_version: "0.4.1",
        upgrade_command: "npm install -g wjx-cli@latest",
      },
      traceid: "trace-upgrade",
    },
    env: { WJX_API_KEY: "test-key" },
  });
  try {
    const jsonl = [
      { qtype: "问卷基础信息", title: "版本升级测试" },
      { qtype: "单选", title: "选择一个", select: ["A", "B"] },
    ].map(JSON.stringify).join("\n");
    const result = await fixture.run(["survey", "create", "--jsonl", jsonl]);
    assert.equal(result.exitCode, 1);
    assert.equal(result.stdout, "");
    const problem = JSON.parse(result.stderr);
    assert.equal(problem.ok, false);
    assert.equal(problem.error.code, "UPGRADE_REQUIRED");
    assert.equal(problem.error.type, "upgrade");
    assert.equal(problem.error.min_client_version, "0.4.1");
    assert.equal(problem.error.upgrade_command, "npm install -g wjx-cli@latest");
    assert.match(problem.error.hint, /0\.4\.1/);
    assert.match(problem.error.hint, /npm install -g wjx-cli@latest/);
    const request = fixture.requests()[0];
    assert.equal(request.headers["x-wjx-client"], "wjx-cli");
    assert.equal(request.headers["x-wjx-client-version"], CLI_VERSION);
  } finally {
    await fixture.close();
  }
});

test("survey create keeps structured upgrade errors without backend details", async () => {
  const fixture = await startFixture({
    response: {
      result: false,
      errorcode: "CLIENT_VERSION_TOO_OLD",
      errormsg: "客户端版本过低，请升级后重试",
    },
    env: { WJX_API_KEY: "test-key" },
  });
  try {
    const jsonl = [
      { qtype: "问卷基础信息", title: "版本升级默认提示" },
      { qtype: "单选", title: "选择一个", select: ["A", "B"] },
    ].map(JSON.stringify).join("\n");
    const result = await fixture.run(["survey", "create", "--jsonl", jsonl]);
    assert.equal(result.exitCode, 1);
    const problem = JSON.parse(result.stderr);
    assert.equal(problem.error.code, "UPGRADE_REQUIRED");
    assert.equal(problem.error.min_client_version, undefined);
    assert.equal(problem.error.upgrade_command, undefined);
    assert.equal(problem.error.hint, undefined);
  } finally {
    await fixture.close();
  }
});

test("numeric backend codes are not classified from upgrade wording alone", async () => {
  const fixture = await startFixture({
    response: {
      result: false,
      errorcode: 42601,
      errormsg: "请升级套餐后重试",
    },
    env: { WJX_API_KEY: "test-key" },
  });
  try {
    const jsonl = [
      { qtype: "问卷基础信息", title: "版本升级数字错误码" },
      { qtype: "单选", title: "选择一个", select: ["A", "B"] },
    ].map(JSON.stringify).join("\n");
    const result = await fixture.run(["survey", "create", "--jsonl", jsonl]);
    assert.equal(result.exitCode, 1);
    const problem = JSON.parse(result.stderr);
    assert.equal(problem.error.code, "API_ERROR");
    assert.equal(problem.error.errorcode, 42601);
  } finally {
    await fixture.close();
  }
});

test("file updates override the JSONL title and verify a multi-blank prompt through the CLI", async t => {
  let survey = { vid: 42, status: 0, atype: 1, title: "原题", questions: [] };
  const fixture = await startFixture({
    env: { WJX_API_KEY: "update-test" },
    response: ({ request }) => {
      const body = JSON.parse(request.body);
      if (body.action === "1000001") return { result: true, data: survey };
      const [metadata, question] = body.surveydatajson.split("\n").map(line => JSON.parse(line));
      survey = { ...survey, title: metadata.title, questions: [{
        q_type: 6, q_subtype: 6, q_title: question.title, gap_count: 2, is_requir: true,
      }] };
      return { result: true, data: { hasChanges: true, status: "Success" } };
    },
  });
  t.after(() => fixture.close());
  const file = resolve(fixture.tempDir, "survey.jsonl");
  await writeFile(file, [
    { qtype: "问卷基础信息", title: "文件中的标题" }, { qtype: "多项填空", title: "姓名：___ 电话：___" },
  ].map(JSON.stringify).join("\n"));
  const result = await fixture.run(["--yes", "survey", "update", "--vid", "42", "--file", file, "--title", "命令覆盖标题", "--allow-breaking-changes", "--no-publish"]);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).data.outcome, "verified");
  assert.equal(survey.title, "命令覆盖标题");
  const update = JSON.parse(fixture.requests()[1].body);
  assert.equal(update.title, "命令覆盖标题");
  assert.equal(JSON.parse(update.surveydatajson.split("\n")[0]).title, update.title);
  assert.equal(update.publish, false);
  assert.deepEqual(fixture.requests().map(r => JSON.parse(r.body).action), ["1000001", "1000109", "1000001"]);
});

test("a JSONL title override is not verified when OpenAPI and Agent read back different titles", async t => {
  const original = "QA原始标题", requested = "QA命令标题";
  const survey = { vid: 42, status: 0, atype: 1, title: original, questions: [
    { q_type: 6, q_subtype: 6, q_title: "姓名：___ 电话：___", gap_count: 2, is_requir: true },
  ] };
  let displayTitle = original;
  const fixture = await startFixture({
    env: { WJX_TOKEN: "test-pat", WJX_API_KEY: "test-api" },
    response: ({ request }) => {
      if (request.path === "/agent/v1/capabilities") return { ok: true, code: "OK", data: {
        account: { is_sub_account: false }, token: { scopes: ["account:read", "survey:read"] },
      } };
      if (request.path === "/agent/v1/surveys/42") return { ok: true, code: "OK", data: { survey_id: "42", title: displayTitle } };
      const body = JSON.parse(request.body);
      if (body.action === "1000001") return { result: true, data: survey };
      survey.title = JSON.parse(body.surveydatajson.split("\n")[0]).title;
      return { result: true, data: { status: "Success", hasChanges: true } };
    },
  });
  t.after(() => fixture.close());
  const file = resolve(fixture.tempDir, "control.jsonl");
  await writeFile(file, [{ qtype: "问卷基础信息", title: "QA文件标题" },
    { qtype: "多项填空", title: survey.questions[0].q_title }].map(JSON.stringify).join("\n"));
  const args = ["--yes", "survey", "update", "--vid", "42", "--allow-breaking-changes", "--no-publish", "--file", file, "--title", requested];
  const mismatch = await fixture.run(args);
  assert.equal(mismatch.exitCode, 1, mismatch.stdout);
  const problem = JSON.parse(mismatch.stderr).error;
  assert.equal(problem.outcome, "unknown");
  assert.match(problem.warnings.join(" "), /标题与 --title 不一致/);
  assert.equal(fixture.requests().filter(r => r.body && JSON.parse(r.body).action === "1000109").length, 1);
  assert.equal(fixture.requests().at(-1).headers.authorization, "Bearer test-pat");
  displayTitle = requested;
  const matches = await fixture.run(args);
  assert.equal(matches.exitCode, 0, matches.stderr);
  assert.equal(JSON.parse(matches.stdout).data.outcome, "verified");
});

test("logic-only updates stop before a write if the selected matrix child is missing", async () => {
  const fixture = await startFixture({
    response: ({ request }) => JSON.parse(request.body).action === "1000001"
      ? { result: true, data: { vid: 42, questions: [
        { q_index: 1, q_type: 3, items: [{ item_index: 1 }] },
        { q_index: 8, q_type: 7, items: [{ item_index: 1 }], item_rows: [{ item_index: 1 }] },
      ] } }
      : { result: false, errorcode: 46007, errormsg: "upstream validation" },
    env: { WJX_API_KEY: "matrix-target-test" },
  });
  try {
    const args = ["--yes", "survey", "update", "--vid", "42", "--dsl"];
    const dsl = kind => JSON.stringify({ logic: `logic { if "1::1" then show "8::${kind}:1"; };` });
    for (const [kind, field] of [["column", "item_columns"], ["rightrow", "item_right_rows"]]) {
      const result = await fixture.run([...args, dsl(kind)]);
      assert.equal(result.exitCode, 2, result.stderr);
      assert.match(JSON.parse(result.stderr).error.message, new RegExp(field));
    }
    assert.deepEqual(fixture.requests().map(r => JSON.parse(r.body).action), ["1000001", "1000001"]);
    const row = await fixture.run([...args, dsl("row")]);
    assert.equal(JSON.parse(row.stderr).error.errorcode, 46007);
    const jsonl = '{"qtype":"问卷基础信息","title":"新卷"}\n{"qtype":"单选","title":"选择","select":["是","否"]}';
    const replace = await fixture.run([...args, dsl("column"), "--jsonl", jsonl]);
    assert.equal(JSON.parse(replace.stderr).error.errorcode, 46007);
    assert.deepEqual(fixture.requests().slice(2).map(r => JSON.parse(r.body).action), ["1000001", "1000109", "1000001", "1000109"]);
  } finally {
    await fixture.close();
  }
});

test("response modify stops before writing an existing response to a non-exam survey", async t => {
  const fixture = await startFixture({
    response: ({ request }) => JSON.parse(request.body).action === "1001002"
      ? { result: true, data: { responses: [{ jid: 1000874750984 }] } }
      : { result: true, data: { vid: 42, atype: 1 } },
    env: { WJX_API_KEY: "score-test" },
  });
  t.after(() => fixture.close());
  const result = await fixture.run(["--yes", "response", "modify", "--vid", "42", "--jid", "1000874750984", "--answers", '{"10000":"8"}']);
  assert.equal(result.exitCode, 2);
  assert.match(JSON.parse(result.stderr).error.message, /已查到答卷.*atype=1.*人工判分/);
  assert.deepEqual(fixture.requests().map(r => JSON.parse(r.body).action), ["1001002", "1000001"]);
});

test("response modify distinguishes an existing response from a scoreable question and keeps upstream diagnostics", async () => {
  const fixture = await startFixture({
    response: ({ request }) => JSON.parse(request.body).action === "1001002"
      ? { result: true, data: { responses: [{ jid: 1000874750984 }] } }
      : { result: false, errorcode: 46002, traceid: "score-trace", errormsg: "答卷无效或不存在" },
    env: { WJX_API_KEY: "score-test" },
  });
  try {
    const result = await fixture.run(["--yes", "response", "modify", "--vid", "42", "--jid", "1000874750984", "--answers", '{"10000":"8"}']);
    assert.equal(result.exitCode, 1);
    const { error } = JSON.parse(result.stderr);
    assert.equal(error.errorcode, 46002);
    assert.equal(error.traceid, "score-trace");
    assert.match(error.message, /写前已查到.*人工判分.*答卷无效或不存在/);
    assert.deepEqual(fixture.requests().map(r => JSON.parse(r.body).action), ["1001002", "1000001", "1001007"]);
  } finally {
    await fixture.close();
  }
});

test("logic validation failures preserve backend diagnostics in the CLI error envelope", async () => {
  const fixture = await startFixture({
    response: {
      result: false,
      errorcode: 46007,
      errormsg: "DSL 未通过严格校验。",
      data: {
        status: "ValidationFailed",
        correlationId: "dsl-trace",
        diagnosticCount: 1,
        diagnostics: [{ code: "DSL_LOGIC_REFERENCE", path: "/Questionnaire/Question[1]", message: "逻辑引用不存在" }],
      },
    },
    env: { WJX_API_KEY: "test-key" },
  });
  try {
    const jsonl = '{"qtype":"问卷基础信息","title":"诊断测试"}\n{"qtype":"单选","title":"选择","select":["是","否"]}';
    const dsl = { logic: 'logic { if "2::1" then show "99"; };' };
    const result = await fixture.run(["survey", "create", "--jsonl", jsonl, "--dsl", JSON.stringify(dsl)]);
    assert.equal(result.exitCode, 1);
    const problem = JSON.parse(result.stderr);
    assert.equal(problem.error.errorcode, 46007);
    assert.equal(problem.error.status, "ValidationFailed");
    assert.equal(problem.error.diagnostics[0].code, "DSL_LOGIC_REFERENCE");
  } finally {
    await fixture.close();
  }
});

test("business upgrade wording is not classified as a client-version upgrade", async () => {
  const fixture = await startFixture({
    response: {
      result: false,
      errorcode: "PLAN_LIMIT",
      errormsg: "请升级套餐后继续使用",
    },
    env: { WJX_API_KEY: "test-key" },
  });
  try {
    const jsonl = [
      { qtype: "问卷基础信息", title: "套餐限制测试" },
      { qtype: "单选", title: "选择一个", select: ["A", "B"] },
    ].map(JSON.stringify).join("\n");
    const result = await fixture.run(["survey", "create", "--jsonl", jsonl]);
    assert.equal(result.exitCode, 1);
    const problem = JSON.parse(result.stderr);
    assert.equal(problem.error.code, "API_ERROR");
    assert.equal(problem.error.upgrade_required, undefined);
    assert.equal(problem.error.min_client_version, undefined);
  } finally {
    await fixture.close();
  }
});

test("upgrade classification requires structured backend metadata", async () => {
  const fixture = await startFixture({
    response: {
      result: false,
      errorcode: 42601,
      errormsg: "客户端版本过低，请升级后重试",
      data: { upgrade_required: true, min_client_version: "0.5.0" },
    },
    env: { WJX_API_KEY: "test-key" },
  });
  try {
    const jsonl = [
      { qtype: "问卷基础信息", title: "结构化升级测试" },
      { qtype: "单选", title: "选择一个", select: ["A", "B"] },
    ].map(JSON.stringify).join("\n");
    const result = await fixture.run(["survey", "create", "--jsonl", jsonl]);
    const problem = JSON.parse(result.stderr);
    assert.equal(problem.error.code, "UPGRADE_REQUIRED");
    assert.equal(problem.error.min_client_version, "0.5.0");
    assert.equal(problem.error.upgrade_command, undefined);
    assert.match(problem.error.hint, /请升级 wjx-cli 至 0\.5\.0/);
  } finally {
    await fixture.close();
  }
});

test("version fast path only handles a root-level version flag", async () => {
  const result = await run(["survey", "list", "--version"]);
  assert.notEqual(result.code, 0);
  assert.equal(result.stdout, "");
  const problem = JSON.parse(result.stderr);
  assert.equal(problem.ok, false);
  assert.equal(problem.error.code, "INPUT_ERROR");
});

test("CLI preserves retryable guidance for transport errors identified by error code", () => {
  const originalWrite = process.stderr.write;
  const previousExitCode = process.exitCode;
  let output = "";
  process.stderr.write = ((chunk) => {
    output += String(chunk);
    return true;
  });

  try {
    assert.throws(
      () => handleError(Object.assign(new Error("socket hang up"), { code: "ECONNRESET" })),
      CliErrorHandled,
    );
  } finally {
    process.stderr.write = originalWrite;
    process.exitCode = previousExitCode;
  }

  const problem = JSON.parse(output);
  assert.equal(problem.ok, false);
  assert.equal(problem.error.code, "API_ERROR");
  assert.equal(problem.error.retryable, true);
});
