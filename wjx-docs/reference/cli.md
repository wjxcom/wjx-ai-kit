# CLI 命令参考

运行 `wjx <command> --help` 可查看当前命令和参数；本版本包含 {{CLI_COMMAND_COUNT}} 个叶子命令。

所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。详见[认证与安全](../concepts/authentication.md)。

## 顶层命令与常用任务

每行从第二列选一个命令。第一列为 `wjx` 时直接接命令，其余行在命令组前加 `wjx`。例如，查询答卷用 `wjx response query --help`，查看某个操作的输入结构用 `wjx schema --help`。`wjx agent` 的完整命令表见下一节。

| 前缀 | 命令 | 使用提示 |
| --- | --- | --- |
| `wjx` | `init`、`doctor`、`whoami` | [初始化配置](../start/cli.md)、诊断连接、查看当前身份及凭据来源 |
| `wjx` | `reference`、`schema`、`api` | 查阅操作和参数。直接调用 OpenAPI 用 `wjx api` |
| `wjx` | `update` | 检查并更新 CLI。升级前请看[迁移指南](../migration.md) |
| `survey` | `list`、`get`、`settings`、`tags`、`tag-details` | 查询问卷、设置和标签 |
| `survey` | `jsonl-template`、`create`、`update`、`update-settings`、`upload` | [用 JSONL 建卷](../tasks/create-survey.md)、编辑内容和设置、上传文件 |
| `survey` | `status`、`delete`、`clear-bin` | 修改状态、删除、清空回收站。操作前核对目标和影响范围 |
| `survey` | `preview-url`、`url`、`shortlink` | 生成填写、编辑或短链接 |
| `survey` | `create-ai-page`、`update-ai-page` | [创建和更新 AI 主页](../tasks/ai-page-api-integration.md) |
| `response` | `count`、`query`、`download`、`realtime`、`report`、`360-report`、`winners` | [查询、导出答卷](../tasks/export-responses.md)，获取实时数据、报告和中奖名单 |
| `response` | `submit-template`、`submit`、`modify`、`clear` | 获取提交模板、提交和清空答卷。`modify` 仅修改考试问卷（`atype=6`）中人工判分题的分数 |
| `analytics` | `decode`、`decode-push`、`nps`、`csat`、`anomalies`、`compare` | [解码和分析答卷](../tasks/analyze-responses.md) |
| `contacts` | `query`、`add`、`delete` | 管理通讯录成员 |
| `department` | `list`、`add`、`modify`、`delete` | 管理部门 |
| `admin` | `add`、`delete`、`restore` | 添加、删除和恢复管理员 |
| `tag` | `list`、`add`、`modify`、`delete` | 管理标签 |
| `account` | `list`、`add`、`modify`、`delete`、`restore` | 主账号管理子账号 |
| `user-system` | `bind`、`query-binding`、`query-surveys`、`add-participants`、`modify-participants`、`delete-participants` | 维护已有用户体系及其参与者 |
| `sso` | `partner-url`、`subaccount-url`、`user-system-url` | 按登录身份生成单点登录链接 |
| `completion` | `bash`、`zsh`、`fish`、`install` | 生成或安装终端补全脚本 |
| `skill` | `install`、`update`、`install-ppt`、`update-ppt` | 安装或更新 CLI 和 PPT 技能 |

## 智能体命令与权限

`wjx reference agent` 可离线列出内置的 {{AGENT_OPERATION_COUNT}} 项操作、命令、基础权限和 schema 查询方式。清单含部分基于 OpenAPI 实现的扩展，定期同步。站点支持范围、账号权限以及当前 MCP 工具列表可能不同。原生 `wjx agent` 业务命令使用当前账号的个人令牌。

```bash
wjx reference agent
wjx schema agent.survey.create
wjx agent survey create --help
```

联网后用 `wjx agent capabilities` 查看当前账号，程序读取 `data.token.scopes`，展示时使用 `data.token.scope_names`。按调研需求表建卷可用 `wjx agent capabilities --guide research_spec` 获取指南。

