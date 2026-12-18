import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { startFixture } from "./fixtures/http-fixture.mjs";

const vid = 700001;
const updatePage = ["update-ai-page", "--html_content", "<main>new</main>"];
const page = { vid, atype: 12, status: 0, title: "Before", update_time: "2026-12-17 09:00:00" };

async function runSurvey(t, args, responses) {
  const fixture = await startFixture({
    env: { WJX_API_KEY: "survey-projection-fixture", WJX_TOKEN: "" },
    response: ({ requests }) => {
      const data = responses[requests.length - 1];
      return data ? { result: true, data } : { result: false, errormsg: "Unexpected request" };
    },
  });
  t.after(() => fixture.close());
  const [command, ...options] = args;
  const result = await fixture.run(["--yes", "survey", command, "--vid", String(vid), ...options], {
    env: { WJX_PROFILES_PATH: join(fixture.tempDir, "profiles.json") },
  });
  const bodies = fixture.requests().map(({ body }) => JSON.parse(body));
  const actions = bodies.map(({ action }) => String(action));
  return { ...result, bodies, actions };
}

function success(result) {
  assert.equal(result.exitCode, 0, result.stderr);
  const envelope = JSON.parse(result.stdout);
  assert.equal(envelope.ok, true);
  return envelope.data;
}

function failure(result) {
  assert.notEqual(result.exitCode, 0, result.stdout);
  const envelope = JSON.parse(result.stderr);
  assert.equal(envelope.ok, false);
  return envelope.error;
}

test("AI page metadata change and receipt establish acceptance without verifying HTML", async (t) => {
  const result = await runSurvey(t, updatePage, [page, {}, { ...page, update_time: "2026-12-17 09:00:01" }]);
  const data = success(result);
  assert.deepEqual(result.actions, ["1000001", "1000108", "1000001"]);
  assert.equal(result.bodies[1].html_content, "<main>new</main>");
  assert.equal("page_type" in result.bodies[1], false);
  assert.equal(data.outcome, "accepted");
  assert.equal(data.verification.metadata, true);
  assert.equal(data.verification.html_content, false);
  assert.equal(data.verification.structure, false);
  assert.match(data.warnings.join(" "), /HTML/);
});

test("an unchanged metadata snapshot leaves the AI page update unknown without replaying it", async (t) => {
  const result = await runSurvey(t, updatePage, [page, { vid }, page]);
  assert.equal(failure(result).outcome, "unknown");
  assert.deepEqual(result.actions, ["1000001", "1000108", "1000001"]);
});

test("an AI page receipt naming another vid cannot verify the requested update", async (t) => {
  const result = await runSurvey(t, updatePage, [page, { vid: vid + 1 }, { ...page, update_time: "2026-12-17 09:00:01" }]);
  assert.equal(failure(result).outcome, "unknown");
  assert.deepEqual(result.actions, ["1000001", "1000108", "1000001"]);
});

test("a complete AI page read-back must match the requested title as well as HTML", async (t) => {
  const before = { ...page, html_content: "<main>old</main>", page_type: 0 };
  const args = ["update-ai-page", "--title", "After", "--html_content", "<main>new</main>"];
  const matches = await runSurvey(t, args, [before, {}, { ...before, title: "After", html_content: "<main>new</main>" }]);
  assert.equal(success(matches).outcome, "verified");

  const wrongTitle = await runSurvey(t, args, [before, {}, { ...before, html_content: "<main>new</main>" }]);
  assert.equal(failure(wrongTitle).outcome, "unknown");
});

test("a non-AI survey cannot be updated as a metadata-only AI page", async (t) => {
  const result = await runSurvey(t, updatePage, [{ ...page, atype: 1 }]);
  assert.equal(failure(result).code, "INPUT_ERROR");
  assert.deepEqual(result.actions, ["1000001"]);
});

