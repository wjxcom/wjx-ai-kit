# 架构与边界

```text
AI 客户端 / 脚本
   ├─ wjx agent / wjx agent mcp ────── 智能体 API（AgentToken）
   ├─ wjx survey / response 等兼容命令 ─ 按操作与账号选择通道
   ├─ wjx api / 独立 wjx-mcp-server ── wjx-api-sdk ─ OpenAPI（企业版主账号 ApiKey）
   └─ Node.js 应用 ─────────────────── wjx-api-sdk ─ OpenAPI
```

CLI 是默认入口。支持双通道的命令优先使用个人令牌，只有确认是企业版主账号且符合[切换条件](authentication.md)时，才会改用本人的 ApiKey。CLI 内置 {{AGENT_OPERATION_COUNT}} 项操作，含部分基于 OpenAPI 实现的扩展。清单定期同步，`wjx reference agent` 离线查询本地清单，`wjx agent capabilities` 联网核对账号权限。

`wjx agent mcp` 在本机通过 stdio 提供工具，启动时优先读取站点清单，失败时回退到内置清单。独立 `wjx-mcp-server` 使用 SDK，支持本机 stdio 和受控 HTTP 部署。两套服务的工具名、参数和凭据不同，见 [MCP 快速开始](../start/mcp.md)。仓库[能力矩阵](../../capabilities/capability-matrix.json)主要描述 SDK、兼容命令和独立 MCP 的对应关系。

Agent、Skill 是工作流提示和参考资料，不是新的 API 层。它们应调用 CLI 或 MCP，不应复制一份独立的参数真相。

CLI 的 `init`、`doctor`、profile、completion、reference/schema、update 和 Skill 安装属于工作站能力，不要求 MCP 对齐。MCP 不暴露通用 `call_api`，以避免 LLM 绕过 Tool schema、风险标注和 action 约束。

用户体系是例外的兼容边界：MCP/CLI 仍保留历史参与者和绑定工具，但这些能力已标记为 Deprecated，创建接口不支持新建 `atype=8`。新项目不应以用户体系作为架构依赖。


## Survey JSON 与逻辑

以下示例适用于 OpenAPI 和兼容命令。原生 `wjx agent survey create` 使用[完整 JSON 对象](../reference/cli.md)。使用 JSONL 建卷或整卷修改时，可用 `dsl.logic` 描述题目关联。

```json
{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}
```

完整请求的 `jsonl` 是 JSONL 字符串；`dsl` 是对象，只包含 `logic`。无逻辑时省略 `dsl`。新增或修改规则时统一使用 `dsl.logic`，不要同时提交 `relation/referselect` 字段。

SDK 使用 `createSurveyByJson` / `updateSurveyByJson`；CLI 使用 `survey create` / `survey update`；MCP 使用 `create_survey_by_json` / `update_survey_by_json`。普通查询 `getSurvey` / `survey get` / `get_survey` 从实际 XML 返回可编辑的 `dsl.logic`。

仅修改逻辑时提交 `vid + dsl`；修改题目时提交 `vid + jsonl`，可同时提交 `dsl`。修改不会隐式重新发布或迁移创建者。修改请求执行一次，之后从普通查询验证实际保存结果。

服务端将 DSL 解析并转换为 XML 的 Relation、ItemRelation、AnytimeJumpto、ReferTopic 等原生逻辑属性。XML 中不保存 DSL 原文或新增的 DSL 节点。仅修改逻辑时在原 XML 上更新对应属性，保留题目、选项、分页、设置和扩展数据。

```text
创建：Survey JSON -> 题目 XML；dsl.logic -> 原生 XML 逻辑；校验后保存 XML
修改逻辑：实际 XML -> dsl.logic -> AI 修改 -> 原生 XML 逻辑 -> 更新原 XML
```

以下 Bash 示例先读取问卷或预演写入。将示例编号替换为测试卷编号，核对计划并取得授权后再去掉 `--dry-run`。

```bash
wjx --dry-run survey create --file survey.jsonl --dsl '{"logic":"logic { if \"2::1\" then show \"3\"; };"}'
wjx survey get --vid 12345
wjx --dry-run survey update --vid 12345 --dsl '{"logic":"logic { if \"2::2\" then show \"3\"; };"}'
wjx --dry-run survey update --vid 12345 --file survey.jsonl
```

修改问卷结构时，已有的答卷索引保护继续生效；无答卷问卷确需结构变更时显式使用 `--allow-breaking-changes`（SDK 为 `allowBreakingChanges`，MCP 为 `allow_breaking_changes`）。
