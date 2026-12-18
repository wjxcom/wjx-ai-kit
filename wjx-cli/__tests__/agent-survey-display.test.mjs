import assert from "node:assert/strict";
import test from "node:test";
import { startFixture } from "./fixtures/http-fixture.mjs";
import { checkGalleryImage } from "../dist/lib/agent/gallery-image.js";

async function fixtureFor(t, dataFor) {
  const fixture = await startFixture({
    env: { WJX_TOKEN: "display-test" },
    response: ({ request }) => ({ ok: true, code: "OK", data: dataFor(request.path) }),
  });
  t.after(() => fixture.close());
  const run = async (...args) => {
    const result = await fixture.run(["agent", ...args]);
    assert.equal(result.exitCode, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { run, requests: fixture.requests };
}

test("homepage current version uses the matching web label, not updated_at or a version key", async t => {
  const current = { version_id: "opaque-key", label: "2026.12.17 15:11:49", published_at: "2026-12-17T15:11:49+08:00",
    html_length: 9738, is_current: true };
  const page = { survey_id: "42", status: "collecting", current_version_id: current.version_id,
    updated_at: "2026-12-17T17:00:00+08:00", if_match: "edit-token" };
  const { run, requests } = await fixtureFor(t, path => path.endsWith("/versions") ? {
    ...page, versions: [current, { version_id: "previous", published_at: "2026-12-01T16:02:03Z", is_current: false }],
  } : page);
  const reply = await run("homepage", "get", "42", "--no-html");
  assert.deepEqual(reply.data, page);
  assert.equal(reply.homepage_display.当前版本, current.label);
  assert.deepEqual(requests().map(r => r.path), ["/agent/v1/ai-homepages/42?include_html=false", "/agent/v1/ai-homepages/42/versions"]);
  const { homepage_display: display, data } = await run("homepage", "versions", "42");
  assert.equal(data.versions[0].html_length, 9738);
  assert.equal(display.rows[0].页面大小, 9738);
  assert.equal(Object.hasOwn(display.rows[0], "页面长度（字符）"), false);
  assert.deepEqual(display.rows.map(r => r.版本), [current.label, "2026.12.02 00:02:03"]);
  assert.equal(display.rows[0].状态, "当前线上版本");
  assert.equal(display.rows[1].状态, "历史版本");
  assert.doesNotMatch(JSON.stringify(display), /opaque-key|edit-token|previous/);
  assert.equal(requests().length, 3);
});

test("a changed homepage index never labels the original page; drafts need no extra read", async t => {
  const { run, requests } = await fixtureFor(t, path => path.endsWith("/versions")
    ? { survey_id: "42", current_version_id: "new", versions: [{ version_id: "new", label: "2026.12.17 17:00:00", is_current: true }] }
    : path.endsWith("/42") ? { survey_id: "42", current_version_id: "old", html_content: "<html>original</html>" }
    : { survey_id: "43", status: "draft", current_version_id: null });
  const reply = await run("homepage", "get", "42");
  assert.equal(reply.data.html_content, "<html>original</html>");
  assert.match(reply.homepage_display.当前版本, /未核实/);
  const draft = await run("homepage", "get", "43");
  assert.match(draft.homepage_display.当前版本, /草稿/);
  assert.equal(requests().length, 3);
});

test("appearance omits empty and unconfirmed items, keeps real reviews and inherited covers; themes omit base", async t => {
  const appearance = {
    mobile_header_logo: null, pc_header_logo: "https://example.invalid/private.png", cover_image: null,
    cover_source: "theme", background_image: null, cover_head_image_pc: "https://example.invalid/image.png",
    review: { pc_header_logo: "none", cover_head_image_pc: "approved" }, note: "企业统一设置",
  };
  const theme = { theme_id: 9, name: "蓝色", base: "legacy", survey_id: "42", created_at: "2026-12-16 15:00:00" };
  const { run, requests } = await fixtureFor(t, path => path.endsWith("/ai-themes") ? { themes: [theme] } : { appearance });
  const reply = await run("survey", "settings", "get", "42", "--sections", "appearance,ai_theme");
  assert.deepEqual(reply.data.appearance, appearance);
  const display = reply.appearance_display;
  assert.doesNotMatch(JSON.stringify(display), /https:/);
  const row = name => display.rows.find(item => item.项目 === name);
  assert.deepEqual(display.rows.map(item => item.项目), ["电脑页眉 Logo", "手机封面"]);
  assert.equal(row("手机封面").设置, "使用主题封面");
  assert.equal(row("电脑页眉 Logo").审核状态, "无审核记录");
  assert.equal(display.说明, "企业统一设置");
  const themes = await run("user", "ai-themes");
  assert.deepEqual(themes.data.themes, [theme]);
  assert.doesNotMatch(JSON.stringify(themes.themes_display), /base|legacy|基线/);
  assert.equal(themes.themes_display.rows[0].名称, theme.name);
  assert.equal(requests().length, 2);
});

test("survey list labels IDs and keeps zero counts without publishing shortcut links in the display", async t => {
  const data = { items: [{ survey_id: "42", title: "标题", status: "draft", response_count: 0, links: { activity_url: "https://example.invalid" } }], has_more: true };
  const { run } = await fixtureFor(t, () => data);
  const reply = await run("survey", "list");
  assert.deepEqual(reply.data, data);
  assert.deepEqual(reply.survey_display.rows, [{ 问卷ID: "42", 标题: "标题", 状态: "draft", 答卷数: 0 }]);
});

test("official appearance with a PC logo does not imply anything about absent mobile or background images", async t => {
  const data = {
    survey_id: "225514", ai_theme: { current_appearance: "official", theme: null },
    appearance: { show_header_logo: true, mobile_header_logo: null, pc_header_logo: "https://example.invalid/logo.jpg",
      cover_source: "none", cover_image: null, background_image: " ", cover_head_image_mobile: null, cover_head_image_pc: null,
      review: { pc_header_logo: "approved" } },
  };
  const { run, requests } = await fixtureFor(t, () => data);
  const reply = await run("survey", "settings", "get", "225514", "--sections", "appearance,ai_theme");
  assert.deepEqual(reply.data, data);
  assert.equal(reply.appearance_display.当前主题, "官方主题");
  assert.equal(reply.appearance_display.显示页眉Logo, "开启");
  assert.deepEqual(reply.appearance_display.rows, [{ 项目: "电脑页眉 Logo", 设置: "已配置图片", 审核状态: "已通过" }]);
  assert.equal(requests().length, 1);
});

test("intro head images require an enabled device and cannot be inferred from a mobile cover or saved images", async t => {
  const appearance = { show_header_logo: false, pc_header_logo: "old.png", cover_source: "none",
    cover_head_image_mobile: "mobile.png", cover_head_image_pc: "pc.png", review: { cover_head_image_mobile: "approved" } };
  const { run } = await fixtureFor(t, () => ({
    ai_theme: { current_appearance: "ai_theme", theme: { name: "暖阳" } }, appearance,
  }));
  for (const [mode, expected] of [
    [undefined, []], [0, []], [1, ["说明页手机头图", "说明页电脑头图"]], [2, ["说明页手机头图"]], [3, ["说明页电脑头图"]],
  ]) {
    appearance.cover_switch = mode;
    const { appearance_display: display } = await run("survey", "settings", "get", "42", "--sections", "appearance,ai_theme");
    assert.equal(display.当前主题, "AI 主题「暖阳」");
    assert.equal(display.显示页眉Logo, "关闭");
    assert.deepEqual(display.rows.map(row => row.项目), expected);
    if (mode === 1) assert.equal(display.rows[0].审核状态, "已通过");
  }
  appearance.cover_switch = 2;
  appearance.cover_head_image_mobile = null;
  const reply = await run("survey", "settings", "get", "42", "--sections", "appearance");
  assert.deepEqual(reply.appearance_display.rows, []);
});

test("a denied image URL overrides an optimistic server message without changing asset registration", async () => {
  const asset = { asset_id: "img_6927", status: "ready", url: "https://pubnew.paperol.cn/gallery/u/1.png" };
  const reply = await checkGalleryImage("asset_get", { ok: true, code: "OK", message: "图片链接可直接打开", data: { asset } },
    async () => new Response("Forbidden", { status: 403 }), 4000);
  assert.doesNotMatch(reply.message, /可直接打开/);
  assert.match(reply.message, /403/);
  assert.equal(reply.data.asset.status, "ready");
  assert.equal(reply.data.asset.url_status, "unavailable");
});