test("a stale thank-you message triggers a fresh read and only one write", async (t) => {
  const original = { vid, after_submit_setting: { show_thanks: true, thank_words: "Before" } };
  const updated = { vid, after_submit_setting: { show_thanks: true, thank_words: "After" } };
  const result = await runSurvey(t, ["update-settings", "--after_submit_setting", '{"thank_words":"After"}'],
    [original, { vid }, original, updated]);
  assert.equal(success(result).outcome, "verified");
  assert.deepEqual(result.actions, ["1000003", "1000103", "1000003", "1000003"]);
  assert.deepEqual(JSON.parse(result.bodies[1].after_submit_setting), updated.after_submit_setting);
  for (const index of [0, 2, 3]) assert.equal(String(result.bodies[index].nocache), "1");
});

test("one nested survey link patch preserves existing survey fields and excludes company fields", async (t) => {
  const snapshot = (limit) => ({ vid, sojumpparm_setting: {
    sojumpparm_activity_setting: { join_limit: limit, signature_verify: true, expiresec: "180" },
    sojumpparm_global_setting: { join_limit: 5, signature_verify: false, expiresec: "360" },
  } });
  const result = await runSurvey(t, ["update-settings", "--sojumpparm_setting",
    '{"sojumpparm_activity_setting":{"join_limit":2}}'], [snapshot(1), { vid }, snapshot(2)]);
  assert.equal(success(result).outcome, "verified");
  assert.deepEqual(result.actions, ["1000003", "1000103", "1000003"]);
  assert.deepEqual(JSON.parse(result.bodies[1].sojumpparm_setting), snapshot(2).sojumpparm_setting.sojumpparm_activity_setting);
});

test("flat link snapshots cannot change the write scope and malformed or batched patches stop before requests", async (t) => {
  const snapshot = { vid, sojumpparm_setting: { join_limit: 1, global_set: true,
    signature_verify: true, expiresec: "180" } };
  const scoped = await runSurvey(t, ["update-settings", "--sojumpparm_setting", '{"join_limit":2}'],
    [snapshot, { vid }, { ...snapshot, sojumpparm_setting: { join_limit: 2, signature_verify: true, expiresec: "180" } }]);
  assert.equal(success(scoped).outcome, "verified");
  assert.deepEqual(JSON.parse(scoped.bodies[1].sojumpparm_setting), {
    join_limit: 2, signature_verify: true, expiresec: "180",
  });
  assert.equal("global_set" in JSON.parse(scoped.bodies[1].sojumpparm_setting), false);

  for (const args of [
    ["update-settings", "--sojumpparm_setting", '{"expiresec":"abc"}'],
    ["update-settings", "--sojumpparm_setting", '{"global_set":true}'],
    ["update-settings", "--sojumpparm_setting", "{}"],
    ["update-settings", "--api_setting", '{"limit_type":1}', "--msg_setting", '{"retry":true}'],
  ]) {
    const result = await runSurvey(t, args, []);
    assert.equal(failure(result).code, "INPUT_ERROR");
    assert.deepEqual(result.actions, []);
  }
});

test("settings reads for another vid stop before writing", async (t) => {
  const result = await runSurvey(t, ["update-settings", "--api_setting", '{"limit_type":1}'],
    [{ vid: vid + 1, api_setting: { limit_type: 0 } }]);
  assert.equal(failure(result).code, "API_ERROR");
  assert.deepEqual(result.actions, ["1000003"]);
});

test("company wrappers and mixed link settings are rejected before any request", async (t) => {
  const activity = { sojumpparm_activity_setting: { join_limit: 2 } };
  const company = { sojumpparm_global_setting: { join_limit: 5 } };
  for (const patch of [company, { ...activity, ...company }, { ...activity, join_limit: 3 },
    { sojumpparm_activity_setting: { join_limit: 1, global_set: true } }]) {
    const result = await runSurvey(t, ["update-settings", "--sojumpparm_setting", JSON.stringify(patch)], []);
    assert.equal(failure(result).code, "INPUT_ERROR");
    assert.deepEqual(result.actions, []);
  }
});
