# 更新日志

## [0.4.9] - 2026-12-23

- 切换通道前若账号核验失败，保留智能体 API 的原始错误和请求编号。
- 只有企业版主账号能使用 ApiKey，免费版和专业版改为提示使用 AgentToken 或升级，不再给出 ApiKey 获取链接。
- 在支持企业核对的站点，配置默认凭据时拒绝跨企业组合，自动切换到 ApiKey 时由服务端再次核对。同时更换两项时，令牌写入失败会回滚 ApiKey。
- 自动切换到 ApiKey 后仍失败时，错误中保留智能体 API 拒绝的原因（`agent_error`）。
- 避免认证路由在不满足条件时自动切换到 ApiKey。
- CLI 版本更新为 `0.4.9`。

## [0.4.8] - 2026-12-21

- 修复图片导入预览中的签名链接泄露，预览隐藏链接而实际 HTTP 请求保留完整 URL。
- 补齐 49 项智能体操作矩阵、复杂建卷和故障恢复验收测试。
- 修正双通道写入与读回校验，并完善 npm 发布预演和发布产物检查。

## [0.4.7]

### 旧命令迁移对照

兼容命令优先使用当前账号的 AgentToken，先读 `WJX_TOKEN`，再读本机保存的令牌。仅在已确认主账号、支持切换且智能体 API 不支持或明确返回权限不足时，才切换到本人的 ApiKey。只配置 ApiKey 的主账号可继续用 OpenAPI。子账号只用自己的 AgentToken。`--profile` 仅选择 OpenAPI 配置。

兼容命令 `survey create` 通过 AgentToken 创建时默认保存草稿，自动切换到 ApiKey 也保留草稿。直接用 ApiKey 创建普通问卷时，省略 `--publish` 默认立即发布。先用 `--dry-run` 核对计划。

| 旧命令 | 对应的 `wjx agent` 子命令 | 迁移时注意 |
|---|---|---|
| `survey list` | `survey list` | 旧 `--name_like` 对应 `--keyword`。日期用 ISO 8601。精确筛选 360 评估子类型（`--atype 4` 或 `5`）、类型 10、彻底删除状态（`--status 4`）、旧审核状态 1 或 2 仍需 ApiKey。 |
| `survey get`、`response count` | `survey get` | 题目另用 `survey content get`。旧格式的标签、扩展或设置仍需 ApiKey。答卷数看 `response_count` 和 `response_total`。 |
| `survey create` | `survey create` | 支持 `--type` 为空或 1、2、3、6、7、11。智能体 API 建草稿，显式发布才对外开放。 |
| `survey update --dsl` | `survey logic get`、`survey logic set` | 增量替换；同一显示目标的关联条件要一次写全。整卷 JSONL 更新仍需 ApiKey。 |
| `survey delete`、`survey status` | `survey delete`、`survey publish`、`survey pause` | 状态 1/2/3 分别对应发布/暂停/删除。删除到回收站须网页确认；彻底删除仍需 ApiKey。 |
| `survey settings`、`survey update-settings` | `survey settings get`、`survey settings update` | 按块读写；没有对应智能体 API 字段的设置会指出字段名。 |
| `survey create-ai-page`、`survey update-ai-page` | `homepage create`、`homepage update`、`homepage publish` | 创建默认草稿；已发布主页更新为新版本；代子账号创建仍需 ApiKey。 |
| `survey upload` | `asset upload` | 新命令直接传本地文件路径。 |

旧命令保留原来的输出格式和退出码，走智能体 API 时 `data` 使用该 API 的字段名，成功时另有 `channel: "agent_api"` 和 `request_id`。原生 `wjx agent` 成功、失败都输出到 stdout，需修正输入、重新授权、可重试、写入结果未知分别用退出码 2、3、4、5。用 `wjx doctor` 或 `wjx whoami` 查看凭据来源、令牌权限和当前通道。

- `WJX_API_KEY` 只有空格时，旧命令仍使用默认配置文件中的有效 ApiKey。个人令牌文件不可读时，`whoami` 和 `doctor` 会报告文件错误，同时显示 ApiKey 的检查结果和旧命令的通道。
- `wjx agent response notes` 在发送请求前检查序号及区间。`--indexes` 中重复的序号只算一次，`--ids` 中每个非空编号计一份，合计最多 100 份；`--dry-run` 使用同一规则。
- 兼容命令 `survey create` 走智能体 API 时会把考试 JSONL 的 `quizscore` 转成 `score`、去掉 OpenAPI 内部标记 `isquiz`，并把旧模板中的答案编号对应为智能体 API 要求的选项文字；冲突或无法对应时会在发送前报错。
- 新增 `wjx reference agent`：无需联网或配置凭据即可查看智能体 API 命令、所需基础权限以及对应的 schema 查询命令。
- 未配置 ApiKey 且保存的个人令牌文件损坏或不可读时，旧命令明确报告凭据错误，`--dry-run` 也不会把这类错误显示成 OpenAPI 请求计划。

