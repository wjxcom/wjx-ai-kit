import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findAgentCommandBinding } from "../dist/lib/agent/bindings.js";
import { personalAccessTokenProblem } from "../dist/lib/agent/credentials.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const csv = "\uFEFF批次,标记\r\n第一行,记录甲\r\n第二行,记录乙\r\n";

test("import URLs use the server's file URL shape and preserve signed queries", () => {
  const bind = url => findAgentCommandBinding("agent.response.import").buildArgs({ url, title: "测试" });
  const valid = "https://files.example:443/%E7%AD%94%E5%8D%B7.XLSX?signature=abc%2Bdef";
  assert.equal(bind(valid).url, valid);
  for (const url of ["https://", "http://host/a.csv", "https://u:p@host/a.csv", "https://host:81/a.csv",
    "https://host/a.csv#f", "https://host/a.pdf", "https://host/?file=a.csv", "https://host/a%2Fb.csv",
    "https://host/" + "a".repeat(252) + ".csv", "https://host/a.csv?" + "q".repeat(4096)]) {
    assert.throws(() => bind(url), /--url/);
  }
});

async function scenario(t, dir, run) {
  const call = async (label, args, expectedError) => {
    const result = await run(["--non-interactive", "--format", "json", "agent", ...args]);
    let e;
    try { e = JSON.parse(result.stdout); } catch { assert.fail(label + ": expected CLI JSON (exit " + result.exitCode + ")"); }
    // The payload and stderr may contain signed URLs, survey data or credentials.
    t.diagnostic(label + ": exit " + result.exitCode + ", request_id=" + (e.request_id || "none"));
    assert.ok(typeof e.request_id === "string" && e.request_id, label + ": no server request ID");
    if (expectedError) {
      assert.ok(result.exitCode !== 0 && e.ok === false && e.code === expectedError && e.write_state === "not_written", label);
    } else {
      assert.ok(result.exitCode === 0 && e.ok === true, label + " failed: " + e.code);
    }
    return e.data;
  };
  const title = "CLI导入验收-" + randomUUID();
  t.diagnostic("test form title=" + title);
  const file = join(dir, "responses.csv");
  await writeFile(file, csv);
  const args = ["response", "import", file, "--title", title, "--type", "form"];
  const preview = await call("preview import", [...args, "--validate-only"]);
  assert.ok(preview.created_survey && preview.row_count === 2 && preview.importable_count === 2 &&
    preview.imported_count === 0 && preview.survey_type === "form" && !preview.survey_id, "unexpected import preview");
  // Never retry this non-idempotent step, even after a timeout.
  const imported = await call("import once", [...args, "--yes"]);
  assert.match(imported.survey_id, /^[1-9]\d*$/);
  const id = imported.survey_id;
  t.diagnostic("new test form survey_id=" + id);
  assert.ok(imported.created_survey && imported.imported_count === 2 && !imported.failed_count, "unexpected import count");
  const form = await call("verify new form", ["survey", "get", id]);
  assert.ok(form.survey_id === id && form.title === title && form.status === "paused" && form.type === "form" &&
    form.response_count === 2 && form.response_total === 2, "test form identity, status or counts do not match");

  const notes = async () => {
    const data = await call("read both notes", ["response", "notes", id, "--indexes", "1-2"]);
    assert.ok(data.survey_id === id && data.responses?.length === 2 && !data.ambiguous && !data.not_found);
    const ordered = [...data.responses].sort((a, b) => a.response_index - b.response_index);
    assert.deepEqual(ordered.map(r => r.response_index), [1, 2]);
    assert.equal(ordered[1].has_note, false, "unselected response must stay unchanged");
    return ordered[0];
  };
  const initial = await notes();
  assert.ok(!initial.has_note && typeof initial.response_id === "string" && initial.response_id);
  const changes = join(dir, "notes.json");
  const annotate = ["response", "annotate", id, "--file", changes];
  const item = async fields => writeFile(changes, JSON.stringify({ items: [{ response_id: initial.response_id, ...fields }] }));
  const setNote = async note => {
    await item({ note });
    const plan = await call("preview free text note", [...annotate, "--validate-only"]);
    assert.ok(plan.to_set === 1 && plan.to_delete === 0 && plan.sms_to_send === 0 && plan.effects?.length === 0);
    const result = await call("set free text note", [...annotate, "--yes"]);
    assert.ok(result.annotated === 1 && result.sms_queued === 0);
  };
  await setNote("验收备注一");
  assert.equal((await notes()).note_text, "验收备注一");
  await item({ clear: true });
  const old = await call("preview clearing note", [...annotate, "--validate-only"]);
  assert.ok(old.to_delete === 1 && old.sms_to_send === 0 && typeof old.if_match === "string" && old.if_match);
  await setNote("验收备注二");
  await item({ clear: true });
  await call("reject stale clear", [...annotate, "--if-match", old.if_match, "--yes"], "SURVEY_CHANGED");
  assert.equal((await notes()).note_text, "验收备注二");
}

