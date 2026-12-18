import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_COMMAND_BINDINGS } from "../dist/lib/agent/bindings.js";

async function display(command, data) {
  const binding = AGENT_COMMAND_BINDINGS.find((item) => item.command === "agent.points." + command);
  const original = { ok: true, code: "OK", data, request_id: "fixture" };
  const snapshot = structuredClone(original);
  const { points_display, ...raw } = await binding.afterResult(original);
  assert.deepEqual(raw, snapshot);
  return points_display;
}

test("transaction summary uses numeric points for the entire query, preserving signed page items", async () => {
  const result = await display("transactions", {
    summary: { consumed: 144.94, credited: 651, debited: 701 }, total: 566,
    items: [{ kind: "consume", points: -0.03 }], has_more: true,
  });
  assert.deepEqual(result.summary, [
    { 指标: "消费", 点数: 144.94 }, { 指标: "增加", 点数: 651 }, { 指标: "减少", 点数: 701 },
  ]);
});

test("displayed percentages reconcile independently rounded feature shares without changing raw shares", async () => {
  const groups = [
    ["AI生成背景图片", 62.83, 103, 0.681], ["洞察", 21.70, 328, 0.235],
    ["问卷生成", 7.37, 33, 0.080], ["AI观点分析", 0.20, 3, 0.002], ["智能生成选项", 0.10, 1, 0.001],
  ].map(([key, points, count, share]) => ({ key, points, count, share }));
  const result = await display("usage", { group_by: "feature", total: { points: 92.2, count: 468 }, groups });
  assert.deepEqual(result.rows.map((r) => r.占比), ["68.2%", "23.5%", "8.0%", "0.2%", "0.1%"]);
});

test("other days include points and count, using the count difference only if absent", async () => {
  const data = { group_by: "day", total: { points: 10, count: 18 },
    groups: [{ key: "2025-12-31", points: 8, count: 10 }], others: { groups: 3, points: 2, count: 8 } };
  for (const others of [data.others, { groups: 3, points: 2 }]) {
    const result = await display("usage", { ...data, others });
    assert.deepEqual(result.rows[1], { 分组: "其他日", 点数: 2, 笔数: 8, 占比: "20.0%" });
  }
  const inconsistent = await display("usage", { ...data, others: { ...data.others, count: 1 } });
  assert.ok(inconsistent.warning);
  assert.equal(inconsistent.rows, undefined);
});

test("no fabricated percentages for zero totals or partial groups", async () => {
  const result = await display("usage", { total: { points: 0, count: 1 }, groups: [{ key: "a", points: 0, count: 1 }] });
  assert.equal(result.rows[0].占比, undefined);
  const partial = await display("usage", { total: { points: 10, count: 2 }, groups: [{ key: "a", points: 3, count: 2 }] });
  assert.ok(partial.warning);
});
