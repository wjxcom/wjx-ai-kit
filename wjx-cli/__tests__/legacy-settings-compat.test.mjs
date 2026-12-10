import assert from "node:assert/strict";
import { test } from "node:test";
import { mapLegacySettings } from "../dist/lib/agent/legacy-settings.js";

test("passing a redirect URL requires explicit consent to forward existing answers and questionnaire content", () => {
  const input = { after_submit_setting: { redirect_url: "https://example.test/new" } };
  const current = { after_submit: { configured_action: "redirect", redirect: { scope: "survey", origin: "https://example.test", delivery: "form_post", include_questionnaire: true } } };
  assert.throws(() => mapLegacySettings(input, current), /redirect_with_answer/);
  assert.throws(() => mapLegacySettings({ after_submit_setting: { ...input.after_submit_setting, go_redirect: false } }, current), /go_redirect/);
  assert.throws(() => mapLegacySettings({ after_submit_setting: { ...input.after_submit_setting, go_redirect: null } }, current), /redirect_with_answer/);
  input.after_submit_setting.redirect_with_answer = false;
  assert.deepEqual(mapLegacySettings(input, current), {
    after_submit: { configured_action: "redirect", redirect: { url: "https://example.test/new", delivery: "get", include_questionnaire: false } },
  });

  input.after_submit_setting.redirect_with_answer = true;
  assert.throws(() => mapLegacySettings(input, current), /redirect_with_activitycontent/);
  input.after_submit_setting.redirect_with_activitycontent = false;
  assert.deepEqual(mapLegacySettings(input, current).after_submit.redirect,
    { url: "https://example.test/new", delivery: "form_post", include_questionnaire: false });
  const ajaxOnly = { after_submit: { redirect: { scope: "survey", delivery: "ajax_request", include_questionnaire: false } } };
  const urlOnly = { after_submit_setting: { redirect_url: "https://example.test/new" } };
  assert.throws(() => mapLegacySettings(urlOnly, ajaxOnly), /redirect_with_ajaxanswer/);
  urlOnly.after_submit_setting.redirect_with_ajaxanswer = false;
  assert.equal(mapLegacySettings(urlOnly, ajaxOnly).after_submit.redirect.delivery, "get");
});

test("changing one redirect flag retains the unmentioned flag from the survey-level redirect", () => {
  const current = { after_submit: { redirect: { scope: "survey", delivery: "ajax", include_questionnaire: true } } };
  const map = (flags) => mapLegacySettings({ after_submit_setting: flags }, current).after_submit.redirect;
  assert.deepEqual(map({ redirect_with_ajaxanswer: false }), { delivery: "form_post" });
  assert.deepEqual(map({ redirect_with_answer: false }), { delivery: "ajax_request", include_questionnaire: false });
  assert.deepEqual(map({ redirect_with_activitycontent: false }), { include_questionnaire: false });
  assert.throws(() => map({ redirect_with_answer: "false" }), /redirect_with_answer/);
  const partial = { after_submit_setting: { redirect_with_ajaxanswer: true } };
  assert.throws(() => mapLegacySettings(partial, { after_submit: {} }), { code: "API_ERROR" });
  assert.throws(() => mapLegacySettings(partial, { after_submit: { redirect: { delivery: "ajax" } } }), { code: "API_ERROR" });
  assert.deepEqual(mapLegacySettings(partial, { after_submit: { redirect: null } }).after_submit.redirect,
    { delivery: "ajax_request", include_questionnaire: false });
});

test("empty legacy thanks text preserves the configured message", () => {
  for (const thank_words of ["", null]) {
    assert.deepEqual(mapLegacySettings({ after_submit_setting: { show_thanks: true, thank_words } }),
      { after_submit: { configured_action: "thanks" } });
    assert.deepEqual(mapLegacySettings({ after_submit_setting: { thank_words }, msg_setting: { retry: false } }),
      { data_push: { retry: false } });
    assert.throws(() => mapLegacySettings({ after_submit_setting: { thank_words } }), /thank_words/);
  }
});

