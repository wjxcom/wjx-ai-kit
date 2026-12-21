import assert from "node:assert/strict";
import { test } from "node:test";
import { startFixture } from "./fixtures/http-fixture.mjs";

const keep = 'if "1::1" then show "3";';
const jump = 'jump from "1" option "1" to "3";';
const readBackJump = 'if "1::2" then jump from "1" option "2" to "3";';
const ref = 'reference options from "1" to "2";';
const random = 'random rows on "5" raw "true";';
const block = (...rules) => "logic {\n  " + rules.join("\n  ") + "\n};";
const deletion = (...statements) => block(...statements.map(s => "delete " + s));

async function setup(t, previous, saved, overrides = {}) {
  let writes = 0;
  let sequence = 0;
  const fixture = await startFixture({
    env: { WJX_TOKEN: "test-identity", WJX_API_KEY: "do-not-use" },
    response: ({request}) => {
      const ok = data => ({ ok: true, code: "OK", data, request_id: `op-${++sequence}` });
      if (request.path === "/agent/v1/surveys/42/logic") return ok({
        survey_id: overrides.logicSurveyId ?? "42", version: writes ? "v2" : "v1", can_set: true, projection_complete: true,
        logic: writes ? saved : previous,
      });
      if (request.path === "/agent/v1/surveys/42/content/edit") {
        const body = JSON.parse(request.body);
        if (!body.dry_run) writes++;
        const preview = body.dry_run === true;
        return ok({ title: "购物卡领取", survey_id: preview ? overrides.previewSurveyId ?? "42" : overrides.writeSurveyId ?? "42",
          editing: { version: preview ? overrides.previewVersion ?? "v1" : writes ? "v2" : "v1" } });
      }
      if (request.path.startsWith("/agent/v1/surveys/42/content?")) return ok({
        survey_id: overrides.contentSurveyId ?? "42",
        editing: { version: overrides.contentVersion ?? "v2" },
        questions: overrides.questions ?? [{ index: 3, qtype: "单选", hidden: false }],
        ...overrides.pages?.(request.path),
      });
      return { ok: false, code: "UNEXPECTED" };
    }
  });
  t.after(() => fixture.close());
  return {
    run: (logic, ...opts) => fixture.run(["--yes", "--non-interactive", "survey", "update",
      "--vid", "42", "--dsl", JSON.stringify({logic}), ...opts]),
    calls: fixture.requests, writes: () => writes,
  };
}

test("a title and visibility change use a single versioned Agent content edit with preview and verification", async t => {
  const f = await setup(t, block(), block(keep));
  const result = await f.run(block(keep), "--title", "购物卡领取", "--allow-breaking-changes");
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).data.outcome, "verified");
  assert.deepEqual(f.calls().map(r => r.method), ["GET","POST","POST","GET"]);
  const args = {if_match:"v1", operations:[
    {op:"update_survey",set:{title:"购物卡领取"}},
    {op:"update",index:3,set:{display_condition:{match:"all",conditions:[{question:1,selected_any:[1]}]}}},
  ]};
  assert.deepEqual(JSON.parse(f.calls()[1].body),{...args,dry_run:true});
  assert.deepEqual(JSON.parse(f.calls()[2].body),args);
});

test("unconditional show and hide verify the target visibility against a same-version full read", async t => {
  const shown = await setup(t, block(keep), block());
  const show = await shown.run(block('show "3";'), "--title", "购物卡领取");
  assert.equal(show.exitCode, 0, show.stderr);
  assert.equal(JSON.parse(show.stdout).data.outcome, "verified");
  assert.equal(JSON.parse(show.stdout).request_id, "op-3", "keep the content-edit write request id, not the verification GET id");
  assert.deepEqual(shown.calls().map(r => r.method), ["GET", "POST", "POST", "GET", "GET"]);
  const contentRead = shown.calls()[4];
  assert.match(contentRead.path, /\/content\?format=full/);
  assert.deepEqual(JSON.parse(shown.calls()[2].body).operations[1].set, { hidden: false, display_condition: null });
  assert.equal(shown.writes(), 1);

  const hidden = await setup(t, block(), block('hide "3";'), { questions: [{ index: 3, qtype: "单选", hidden: true }] });
  const hide = await hidden.run(block('hide "3";'), "--title", "购物卡领取");
  assert.equal(hide.exitCode, 0, hide.stderr);
  assert.equal(JSON.parse(hide.stdout).data.outcome, "verified");
  assert.equal(hidden.calls().length, 5);
  assert.equal(hidden.writes(), 1);
});