### Added

- `wjx agent capabilities --guide research_spec` 返回调研需求表与问卷设置的对应关系、需在网页补充的设置和建卷步骤。本地 MCP 工具 `capabilities_get` 也支持 `guide` 参数。
- 新增 `wjx agent` 命令组，对接问卷星智能体 API：`capabilities`、`survey create`、`survey copy`、`survey publish`、`survey get`，以及管理个人访问令牌的 `login`、`logout`。凭据只读 `WJX_TOKEN` 或已保存的个人访问令牌，与 `WJX_API_KEY` 互不回落；地址由 `WJX_AGENT_BASE_URL` 指定。
- `wjx agent` 成功与失败都把结果信封写到 stdout，并使用本命令组独立的退出码：0 成功、2 需修正输入、3 需重新授权、4 可重试、5 写入结果未知、1 其他。
- `wjx agent survey create`、`survey copy` 自动生成幂等键，网络超时或可重试结果时按服务端建议的等待时间用同一个键最多重试 2 次；写入结果未知时不重试。`survey publish` 需要 `--yes` 或交互确认。
- `wjx agent` 新增 `survey list`、`survey content history`、`survey analysis prepare|get`、`homepage create|get|update|publish|versions`、`points get|transactions|usage`，本地 MCP 同样提供对应工具。`homepage update`、`homepage publish` 需要 `--yes` 或交互确认；`homepage create` 自动生成幂等键。
- 新增 `wjx agent mcp` 本地 stdio MCP 服务器，每个智能体 API 操作对应一个工具；CLI 内置操作清单，启动时尝试读取最新清单。
- 新增运行时依赖 `@modelcontextprotocol/sdk`。
- 上传与图库：`wjx agent asset upload` 一律先申请直传，把文件直传到 OSS（文件段的 Content-Type 与直传表单的 `Content-Type` 字段一致）后自动登记，不再内联上传 Base64；图片进图库（问卷星网页“图库选择”里的图库），`--purpose video|audio|document` 进多媒体素材库，`--purpose experiment --survey-id <问卷编号> --experiment-type jsPsych|PsychoPy` 上传实验嵌入题的 zip。列出图库图片的命令为 `asset gallery`（对应 `gallery_image_list`），新增 `asset media` 列出多媒体素材库里的视频、音频、文档（对应 `media_library_list`）。本地 MCP 的 `asset_upload` 工具同步支持这些参数。
- 同步智能体 API 的其他变化：新增 `asset import <网址>` 按网址导入图片到图库（自动生成幂等键）；新增 `company settings get|update` 查看与修改尊享企业的统一设置（`update` 需要 `--yes` 或交互确认，支持 `--validate-only`）；`survey copy` 新增 `--target-account`、`--copy-settings`、`--copy-workflow` / `--no-copy-workflow`；`survey publish`、`homepage publish` 新增 `--confirm-token`，开启了发布验证的账号先返回 `CONFIRMATION_REQUIRED`，用户在网页确认后带回包的 `data.confirm_token` 重新执行。
- 内置操作清单同步智能体 API：`survey list --sort` 新增 `responses_desc`、`responses_asc`，按答卷数排序，答卷数相同时编号小的在前，与网页“答卷倒序 / 答卷正序”一致；问卷题目支持考试多项简答，可以建卷、读取、修改，也能与考试多项文件互转；图库图片列表的说明写明 `url` 字段；签到设置、AI 主页版本标签、历史版本来源 `by_agent` 等说明随服务端更新。
- 内置操作清单同步智能体 API 的说明：`survey list` 翻页期间有问卷新建、删除或被修改时后面的页会错位，要逐份处理一批问卷时先取完各页、按 `survey_id` 去重；按答卷数排序依据库里定时同步的答卷数，精确比较以 `response_count` 为准；`homepage publish` 恢复发布已暂停的主页时，页面与暂停前上线的相同不重新审核；直传表单只能传成一次（`asset upload` 每次都重新申请，不受影响）。