test("explicitly turning off signature validation also turns off querying and editing via the link", () => {
  assert.deepEqual(mapLegacySettings({ sojumpparm_setting: { signature_verify: false } }), {
    url_params: { verify_signature: false, allow_query_result: false, allow_edit_answer: false },
  });
  assert.deepEqual(mapLegacySettings({ sojumpparm_setting: { only_limit_join: true } }), {
    url_params: { only_from_link: true },
  });
});

test("push settings distinguish explicitly disabling from leaving a field unchanged", () => {
  assert.deepEqual(mapLegacySettings({ msg_setting: { post_url: null, retry: false } }), { data_push: { retry: false } });
  assert.deepEqual(mapLegacySettings({ msg_setting: { post_url: "", retry: null } }), { data_push: null });
  assert.deepEqual(mapLegacySettings({ msg_setting: { retry: null }, time_setting: { begin_words: "即将开始" } }),
    { time: { not_started_message: "即将开始" } });
  assert.throws(() => mapLegacySettings({ msg_setting: { retry: "false" } }), /msg_setting.retry/);
});

test("clearing one time window preserves the other one and requires a readable current schedule", () => {
  const input = { time_setting: { daily_start_time1: null, daily_end_time1: null } };
  const second = { start: "13:00", end: "17:00" };
  const current = { time: { daily_windows: [{ start: "08:00", end: "11:00" }, second] } };
  assert.deepEqual(mapLegacySettings(input, current), { time: { daily_windows: [second] } });
  assert.throws(() => mapLegacySettings(input, { time: {} }), { code: "API_ERROR" });
});

test("partner passing-score patches preserve the mode and threshold read from the survey", () => {
  const passing = { partner_limits: { block_after_passing: { passing_score: 85 } } };
  const notPassing = { partner_limits: { block_after_passing: null } };
  const scoreOnly = { api_setting: { passing_score: 92 } };
  const enable = { api_setting: { limit_type: -9999 } };
  assert.deepEqual(mapLegacySettings(scoreOnly, passing), { partner_limits: { block_after_passing: { passing_score: 92 } } });
  assert.throws(() => mapLegacySettings(scoreOnly, notPassing), { code: "INPUT_ERROR" });
  assert.equal(mapLegacySettings(enable, passing).partner_limits.block_after_passing.passing_score, 85);
  assert.equal(mapLegacySettings(enable, notPassing).partner_limits.block_after_passing.passing_score, 60);
  for (const request of [scoreOnly, enable]) {
    assert.throws(() => mapLegacySettings(request, { partner_limits: {} }), { code: "API_ERROR" });
  }
  assert.throws(() => mapLegacySettings({ api_setting: { limit_type: -9999, passing_score: 1000 } }), { code: "INPUT_ERROR" });
  assert.deepEqual(mapLegacySettings({ api_setting: { limit_type: "0" } }).partner_limits,
    { per_api_joiner: null, block_after_passing: null });
});

test("empty over-limit text and URL are ignored and invalid numeric values cannot remove limits", () => {
  const input = { sojumpparm_setting: { join_limit: "-2", over_redirect_url: "", over_tips: "" } };
  assert.deepEqual(mapLegacySettings(input), { url_params: { per_link: { max: 2, period: "daily" } } });
  assert.equal(mapLegacySettings({ sojumpparm_setting: { expiresec: "" } }).url_params.generated_link_expire_seconds, null);
  for (const value of [null, false, [], {}, "  ", "1e0"]) {
    for (const [block, key] of [["api_setting", "limit_type"], ["sojumpparm_setting", "join_limit"], ["sojumpparm_setting", "expiresec"]]) {
      assert.throws(() => mapLegacySettings({ [block]: { [key]: value } }), { code: "INPUT_ERROR" });
    }
  }
  assert.throws(() => mapLegacySettings({ sojumpparm_setting: { expiresec: 31536001 } }), { code: "INPUT_ERROR" });
});