test("import and annotate only the new form through the packaged CLI on loopback", async t => {
  const uploadId = "b".repeat(32), signed = "https://files.example/sheet.csv?signature=test";
  let fixture, title, note;
  const importModes = [], uploads = [];
  fixture = await startFixture({ env: { WJX_TOKEN: "fixture-token" }, response: ({ request: r, requests }) => {
    const route = r.method + " " + r.path;
    const ok = data => ({ ok: true, code: "OK", data, request_id: String(requests.length) });
    const error = code => ({ ok: false, code, write_state: "not_written", request_id: String(requests.length) });
    if (route === "POST /oss") {
      uploads.push(r);
      return {};
    }
    if (r.headers.authorization !== "Bearer fixture-token") return error("AUTH_REQUIRED");
    const b = r.body ? JSON.parse(r.body) : {};
    if (route === "POST /agent/v1/assets" && b.scene === "survey_responses_import") return ok({ upload: {
      upload_id: uploadId, host: fixture.baseUrl + "/oss", fields: { key: "responses.csv", "Content-Type": "text/csv" },
    } });
    if (route === "POST /agent/v1/assets/uploads/" + uploadId + "/complete") return ok({ asset: { url: signed } });
    if (route === "POST /agent/v1/responses/import" && b.url === signed && b.survey?.type === "form" && !b.survey_id) {
      importModes.push(b.dry_run === true);
      if (!b.dry_run) title = b.survey.title;
      return ok({ created_survey: true, row_count: 2, importable_count: 2, imported_count: b.dry_run ? 0 : 2,
        survey_type: "form", ...(b.dry_run ? {} : { survey_id: "42" }) });
    }
    if (route === "GET /agent/v1/surveys/42" && title) return ok({ survey_id: "42", title, type: "form",
      status: "paused", response_count: 2, response_total: 2 });
    if (route === "GET /agent/v1/responses/42/notes?response_indexes=1-2" && title) return ok({ survey_id: "42",
      responses: [{ response_index: 1, response_id: "test-a", has_note: !!note, note_text: note },
        { response_index: 2, response_id: "test-b", has_note: false }] });
    if (route === "POST /agent/v1/responses/42/annotate" && b.items?.length === 1 && b.items[0].response_id === "test-a") {
      const action = b.items[0], version = "version:" + (note || "");
      if (b.dry_run) return ok({ to_set: action.clear ? 0 : 1, to_delete: action.clear ? 1 : 0,
        sms_to_send: 0, effects: action.clear ? ["irreversible"] : [], if_match: version });
      if (action.clear && b.if_match !== version) return error("SURVEY_CHANGED");
      note = action.note;
      return ok({ annotated: 1, sms_queued: 0 });
    }
    return error("UNEXPECTED_ROUTE");
  } });
  t.after(() => fixture.close());
  await scenario(t, fixture.tempDir, args => fixture.run(args));
  assert.deepEqual(importModes, [true, false]);
  assert.equal(uploads.length, 2);
  assert.ok(uploads.every(r => !r.headers.authorization && r.body.includes(csv)));
});

test("explicit test-site import and note acceptance", { skip: process.env.WJX_AGENT_IMPORT_E2E !== "1" }, async t => {
  const url = new URL(process.env.WJX_AGENT_BASE_URL);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  assert.ok(!url.username && !url.password && !url.search && !url.hash && !/(^|\.)wjx\.cn\.?$/i.test(url.hostname) &&
    (url.protocol === "https:" || (url.protocol === "http:" && local)), "explicit HTTPS test host (or loopback) required");
  const token = process.env.WJX_TOKEN?.trim();
  assert.ok(token && !personalAccessTokenProblem(token), "set a test-site PAT in WJX_TOKEN");
  const dir = await mkdtemp(join(tmpdir(), "wjx-import-notes-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^WJX_/i.test(name))),
    WJX_AGENT_BASE_URL: url.href, WJX_TOKEN: token, WJX_AGENT_TOKEN_PATH: join(dir, "token.json"),
    WJX_API_URL: "http://127.0.0.1:1", WJX_PROFILES_PATH: join(dir, "profiles.json"), WJX_CONFIG_PATH: join(dir, ".wjxrc"),
  };
  await scenario(t, dir, args => new Promise(resolve => execFile(process.execPath, [cli, ...args],
    { env, timeout: 90_000 }, (error, stdout) => resolve({ stdout, exitCode: error ? error.code ?? 1 : 0 }))));
});