- 支持问卷配额、逐题统计与交叉分析、自定义来源及预填参数查询。答卷支持导入、读取备注和批量标注。运行 `wjx reference agent` 查看本地操作和所需权限。
- 使用 `wjx agent mcp --cursor-config` 生成本机配置。内置操作包括基于 OpenAPI 实现的扩展，定期同步，实际工具以 MCP 客户端发现的清单为准。

### Fixed

- 非交互显式发布、个人令牌带 DSL 建卷均在首次写入前检查确认。指定创建者删除、企业级设置的权限与目标按实际通道校验。
- 写入响应为空或无法解析时返回未知状态，先读回再决定下一步。兼容命令修正选填题校验、题目编辑读回和小数分数核验。
- 答卷导入预演隐藏签名地址，素材直传冲突可按登记状态恢复，PNG 转换增加资源上限。
- Windows 安装 Skill 时，对短暂占用导致的目录重命名失败进行有限重试。
- 技能文档的 JSONL 字段表删掉 `lowlimit` / `uplimit`：服务端建卷不读取这两个字段，写了限制也不生效。多选的最少/最多选择数改为建好后在网页编辑器设置，或用 `wjx agent survey content edit` 设置 `set.limits`。

## [0.4.6] - 2026-11-11

- SDK、CLI、MCP Server 版本统一为 `0.4.6`。
- 创建和修改统一使用 Survey JSON，按需附加 dsl.logic；DSL 转换为原生 XML 逻辑，冲突时优先。
- 新增 survey update；问卷逻辑通过 Survey JSON 的可选 dsl.logic 提交并转换为 XML 原生逻辑。
- 随 SDK 修复 DSL 分页随机、矩阵更新读回核验和答案引用，并同步发布产物回归覆盖。

> 说明：以下 0.x 条目保留为历史记录。条目中出现的旧创建能力仅用于历史追溯，不属于当前 CLI，也不得据此恢复入口。当前问卷创建唯一使用 `survey create`。

## [0.4.5] - 2026-09-14

- DSL `survey create` 在发起请求前拒绝当前接口不支持的新建问卷类型，并与 SDK 共享可创建类型集合。
- DSL `survey update` 使用 API 标准字段 `allow_breaking_changes`，保留现有 camelCase 参数兼容性；CLI Skill、文档和发布产物同步更新。
- 补充 DSL 结构/题目语义校验和回归测试，统一工作区版本至 `0.4.5`。

## [0.4.4] - 2026-09-07

- 增加 `survey shortlink`，支持将问卷填写长链接转换为短信短链接。
- `response submit` 默认携带 `submit_channel=wjx-cli`，用于标记答卷提交来源。
- 补充问卷、题型、状态、审核状态和设置参数的 CLI 参考枚举。
- 完善高风险写操作确认、请求计划脱敏、身份检查和读回验证。
- 强化 Skill/Agent 镜像同步、发布产物检查和结构化错误协议。
- Added standalone AI homepage create/update commands to the complete CLI surface.
- Removed page type conversion from AI homepage updates.
- Updated the bundled Skill to require paginated PPTs and prohibit implicit survey creation.

## [0.4.3] - 2026-09-04

- Reused SDK AI homepage constraints in CLI validation and rejected blank HTML early.

## [0.4.2] - 2026-09-02

- 与 `wjx-api-sdk@0.4.2`、`wjx-mcp-server@0.4.2` 对齐发布版本。
- 发布前增加依赖审计和 Dependabot 门禁，确保 CLI 发布依赖树持续无已知漏洞。

## [0.4.1] - 2026-09-02

- `wjx-cli@0.4.1` 已发布到 npm；`0.4.0` 已废弃。
- 新增 `survey preview-url`，按 `sid` 优先、正整数 `vid` 后备生成答卷人填写/预览链接。

### Breaking

- 问卷创建入口统一使用 `survey create` 和 `createSurveyByJson`。
- `create-by-json` 已改名为 `survey create`，不保留兼容别名；使用旧命令的客户端必须升级到 `0.4.1` 或更高版本。
- 升级错误只根据结构化服务端信号识别；未提供最低版本或升级命令时，CLI 不再生成默认值。

## [0.4.0] - 2026-08-30

### Breaking

- CLI 结构化输出统一为 `{ ok, data, meta }` / `{ ok: false, error }`，旧的顶层 `result` 不再输出。
- `--format json|pretty|table|ndjson|csv` 统一控制投影；旧的 `--json` 和 `--table` 别名已移除。
- 高风险写操作在非交互环境必须显式使用 `--yes`。
- `--dry-run` 保证零网络请求，无法本地解析的字段会列入 `unresolved`。

### Added