### 按任务查找命令

第一行的子命令直接接在 `wjx agent` 后。其余各行在 `wjx agent` 后依次加上命令组和子命令。例如，查看配额用 `wjx agent survey quota get 12345`，查看写入选项用 `wjx agent survey quota set --help`。下表包含内置操作及本地登录、注销和 MCP 入口。

| 命令组 | 子命令 | 使用提示 |
| --- | --- | --- |
| `agent` | `login`、`logout`、`capabilities`、`mcp` | 登录、注销只管理个人令牌。连接客户端见[本地 MCP](../start/mcp.md) |
| `survey` | `list`、`get`、`create`、`copy`、`publish`、`pause`、`delete` | 创建和复制均得到草稿。发布后核对 `fillable` 和 `not_fillable_reasons`。代建权限和发布权限分开授予 |
| `survey content` | `get`、`edit`、`history`、`restore` | 编辑和恢复都需要当前版本。历史版本号只用于选择恢复目标 |
| `survey logic` | `get`、`set` | 增量更新 DSL，同一显示目标的关联条件需要一起提交 |
| `survey settings` | `get`、`update` | 读取时指定 `--sections`，修改时用对应块的 `data.versions`。查看外观可用 `--sections appearance,ai_theme` |
| `survey quota` | `get`、`set` | `set` 会替换整份配额，`quotas` 为空数组将清空全部规则。先读回版本和需保留的规则 |
| `survey source` | `list`、`create`、`delete`、`handler-set`、`password-set`、`features-set` | 管理来源、协作员权限、密码和链接限制。删除仅适用于未收到答卷的来源，无法撤销 |
| `survey predefine-params` | `get` | 仅在 `available=true` 时按返回的参数名生成预填链接 |
| `survey report` | `get` | 支持[逐题统计和交叉分析](../tasks/analyze-responses.md) |
| `survey analysis` | `prepare`、`get` | [准备并下载答卷](../tasks/export-responses.md)，需要导出权限才能下载 |
| `response` | `import`、`notes`、`annotate` | [导入答卷和写备注](../tasks/analyze-responses.md)。重复导入会新增答卷。清除备注或发送短信前，用 `--validate-only` 返回的版本确认 |
| `homepage` | `create`、`get`、`update`、`publish`、`versions` | [AI 主页](../tasks/ai-page-api-integration.md) 的草稿可修改。已发布的主页通过发布新版本更新 |
| `asset` | `gallery`、`media`、`upload`、`complete`、`import`、`get` | 先查图库或媒体库。直传已成功但未登记时，按返回指引补登记。处理中的素材要等到 `ready` |
| `image` | `generate` | 创建任务后用 `--task-id` 查询，重复提交提示词会创建新任务 |
| `user` | `ai-themes` | 查询当前账号可选主题 |
| `points` | `get`、`transactions`、`usage` | 查询余额、交易和用量。按问卷汇总可用 `usage --group-by survey --period last_30_days` |
| `company settings` | `get`、`update` | 由有权限的企业主账号操作。预演后核对受影响的问卷范围 |

### 用一个 JSON 对象创建草稿

将以下内容以 UTF-8 保存为 `survey.json`。已有逐行 JSONL 文件可继续用 `wjx survey create --file survey.jsonl`，不能只改扩展名。

```json
{
  "survey": { "title": "门店满意度调查", "type": "survey" },
  "questions": [
    { "qtype": "单选", "title": "您光顾的门店", "select": ["人民广场店", "徐家汇店"] }
  ]
}
```

```bash
wjx --dry-run agent survey create --file survey.json
```

要创建草稿，运行 `wjx agent survey create --file survey.json`。只想联网校验时加 `--validate-only`。创建成功后，查看 `data.links` 中的预览链接、`data.questions_map` 中的题号和 `data.editing.version` 中的编辑版本。发布需单独授权并执行 `wjx agent survey publish <问卷编号>`。若需要网页确认，请按返回指引完成。兼容命令的默认发布行为取决于凭据，详见[迁移指南](../migration.md)。

