import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_COMMAND_BINDINGS } from "../dist/lib/agent/bindings.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

async function run(command, data) {
  const binding = AGENT_COMMAND_BINDINGS.find((item) => item.command === "agent.points." + command);
  const original = { ok: true, code: "OK", data, request_id: "fixture" };
  const snapshot = structuredClone(original);
  const result = await binding.afterResult(original);
  assert.deepEqual(original, snapshot);
  assert.equal(result.request_id, original.request_id);
  return result;
}

test("transaction summary uses numeric points for the entire query, preserving signed page items", async () => {
  const data = {
    summary: { consumed: 144.94, credited: 651, debited: 701 }, total: 566,
    items: [{ kind: "consume", points: -0.03 }], has_more: true,
  };
  const result = await run("transactions", data);
  assert.deepEqual(result.data, data);
  assert.deepEqual(result.points_display.summary, [
    { 指标: "消费", 点数: 144.94 }, { 指标: "增加", 点数: 651 }, { 指标: "减少", 点数: 701 },
  ]);
});

test("2025 usage CLI returns the same 100.0% in feature shares and display rows", async t => {
  const groups = [
    ["AI生成背景图片", 62.83, 103, 0.681], ["洞察", 21.70, 328, 0.235],
    ["问卷生成", 7.37, 33, 0.080], ["AI观点分析", 0.20, 3, 0.002], ["智能生成选项", 0.10, 1, 0.001],
  ].map(([key, points, count, share]) => ({ key, points, count, share }));
  const data = { group_by: "feature", total: { points: 92.2, count: 468 }, groups };
  const fixture = await startFixture({ env: { WJX_TOKEN: "test-points" }, response: { ok: true, code: "OK", data } });
  t.after(() => fixture.close());
  const result = await fixture.run(["agent", "points", "usage", "--group-by", "feature", "--from", "2025-01-01", "--to", "2026-01-01"]);
  assert.equal(result.exitCode, 0, result.stderr);
  const reply = JSON.parse(result.stdout);
  assert.deepEqual(reply.data, { ...data, groups: [{ ...groups[0], share: 0.682, raw_share: 0.681 }, ...groups.slice(1)] });
  assert.deepEqual(reply.points_display.rows.map(r => r.占比), ["68.2%", "23.5%", "8.0%", "0.2%", "0.1%"]);
});

test("over-rounded shares include the other group and preserve original points and counts", async () => {
  const input = { group_by: "feature", total: { points: 0.62, count: 4 },
    groups: [{ key: "A", points: 0.36, count: 1, share: 0.581 }, { key: "B", points: 0.20, count: 2, share: 0.323 }],
    others: { groups: 1, points: 0.06, count: 1 } };
  const { data, points_display } = await run("usage", input);
  assert.deepEqual(data.groups[1], { ...input.groups[1], share: 0.322, raw_share: 0.323 });
  assert.deepEqual(data.others, { ...input.others, share: 0.097 });
  assert.deepEqual(points_display.rows.map(r => r.占比), ["58.1%", "32.2%", "9.7%"]);
});

test("other days include points and count, using the count difference only if absent", async () => {
  const data = { group_by: "day", total: { points: 10, count: 18 },
    groups: [{ key: "2025-12-31", points: 8, count: 10 }], others: { groups: 3, points: 2, count: 8 } };
  for (const others of [data.others, { groups: 3, points: 2 }]) {
    const result = await run("usage", { ...data, others });
    assert.deepEqual(result.points_display.rows[1], { 分组: "其他日", 点数: 2, 笔数: 8, 占比: "20.0%" });
  }
  const inconsistent = await run("usage", { ...data, others: { ...data.others, count: 1 } });
  assert.ok(inconsistent.points_display.warning);
  assert.equal(inconsistent.points_display.rows, undefined);
  assert.equal(inconsistent.data.others.share, undefined);
});

test("no fabricated percentages for zero totals or partial groups", async () => {
  const result = await run("usage", { total: { points: 0, count: 1 }, groups: [{ key: "a", points: 0, count: 1 }] });
  assert.equal(result.points_display.rows[0].占比, undefined);
  assert.equal(result.data.groups[0].share, undefined);
  const partial = await run("usage", { total: { points: 10, count: 2 }, groups: [{ key: "a", points: 3, count: 2, share: 0.3 }] });
  assert.ok(partial.points_display.warning);
  assert.equal(partial.data.groups[0].share, 0.3);
});