- `survey create` 请求携带 `X-WJX-Client` 与 `X-WJX-Client-Version`，并将服务端 `CLIENT_VERSION_TOO_OLD` 等响应转换为结构化升级提示。

本文件记录项目的所有重要变更。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.3.5] - 2026-08-19

### Added

- `survey list` 为问卷结果补充安全的 `fill_url`：优先使用与 `vid` 不同的服务端短编号 `sid`，其次使用不暴露数字 `vid` 的服务端移动路径。
- 随包分发的 `wjx-cli-use` Skill 新增计算公式参考，并同步最新的问卷、答卷、分析与题型指南。

### Changed

- `wjx-cli-use` 强化问卷列表和答卷查询的分页、总数核对及安全填写链接规则。

### Fixed

- 丢弃 API 输入中未经验证的 `fill_url`，仅输出由安全 `sid` 或 `mobile_path` 推导出的填写链接，防止数字 `vid` 路径泄露。
- 重新生成 CLI 的 `dist` 与 `bundled` 发布产物，并在 npm 发布钩子中强制先同步 bundled Skill，防止真源与发布包漂移。

## [0.2.6] - 2026-04-24

### Added

- `survey create` 支持表格类题型，命令层传参补齐必答题设置（联动 SDK 0.2.6）。

## [0.2.4] - 2026-04-22

### Changed

- **`wjx init` 简化**：移除部分冗余交互，仅在 AI Agent 场景下提示安装 Skill 包。
- **`isAiAgentEnv()` 扩展**：识别 wjx-docs 中提及的全部 AI Agent 场景（Claude ​Code/Desktop、Cursor、Windsurf、Cline、Copilot、Trae、Gemini、Qoder、各类 Claw/工作台）。
- **`create-by-{json,text}` help 文案**：补充 atype=10（量表）/atype=11（民主测评）说明。
- 版本号与 `wjx-api-sdk@0.2.4`、`wjx-mcp-server@0.2.4` 对齐。

## [0.1.12] - 2026-04-03

### Added

- **`wjx init` 参数模式**: `wjx init --api-key <key>` 跳过交互式向导，AI Agent 可无人值守配置
  - `--base-url <url>`、`--corp-id <id>` 可选
  - `--no-install-skill` 跳过技能安装（默认安装）
  - 非 TTY 环境自动检测已有配置，提示使用参数模式
- 新增 3 个测试用例（共 133 个）

## [0.1.11] - 2026-04-03

### Added

- **`wjx skill install/update` 命令组**: 管理 Claude Code 技能安装
  - `wjx skill install [--force] [--silent]` 安装 wjx-cli-use 技能到当前目录
  - `wjx skill update [--silent]` 更新已安装的技能文件
- **`wjx update` 自更新命令**: 执行 `npm update wjx-cli -g`，更新后可选同步更新技能
- **`wjx init` 集成技能安装**: 配置完成后询问是否安装 wjx-cli-use 技能
- **bundled/ 目录**: 技能文件和 agent 定义随 npm 包发布，安装时复制到用户项目
- 所有新命令支持 `--silent` 模式（JSON 输出，适用于 CI/AI Agent）
- 新增 9 个测试用例（共 130 个）

## [0.1.10] - 2026-04-02

### Fixed

- `survey url` 新增 mode 验证，仅接受 `create` 或 `edit`
- `reference` 命令改为从 SDK 的 `LABEL_TO_TYPE` 动态生成 DSL 标签参考（单一数据源）
- `response count` 重写，仅返回 `{ vid, total_count, join_times }`

### Changed

- **移除 `response files` 子命令**: `get_file_links` API 已从服务端移除
- **移除 `--username` 选项**: user-system 命令不再接受 `--username`，与 API 对齐

## [0.1.9] - 2026-04-02

### Fixed


## [0.1.8] - 2026-04-02

### Added

- **`wjx reference` 命令**: 输出命令参考文档
  - `wjx reference` 列出可用主题
  - `wjx reference question-types` 题型/问卷类型映射表
  - `wjx reference survey` survey 模块命令参考
  - `wjx reference response` response 模块命令参考
  - `wjx reference analytics` analytics 分析命令参考
- **Claude Code Skill**: `.claude/skills/wjx-cli-use/` 渐进式披露 CLI 使用指南

### Changed

- MCP Server 去除重复的 `parsedQuestionsToWire`，改为从 SDK 导入
- 测试数从 96 增加到 108

## [0.1.7] - 2026-04-01

### Added