### 修改题目与恢复历史版本

可复用最近一次创建、复制、读取或修改返回的 `data.editing.version`。不清楚题号、缺少版本或需要核对字段时，运行 `wjx agent survey content get 12345 --content-format full`，从结果中取目标题的 `index` 和当前版本。修改译文时需用相同的 `--language` 读取。以下示例将第 2 题设为必答，核对实际题号后保存为 `ops.json`。

```json
[{"op":"update","index":2,"set":{"required":true}}]
```

将 `VERSION` 替换为当前编辑版本。已获授权且没有答卷的草稿可直接运行 `wjx --yes agent survey content edit 12345 --if-match VERSION --file ops.json`。已发布或已有答卷时，先核对参数并联网校验改动。

```bash
wjx --dry-run agent survey content edit 12345 --if-match VERSION --file ops.json
wjx agent survey content edit 12345 --if-match VERSION --file ops.json --validate-only
```

核对 `data.changes` 和 `data.impacts`，获得授权后用相同操作和版本去掉 `--validate-only` 提交。非交互模式需加 `--yes`。提交后可查看 `data.questions` 中的题目文本，分值、限选等精确字段需重新读取验证。遇到 `SURVEY_CHANGED` 应按新版本重新核对改动。

需要恢复时，用 `wjx agent survey content history 12345` 找到历史版本号，再次读取当前版本。下面以恢复历史版本 3 为例。第一条只检查本地计划，第二条联网查看将恢复的内容。

```bash
wjx --dry-run agent survey content restore 12345 --history-version 3 --if-match VERSION
wjx agent survey content restore 12345 --history-version 3 --if-match VERSION --validate-only
```

确认 `data.changes` 符合预期且获得授权后，保留历史版本号和当前版本，去掉 `--validate-only` 再提交。非交互模式需加 `--yes`。恢复后重新读取内容和版本。

## 兼容命令的关键参数

| 目标 | 当前参数 |
| --- | --- |
| 删除问卷 | `wjx survey delete --vid <vid>`；省略 `--username` 时从读回的 `creater` 自动补齐 |
| 彻底删除问卷 | `wjx survey delete --vid <vid> --completely` |
| 上传文件 | `wjx survey upload --file_name <name> --file <base64>` |
| 导出格式 | `wjx response download --suffix 0\|1\|2` |
| 查询单份答卷 | `wjx response query --jid <id>` |
| 创建 JSONL 问卷 | `wjx survey create --file <path>` |
| 创建或修改题目逻辑 | `survey create` / `survey update` 增加 `--dsl '{"logic":"logic { ... };"}'` |
| 生成填写/预览链接 | `wjx survey preview-url --sid <sid>` |

旧参数 `--permanent`、`--base64`、`--filename`、`--response_id` 不属于当前 CLI 参考路径。需要确认本机版本时运行 `wjx --version` 和 `wjx <command> --help`。

## 输出与输入

原生 `wjx agent` 业务命令将成功和失败 JSON 都写入 stdout。检查退出码、`ok`、`code`、`write_state` 和 `next_actions`。退出码 5 或 `write_state=unknown` 时先查询真实状态，切勿自动重放。`--validate-only` 会访问服务器，本地文件导入还会先上传。详见[脚本迁移](../migration.md)。

兼容命令失败时读取 stderr。成功使用个人令牌时，检查 `channel`、`request_id` 及智能体 API 返回的字段。兼容命令默认输出 JSON；使用 `--format table` 进行人工查看；`--stdin` 接收 JSON 参数。`--dry-run` 不发送 API 请求，并在 stdout 返回统一 envelope：`{"ok":true,"data":{"kind":"dry-run","plans":[...]}}`；stderr 只保留诊断信息。命令失败时使用结构化错误码，脚本应检查退出码。`--json`、`--table` 已移除，低于 `0.4.1` 的客户端必须先升级。

