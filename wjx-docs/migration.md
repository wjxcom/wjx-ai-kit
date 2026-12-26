# 迁移指南

## 从 wjx-cli 0.4.6 升级到 0.4.7

已有 OpenAPI 脚本可以继续使用。**在同一台机器上新增个人令牌前，先检查自动化脚本的发布预期、返回字段和错误处理。** 支持双通道的命令会优先使用当前账号的 AgentToken。

### 安装与验收

1. 记录 `wjx --version`、安装来源和当前配置位置。备份自己修改过的 Skill 文件，`--force` 会替换安装副本。不要复制密钥到工单或聊天。
2. Node.js 需为 20 或更高。确认所用 npm 源已有目标版本后运行 `npm install -g wjx-cli@0.4.7`。若尚未发布，请在此版本的仓库根目录运行 `npm install`、`npm run build --workspace=wjx-api-sdk`、`npm run build --workspace=wjx-cli`，将下方的 `wjx` 换成 `node wjx-cli/dist/index.js`。
3. 先离线核验。版本应为目标版本，帮助中应有 `survey` 和 `mcp`，最后两条命令应返回操作清单与建卷结构。

```bash
wjx --version
wjx agent --help
wjx reference agent
wjx schema agent.survey.create
```

4. 使用 AI 工作流时运行 `wjx skill install --force` 并重新加载客户端。企业版主账号只用 OpenAPI 可沿用 ApiKey。使用智能体 API 时在本机运行 `wjx agent login`，自动化环境可设置 `WJX_TOKEN`。子账号仅使用自己的令牌。私有化部署先核对[两套站点地址和凭据](reference/config.md)。
5. 联网后用 `wjx doctor` 检查已配置的通道。有令牌时运行 `wjx agent capabilities` 核对账号和 `data.token.scopes`，再用 `wjx survey list` 对照原脚本的问卷编号和分页字段。先在测试卷验证读写，再恢复自动化任务。

### 保留原命令还是迁到原生命令

| 任务 | 兼容命令 | 使用个人令牌的原生命令 |
| --- | --- | --- |
| 按名称查找 | `wjx survey list --name_like 满意度` | `wjx agent survey list --keyword 满意度` |
| 查看问卷 | `wjx survey get --vid 12345` | `wjx agent survey get 12345`，题目另用 `wjx agent survey content get 12345` |
| 创建问卷 | `wjx --dry-run survey create --file survey.jsonl` | `wjx --dry-run agent survey create --file survey.json`，使用[单个 JSON 对象](reference/cli.md) |
| 修改逻辑 | `wjx survey update --vid 12345 --dsl …` | 先 `wjx agent survey logic get 12345`，再用 `logic set` 携带版本和 DSL 文件预演 |
| 创建 AI 主页 | `wjx survey create-ai-page --file page.html` | `wjx agent homepage create --file page.html`，发布是独立步骤 |

`wjx agent` 只使用 AgentToken，`wjx api` 指定 OpenAPI。兼容命令如 `survey list`、`response count` 优先用 AgentToken。仅在确认当前操作者是企业版主账号、操作支持切换且智能体 API 不支持该用法或明确返回权限不足时，才切换到本人的 ApiKey。`--profile` 只选择 OpenAPI 配置。若旧脚本依赖 OpenAPI 的返回结构，可在仅配置企业版主账号 ApiKey 的独立环境中运行，检查环境变量和令牌文件两处来源。

### 创建、确认与重试

- 原生 `agent survey create` 创建草稿。兼容 `survey create` 省略 `--publish` 时，使用 AgentToken 默认建草稿，自动切换到 ApiKey 也保留草稿。**直接用 ApiKey 创建普通题型默认立即发布**。纯框架题型默认保留草稿，详见[创建问卷](tasks/create-survey.md)。
- `--dry-run` 在本地输出计划。支持 `--validate-only` 的命令会访问服务器，导入本地答卷文件还会先上传。非交互脚本显式发布或用个人令牌带 `--dsl` 建卷，须取得授权后再加 `--yes`。如收到 `CONFIRMATION_REQUIRED`，请用户在返回的网页确认后携带 `--confirm-token` 继续，删除还要带回 `--if-match`。`--yes` 仅用于本地确认。
- 兼容命令默认将成功 JSON 写入 stdout，失败信息写入 stderr。使用智能体 API 时检查 `channel: "agent_api"`、`request_id` 和 `data.survey_id` 等实际字段。自动切换后的成功结果带 `channel: "openapi"`，直接使用 OpenAPI 的旧结果可能没有 `channel`。
- 原生 `wjx agent` 业务命令的成功和失败 JSON 都在 stdout。退出码 0 表示成功，1 包括等待确认等其他情况，2 需修正输入，3 需重新授权，4 表示可按提示重试，5 表示写入结果未知。遇到 `write_state=unknown` 时先读回实际状态，切勿换凭据重复写入。具体处理见[故障排查](operations/troubleshooting.md)。

