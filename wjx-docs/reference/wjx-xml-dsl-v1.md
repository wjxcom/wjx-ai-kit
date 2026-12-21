# 题目逻辑 DSL 与 Survey JSON

问卷题目逻辑通过 Survey JSON 的可选 `dsl.logic` 提交、查询和修改。

条件显示使用存在的题目与选项引用，例如 `if "2::1" then show "3";`。条件中不能省略选项号；无法可靠转换的条件隐藏、通用条件跳转或条件引用会在保存前拒绝。清除显示条件使用 `show "3";`，隐藏使用 `hide "3";`。

## Survey JSON 与逻辑

以下示例适用于 OpenAPI 和兼容命令。原生 `wjx agent survey create` 使用[完整 JSON 对象](../reference/cli.md)。使用 JSONL 建卷或整卷修改时，可用 `dsl.logic` 描述题目关联。

```json
{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}
```

完整请求的 `jsonl` 是 JSONL 字符串，只定义问卷内容；`dsl` 是对象，只包含 `logic`。无逻辑时省略 `dsl`。关联、跳题、引用和随机规则统一写入 `dsl.logic`，不要使用 `relation/referselect` 等 JSON 逻辑字段绕过 DSL 校验。

SDK 使用 `createSurveyByJson` / `updateSurveyByJson`；CLI 使用 `survey create` / `survey update`；MCP 使用 `create_survey_by_json` / `update_survey_by_json`。普通查询 `getSurvey` / `survey get` / `get_survey` 从实际 XML 返回可编辑的 `dsl.logic`。

查询传统问卷且包含题目时，服务端始终返回完整的 `dsl.logic`；没有规则时明确返回 `logic {\n};`。清除显示条件后，目标规则会从投影中消失。SDK 使用完整投影和实际存在的题目核验结果，不要求题目额外返回 `relation` 字段。缺失投影时保持未验证状态，原生 `Relation="0"` 等隐藏规则也不能误判为显示成功。

仅修改逻辑时提交 `vid + dsl`；修改题目时提交 `vid + jsonl`，可同时提交 `dsl`。修改不会隐式重新发布或迁移创建者。修改请求执行一次，之后从普通查询验证实际保存结果。

服务端将 DSL 解析并转换为 XML 的 Relation、ItemRelation、AnytimeJumpto、ReferTopic 等原生逻辑属性。XML 中不保存 DSL 原文或新增的 DSL 节点。仅修改逻辑时在原 XML 上更新对应属性，保留题目、选项、分页、设置和扩展数据。

```text
创建：Survey JSON -> 题目 XML；dsl.logic -> 原生 XML 逻辑；校验后保存 XML
修改逻辑：实际 XML -> dsl.logic -> AI 修改 -> 原生 XML 逻辑 -> 更新原 XML
```

Windows PowerShell 5.1 调用兼容命令时，可通过 `--stdin` 传入 JSON，避免命令行改写引号。这里以第 2 题选中第 1 项时显示第 3 题为例。

```powershell
'{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}' | wjx --stdin --dry-run survey create --file survey.jsonl
```

以下 Bash 示例先读取问卷或预演写入。将示例编号替换为测试卷编号，核对计划并取得授权后再去掉 `--dry-run`。

```bash
wjx --dry-run survey create --file survey.jsonl --dsl '{"logic":"logic { if \"2::1\" then show \"3\"; };"}'
wjx survey get --vid 12345
wjx --dry-run survey update --vid 12345 --dsl '{"logic":"logic { if \"2::2\" then show \"3\"; };"}'
wjx --dry-run survey update --vid 12345 --file survey.jsonl
```

修改问卷结构时，已有的答卷索引保护继续生效；无答卷问卷确需结构变更时显式使用 `--allow-breaking-changes`（SDK 为 `allowBreakingChanges`，MCP 为 `allow_breaking_changes`）。

## 答案自动填入与题干引用

```text
logic {
  reference answer from "5" to "6";
};
```

`from` 是前面的来源整题，`to` 是后面的接收整题。来源支持普通单选、下拉或普通填空，接收题支持普通填空（单项填空或简答题）；不支持多选、矩阵、子项、特殊校验、考试填空或 `raw`。同一接收题只能指定一个答案来源。

`answer` 将来源选项文字或填空答案填入接收题答题框，保留题干原文，允许手工修改并在来源变化时重新同步。需要把答案显示在题干中时，使用 `reference title` 并在题干中先放入 `[qN]`；二者不能相互替代。

保存后应读回相同的 `reference answer` 规则；仅有成功响应或题干出现来源答案不足以证明答案填入成功。后端未部署此能力或无法读回时报告未验证，不回退到 JSON 逻辑字段。