test("preview identity or version mismatches stop before the write", async t => {
  for (const overrides of [{ previewSurveyId: "99" }, { previewVersion: "stale" }, { logicSurveyId: "99" }]) {
    const f = await setup(t, block(), block(), overrides);
    const result = await f.run(block('show "3";'), "--title", "购物卡领取");
    assert.equal(result.exitCode, 1);
    assert.equal(f.writes(), 0);
    assert.ok(f.calls().every(request => request.method !== "POST" || JSON.parse(request.body).dry_run === true));
  }
});

test("wrong write identity or visibility readback is unknown and keeps the write request id", async t => {
  const wrongId = await setup(t, block(), block(), { writeSurveyId: "99" });
  const mismatch = await wrongId.run(block('show "3";'), "--title", "购物卡领取");
  const error = JSON.parse(mismatch.stderr).error;
  assert.equal(error.outcome, "unknown");
  assert.equal(error.request_id, "op-3");
  assert.equal(wrongId.writes(), 1);

  const wrongState = await setup(t, block(keep), block(), { questions: [{ index: 3, qtype: "单选", hidden: true }] });
  const notShown = await wrongState.run(block('show "3";'), "--title", "购物卡领取");
  const stateError = JSON.parse(notShown.stderr).error;
  assert.equal(stateError.outcome, "unknown");
  assert.equal(stateError.request_id, "op-3");
  assert.equal(wrongState.writes(), 1);
});

test("deleting the exact jump, reference and random rules clears only their associated fields", async t => {
  const f = await setup(t,block(keep,jump,ref,random),block(keep));
  const r = await f.run(deletion(jump,ref,random));
  assert.equal(r.exitCode,0,r.stderr);
  assert.deepEqual(JSON.parse(f.calls()[2].body).operations,[
    {op:"update_option",index:1,option:1,set:{jump:null}},
    {op:"update",index:2,set:{options_from:null}},
    {op:"update",index:5,set:{random:{rows:null}}},
  ]);
  assert.equal(f.writes(),1);
});

test("deleting the exact option jump copied from Agent logic get clears only that option", async t => {
  const f = await setup(t, block(keep, readBackJump), block(keep));
  const result = await f.run(deletion(readBackJump));
  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(JSON.parse(f.calls()[2].body).operations, [
    { op: "update_option", index: 1, option: 2, set: { jump: null } },
  ]);
  assert.equal(f.writes(), 1);
  assert.deepEqual(f.calls().filter(r => r.path.endsWith("/logic")).map(r => r.method), ["GET", "GET"]);
});

test("stale, unsupported, mixed or duplicate removals and untranslatable title changes never write", async t => {
  const f = await setup(t,block(keep),block());
  for (const logic of [deletion(jump),deletion(jump,jump),block("delete "+jump, keep),
    deletion('if "1::2" then jump from "1" option "3" to "3";'),
    deletion('reference answer from "1" to "2";'),block("delete all;")]) {
    assert.equal((await f.run(logic)).exitCode,2);
  }
  assert.equal((await f.run(block(jump),"--title","新问卷标题")).exitCode,2);
  assert.equal(f.writes(),0);
  assert.ok(f.calls().every(r=>r.method==="GET"&&r.path.endsWith("/logic")));
});

test("an unrelated rule lost in read-back is not a verified deletion and cannot trigger fallback", async t => {
  const f = await setup(t,block(jump,keep),block());
  const result=await f.run(deletion(jump));
  assert.equal(JSON.parse(result.stderr).error.outcome,"unknown");
  assert.equal(f.writes(),1);
  assert.equal(f.calls().length,4);
});

test("mixed display rules verify real options and same-version pages without replaying the edit", async t => {
  const conditional = 'if "1::1" then show "2";';
  const logic = block(conditional, 'show "3";');
  for (const scenario of ["ok", "no-option", "changed", "not-a-question"]) {
    const f = await setup(t, block(), block(conditional), {
      pages: path => path.includes("questions=2-") ? {
        editing: { version: scenario === "changed" ? "v3" : "v2" }, has_more: false,
        questions: [
          { index: 2, qtype: "单项填空", hidden: false, display_condition: { match: "all", conditions: [{ question: 1, selected_any: [1] }] } },
          { index: 3, qtype: scenario === "not-a-question" ? "分页栏" : "考试简答", hidden: false, display_condition: null },
        ],
      } : {
        questions: [{ index: 1, qtype: "单选", select: scenario === "no-option" ? [] : ["A", "B"] }],
        has_more: true, next_questions: "2-",
      },
    });
    const result = await f.run(logic, "--title", "购物卡领取");
    assert.equal(f.writes(), 1, scenario);
    assert.match(f.calls().at(-1).path, /questions=2-/);
    if (scenario === "ok") {
      assert.equal(result.exitCode, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout).data.outcome, "verified");
    } else {
      assert.notEqual(result.exitCode, 0, scenario);
      assert.equal(JSON.parse(result.stderr).error.outcome, "unknown");
    }
  }
});