### MCP 与回退

本机 AgentToken 可用 `wjx agent mcp`，重载后调用 `capabilities_get` 和 `survey_list`。原有独立 `wjx-mcp-server` 使用 OpenAPI，仍用 `list_surveys` 验证。两套工具名和参数不同，按 [MCP 快速开始](start/mcp.md) 选择配置。

需要回退时先暂停自动写入，读回并记录未确认的操作。按原安装来源恢复此前版本，例如原 npm 源提供 0.4.6 时运行 `npm install -g wjx-cli@0.4.6`。还原配套 Skill、MCP 配置和原脚本，重启客户端后用 `wjx --version` 和 `wjx survey list` 复核。降级不会撤销服务器上的操作，站点要求更高版本时请遵循 `UPGRADE_REQUIRED` 提示。

## 从旧文档迁移

请按新的信息架构使用 `start/`、`tasks/`、`reference/`、`concepts/`、`integrations/` 和 `operations/` 下的页面；旧链接请替换为对应的新路径。

## 从 MCP npm 安装迁移

旧版源码安装方式仍可用。当前三个包的源码版本均为 `0.4.9`，发布顺序为 SDK → MCP Server → CLI。发布前从 GitHub 克隆并构建，发布完成后可直接安装 registry 的 `latest`。

## 从旧 CLI 参数迁移

### 兼容命令的 CLI 0.4.x 输出协议

成功结果读取 `ok/data/meta`，失败结果读取 `ok/error`。不再读取顶层 `result`；`data` 内业务字段保持原语义。机器调用使用 `--format json`，分页或流式消费可使用 `ndjson`/`csv`。旧的 `--json`、`--table` 别名已移除，必须升级到 `wjx-cli >= 0.4.1` 并使用 `--format`。

这条规则只适用于 CLI 输出。`wjx-api-sdk` 仍返回问卷星 OpenAPI 原始响应，业务失败使用 `result: false`；SDK 调用方不要按 CLI 的 `ok/data/meta` envelope 解析。

高风险删除、清空和修改命令在非交互环境必须追加 `--yes`；`--dry-run` 始终优先且不会发出 HTTP 请求。dry-run 成功结果同样写入 stdout，读取 `ok/data`，其中 `data.kind` 为 `dry-run`、`data.plans` 是脱敏后的请求计划；stderr 只保留诊断信息。

| 旧写法 | 当前写法 |
| --- | --- |
| `--permanent` | `--completely` |
| `--filename` | `--file_name` |
| `response download --format` | `response download --suffix` |
| `--response_id` | `--jid` |
| `--base64`（上传） | `--file` |

## Survey JSON 与逻辑

兼容命令和 OpenAPI 使用 Survey JSON（JSONL）创建和整卷修改问卷。涉及题目关联时增加可选节点：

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

## 旧问卷迁移的语义检查

把旧 DSL、JSONL 或既有问卷整理为当前 Survey JSON（JSONL）与可选 `dsl.logic` **不是无损转换**。导出内容只覆盖读取器能够表达和当前创建接口能够验证的字段；未覆盖的能力不会因为 dry-run 或创建成功而自动落库。发布前请逐项确认以下内容，必要时在问卷星 Web 编辑器中补配并重新读取核对：

- 分支/跳转逻辑（包括显示条件、题目关系、`dsl.logic` 和 `relation`/`referselect`）；
- 题目和选项随机化（包括 `randomchoice`、问卷级随机设置）；
- 验证规则、输入格式和自定义校验；
- 评分权重、计分公式和结果分组；
- 配额、配额组及达到配额后的行为；
- piping/答案引用到后续题目或文本的展示语义；
- 矩阵题的列、右行、量表模式及其他高级矩阵配置；
- 高级或仅支持 Web 编辑器的题型与扩展字段（例如 VlookUp、矩阵数值题、多项文件题、多项简答题和当前语音）。

建议的迁移验收顺序：

1. 导出并转换后执行 `--dry-run`，确认题目数量、顺序、题型和可见字段；
2. 创建或更新后使用 `survey get`、`getSurvey` 或 `get_survey` 重新读取实际保存的题目和 `dsl.logic`，逐题比对题干、选项、矩阵行列和必填/校验属性；
3. 对上列语义逐项标记“已验证”“需 Web 编辑器补配”或“不迁移”，再执行发布；
4. 对任何无法读回验证的字段保留人工复核记录，不能仅以接口返回成功作为迁移完成依据。
