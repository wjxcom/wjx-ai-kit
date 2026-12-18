import type { AgentEnvelope } from "./envelope.js";

type Fields = Record<string, unknown>;
type UsageRow = { 分组: unknown; 点数: number; 笔数: number; 占比?: string };

function record(value: unknown): value is Fields {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function numeric(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function count(value: unknown): value is number {
  return numeric(value) && Number.isSafeInteger(value) && value >= 0;
}

// Keep the server's numeric data and signed transactions untouched. A page of
// records does not have the same scope as the summary of all matching records.
export async function transactionDisplay(envelope: AgentEnvelope): Promise<AgentEnvelope> {
  const data = envelope.data;
  if (!record(data) || !record(data.summary) || "points_display" in envelope) return envelope;
  const { consumed, credited, debited } = data.summary;
  if (!numeric(consumed) || !numeric(credited) || !numeric(debited)) return envelope;
  return { ...envelope, points_display: {
    summary: [
      { 指标: "消费", 点数: consumed },
      { 指标: "增加", 点数: credited },
      { 指标: "减少", 点数: debited },
    ],
  } };
}

// Distribute the remaining tenths of a percent by largest remainder. The
// three-decimal share supplied for each group is already rounded independently.
function shareUnits(rows: UsageRow[], total: number): number[] {
  const quotas = rows.map((row) => (row.点数 / total) * 1000);
  const units = quotas.map(Math.floor);
  const left = 1000 - units.reduce((sum, n) => sum + n, 0);
  const order = quotas.map((n, index) => ({ index, remainder: n - units[index] }))
    .sort((a, b) => b.remainder - a.remainder);
  for (const { index } of order.slice(0, left)) units[index]++;
  return units;
}

// Some clients read only data.groups. Give them the same allocation as the
// table, retaining the server's original fraction wherever rounding changed it.
function withShare(group: Fields, units: number): Fields {
  const share = units / 1000;
  if (group.share === share) return group;
  return { ...group, ...(numeric(group.share) ? { raw_share: group.share } : {}), share };
}

export async function usageDisplay(envelope: AgentEnvelope): Promise<AgentEnvelope> {
  const data = envelope.data;
  if (!record(data) || !record(data.total) || !Array.isArray(data.groups) || "points_display" in envelope) return envelope;
  const total = data.total;
  if (!numeric(total.points) || total.points < 0 || !count(total.count)) return envelope;
  const rows: UsageRow[] = [];
  let listedCount = 0;
  for (const group of data.groups) {
    if (!record(group) || !numeric(group.points) || group.points < 0 || !count(group.count)) return envelope;
    rows.push({ 分组: group.key, 点数: group.points, 笔数: group.count });
    listedCount += group.count;
  }
  if (data.others != null) {
    const other = data.others;
    if (!record(other) || !numeric(other.points) || other.points < 0) return envelope;
    const remaining = other.count ?? total.count - listedCount;
    if (!count(remaining)) return envelope;
    const label = data.group_by === "day" ? "其他日" : data.group_by === "month" ? "其他月份" : "其他";
    rows.push({ 分组: label, 点数: other.points, 笔数: remaining });
    listedCount += remaining;
  }
  const listedPoints = rows.reduce((sum, row) => sum + row.点数, 0);
  const tolerance = Number.EPSILON * total.points * (rows.length + 1);
  if (listedCount !== total.count || Math.abs(listedPoints - total.points) > tolerance) {
    return { ...envelope, points_display: { warning: "分组与合计未对齐，请核对查询范围、分组及其他项，暂不展示占比。" } };
  }
  if (total.points === 0) return { ...envelope, points_display: { rows } };
  const units = shareUnits(rows, total.points);
  rows.forEach((row, index) => { row.占比 = (units[index] / 10).toFixed(1) + "%"; });
  const groups = data.groups.map((group, index) => withShare(group, units[index]));
  const others = record(data.others) ? { others: withShare(data.others, units[groups.length]) } : {};
  return { ...envelope, data: { ...data, groups, ...others }, points_display: { rows } };
}
