---
name: wjx-cli-use
display_name: 问卷星cli
display_name_en: wjx-cli-use
displayName: 问卷星cli
name_en: wjx-cli-use
description: "Guide for using wjx-cli (Wenjuanxing CLI) to create AI homepages, posters, PPTs, and surveys, query responses, and analyze data. Use when the user mentions: AI主页, AI海报, AI PPT, 问卷, 调查, 收集, 表单, 投票, 考试, 测评, 满意度, NPS, 问卷星, wjx, survey, questionnaire, or wants to create or update those resources."
description_zh: "使用 wjx-cli 创建或修改 AI主页、AI海报、AI PPT、问卷，查询回复及分析数据的指南。当用户提到 AI主页、AI海报、AI PPT、问卷、调查、收集、表单、投票、考试、测评、满意度、NPS、问卷星时使用。"
description_en: "Guide for using wjx-cli (Wenjuanxing CLI) to create AI homepages, posters, PPTs, and surveys, query responses, and analyze data. Use when the user mentions AI homepages, AI posters, AI PPTs, surveys, forms, exams, NPS, Wenjuanxing, wjx, or related creation and update tasks."
version: 0.4.9
author: 问卷星
---

# wjx-cli 使用指南

wjx-cli 可通过智能体 API 操作问卷和 AI 主页，也支持用企业 ApiKey 调用 OpenAPI。先看本机 `wjx init --help` 和 `wjx agent --help`。用 `wjx reference agent` 离线查找智能体 API 命令、操作名和基础 scope；每条结果的 `schema` 命令可查看参数与回包。旧版本未列出该主题时，用目标命令的 `--help`。

> 安装后命令名是 `wjx`。请用 `wjx --version` 和 `wjx agent --help` 检查，缺失或版本过低时运行 `npm install -g wjx-cli@latest`。确认版本达到 0.4.9 且帮助可用后，再执行 `wjx skill install --force`。若 `wjx init` 再次询问是否安装该技能，选择 `n`。

先检查 `wjx doctor` 的凭据状态。建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。两项均未配置时两项都显示失败，引导用户按实际用途配置。需要令牌时，提供 CLI 返回的当前站点令牌页，让用户在本机终端执行 `wjx init` 或 `wjx agent login`，粘贴令牌原文，看到 `****` 后按回车。不要索取或接收聊天中的令牌或 ApiKey。配置后运行 `wjx agent capabilities` 查询账号能力。向用户展示权限时优先使用 `data.token.scope_names` 中的中文功能名，程序判断仍使用 `data.token.scopes`。查询能力和 AI 点数余额（`wjx agent points get`）只需默认的 `account:read`，查询点数用量和交易明细需 `points:read`。不要用 `doctor` 或 `whoami` 的连接结果代替账号能力。

面向用户说明操作结果、影响和需要确认的事项。常规执行时省略命令参数、重试过程和内部判断，不要播报内部思考、确认标志或工具调用细节。若宿主在 CLI 启动前取消请求，说明未执行并按宿主提示处理，不要改写命令规避确认。涉及确认时仍须先说明操作对象和影响，获得授权后再执行。

## AI 安装与配置任务模板

需要 AI 协助安装时，可使用下面的模板。凭据由用户在自己的终端或宿主密钥设置中配置。

```text
请帮我安装并配置问卷星 CLI（wjx-cli）：

0. 预检当前操作系统和 shell。检查 `node --version`、`npm --version`，并在命令可用时先检查 `wjx --version`。Windows 还要用 `Get-Command node,npm,wjx -ErrorAction SilentlyContinue`、`where.exe node`、`where.exe npm`、`where.exe wjx`，并检查 `C:\Program Files\nodejs\node.exe` 和 `%LOCALAPPDATA%\Programs\nodejs\node.exe`。同时记录 `npm prefix -g`，确认 npm 全局 bin 在当前 PATH。一个 shell 报“找不到命令”不能证明软件未安装。

1. 若绝对路径能找到 Node.js，直接用该路径验证版本；若只是当前 shell 的 PATH 未刷新，刷新 PATH 或启动新的 shell 后重新检查。只有确认 Node.js 不存在时才引导我从 https://nodejs.org 安装 LTS；版本低于 20 时停止并引导升级。不要在证据不足时运行 winget、安装器或后台安装进程。安装/升级后必须在新进程再次验证 `node --version` 和 `npm --version`。

2. Node.js >= 20 且 npm 可用后，先检查 `wjx --version`。若 wjx 已存在且版本 >= 0.4.9，并且 `wjx agent --help` 可用，跳过重复安装；若 wjx 缺失、版本过低或命令不可用，才执行 `npm install -g wjx-cli@latest`。npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；npm 退出码为 0 不等于安装完成，必须刷新 PATH（如有需要）并再次运行 `wjx --version`。每个命令都要读取自身的真实退出码，不要用 `head`/`tail` 管道的退出码代替。禁止运行 `wjx-cli --version`。确认版本达到 0.4.9 且 `wjx agent --help` 可用后，再执行 `wjx skill install --force`，并确认技能文件已落盘。

3. 建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。在本机终端运行 wjx init。需要 AgentToken 时请到 https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx 按用途创建。私有化部署用户请换成自己的站点域名。粘贴完整令牌原文，看到 **** 后按回车。不要在回复、日志或文件中回显完整 API Key 或令牌，勿要求我把凭据发到聊天里。

4. 所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。请勿要求我把凭据发到聊天里，也不要在回复、日志或文件中回显完整 API Key 或令牌。

5. 用 `wjx doctor` 检查已配置的凭据。两种凭据都没配置时，两项均显示失败。只配置一种时，按实际用途验证该通道。已配置令牌时用 wjx agent capabilities 查看账号能力，优先展示 token.scope_names 中的中文功能名。

6. 用 `wjx survey list --format table` 做人工验收。表格只供人工查看，需要判断总数、分页或填写链接时读取 JSON。
```

OpenAPI 的默认域名是 `www.wjx.cn`。私有化部署使用同域名的 ApiKey 获取入口和 `--base-url`。智能体 API 的地址由 `WJX_AGENT_BASE_URL` 指定。