`wjx --format ndjson survey list` 每份问卷输出一行，空页没有输出。要获取分页信息或总数请用默认 JSON。`--format table` 中的“问卷ID”对应 Agent 的 `survey_id` 或 OpenAPI 的 `vid`。

`survey get --get_page_cut` 或 `--showtitle` 走 AgentToken 时读取完整内容并按版本合并分页，题目和分页栏见 `data.content.questions`，指定 `--showtitle` 时另返回 `data.title`。

`survey preview-url` 优先接受 API 返回的 `sid`。仅传 `vid` 生成的是未经验证的兼容地址，可能返回 404。后台编辑请使用 `survey url --mode edit --activity <vid>`。

新建问卷导入答卷时，`wjx agent response import` 可配合 `--title` 传入 `--language` 与 `--introduction`；追加到已有表单时只指定 `--survey-id`。查看题目内容的 `--content-format create` 适用于整卷，核对 `omitted` 后再重建；指定题目范围请改用 `full` 或 `text`。

`survey update-settings` 使用 ApiKey/OpenAPI 时每次只更新一个设置组；多个设置组请分别调用。AgentToken 路径使用智能体 API 的原子更新操作。

`wjx update` 会先读取 npm registry 的 `latest` 版本；只有远端版本严格高于当前版本才执行安装。当前版本高于 registry 或 registry 检查失败时不会盲目更新，避免把本地版本降级或覆盖。

走 OpenAPI 时，`survey create` 请求会发送 `X-WJX-Client: wjx-cli` 和 `X-WJX-Client-Version: <当前版本>`。服务端若返回结构化的 `errorcode: "CLIENT_VERSION_TOO_OLD"`、`"CLI_VERSION_TOO_OLD"`、`"UPGRADE_REQUIRED"`，或 `data.upgrade_required: true`，CLI 会在 stderr 输出 `UPGRADE_REQUIRED`；服务端提供 `min_client_version`、`upgrade_command` 时，CLI 会原样保留并生成对应提示，未提供的字段不会臆造。stdout 不输出伪成功结果。低于 `0.4.1` 的旧 CLI 不会发送这些请求头，服务端需要按旧创建 action 或缺失版本头返回同一业务错误。

## AI 主页

`wjx survey create-ai-page --file homepage.html` 创建独立的纯展示 AI 主页；使用 `--html_content` 可直接传入 HTML，PPT 默认应采用逐页展示。修改前用 `wjx agent homepage get <vid>` 读取完整原稿和固定页面类型，再通过 `wjx survey update-ai-page --vid <vid> --file homepage.html` 原位更新。`vid` 必须为传统数字编号，更新不支持修改页面类型。


## Survey JSON 与逻辑

兼容命令 `survey create` 使用 Survey JSON（JSONL）。OpenAPI 整卷更新使用同一内容格式。涉及题目关联时增加可选节点：

```json
{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}
```

完整请求的 `jsonl` 是 JSONL 字符串；`dsl` 是对象，只包含 `logic`。无逻辑时省略 `dsl`。新增或修改规则时统一使用 `dsl.logic`，不要同时提交 `relation/referselect` 字段。

SDK 使用 `createSurveyByJson` / `updateSurveyByJson`；CLI 使用 `survey create` / `survey update`；MCP 使用 `create_survey_by_json` / `update_survey_by_json`。普通查询 `getSurvey` / `survey get` / `get_survey` 从实际 XML 返回可编辑的 `dsl.logic`。

使用 AgentToken 时，CLI 还能把标题和整题显示条件合并提交。删除整题跳转、单选项跳转、选项引用、选项随机或行随机时，在 `wjx agent survey logic get <vid>` 返回的完整语句前加 `delete`，单独通过 `wjx survey update --vid <vid> --dsl <json>` 提交。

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
