// Explicit opt-in only. No real site access in the default test suite.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { invalidSurveys, library, libraryLogic, probes, validSurveys } from "../__tests__/fixtures/survey-acceptance.mjs";

const { values } = parseArgs({ options: { "pat-file": { type: "string" }, "draft-id": { type: "string" } } });
const id = values["draft-id"];
if (id !== undefined && !/^[1-9]\d*$/.test(id)) throw new Error("Expected a numeric --draft-id");
if (!values["pat-file"]) throw new Error("Provide --pat-file with a path to a PAT file");
const cli = process.env.WJX_ACCEPTANCE_CLI ? resolve(process.env.WJX_ACCEPTANCE_CLI)
  : fileURLToPath(new URL("../dist/index.js", import.meta.url));
const guard = new URL("../__tests__/fixtures/validate-only.mjs", import.meta.url).href;

test("Agent survey validation without writes", async t => {
  const token = (await readFile(values["pat-file"], "utf8")).trim();
  assert.ok(token && !/\s/.test(token), "Expected a single PAT");
  const cwd = await mkdtemp(join(tmpdir(), "wjx-validate-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(WJX_|NODE_OPTIONS$|NODE_DEBUG$)/i.test(key))),
    WJX_TOKEN: token, WJX_AGENT_BASE_URL: "https://agent-api.wjx.cn", WJX_BASE_URL: "http://127.0.0.1:1",
    WJX_CONFIG_PATH: join(cwd, ".wjxrc"), WJX_PROFILES_PATH: join(cwd, "profiles.json"),
    WJX_AGENT_TOKEN_PATH: join(cwd, "token.json"), WJX_ACCEPTANCE_DRAFT_ID: id ?? "",
  };
  async function run(label, args) {
    const { exit, stdout } = await new Promise(done => execFile(process.execPath,
      ["--import", guard, cli, "--non-interactive", "--format", "json", ...args],
      { env, cwd, timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => done({ exit: error ? error.code : 0, stdout })));
    let result;
    try { result = JSON.parse(stdout); } catch { assert.fail(label + " returned no JSON"); }
    // Never include raw command output, URLs, account details or response data in failure logs.
    const code = /^[A-Z][A-Z0-9_]{0,63}$/.test(result.code) ? result.code : result.ok === true ? "OK" : "unknown";
    const request = result.request_id;
    assert.ok(/^ag-\d{8}-[a-f0-9]{8}$/i.test(request), label + " missing request ID (" + code + ")");
    t.diagnostic([label, request, code].join(" "));
    return { exit, result };
  }
  async function read(label, args) {
    const { exit, result } = await run(label, args);
    assert.ok(exit === 0 && result.ok === true, label + " failed");
    if (args[0] !== "agent") assert.equal(result.channel, "agent_api");
    return result.data;
  }
  async function validate(label, input) {
    await writeFile(join(cwd, "survey.json"), JSON.stringify(input));
    const { exit, result } = await run(label, ["agent", "survey", "create", "--file", "survey.json", "--validate-only"]);
    assert.ok(result.write_state === "not_written" && !result.data?.survey_id, "expected no write or draft ID");
    assert.ok((exit === 0 && result.ok === true && result.code === "OK") ||
      (exit === 2 && result.ok === false && result.code === "SURVEY_INVALID"), "unexpected exit or response");
    return result;
  }
  const capabilities = await read("capabilities", ["agent", "capabilities", "--qtypes", "单选,多选,矩阵量表"]);
  assert.ok(capabilities.token?.scopes?.includes("survey:write"), "survey:write required for validation");
  for (const [label, input, count] of validSurveys) {
    await t.test(label, async () => {
      const result = await validate(label, input);
      assert.ok(result.ok);
      assert.equal(result.data.type, input.survey.type);
      assert.equal(result.data.title, input.survey.title);
      assert.equal(result.data.question_count, count);
      if (label === "survey-3-pages") {
        assert.ok(result.warnings?.some(w => w.path === "/questions/7/select" && w.code === "DEFAULT_APPLIED"));
      }
    });
  }
  for (const [label, input, ...issues] of invalidSurveys) {
    await t.test(label, async () => {
      const result = await validate(label, input);
      assert.equal(result.ok, false);
      for (const [path, code] of issues) {
        assert.ok(result.errors?.some(e => e.path === path && e.code === code), "missing " + path + " " + code);
      }
    });
  }
  for (const [label, input] of probes) {
    const result = await validate("probe " + label, input);
    t.diagnostic(label + (result.ok ? " accepted by validator" : " rejected by validator"));
  }
  if (id) await t.test("read back library draft and revalidate export", child => verifyLibrary(child, id, read, validate));
});

async function verifyLibrary(t, id, read, validate) {
  const survey = (...args) => read(args[0], ["agent", "survey", ...args]);
  const getContent = (format, ...args) => read("content " + format + (args.length ? " range" : ""),
    ["agent", "survey", "content", "get", id, "--content-format", format, ...args]);
  const detail = await survey("get", id, "--detailed");
  assert.ok(detail.survey_id === id && detail.status === "draft" && detail.fillable === false &&
    detail.title.endsWith(library.survey.title) && detail.introduction === library.survey.introduction, "expected library draft");
  assert.equal(detail.question_count, 12);
  assert.equal(detail.page_count, 3);
  assert.equal(detail.response_count, 0);
  assert.equal(detail.response_total, 0);
  const list = await survey("list", "--survey-id", id);
  assert.ok(list.items.length === 1 && list.items[0].survey_id === id && list.items[0].status === "draft");
  const settings = await survey("settings", "get", id, "--sections", "time,after_submit");
  assert.ok(settings.survey_id === id && settings.versions.time && settings.versions.after_submit);
  const counts = await read("legacy count", ["response", "count", "--vid", id]);
  assert.ok(counts.response_count === 0 && counts.response_total === 0);
  const full = await getContent("full");
  assert.ok(full.survey_id === id && full.has_more === false);
  assert.deepEqual(full.questions.filter(q => q.qtype === "分页栏").map(q => q.page), [1, 2, 3]);
  const questions = full.questions.filter(q => q.index);
  assert.deepEqual(questions.map(q => q.index), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.deepEqual(questions.filter(q => !q.required).map(q => q.index), [3, 4, 8, 11, 12]);
  const text = (await getContent("text")).text;
  const exported = await getContent("create");
  assert.ok(exported.survey_id === id && exported.has_more === false && exported.question_count === 12);
  assert.ok(exported.survey.title === detail.title && exported.survey.introduction === detail.introduction);
  assert.equal(exported.questions.length, library.questions.length);
  assert.equal(full.questions.length, library.questions.length + 1);
  for (const [i, source] of library.questions.entries()) {
    const q = full.questions[i + 1]; // Full includes the implicit first page.
    const copy = exported.questions[i];
    for (const [key, value] of Object.entries(source)) {
      if (key === "qtype" && value === "表格填空" && q.qtype === "表格组合") {
        assert.ok(q.qtype_candidates.includes(value) && isDeepStrictEqual(q.types, ["文本", "文本"]));
        assert.ok(copy.qtype === q.qtype && isDeepStrictEqual(copy.types, q.types));
      } else if (["steps", "minvalue", "maxvalue"].includes(key)) {
        assert.ok(String(q[key]) === String(value) && String(copy[key]) === String(value), "range " + key);
      } else {
        const expected = key === "title" ? value.replaceAll("　", " ") : value;
        assert.ok(isDeepStrictEqual(q[key], expected), "entry " + i + " " + key);
        // The create format can omit required:true, the server default.
        const actual = key === "required" && copy[key] === undefined ? true : copy[key];
        assert.ok(isDeepStrictEqual(actual, expected), "export " + i + " " + key);
      }
    }
    if (q.index) assert.ok(text.includes(q.title), "missing title in text export");
  }
  const range = await getContent("full", "--questions", "9-12");
  assert.deepEqual(range.questions.filter(q => q.index).map(q => q.index), [9, 10, 11, 12]);
  const logic = await survey("logic", "get", id);
  assert.ok(logic.projection_complete && logic.logic.trim().replaceAll("\r\n", "\n") === libraryLogic);
  const targets = [2, 4, 5, 9, 12];
  const conditional = questions.filter(q => q.display_condition);
  assert.deepEqual(conditional.map(q => q.index), targets);
  const expected = [[1, 1], [1, 2], [1, 1], [1, 1], [10, 1, 2]].map(([question, ...selected_any]) => [{ question, selected_any }]);
  assert.ok(isDeepStrictEqual(conditional.map(q => q.display_condition.conditions), expected), "display conditions changed");
  // Evaluate the two single-choice branches in this projection only. No answers are submitted.
  for (const [usage, base, required] of [
    [1, [1, 2, 3, 5, 6, 7, 8, 9, 10, 11], [1, 2, 5, 6, 7, 9, 10]],
    [2, [1, 3, 4, 6, 7, 8, 10, 11], [1, 6, 7, 10]],
  ]) {
    for (const rating of [1, 2, 3, 4, 5]) {
      await t.test((usage === 1 ? "returning" : "non-user") + " rating " + rating, () => {
        const answers = { 1: usage, 10: rating };
        const visible = questions.filter(q => !q.hidden && (!q.display_condition ||
          q.display_condition.conditions.every(c => c.selected_any.includes(answers[c.question]))));
        assert.deepEqual(visible.map(q => q.index), rating <= 2 ? [...base, 12] : base);
        assert.deepEqual(visible.filter(q => q.required).map(q => q.index), required);
      });
    }
  }
  assert.ok(exported.omitted.every(q => q.kind === "lost"));
  assert.deepEqual(exported.omitted.map(q => q.index), targets);
  const rebuilt = await validate("revalidate export", { survey: exported.survey, questions: exported.questions });
  assert.ok(rebuilt.ok && rebuilt.data.question_count === 12);
}