`--api-key <key>` 只覆盖 OpenAPI 凭据。旧命令支持 `--format table` 表格输出和 `--stdin` 输入。`--dry-run` 打印请求计划，不发送业务请求。使用本版技能前，确认版本达到 `0.4.9` 且 `wjx agent --help` 可用。

## 智能体 API 与旧命令

所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。

用 `wjx agent capabilities` 查看当前账号与令牌的可用能力。AgentToken 和 ApiKey 的权限相互独立，调整一方的授权不会改变另一方的权限，也不能从一方的授权推断另一方能否执行操作。身份不明时先核实操作者身份，不要根据本地存在 ApiKey 或已选 `--profile` 判断账号类型。写入超时、断线或结果不确定时，先查询实际状态，不要换凭据重复提交。根据[快速路由](#快速路由)选择操作，题型或字段不明确时查看对应命令的 `--help`。

Cursor 首次配置本地 MCP：保存 AgentToken 后，运行 `wjx agent mcp --cursor-config`，把输出中的 `wjx-cli` 合并到用户级 `~/.cursor/mcp.json` 或项目级 `.cursor/mcp.json` 的 `mcpServers`。自定义站点先设置 `WJX_AGENT_BASE_URL` 和 `WJX_BASE_URL`。在 Cursor 中启用或重载 `wjx-cli`，调用 `capabilities_get` 核验；宿主会启动本机服务并读取已保存的 AgentToken。不要将令牌写入配置，ApiKey 不能替代 AgentToken。

若 Cursor 的某个 MCP 入口显示 `Authenticating` 或 `Skipped authentication`，先核对所选入口和认证方式。用户要求实时查询时，可用同一站点、同一账号的本地 `wjx-cli` MCP 或 `wjx agent` 命令重新执行只读请求。不能把历史对话当作本次结果；无法查询时说明实际失败原因。写入结果未知时先核对状态，不要自动重发。

子账号完整登录名里的 `qw$` 是企业微信等账号的前缀，`¤数字` 是企业编号后缀，不是登录密码。用户提供完整登录名时原样传给 `survey.owner` 或 `--creater`，PowerShell 参数用单引号。即使列表只显示短名，也不要自行拆分、推断或索取密码。企业主账号代建需要 `survey:delegate`，问卷归子账号。

代建不等于有权发布。发布失败时按实际错误和 `next_actions` 说明原因，不要断言所有主账号都只能发布自己的问卷。找不到问卷时先核对编号、站点和账号。若当前账号无权管理子账号的问卷，换同一账号的令牌不能扩大管理权限。请所属子账号本人打开返回的令牌页，新建勾选“发布和暂停问卷”（`survey:publish`）的 AgentToken，在自己的终端执行 `wjx agent login`，再用 `wjx agent capabilities` 核对账号和权限。令牌过期或缺少发布权限时由有权账号按上述步骤更新。不要代换凭据、生成 SSO 链接或自动重发发布请求。

需要自动选择凭据时，优先使用对应的 `wjx survey` 或 `wjx response count` 命令。查看 JSON 的 `channel`，`agent_api` 表示使用 AgentToken，`openapi` 表示已切换到 ApiKey。显式 `wjx agent` 命令使用智能体 API，`wjx api` 指定 OpenAPI。

- 用 `wjx agent survey create --file survey.json` 提交一个 JSON 对象，传入 `survey` 和 `questions`。创建或复制问卷、创建 AI 主页都得到草稿。用户明确要求发布时再执行相应的 `publish`。返回链接取自服务端的 `links` 或 `previews`。
- 刚建卷时，从 `data.questions_map` 核对题号，用 `data.editing.version` 作为 `content edit --if-match` 的版本。缺少版本或要核对精确字段时，用 `content get --content-format full` 读取。已发布或已有答卷时先用 `--validate-only` 预演，让用户确认影响后再提交。
- 单题人数和比例用 `wjx agent survey report get <survey_id> --kind statistics --topic <题号>`。整卷分析至少需要 5 份有效答卷，`analysis prepare` 可能生成数据文件，须先取得用户同意。获取下载链接需要 `response:export`。
- 修改逻辑先用 `wjx agent survey logic get <survey_id>` 取当前 DSL 与版本，再用 `logic set --file ... --if-match ... --validate-only` 预演。未涉及的逻辑保留，同一显示目标的关联条件会整组替换，需要保留的条件应一次提交。展示影响，等用户确认后用同一份 DSL 和版本提交。版本冲突时重读并确认。
- `wjx agent` 成功和失败均将 JSON 信封写到 stdout，先检查 `ok`。若 `write_state` 为 `unknown`，按 `next_actions` 核对状态，避免重复写入。删除问卷以及开启了发布验证的发布操作需要用户在网页确认。旧命令的失败信息仍看 stderr。

如果 `survey create` 返回顶层 `ok:false` 且 `error.code` 为 `UPGRADE_REQUIRED`，停止重试并提示用户先升级到服务端提供的 `error.min_client_version`（若有）；服务端提供 `error.upgrade_command` 时优先使用它，不要把升级错误当作问卷内容或普通 API 失败处理。

### 终端展示与交付

- 查询问卷基本信息、状态和列表时，表头统一用“问卷ID”。默认只回答用户所问，不附预览、编辑、填写等快捷链接，不声称终端能在侧边栏打开页面。用户要求链接或刚建卷时，再按对应流程提供。发布成功还要看 `fillable` 和 `not_fillable_reasons`，审核中不能说已经可以填写。
- 删除需网页确认时，展示问卷ID、标题和删除影响，提供一个“确认删除”链接。链接目标完整保留 `data.confirmation.url`，不能截断、换域名或用聊天按钮替代服务端确认。若返回站点与网页配置不符，先告知用户核对站点，不自动打开。
- AI 主页当前版本和版本列表取 `homepage_display`，展示网页版本名；不用内部 ID 代替时间。版本表头用“版本、发布时间、状态、页面大小”，页面大小沿用 HTML 字符数，不换算成字节。主题列表用 `themes_display.rows`，省略基线。
- 查询“当前用的外观”时，读取 `--sections appearance,ai_theme`，按 `appearance_display` 回答。先说当前主题，`official` 只表示官方主题，不等于所有样式均为默认值。仅在明确返回时说明页眉开关；图片只列 `rows` 中的项目和对应审核状态，空表省略。不要从原始字段的空值或 `cover_source: none` 推断网页上“无图”“未设置”，也不猜图片来源或提供未经验证的原图直链。
- 手机封面和说明页头图是不同设置。默认只展示已确认开启且有图的设备，不能按报名活动、存有旧图或手机封面推断说明页开关。用户单独询问头图时，可说明已保存的图片信息；若未返回开关，说明需在问卷封面设置中核实是否启用。
- 需要自动加总等题目计算时，先看[计算公式指南](references/formula-helper.md)的 JS 函数部分；不要仅凭 JSONL 或 DSL 不支持就断言接口无法保存公式。
- 读取分析结果不默认附“深度研究”快捷链接。网页报 502 时说明网页不可用，仍可用接口返回的统计数据。未下载时说明文件在服务端。用户要下载时用 `wjx agent survey analysis get <问卷ID> --download-dir <目录>`，只有 `analysis_files.status=saved` 才说下载完成，完整列出 `analysis_files.paths` 的绝对路径。失败时按实际结果说明，勿把过期签名链接当成本地文件。
- 自定义结果页先读取 `settings get --sections custom_result`，核对 `has_page`、`versions.custom_result`，已有页面转网页编辑。首次保存用完整 `custom_result.html` 和 `if_match.custom_result` 预演，说明正式保存立即生效。网页设计器链接不能预览尚未写入的草稿。
- 设计好自定义结果页后，用原图生成浏览器预览：`node <技能目录>/references/preview-result.mjs report.html images.json preview.html --serve`。映射示例：`{"https://example.org/banner.png":"assets/banner.png"}`，路径相对映射文件，支持 PNG/JPEG/GIF/WebP；图片已内嵌时用 `{}`。检查输出的 `missing`，缺图须明确说明。静态副本不运行脚本，不用它覆盖线上页面。
- 用返回的完整 `preview_url` 给用户一个可点击的“预览报告”链接，注明仅本机可用、15 分钟有效，说明是否已写入问卷。不要用编辑器打开 HTML、展示源码或 Base64，也不要声称预览已打开。若有 `notice` 或本地服务不可用，提示在浏览器地址栏粘贴文件网址或用浏览器打开 `path` 指向的离线副本。

### AI 点数报表

- 按 `data.range` 写明实际查询区间，未指定时间默认本月。查询范围未覆盖全年时，明确标注已覆盖的日期。不要把局部结果称为全年合计。
- `wjx agent points transactions` 的汇总表使用 `points_display.summary`，列名为“指标”和“点数”，数值不加单位。把账号和总记录数单独列出。逐笔明细用 `data.items[].points`，保留正负号和小数。不要按当前页累加交易总额。
- 消费分布用 `wjx agent points usage`，合计见 `data.total`。按顺序展示 `points_display.rows` 的点数、笔数和占比，保留“其他日”等汇总行。每组占比已按消费点数分配舍入尾差，直接展示。收到 `points_display.warning` 时说明数据未对齐，不强行补齐占比。
- 若只展示部分分组，把所有未展示的行合并为“其他”，核对点数和笔数与总计一致。`data.others.count` 是接口未列出的消费笔数，`data.others.groups` 是未列出的组数。笔数未知时明确说明，避免用短横线表示。

## AI Agent 行为准则（必读）

### 规则 0：OpenAPI 创建用 JSONL，问卷逻辑用 DSL

以下规则中的旧问卷命令、JSONL 字段及 OpenAPI 回包适用于旧客户端，或明确使用 ApiKey 的旧命令。使用 `wjx agent` 时按上节选择请求格式与确认流程。

先运行 `wjx survey jsonl-template --type <问卷类型> --raw` 获取骨架，再执行 `wjx survey create`。JSONL 只定义问卷基础信息、题目内容与题型配置。

**创建和修改问卷时，题目/选项关联、显示隐藏、跳题、引用和随机等逻辑必须统一写入 `dsl.logic`**，通过 `--dsl '{"logic":"logic { ... };"}'` 或 stdin 的 `dsl` 对象提交；只有无逻辑需求时才省略 `dsl`。不要在 JSONL 中新增、复制或修改 `relation`、`referselect` 等逻辑字段，也不要对同一逻辑同时提交 JSON 字段和 DSL 两套配置。若当前 DSL 不支持所需逻辑或校验失败，明确说明限制，不得回退到 JSON 逻辑字段或擅自省略逻辑。

修改前先执行 `wjx survey get --vid <vid>`，使用返回的 `dsl.logic` 修改逻辑，通过 `wjx survey update --vid <vid>` 提交。查询中的历史逻辑字段仅用于理解现状，不要直接复制回写。仅修改逻辑时不用提供 JSONL；修改题目时提供完整 JSONL，逻辑变更仍通过 `dsl.logic` 提交。AI 主页使用 `survey update-ai-page`。

不要把旧接口的 `_meta`、`q_type`、`q_subtype`、`q_title`、`items` 结构传给 `create`；CLI 会将其判为输入错误。

涉及逻辑（含引用和随机）时，先阅读 [题目逻辑与引用方向](references/logic.md)。显示条件只能依赖前题，跳题只能跳向后题或结束；引用固定写为 `from "前面的来源题" to "后面的接收题"`，选项引用用 `options`，矩阵行标题引用用 `rows`。题干引用用 `title` 且必须有对应的 `[qN]` 占位符；自动填入答题框用 `reference answer from "5" to "6";`，接收题必须是普通填空题，题干保持不变。逻辑数字使用实际题号与选项顺序，不能把 `S1/T1` 标签、显示题序或选项分值当作编号。

### AI 主页

AI 主页是独立的纯展示内容，与表单/问卷创建互斥：

- 用户只要求创建 AI 主页、AI 海报或 AI PPT 时，只选一个入口建一次主页；不得再调用 `survey create`，不得额外创建、复制或关联任何表单/问卷。只有用户明确同时要求收集信息时，才另行确认表单需求。
- 个人令牌优先用 `wjx --dry-run agent homepage create --file page.html --page-type poster` 预演海报，确认后去掉 `--dry-run` 创建草稿。用 `homepage get` 的 `data.if_match` 作为 `--if-match`。从未发布的草稿用 `homepage update`，已发布过的主页用 `homepage publish --file … --if-match …` 发布新版本。新页面发布需要审核并扣点，须先取得授权。
- 兼容命令 `wjx survey create-ai-page` 和 `wjx survey update-ai-page` 会根据凭据选择通道。使用 OpenAPI 创建时对应 `A1000107`，必须提供 `--html_content` 或 `--file`，需要立即发布时使用 `--publish`。
- `--page_type` 可为 `0`（网页）、`1`（海报）或 `2`（PPT）。PPT 必须默认生成真正的逐页幻灯片结构：每页使用独立、固定比例的画布并提供逐页切换，首屏只展示一页；禁止将所有幻灯片拼成单个纵向长页面。
- 局部修改先使用 `wjx agent homepage get <vid>` 取得完整原文。若只有 ApiKey 且未返回 `html_content`，请向用户获取原稿。仅在明确要求整页替换且已有完整 HTML 时更新，不要根据标题重建。OpenAPI 返回 `accepted` 表示只核对了回执和元数据，需预览核对页面。结果为 `unknown` 时不要重发。
- 使用 OpenAPI 更新时调用 `A1000108`，只接受传统数字 `--vid`，不接受 `sid`。页面类型不可修改；如果用户要求在网页、海报、PPT之间转换，直接说明接口不支持，不得新建替代主页，也不得删除原主页。
- HTML 最长 200000 字符。用 OpenAPI 更新已发布主页前，按服务端要求先暂停发布状态。

### 规则 1：一个需求 = 一个问卷

一次需求创建一份问卷。优先一次提交支持的全部题目。智能体 API 超出单次建卷题数限制时，使用内容编辑命令向原草稿追加题目。

### 规则 2：问卷类型 ≠ 题目类型

"投票/考试/调查"是**问卷类型**（`--type` 参数）。JSONL 创建投票时使用 `qtype:"投票单选"` / `qtype:"投票多选"`，并显式传 `--type 3`；考试使用 `qtype:"考试单选"`、`qtype:"考试多选"` 等考试题型，并显式传 `--type 6`。

### 规则 3：不支持的题型要明确告知

只使用 [references/question-types.md](references/question-types.md) 列出的 JSONL `qtype`，不要自行发明题型名。地区题使用 `qtype:"多级下拉"` 并提供 `leveldata`。若当前 JSONL 格式确实无法表达用户要求，先明确说明限制和替代方案；经用户确认后重新生成完整 JSONL，再进行一次创建。不得部分创建、反复尝试或拆分多个问卷。

### 规则 3.2：OpenAPI 的纯框架题型默认保持草稿

个人令牌建卷默认保存草稿，自动切换到 ApiKey 时也保留草稿。直接用 ApiKey 创建普通题型时省略 `--publish` 默认发布，需事先确认用户已授权发布。 `折叠栏目`、`轮播图`、`AI追问`、`AI处理`、`AI访谈`、`图片OCR`、`分页计时器`、`考试代码` 仅凭 JSONL 骨架无法完善。问卷包含任一上述题型时，创建接口默认保持草稿。`VlookUp问卷关联`、`矩阵数值题`、`多项文件题`、`多项简答题` 和 `当前语音` 属于读取/Web 编辑器边界，当前 JSONL 创建接口直接拒绝，不能按草稿路径重试。`循环评价` 需要在 Web 编辑器添加子题目。`答卷摄像` 已改在问卷发送页 → 作答模式 → 音视频设置中配置。两者均不能用 JSONL 创建。先获取详情和编辑入口，指导用户补充素材/配置；只有用户明确要求发布时才显式传 `--publish` 或执行发布状态操作。

### 规则 3.1：用户体系只允许兼容维护

`user-system` 命令和 `sso user-system-url` 仍可发现，但已标记为 Deprecated，仅用于已有用户体系的历史维护。`atype=8` 不能通过创建命令新建；新项目不要主动使用用户体系工作流，只有用户明确提供已有 `sysid` 并要求维护时才执行，并先说明兼容风险。

**NPS 量表必须遵守以下强约束**：`select` 必填，且必须严格是从 `"0"` 到 `"10"` 的 11 个字符串，不能省略、缩短、改成数字或用其他字段代替。以下是唯一规范 JSONL 示例，生成 NPS 题时按此结构改写题干和端点文案：

```jsonl
{"qtype":"NPS量表","title":"您向朋友或同事推荐本餐厅的可能性有多大？","select":["0","1","2","3","4","5","6","7","8","9","10"],"minvaluetext":"完全不可能","maxvaluetext":"极其可能"}
```

字段职责必须分开理解：`qtype` 选择 NPS 量表题型；`select` 定义实际可选分值；`minvaluetext`/`maxvaluetext` 只定义两端显示文案，不定义分值范围。`minvalue`/`maxvalue` 是滑动条等其他题型的范围字段，**不能**替代 NPS 的 `select`。

### 规则 4：面向用户说自然语言，不说 CLI 命令

CLI 是你（AI）在后台执行的工具，**不要**在回复中展示命令或命令行用法。唯一例外：用户明确要求看命令时。

- 正确：「问卷已创建（草稿）。[预览《问卷标题》](服务端返回并校验的地址)」
- 错误：「你可以运行 `wjx survey list` 查看问卷列表」

### 规则 5：按操作所用的凭据处理授权问题

不要只复述错误信息。说明当前使用的凭据、操作是否已执行，以及用户可以采取的下一步。

- `AUTH_REQUIRED` 或 `TOKEN_EXPIRED` 时引导当前用户在本机配置有效 AgentToken。`INSUFFICIENT_SCOPE` 表示令牌缺权限，先查看命令是否已自动切换。仍缺权限时，按该账号的业务需要补充授权。
- OpenAPI 返回 `API Key is required`、`Invalid API Key` 或 `appkey error` 时，仅引导已确认的企业版主账号在自己的站点获取或更新 ApiKey。子账号遇到 OpenAPI 专属任务，请主账号本人处理。
- 只有企业版主账号能获取和使用 ApiKey。提供 ApiKey 获取链接前，先看 `wjx agent capabilities` 的 `data.account.openapi_key_allowed`。为 `false` 时不要给出获取链接，包括用户要求列出地址和凭据的场合。告诉用户当前账号使用个人访问令牌即可，免费版、专业版确实需要 ApiKey 时，可在 `https://<域名>/register/upgradevip.aspx` 升级到企业版。
- 返回“您目前是免费版”或“您目前是专业版”时，不要再引导获取或更新 ApiKey。改用 `wjx agent` 命令，没有对应命令的，告诉用户需要升级到企业版。
- 返回 `COMPANY_MISMATCH` 或“不属于同一企业”时，说明 ApiKey 与令牌属于不同企业，请用户决定更换哪一项。不要自行删除、替换凭据，也不要改用 `--api-key` 或 `--profile` 绕过。
- 用户要求查看已配置的凭据时，只说明来源和掩码，不要读取配置文件输出原文。

### 规则 6：OpenAPI 发布与提交答卷

- **发布问卷状态参数**：用 `wjx survey status --vid <vid> --state 1`（1=发布、2=暂停、3=删除）。`--status` 是兼容别名，但默认参数名是 `--state`。
- **提交答卷必须带版本号**：问卷被发布/编辑后 `version` 自增，提交时不带最新 `jpmversion` 会被服务端拒绝并报"问卷已被修改请刷新"。`wjx response submit` 默认会自动获取最新版本注入，请**不要**加 `--no-auto-version`，也不需要手动算版本号。
- **submitdata 题号一律用 `submit-template` 返回的 q_index**：问卷星服务端严格按 `getSurvey` 返回的原始 `q_index` 校验提交的题号（"问卷基础信息"元数据占 q_index=1，真实题目从 2 开始编号）。**手算很容易搞错**——直接跑 `wjx response submit-template --vid <问卷ID>`，每题的 `placeholder` 就是正确格式，改成真实答案即可。选项序号仍然是 1-based（从 1 数到 N）。
- **避开 shell `$` 转义陷阱**：submitdata 含 `$` 分隔符，PowerShell 双引号会把 `$1/$3` 当变量吞掉。**首选** `--submitdata-file <path>`（从文件读，彻底绕开 shell）；其次用 PowerShell 单引号 `--submitdata '1$1}2$3'`。CLI 会在提交前做 `$` sanity check：一个 `$` 都没有时立刻报 INPUT_ERROR。

### 规则 7：批量 submit 必须逐次确认成功/失败（强制）

**反例**：用户说"模拟 10 份答卷"，AI 顺序跑 10 次 `wjx response submit`，**只有 1 次返回顶层 `ok:true`**，但 AI 仍然报告"已提交 10 份"——这是欺骗用户，下游基于错误事实做决策（如生成 PPT 报告），导致总数与实际入库数不一致，**问题非常致命**。

**正确做法**：

```
计划提交 N 条
  ├─ for i in 1..N:
  │   ├─ wjx response submit ...  → 拿 stdout JSON
  │   ├─ 检查顶层 ok === true 才算成功（业务字段在 data）
  │   ├─ ok === false 时记录 error.message/code（IP 限制/重复提交/校验失败/问卷未发布）
  │   └─ 累加 succeeded / failed
  └─ 报告："计划 N，成功 M，失败 N-M"。
     失败 ≥ 10% 时主动列出 errormsg 分布 + 建议（换 IP / 调"重复提交"设置）。
```

**绝不口述未核实的数字**。如果不确定，跑 `wjx response query --vid <vid>` 核对实际入库明细；生成 PPT 报告时，样本量仍以 `survey.answer_valid` 作为有效答卷数权威口径。

**常见拦截原因**（要如实告诉用户）：
- 同 IP / 同设备短时间多次提交被风控
- 问卷"重复提交"设置开启
- 必填项缺失或校验不通过
- 问卷未发布 / 已暂停 / 已关闭
- **矩阵题可复制示例**：行号!列号，多行用 `,`，多列用 `|`：
  - 矩阵单选 3×4：`6$1!1,2!3,3!2`
  - 矩阵多选 3 行：`7$1!1|2,2!3,3!1|4`
  - 矩阵量表 3 行：`8$1!5,2!4,3!3`

### 规则 8：OpenAPI 创建后默认返回预览链接，地址来自 API 短路径（强制）

- 创建问卷成功后，默认返回可点击的**预览链接**，推荐文案为「[预览《问卷标题》](实际地址)」，并说明草稿或已发布状态。草稿和含 DSL 逻辑的问卷同样遵循此规则；回复不能只有问卷编号或编辑链接。
- 用户明确要求编辑入口时，额外提供编辑链接。返回预览链接不改变问卷的发布状态。
- `vid` 是后台问卷编号，**禁止**自行拼成 `https://<域名>/m/<vid>.aspx`、`/vm/<vid>.aspx` 或 `/jq/<vid>.aspx` 后提供给用户。数字 `vid` 不能被当作公开填写地址的标识。
- 填写地址只允许使用 API 返回并通过校验的域名和路径：优先使用响应中已经提供且可验证的 `fill_url`；当前 CLI 不会自动从原始字段派生 `fill_url`，通常只返回 `sid`、`activity_domain`、`pc_path`、`mobile_path`，此时用 `new URL(pc_path || mobile_path, activity_domain)`（或等价的结构化 URL API）组合，原样保留服务端路径，并核对路径中的标识是短 `sid`。
- 组合前必须确认域名、路径都来自同一条 API 记录，路径以允许的填写路由（例如 `/m/`、`/vm/` 或 `/jq/`）开头，且不是由 `vid` 推导出的猜测路径。字段缺失、域名/路径校验失败时，明确报告“服务端未提供可验证的填写路径”，不要静默猜测或替换成默认域名。
- 三类地址不能混用：填写地址面向答卷人并使用服务端短 `sid`/路径；`wjx survey url --mode edit --activity <vid>` 生成后台编辑地址；`wjx survey url --mode create` 生成建卷页面地址。后两者都不是填写地址。
- 创建成功后先从创建响应中解析填写地址及 `vid`/`sid`；只有创建响应没有可验证路径时，才按 `vid` 到 `survey list` 的分页记录中查找 `activity_domain` 与 `pc_path`/`mobile_path`。获取填写地址不需要先调用 `survey get`，也不需要探查 `survey url --help`。
- 找不到服务端路径时才报告暂时无法取得链接；不能因为没有名为 `fill_url` 的字段就断言所有链接都不可用，也不能输出未经 API 返回和校验的链接。
- 上传或导入图片到图库成功后，默认只说明已保存、素材编号和查看方式（网页“图库选择”）。不附直链或直链核验提示，不播报 HTTP 状态。只有用户询问链接时才用 `wjx agent asset get <asset_id>` 核验，`data.asset.url_status` 为 `verified` 才提供链接。上传或登记本身失败、未完成时须明确说明。

### 规则 9：OpenAPI 问卷列表的总数和分页范围

- 调用 `wjx survey list` 做机器处理、分页或链接查找时保留默认 JSON 输出，读取 `data.page_index`、`data.page_size`、`data.total_count` 和 `data.activitys`。**不要使用 `--format table` 做这些工作**，表格输出会隐藏总数和分页元数据。
- 必须用 JSON 解析器读取响应对象；不要用 `head` 截断 JSON，也不要用 `grep` 搜索字段。为刚创建的问卷找链接时，优先按创建响应中的 `vid`/`sid` 定位；列表 fallback 才按页读取目标记录。
- 用户只要求“查看问卷列表”时可以先展示一页，但必须同时说明匹配问卷总数、当前页和本页数量，例如：「共 N 份问卷，当前展示第 X/Y 页的 M 份。」不得把单页结果表述为全部问卷。
- 用户要求“全部问卷”或任务需要完整集合时，保持筛选和排序条件不变，根据 `total_count` 逐页查询，直到实际收集数量与总数一致；未取完前不得声称已列出全部。
- `--query_all` 只表示查询范围包含子账号问卷，**不会**自动获取全部分页。
- `--format table` 只展示部分问卷行，可能隐藏填写路径、链接以及 `total_count`、`page_index`、`page_size` 等元数据；它可以作为安装后的人工可读验收，但不可用于机器解析、分页判断或链接查找。
- 如果响应缺少 `total_count`，不要口述未核实的总数；逐页查询到空页后计算实际数量，或明确说明当前无法确认总数。详细响应结构见 [references/survey-commands.md](references/survey-commands.md)。

### 规则 10：答卷查询必须报告总数并按需取全（强制）

- 调用 `wjx response query` 时保留默认 JSON 输出，读取 `data.valid`、`data.page_index`、`data.page_size`、`data.total_count` 和 `data.answers`；`answers` 只包含当前页。
- 用户只要求“查看答卷”时可以先展示一页，但必须同时说明当前查询匹配的答卷总数、当前页和本页数量，例如：「共 N 份答卷，当前展示第 X/Y 页的 M 份。」不得把单页结果表述为全部答卷。
- 用户要求全部答卷，或任务需要完整明细进行聚合、核对、分析时，使用不超过 50 的 `page_size`，保持 `valid`、时间、条件、去重和排序参数不变，逐页查询并核对累计数量等于 `total_count`。
- 将 `response query` 返回的 `total_count` 作为当前筛选条件下的结果总数。`wjx response count` 只接受 `vid`，不得用它覆盖带时间、条件、答卷 ID、自定义参数或去重条件的查询总数；不要用 `join_times` 代替分页所需的 `total_count`。
- 如果响应缺少 `total_count`，不要口述未核实的总数；逐页查询到空页后计算实际数量，或明确说明当前无法确认总数。生成报告时的有效样本量仍按规则 7 使用 `survey.answer_valid`。详细响应结构见 [references/response-commands.md](references/response-commands.md)。

## 快速路由

优先使用本机支持的 `wjx agent` 子命令。各任务的选择如下。

| 用户意图 | 命令 |
|---|---|
| 创建、读取、编辑问卷或题目 | `wjx agent survey create`、`survey get`、`survey content get/edit` |
| 修改逻辑或设置 | `wjx agent survey logic get/set`、`survey settings get/update` |
| 发布、暂停、删除到回收站 | `wjx agent survey publish/pause/delete` |
| 创建、读取或更新 AI 主页、海报、PPT | `wjx agent homepage create/get/update/publish`。只创建主页时无需创建表单。已发布主页按 `homepage publish --help` 发布新版本。 |
| 上传素材、查看统计或分析数据 | `wjx agent asset upload`、`survey report get`、`survey analysis prepare/get` |
| 导入答卷、读取或修改备注 | `wjx agent response import/notes/annotate`。导入结果未知时先核对答卷数。 |
| 查询、按条件下载或提交单份答卷，管理通讯录、子账号或 SSO | 见下表或命令总览。OpenAPI 专属操作由主账号处理，SSO 链接可本地生成。 |

表中斜线分隔同级的不同操作。下表是**旧版本或 OpenAPI** 的用法。本地分析命令可直接使用。

| 用户意图 | 命令 |
|---------|------|
| 做调查/问卷 | `wjx survey create --file survey.jsonl` |
| 做考试/测验 | `wjx survey create --file exam.jsonl --type 6` |
| 做投票 | `wjx survey create --file vote.jsonl --type 3` |
| 做表单/报名表 | `wjx survey create --file form.jsonl --type 7` |
| 看问卷结果 | 先 `wjx survey list` 找 vid，再 `wjx response report --vid <vid>` |
| 导出答卷数据 | `wjx response download --vid <vid>` |
| 分析 NPS | `wjx analytics nps --scores "[9,10,7,3]"` |
| 导入联系人 | `wjx contacts add --users '[...]'`（需 `WJX_CORP_ID`） |
| 创建后返回预览链接／查看填写链接 | 优先使用创建响应中规范化的 `fill_url` 或经校验的 `activity_domain` + `pc_path`/`mobile_path`；路径缺失时按 `vid` 分页解析 `wjx survey list` |
| 查看编辑链接 | `wjx survey url --mode edit --activity <vid>` |

## 安装与配置

首次使用时，AI 可执行环境和连接检查。凭据由用户在本机配置。

### 步骤 1：检查并安装 Node.js 和 wjx-cli

```bash
node --version
```

如果 Node.js 未安装或版本 < 20，需要先安装。参见 [references/install-nodejs.md](references/install-nodejs.md)，根据操作系统选择安装方式。

Node.js 就绪后，检查 CLI 版本和 `wjx agent --help`。若未安装、版本低于 `0.4.9` 或帮助不可用，安装或升级后重新检查，再安装技能。

```bash
npm install -g wjx-cli@latest
wjx --version
wjx agent --help
wjx skill install --force
```

从源码开发时才执行：

```bash
git clone https://github.com/wjxcom/wjx-ai-kit.git
cd wjx-ai-kit
npm install
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-cli
npm link ./wjx-cli
```

### 步骤 2：配置当前账号的个人令牌

使用智能体 API 时，通过上文的令牌页创建 PAT，并在本机终端按 `wjx init` 的提示输入。非交互环境可设置 `WJX_TOKEN`。CLI 先取环境变量，再读取 `wjx init --token` 或 `wjx agent login --token` 保存的文件。可用 `WJX_AGENT_TOKEN_PATH` 切换令牌文件。

仅当当前操作者已确认为企业版主账号且任务需要 OpenAPI 时，才按下列步骤配置该主账号的企业 ApiKey。子账号、免费版和专业版跳过这部分，也不要向他们提供下面的链接。ApiKey 必须与已配置的令牌属于同一企业，否则 CLI 不保存，并提示怎样更换。

**确定域名**：默认 `www.wjx.cn`。如果用户使用自定义域名（如 `xxx.sojump.cn`），替换下方链接中的域名。

1. 让用户打开（`<域名>` 替换为实际域名，默认 `www.wjx.cn`）：
   `https://<域名>/weixinlogin.aspx?redirecturl=%2Fnewwjx%2Fmanage%2Fuserinfo.aspx%3FshowApiKey%3D1`
2. 微信扫码登录后复制 API Key
3. 用户在自己的终端配置：

```bash
wjx init --api-key <key>
```

自定义域名追加 `--base-url`：

```bash
wjx init --api-key <key> --base-url https://<域名>
```

OpenAPI 优先使用 `--api-key`，其次是选定 profile 的 `credentialRef` 对应的环境变量，再次是 `WJX_API_KEY`。默认 profile 还可读 `~/.wjxrc`。显式指定的 `credentialRef` 若缺失，应补齐该引用。通讯录操作另需 `WJX_CORP_ID`。

### 步骤 3：验证

```bash
wjx doctor
```

验证本次任务所选凭据的连接结果。只配置 PAT 时，支持双凭据的 CLI 可以跳过 ApiKey 检查。

### 安装完成后的回复（重要）

验证通过后，**必须**向用户展示自然语言使用示例，**不要**展示 CLI 命令：

```
安装完成！你现在可以直接告诉我你想做什么，比如：
- 「帮我做一份客户满意度调查，包含 NPS 评分题」
- 「出一套 JavaScript 基础测验，10 道选择题」
- 「查看我的问卷列表」
- 「分析一下这组 NPS 评分：9,10,7,3,8,10,6」
- 「把问卷 12345 的答卷数据导出为 CSV」
- 「帮我提交一份问卷的答案」
- 「帮我把这批联系人导入到通讯录」
```

## 命令总览

| 模块 | 命令 | 说明 |
|------|------|------|
| `agent` | survey, homepage, asset, response, image, points, company, capabilities | 智能体 API，用个人访问令牌。各子命令见快速路由与本机帮助。 |
| `survey` | list, get, create, update, create-ai-page, update-ai-page, jsonl-template, delete, status, settings, update-settings, tags, tag-details, clear-bin, upload, url, preview-url, shortlink | 问卷增删改查、AI 主页、配置、预览链接与短信短链接 |
| `response` | query, realtime, download, submit-template, submit, modify, clear, report, count, winners, 360-report | 答卷数据操作 |
| `contacts` | query, add, delete | 联系人管理（需 WJX_CORP_ID） |
| `department` | list, add, modify, delete | 部门管理 |
| `admin` | add, delete, restore | 管理员管理 |
| `tag` | list, add, modify, delete | 标签管理 |
| `account` | list, add, modify, delete, restore | 主账号管理子账号，`--subuser` 指定被管理的账号 |
| `user-system` | add-participants, modify-participants, delete-participants, bind, query-binding, query-surveys | 已过时的用户体系兼容维护 |
| `sso` | subaccount-url, user-system-url（兼容/已过时）, partner-url | SSO 链接生成 |
| `analytics` | decode, nps, csat, anomalies, compare, decode-push | 本地分析（无需 API Key） |
| `init` / `doctor` / `whoami` | — | 配置 / 诊断 / 验证 |

## 核心工作流

### OpenAPI 创建问卷（JSONL 内容与 DSL 逻辑）

> 创建任何新问卷都要根据创建回包确认问卷编号和状态。使用旧版 CLI 或 ApiKey 的 OpenAPI 通道时用 `wjx survey create`，智能体 API 用 `wjx agent survey create`。

```bash
wjx survey jsonl-template --type 1 --raw > survey.jsonl
# 编辑 survey.jsonl 后，先预演并确认预期发布状态
wjx --dry-run survey create --file survey.jsonl
```

JSONL 每个非空行放一个 JSON 对象，且首行必须是问卷基础信息。例如：

```jsonl
{"qtype":"问卷基础信息","title":"客户满意度调查","introduction":"感谢您的参与","atype":1}
{"qtype":"单选","title":"您对本次服务是否满意？","select":["满意","一般","不满意"]}
{"qtype":"简答题","title":"您还有什么建议？"}
```

字段命名和可用中文 `qtype` 见 [references/question-types.md](references/question-types.md)。题目 `title` 只写正文；普通选择题使用 `select`，矩阵题使用 `rowtitle + select`，表格组合使用 `rowtitle + types + selects`。投票题使用 `qtype:"投票单选"` / `qtype:"投票多选"` + `select`。

OpenAPI 可建类型有 `--type 1` 调查（默认）、`2` 测评、`3` 投票、`6` 考试、`7` 表单、`10` 和 `11` 民主评议。360 度评估（4、5）及教学评估（9）需要在网页创建。`8` 用户体系仅作历史维护。

创建成功后，按规则 8 默认向用户返回可点击的预览链接。先保存并结构化解析完整 JSON 响应：若响应带有可验证的 `fill_url`，直接使用；否则从同一响应记录的 `activity_domain` 与 `pc_path`（桌面端优先）或 `mobile_path` 组合地址，并确认使用的是短 `sid`。只有创建响应缺少这些路径时，才用响应中的 `vid` 到列表接口逐页查找对应记录。不要为此调用 `survey get`，也不要把 `survey url` 的编辑/创建地址当作预览地址。

**考试问卷注意**：先运行 `wjx survey jsonl-template --type 6 --raw`，按模板使用 `考试单选`、`考试多选`、`考试判断` 等 `qtype`；用 `correctselect` 和 `quizscore` 设置客观题答案与分值。普通主观题使用 `简答题`，考试主观题使用 `考试简答`，有标准答案的单项填空使用 `考试单项填空` + `correctselect`。`考试代码` 必须提供 `codetype`（编程语言），不能设置 `correctselect`/`answer`；`code`/`initialcode` 当前不会被 JSONL 服务端保存，初始代码、判题和人工阅卷设置需在网页端补充。创建后的 `考试简答`/`考试单项填空` 目前共享服务端 `q_type=5`，CLI 会将其标记为未完成题型校验，不会伪称已确认语义。

### OpenAPI 答卷明细与导出

先获取 vid（`wjx survey list`），再用 `wjx response` 子命令。下载格式：`--suffix 0` CSV，`1` SAV，`2` Word。详见 [references/response-commands.md](references/response-commands.md)。

### 通讯录与账号

角色：1=系统管理员, 2=问卷管理员, 3=统计查看, 4=完整查看。详见 [references/contacts-commands.md](references/contacts-commands.md)。

## 常见错误与处理

| 错误信息 | 原因 | 解决方案 |
|---------|------|---------|
| `AUTH_REQUIRED` / `TOKEN_EXPIRED` / `INSUFFICIENT_SCOPE` | 智能体 API 令牌缺失、过期或权限不足 | 引导用户到令牌页按用途授权，并在本机配置有效 PAT。 |
| `API Key is required` | OpenAPI 缺少 ApiKey | 仅由主账号在本机执行 `wjx init --api-key <key>` 或在宿主中配置 `WJX_API_KEY`。 |
| `Invalid API Key` / "appkey error" | Key 错误或过期 | 由企业版主账号本人更新 ApiKey（见步骤 2），确认之前的写入未执行后再继续。 |
| `vid is required` | 未指定问卷 ID | 先 `wjx survey list` 获取 vid |
| `Corp ID is required` | 通讯录操作需企业 ID | `wjx init` 配置 `WJX_CORP_ID` |
| `Network Error` / 超时 | 网络不通或 base_url 错误 | `wjx doctor` 检查，`--dry-run` 预览 |
| `qtype` 不识别 / 字段名错误 | 混用了旧接口字段或题型名称无效 | 重新运行 `wjx survey jsonl-template --type <n> --raw`，改用中文 `qtype` 和 `title`/`select` 等 JSONL 字段 |

## 参考文件（按需读取）

- [宿主中立握手与路由](references/host-routing.md) — WorkBuddy、Cowork、Codex Work、Qianwen Work 的能力探测和协议选择
- [问卷命令](references/survey-commands.md) — survey 模块常用子命令参数、JSONL 创建格式、设置
- [答卷命令](references/response-commands.md) — 查询筛选、submitdata 格式、下载选项
- [通讯录命令](references/contacts-commands.md) — 联系人、部门、管理员、标签、子账号、SSO
- [分析命令](references/analytics-commands.md) — NPS/CSAT/CES 公式、异常检测、数据解码
- [JSONL 题型](references/question-types.md) — `create` 的字段格式、中文 `qtype` 与示例
- [题目逻辑与引用方向](references/logic.md) — 条件显隐、选项/行标题/题干引用、答案自动填入、跳题方向、随机范围与保存核对
- [计算公式](references/formula-helper.md) — 问卷星计算公式与Excel函数功能指南，帮助AI在问卷中正确编写计算公式。涵盖题目引用、数组写法、赋值判断逻辑、各题型的推送数据格式、函数参考（日期时间/数学计算/文本合并/条件判断/逻辑/查找统计）及实战案例。
- [安装 Node.js](references/install-nodejs.md) — 各平台 Node.js 安装方式


## OpenAPI 的 Survey JSON 与逻辑

问卷内容的创建和修改统一使用 Survey JSON（JSONL）；涉及关联、显示隐藏、跳题、引用或随机时，必须通过独立的 `dsl.logic` 提交逻辑：

```json
{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}
```

完整请求的 `jsonl` 是只定义问卷内容的 JSONL 字符串；`dsl` 是对象，只包含 DSL 文本字符串 `logic`。无逻辑时省略 `dsl`。不要将 `relation`、`referselect` 等 JSON 逻辑字段作为创建或修改逻辑的方式；具体规则见 [题目逻辑与引用方向](references/logic.md)。服务端将 DSL 转换为原生逻辑属性。

SDK 使用 `createSurveyByJson` / `updateSurveyByJson`；CLI 使用 `survey create` / `survey update`；MCP 使用 `create_survey_by_json` / `update_survey_by_json`。普通查询 `getSurvey` / `survey get` / `get_survey` 从实际 XML 返回可编辑的 `dsl.logic`。

仅修改逻辑时提交 `vid + dsl`；修改题目时提交 `vid + jsonl`，可同时提交 `dsl`。修改不会隐式重新发布或迁移创建者。修改请求执行一次，之后从普通查询验证实际保存结果。

服务端将 DSL 解析并转换为 XML 的 Relation、ItemRelation、AnytimeJumpto、ReferTopic 等原生逻辑属性。XML 中不保存 DSL 原文或新增的 DSL 节点。仅修改逻辑时在原 XML 上更新对应属性，保留题目、选项、分页、设置和扩展数据。

```text
创建：Survey JSON -> 题目 XML；dsl.logic -> 原生 XML 逻辑；校验后保存 XML
修改逻辑：实际 XML -> dsl.logic -> AI 修改 -> 原生 XML 逻辑 -> 更新原 XML
```

CLI 示例：

```powershell
wjx --dry-run survey create --file survey.jsonl --dsl '{"logic":"logic { if \"2::1\" then show \"3\"; };"}'
wjx survey get --vid 12345
wjx --yes survey update --vid 12345 --dsl '{"logic":"logic { if \"2::2\" then show \"3\"; };"}'
wjx --yes survey update --vid 12345 --file survey.jsonl
```

修改问卷结构时，已有的答卷索引保护继续生效；无答卷问卷确需结构变更时显式使用 `--allow-breaking-changes`（SDK 为 `allowBreakingChanges`，MCP 为 `allow_breaking_changes`）。
