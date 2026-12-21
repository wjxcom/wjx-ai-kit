# MCP 工具参考

本页表格列出独立 `wjx-mcp-server` 的 {{MCP_TOOL_COUNT}} 个 Tool、{{MCP_RESOURCE_COUNT}} 个 Resource 和 {{MCP_PROMPT_COUNT}} 个 Prompt。输入 schema 和描述以运行时能力发现结果为最终契约；MCP 只保证 CLI 的核心业务子集，工作站能力和有意不暴露的通用 API 见仓库 capability matrix。

使用 AgentToken 的 `wjx agent mcp` 提供另一套工具。重载后用 `capabilities_get` 核验权限，用 `survey_list` 列出问卷。启动时优先获取站点清单，失败时回退内置清单。实际名称和参数请查 `tools/list`，接入步骤见 [MCP 快速开始](../start/mcp.md)。

## Tool 模块

| 模块 | 工具（完整清单） | 说明 |
| --- | --- | --- |
| survey（14） | `create_survey_by_json`, `update_survey_by_json`, `get_survey`, `list_surveys`, `update_survey_status`, `get_survey_settings`, `update_survey_settings`, `delete_survey`, `get_question_tags`, `get_tag_details`, `upload_file`, `clear_recycle_bin`, `create_ai_page`, `update_ai_page` | 问卷创建、查询、设置、生命周期和 AI 主页；新问卷统一使用 `create_survey_by_json` |
| response（11） | `query_responses`, `count_responses`, `query_responses_realtime`, `download_responses`, `get_report`, `submit_response`, `build_submit_template`, `get_winners`, `modify_response`, `get_360_report`, `clear_responses` | 答卷、规模计数、模板、报告和数据清理 |
| contacts（14） | `query_contacts`, `add_contacts`, `delete_contacts`, `add_admin`, `delete_admin`, `restore_admin`, `list_departments`, `add_department`, `modify_department`, `delete_department`, `list_tags`, `add_tag`, `modify_tag`, `delete_tag` | 通讯录、部门、标签和管理员 |
| user-system（6，兼容/已过时） | `add_participants`, `modify_participants`, `delete_participants`, `bind_activity`, `query_survey_binding`, `query_user_surveys` | 仅用于已有用户体系的兼容操作；不能通过创建接口新建 `atype=8` 用户体系问卷 |
| multi-user（5） | `add_sub_account`, `modify_sub_account`, `delete_sub_account`, `restore_sub_account`, `query_sub_accounts` | 子账号管理 |
| sso（6） | `sso_subaccount_url`, `sso_user_system_url`, `sso_partner_url`, `build_survey_url`, `build_preview_url`, `get_short_link` | 生成登录、编辑、填写和短信短链接；用户系统 SSO 仅配合已有系统使用 |
| analytics（6） | `decode_responses`, `decode_push_payload`, `calculate_nps`, `calculate_csat`, `detect_anomalies`, `compare_metrics` | 本地数据解码、推送解密和指标计算 |
| server（1） | `get_config` | 查看脱敏配置与运行环境 |


### 已过时的用户体系能力

用户体系仍提供 6 个工具，用于读取或维护历史系统；工具标题和描述已标记 `[已过时]`。新项目不要创建 `atype=8`，也不要把用户体系工作流当作通用问卷创建路径。只有用户明确提供已有的 `sysid`/`usid` 和参与者数据，并确认要维护旧系统时，才考虑使用这些工具。

工具的输入 schema 是运行时契约；无法确定字段时先调用 `get_survey` 或读取 Resource，不要猜编码。

## Resources（{{MCP_RESOURCE_COUNT}}）

| URI | 内容 |
| --- | --- |
| `wjx://reference/question-types` | `get_survey` 读取结果的 `q_type/q_subtype` 映射；JSONL 创建白名单以 SDK 和 `create_survey_by_json` 校验为准 |
| `wjx://reference/survey-types` | 问卷类型编码和创建限制 |
| `wjx://reference/survey-statuses` | 问卷状态码和合法转换 |
| `wjx://reference/text-validation-types` | 文本题验证类型编码 |
| `wjx://reference/matrix-display-types` | 矩阵题展示形式编码 |
| `wjx://reference/table-display-types` | 表格题展示形式编码 |
| `wjx://reference/survey-setting-types` | 问卷设置类型编码 |
| `wjx://reference/response-format` | `submitdata` 编码格式 |
| `wjx://reference/analysis-methods` | NPS、CSAT、CES 公式和行业基准 |
| `wjx://reference/user-roles` | 子账号角色编码 |
| `wjx://reference/push-format` | 数据推送格式和加密说明 |
| `wjx://reference/jsonl-qtypes` | JSONL qtype 白名单、创建分层和 Web 编辑器边界 |

## Prompts（{{MCP_PROMPT_COUNT}}）


| 分组 | 名称 |
| --- | --- |
| 通用/运维（6） | `design-survey`, `analyze-results`, `create-nps-survey`, `configure-webhook`, `anomaly-detection`, `user-system-workflow`（兼容/已过时） |
| 分析（6） | `nps-analysis`, `csat-analysis`, `cross-tabulation`, `sentiment-analysis`, `survey-health-check`, `comparative-analysis` |
| JSONL 生成（3，推荐） | `generate-survey-json`, `generate-exam-json`, `generate-form-json` |

不同 MCP 客户端可能只显示其支持的部分能力；需要完整列表时，请查看客户端的 `tools/list`、`resources/list` 和 `prompts/list` 结果。

## AI 主页工具

`create_ai_page` 调用 `A1000107` 创建独立的纯展示 HTML 主页，不联动创建表单/问卷；PPT 默认使用逐页展示。部分站点的 `get_survey` 只返回主页元数据，局部修改需先获取原稿。`update_ai_page` 调用 `A1000108` 基于完整原 HTML 原位更新，只接受传统数字 `vid`，不支持修改页面类型。

Prompt 是可复用的工作流模板；创建使用 create_survey_by_json，修改使用 update_survey_by_json，按需附加 dsl.logic。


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