- **`wjx completion` 命令**: Shell 自动补全脚本生成
  - `wjx completion bash/zsh/fish` 输出对应 Shell 的补全脚本
  - `wjx completion install` 自动安装到 Shell 配置文件（检测重复）
  - 隐藏 `--get-completions` 回调端点，动态补全命令、子命令、选项
- **`--dry-run` 全局选项**: 预览 API 请求（不实际发送）
  - 注入捕获式 fetchImpl，显示完整 HTTP 请求（method/url/headers/body）
  - Authorization header 自动脱敏
  - noAuth 命令（sso/analytics）显示输入预览
  - 输出到 stderr，不污染 stdout JSON 协议

## [0.1.6] - 2026-04-01

### Added

- **`wjx init` 命令**: 交互式引导配置 API Key、Base URL、Corp ID，保存到 `~/.wjxrc`
  - `*` 标记必填项，方括号脱敏显示当前值，回车保留
  - 自动探测环境变量和配置文件中的现有值作为默认值
  - 验证时使用用户输入的 Base URL
- **配置文件支持**: CLI 启动时自动读取 `~/.wjxrc`，凭据解析优先级: `--api-key` > 环境变量 > 配置文件
- `doctor` 命令新增「配置文件」检查项

### Fixed

- 版本号从 package.json 动态读取，不再硬编码
- `doctor` 中 SDK 版本从 `wjx-api-sdk/package.json` 动态读取
- `strictInt("")` 不再静默返回 0，改为抛出 INPUT_ERROR
- stdin 输入为数组时错误信息正确显示 "got array" 而非 "got object"
- 移除未使用的 `--verbose` 选项和相关代码
- `auth.ts` 移除冗余的 `loadConfig()` 回退（`applyConfigToEnv()` 已在启动时处理）
- `diagnostics.ts` API Key 脱敏格式统一为 4+****+4
- PLAN.md 更新为当前实际状态（目录结构、命令数量、认证方式）

## [0.1.5] - 2026-04-01

### Added

- **`wjx init` 命令**: 交互式引导配置 API Key、Base URL、Corp ID，保存到 `~/.wjxrc`
  - `*` 标记必填项，方括号脱敏显示当前值，回车保留
  - 自动探测环境变量和配置文件中的现有值作为默认值
  - 验证时使用用户输入的 Base URL
- **配置文件支持**: CLI 启动时自动读取 `~/.wjxrc`，凭据解析优先级: `--api-key` > 环境变量 > 配置文件
- `doctor` 命令新增「配置文件」检查项

## [0.1.2] - 2026-03-31

### Changed

- **环境变量重命名**: `WJX_TOKEN` → `WJX_API_KEY`
- **CLI 选项重命名**: `--token` → `--api-key`
- `doctor` 命令新增 `WJX_CORP_ID` 检查（可选，通讯录功能需要）

## [0.1.0] - 2026-03-30

### Added

- **CLI 框架**: Commander.js 入口，支持 `wjx <noun> <verb> [options]` 命令结构
- **11 个命令模块，56 个子命令**:
  - `survey` (14): list, get, create, delete, status, settings, update-settings, tags, tag-details, clear-bin, upload, export-text, url
  - `response` (11): count, query, realtime, download, submit, modify, clear, report, files, winners, 360-report
  - `contacts` (3): query, add, delete
  - `department` (4): list, add, modify, delete
  - `admin` (3): add, delete, restore
  - `tag` (4): list, add, modify, delete
  - `user-system` (6): add-participants, modify-participants, delete-participants, bind, query-binding, query-surveys
  - `account` (5): list, add, modify, delete, restore
  - `sso` (3): subaccount-url, user-system-url, partner-url (无需 API Key)
  - `analytics` (6): decode, nps, csat, anomalies, compare, decode-push (本地计算，无需 API Key)
- **诊断工具**: `whoami`(API Key 验证) + `doctor`(环境诊断: Node 版本、API Key、API 连接、SDK 版本)
- **stdin 管道输入**: `--stdin` 标志支持从管道读取 JSON 参数，source-aware merge 确保 CLI 显式值优先于 stdin
- **结构化错误协议**: stderr JSON 输出 `{error, message, code, exitCode}`，退出码区分错误类型 (0=成功, 1=API/认证错误, 2=输入错误)
- **双输出格式**: 默认 JSON (stdout) + `--table` 表格模式 (console.table)
- **共享 executeCommand 执行器**: 统一处理 stdin merge、认证、SDK 调用、result===false 检测、错误路由
- **strictInt 验证**: 拒绝 `123abc`、`12.5` 等非法整数输入
- **80 个端到端测试**: 覆盖帮助输出、必填字段验证、错误分类、stdin merge、本地计算输出
