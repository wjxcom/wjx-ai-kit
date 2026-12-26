# wjx-cli

问卷星 AI Agent 原生命令行工具。它是 wjx-ai-kit 的默认入口，适用于终端、脚本、CI 和能执行 shell 的 AI 客户端。

## 安装

当前源码版本为 `0.4.9`。若 npm 源还没有该版本，请按下文从源码构建。建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。已安装的 CLI 如果不支持 `wjx agent login`，请先升级。

> 安装后命令名是 `wjx`。请用 `wjx --version` 和 `wjx agent --help` 检查，缺失或版本过低时运行 `npm install -g wjx-cli@latest`。确认版本达到 0.4.9 且帮助可用后，再执行 `wjx skill install --force`。若 `wjx init` 再次询问是否安装该技能，选择 `n`。

```bash
npm install -g wjx-cli@latest
wjx --version
wjx agent --help
wjx skill install --force
wjx init
wjx doctor
```

### 让 AI 自动完成安装

把下面整段话发给你的 AI 助手，按实际用途配置凭据，再验证连接：

```text
请帮我安装并配置问卷星 CLI（wjx-cli）：

0. 预检当前操作系统和 shell。检查 `node --version`、`npm --version`，并在命令可用时先检查 `wjx --version`。Windows 还要用 `Get-Command node,npm,wjx -ErrorAction SilentlyContinue`、`where.exe node`、`where.exe npm`、`where.exe wjx`，并检查 `C:\Program Files\nodejs\node.exe` 和 `%LOCALAPPDATA%\Programs\nodejs\node.exe`。同时记录 `npm prefix -g`，确认 npm 全局 bin 在当前 PATH。一个 shell 报“找不到命令”不能证明软件未安装。

1. 若绝对路径能找到 Node.js，直接用该路径验证版本；若只是当前 shell 的 PATH 未刷新，刷新 PATH 或启动新的 shell 后重新检查。只有确认 Node.js 不存在时才引导我从 https://nodejs.org 安装 LTS；版本低于 20 时停止并引导升级。不要在证据不足时运行 winget、安装器或后台安装进程。安装/升级后必须在新进程再次验证 `node --version` 和 `npm --version`。

2. Node.js >= 20 且 npm 可用后，先检查 `wjx --version`。若 wjx 已存在且版本 >= 0.4.9，并且 `wjx agent --help` 可用，跳过重复安装；若 wjx 缺失、版本过低或命令不可用，才执行 `npm install -g wjx-cli@latest`。npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；npm 退出码为 0 不等于安装完成，必须刷新 PATH（如有需要）并再次运行 `wjx --version`。每个命令都要读取自身的真实退出码，不要用 `head`/`tail` 管道的退出码代替。禁止运行 `wjx-cli --version`。确认版本达到 0.4.9 且 `wjx agent --help` 可用后，再执行 `wjx skill install --force`，并确认技能文件已落盘。

3. 建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。在本机终端运行 wjx init。需要 AgentToken 时请到 https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx 按用途创建。私有化部署用户请换成自己的站点域名。粘贴完整令牌原文，看到 **** 后按回车。不要在回复、日志或文件中回显完整 API Key 或令牌，勿要求我把凭据发到聊天里。
   所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。

4. AgentToken 和 ApiKey 的权限相互独立，调整一方的授权不会改变另一方的权限，也不能从一方的授权推断另一方能否执行操作。只有确认我是企业版主账号并需要 OpenAPI 时，才引导我在本机额外配置自己的 ApiKey。私有化部署的 OpenAPI 加 --base-url https://<我的域名>。不要在回复、日志或文件中回显完整 API Key 或令牌。

5. 用 `wjx doctor` 检查已配置的凭据。两种凭据都没配置时，两项均显示失败。只配置一种时，按实际用途验证该通道。已配置令牌时用 wjx agent capabilities 查看账号能力，优先展示 token.scope_names 中的中文功能名。

6. 用 `wjx survey list --format table` 做人工验收。表格只供人工查看，需要判断总数、分页或填写链接时读取 JSON。
```

从源码开发时，在 monorepo 根目录执行：

```bash
git clone https://github.com/wjxcom/wjx-ai-kit.git
cd wjx-ai-kit
npm install
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-cli
npm link ./wjx-cli
```

要求 Node.js 20+。私有化部署用 `WJX_AGENT_BASE_URL` 指定智能体 API 站点。企业版主账号需要 OpenAPI 时可从[本账号的 ApiKey 获取页](https://www.wjx.cn/weixinlogin.aspx?redirecturl=%2Fnewwjx%2Fmanage%2Fuserinfo.aspx%3FshowApiKey%3D1)获取并在本机配置 `WJX_API_KEY`，私有化部署使用自己的域名和 `--base-url`。`--profile <name>` 用于选择 OpenAPI 配置。

## 从 0.4.6 升级

已有 OpenAPI 脚本可继续使用。新增 AgentToken 后，兼容命令优先使用个人令牌，请检查 `channel`、编号和分页字段。兼容命令 `survey create` 通过 AgentToken 创建时默认保存草稿，自动切换到 ApiKey 也保留草稿。直接用 ApiKey 创建普通问卷时，省略 `--publish` 默认立即发布。先用 `--dry-run` 核对计划。

原生 `wjx agent` 业务命令将成功和失败都写入 stdout。退出码 5 或 `write_state=unknown` 时先读回结果。详见[迁移与回退指南](https://github.com/wjxcom/wjx-ai-kit/blob/master/wjx-docs/migration.md)及随包提供的 `CHANGELOG.md`。

## 常用命令

Windows PowerShell 5.1 请用 `wjx survey jsonl-template --raw | Set-Content -Encoding UTF8 survey.jsonl` 保存模板，避免 `>` 写出 UTF-16 文件。

```bash
wjx survey jsonl-template --raw > survey.jsonl
wjx --dry-run survey create --file survey.jsonl
wjx survey preview-url --sid <sid>
wjx response query --vid 12345 --page_size 50
wjx response download --vid 12345 --suffix 0
wjx analytics nps --scores "[9,10,8,6,3]"
```

JSON 是默认输出；`--format table` 只用于人工查看；`--stdin` 接收 JSON 参数；`--dry-run` 以 `ok/data` envelope 在 stdout 返回脱敏请求计划，不发送 API 请求。

运行 `wjx update` 时，CLI 会先比较 registry 的 `latest` 与当前版本；远端版本不高于当前版本时只报告 `up-to-date`，不会执行安装，因此不会把本地版本降级。


## 智能体 API（`wjx agent`）

所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。

AgentToken 和 ApiKey 的权限相互独立，调整一方的授权不会改变另一方的权限，也不能从一方的授权推断另一方能否执行操作。`wjx agent capabilities` 可查询当前账号和令牌的授权范围。主账号使用 `wjx account list` 管理子账号时，列表中的子账号是管理对象。写入超时、断线或结果不确定时，先查询实际状态，不要换凭据重复提交。

`wjx survey` 和 `wjx response count` 等兼容命令支持自动选择凭据。`wjx agent` 指定智能体 API，`wjx api` 指定 OpenAPI。兼容命令自动切换后，JSON 成功结果带 `channel: "openapi"`。使用智能体 API 时成功结果带 `channel: "agent_api"`、`request_id`，`data` 内是智能体 API 的字段。OpenAPI 成功调用的替代提示写到 stderr，设 `WJX_SUPPRESS_DEPRECATION=1` 可关闭。

用 `wjx reference agent` 离线列出当前 CLI 支持的智能体 API 命令、操作名和基础权限；每一项都给出查看请求和响应结构的命令，例如 `wjx schema agent.survey.create` 和 `wjx schema agent.survey.logic.set`。

以下命令按功能单独选用。请替换示例编号、文件名和版本，先用 `--dry-run` 核对写入计划。带 `--yes` 的发布、删除、恢复等命令需要事先得到授权，请勿整段执行。

```bash
wjx agent login
wjx agent capabilities --qtypes 单选,矩阵量表
wjx agent capabilities --guide research_spec   # 获取调研需求表指南；旧站点不支持 guide 时提示并改查基础能力
wjx agent survey create --file survey.json --validate-only
wjx agent survey create --file survey.json
wjx agent survey copy 305186523 --title "门店服务满意度调查（11 月）"
wjx agent survey list --keyword 满意度
wjx agent survey get 305186523 --detailed
wjx --yes agent survey publish 305186523
wjx agent survey settings get 305186523 --sections publish_status,time,share_query
wjx agent survey settings update 305186523 --file settings.json --validate-only
wjx --yes agent survey settings update 305186523 --file settings.json
wjx --yes agent survey pause 305186523
wjx agent survey delete 305186523
wjx --yes agent survey delete 305186523 --if-match "预演回包的 data.if_match" --confirm-token "预演回包的 data.confirm_token"
wjx agent survey content get 305186523 --content-format full
wjx agent survey content edit 305186523 --if-match "data.editing.version" --file ops.json --validate-only
wjx --yes agent survey content edit 305186523 --if-match "data.editing.version" --file ops.json
wjx agent survey content history 305186523
wjx agent survey logic get 305186523
wjx agent survey logic set 305186523 --file logic.dsl --if-match "<上一步的 version>" --validate-only
wjx agent response import responses.csv --survey-id 305186523 --validate-only
wjx agent response notes 305186523 --indexes 1-3
wjx agent response annotate 305186523 --file notes.json --validate-only
wjx agent image generate --prompt "社区活动插图" --ratio 4:3
wjx --yes agent survey content restore 305186523 --history-version 3 --if-match "当前的 data.editing.version"
wjx agent survey analysis prepare 305186523
wjx agent survey analysis get 305186523 --task-id "prepare 回包的 data.task_id"
wjx agent survey analysis get 305186523 --download-dir ./downloads
wjx --dry-run agent response import ./answers.csv --title "反馈问卷" --language en --introduction "Your feedback"
wjx agent homepage create --file page.html --page-type poster
wjx --yes agent homepage publish 305186524
wjx agent homepage versions 305186524
wjx agent points get
wjx agent points usage --group-by survey --period last_30_days
wjx agent asset upload ./cover.png
wjx agent asset upload ./intro.mp4 --purpose video
wjx agent asset upload ./stroop.zip --purpose experiment --survey-id 305186523 --experiment-type jsPsych
wjx agent asset import https://example.com/banner.png
wjx agent asset gallery
wjx agent asset media --kind video
wjx agent company settings get
wjx agent company settings update --file company.json --validate-only
wjx agent logout
```

- 凭据优先使用 `WJX_TOKEN`，其次用 `wjx init --token` 或 `wjx agent login --token` 保存的令牌（默认 `~/.wjx-agent-token`，`WJX_AGENT_TOKEN_PATH` 可改路径）。`wjx agent logout` 删除保存的令牌。profile 只切换 OpenAPI 账号，不切换个人令牌。
- 没有默认 ApiKey 时，`wjx agent login` 只校验令牌格式。有默认 ApiKey 时会联网查询账号，支持企业核对的站点会拒绝跨企业组合。若遇到 `COMPANY_MISMATCH`，先用 `wjx whoami` 查看两项凭据的来源，再由本人更换。兼容命令自动切换后仍失败时，查看 `error.agent_error` 了解智能体 API 拒绝的原因。
- 修改逻辑：先用 `logic get` 读当前版本。`logic set` 只替换本次 DSL 涉及的规则；同一显示目标的关联条件会整组覆盖，要保留的条件须一次写全。`logic { };` 不改变现状，空字符串无效。先预演并核对变化，再用同一份 DSL 和版本确认提交；版本冲突时重新读取、预演。
- 导入答卷：本地 Excel/CSV 即使使用 `--validate-only` 也会先上传。正式导入和创建图片任务都不去重；若返回“写入结果未知”，分别核对答卷数或按任务编号查询，不要自动重发。
- 地址：默认 `https://agent-api.wjx.cn`，可用 `WJX_AGENT_BASE_URL` 指定；单次请求超时默认 65 秒，可用 `WJX_AGENT_TIMEOUT_MS`（毫秒）调整。
- 建卷请求：`survey.json` 是完整的请求体 `{"survey": {"title": "…", "type": "survey"}, "questions": [ … ]}`，题型名与字段以 `wjx agent capabilities` 的返回为准。创建和复制的结果都是草稿；发布对外生效，必须带 `--yes` 或在终端交互确认。
- 复制：`survey copy` 默认只复制问卷内容，`--copy-settings` 一并复制问卷设置；企业版的系统管理员、未分组的问卷管理员可用 `--target-account <owner>` 复制到本企业的其他账号，复制开通了流程审批的问卷时默认一并复制流程审批设置（`--no-copy-workflow` 不复制）。
- 发布验证：问卷星开启了发布验证时，个人访问令牌的 `survey publish`、`homepage publish` 要用户先在问卷星网页确认：第一次执行返回 `CONFIRMATION_REQUIRED`（退出码 1），`data.confirmation.url` 是确认页；用户确认后用相同参数加 `--confirm-token <data.confirm_token>` 重新执行。不要自动重试，也不要自己打开链接代替用户确认。
- 读取与修改设置：`settings get` 读取指定的设置块与发布、审核状态（`--sections` 必填），回包的 `data.versions` 是修改时的 `if_match`。`settings.json` 是修改的请求体，块名与字段名同 `settings get` 的返回，只写要改的块和字段，如 `{"time": {"end_at": "2026-11-30T18:00:00+08:00"}, "if_match": {"time": "…"}}`；会外发答卷、公开结果、动用奖品资金或不可撤销的修改必须带 `if_match`（取自 `settings get` 或 `--validate-only` 回包的 `data.versions`）。问卷编号以命令行为准，文件里的 `survey_id` 与它不同时拒绝。
- 暂停与删除：`pause` 让答题者立即不能填写（`--if-match` 可选）；`delete` 删除到回收站，可在网页回收站还原。删除要用户在问卷星网页上确认：
  - 在终端里运行 `wjx agent survey delete <问卷编号>`：先预演并显示将删除的问卷（标题、状态、答卷数），打印确认链接；用户在已登录问卷星的浏览器打开链接、核对后点“确认删除”，回到终端按回车即删除。服务端还没收到确认时会再提示，最多重试 3 次。
  - 被其他程序或智能体调用（没有终端，或带 `--non-interactive`）：不等待，输出 `code` 为 `CONFIRMATION_REQUIRED` 的信封（退出码 1），`data` 里有预演结果、`if_match`、`confirm_token` 与 `confirmation.url`，`next_actions` 为 `user_action`。请用户打开链接确认后，带 `--if-match`、`--confirm-token` 与 `--yes` 重新执行。
  - 令牌 10 分钟内有效、只能用一次。带了 `--confirm-token` 但用户还没确认时返回 `CONFIRMATION_REQUIRED`：请用户确认后原样重新执行，不要自动重试，也不要自己打开链接代替用户确认。令牌失效（`errors[0].code` 为 `CONFIRMATION_INVALID`）时去掉 `--confirm-token` 重新执行，重新预演。`--yes` 只是本地确认，不能代替网页确认。`--validate-only` 只预演，同样返回确认链接与令牌。
- 修改题目时，`--if-match` 取最近一次建卷、复制、读取或修改回包的 `data.editing.version`，刚建好的问卷可从 `data.questions_map` 核对题号。缺少版本或需要核对精确字段时用 `content get --content-format full`。`ops.json` 是操作数组（写法见 `wjx agent survey content edit --help`）。已发布或已有答卷时先用 `--validate-only` 预演，确认影响后再提交。修改前的内容存为历史版本，可用 `content restore` 撤销。改译文加 `--language <语言代码>`，`--if-match` 用带同一个 `--language` 读到的版本。
- 当前外观：`wjx agent survey settings get <问卷ID> --sections appearance,ai_theme`。CLI 与本地 MCP 在 `appearance_display` 中概述主题、页眉开关及已确认的图片配置。空字段不代表答题页无图。说明页开关与手机封面来源不同；当前接口未提供开关时，摘要省略说明页头图，已保存的字段仍可在 `data.appearance` 中核对。
- 配额管理：先运行 `wjx agent survey quota get <问卷ID>` 读取版本。`quota set` 会替换整份配额，空数组会清空全部规则。保留仍需生效的规则，用 `--if-match` 和 `--validate-only` 核对后再提交。
- 自定义来源：`wjx agent survey source list <问卷ID>` 读取来源、答卷数和权限。企业版可用 `source create` 新增来源；`delete`、`handler-set`、`password-set`、`features-set` 分别删除来源、设置协作员权限、设置结果查看密码及权限、设置来源访问限制。写入时在问卷 ID 后加 `--file <JSON文件> --validate-only` 预演，按各命令帮助填写。删除不可撤销；用户确认后去掉预演参数并按提示确认。来源结果查看密码与答题密码独立，切勿复制到聊天、日志或验收报告中。
- 链接预填：`wjx agent survey predefine-params get <问卷ID>` 返回题目及参数名。仅在 `available=true` 时按返回的链接和参数生成预填链接。
- 查找问卷：`survey list` 分页列出自己的问卷（不带 `--status` 时只列草稿、收集中、已暂停和待确认的），按名称找问卷编号用 `--keyword`；企业主账号与有查看范围的子账号可用 `--owner all`。
- 题目历史版本：`content get --content-format full` 的 `data.editing.history` 只有最新 20 个，更早的用 `content history` 翻页（`--before-version` 传上一页的 `data.next_before_version`），`version` 用于 `content restore`。
- 查看单题人数和比例用 `survey report get <survey_id> --kind statistics --topic <题号>`。整卷分析至少需要 5 份有效答卷。`analysis prepare` 的 `auto` 与 `async` 都立即返回。已有结果时为 `ready`，否则按回包的 `task_id` 用 `analysis get <survey_id> --task-id <任务编号>` 查看进度。默认只返回远端压缩包信息。加 `--download-dir` 保存后核对 `analysis_files.status` 和 `analysis_files.paths`。获取链接需要 `response:export`。
- 本地预览自定义结果页：`node <技能目录>/references/preview-result.mjs report.html images.json preview.html --serve`。`images.json` 把页面中的图片地址映射到本地原图，已内嵌图片时使用 `{}`。在本机浏览器打开 `preview_url` 查看静态页面，链接有效期 15 分钟，离线副本保留在 `path`。省略 `--serve` 只生成文件。
- AI 主页：`homepage create --file page.html` 把完整的 HTML 页面建成草稿（访问者打不开）。还没发布过的草稿用 `homepage update` 整页替换（`--if-match` 取自 `homepage get --no-html` 或上次回包的 `data.if_match`）。`homepage publish` 对外发布，发布前有 AI 内容审核并扣 AI 点数；带 `--file` 与 `--if-match` 发布新版本，带 `--version-id` 把 `homepage versions` 列出的历史版本放回线上。审核还没出结论（`AI_REVIEW_PENDING`）时按回包的等待时间原样自动重试，接着等同一次审核、不重复扣点。 `homepage versions` 的“页面大小”列沿用 `html_length` 的字符数。
- `points get` 查 AI 点数余额。`points transactions` 分页查交易，`points_display.summary` 含“指标”和“点数”两列。`points usage` 按功能、问卷、操作人、日期或来源汇总消费，展示用的 `points_display.rows` 含其他组的笔数。不指定时间时默认本月，实际区间见 `data.range`。
- 消费总点数大于零且各组点数、笔数与合计一致时，CLI 和本地 MCP 将舍入尾差分配到各组。`data.groups[].share` 和 `data.others.share`（如有）与 `points_display.rows` 一致，按一位小数显示合计 100.0%。点数和笔数保持原值；调整过的比例在同一组的 `raw_share` 中保留接口原值，仅供核对。
- 图库与多媒体素材库：`asset upload` 一律先申请直传，把文件直传到 OSS 后自动登记，返回 `asset_id`，修改题目时按它引用；登记没完成时按回包提示用 `asset complete <upload_id>` 补登记。
  - 图片（png、jpg、gif、webp，不超过 10 MB）进图库，即问卷星网页 AI 主页等页面“图库选择”里的那个图库；`asset gallery` 分页列出图库里的图片，`asset import <网址>` 按公网 https 网址导入一张图片到图库。
  - `status: ready` 表示图片已登记。图片保存成功只提示登记结果、素材编号和查看方式；用户询问直链时再提供核验结果。上传、补登记、导入或查询单张图片时，CLI 和本地 MCP 会尝试匿名读取默认图库域名的图片。只有 `url_status: verified` 表示本次读到了图片文件头。`unavailable` 表示返回了错误或非图片内容，`unverified` 表示未能验证（例如自定义域名或网络超时）。后两种情况请按 `asset_id` 引用，无需重新上传。图库列表不逐张核验，可用 `wjx agent asset get <asset_id>` 单独检查。
  - `--purpose video`（mp4、avi、mov、wmv）、`audio`（mp3）、`document`（pdf、doc、docx、xls、xlsx、ppt、pptx、txt）进主站的多媒体素材库，只对企业版付费用户开放、按个数计配额；视频要转码、音频文档要客服审核，`asset get` 的 `status` 为 `ready` 后才能放进题干（文档不能放进题干）。`asset media`（可带 `--kind`）列出多媒体素材库里可用的素材。
  - `--purpose experiment --survey-id <问卷编号> --experiment-type jsPsych|PsychoPy` 上传实验嵌入题的实验文件（zip，根目录要有 `index.html`，不超过 50 MB），只能用在这份问卷里；`status` 为 `processing` 时过几秒用 `asset get` 再查，`ready` 后再写进实验嵌入题。
- 企业统一设置：`company settings get` 查看尊享企业的统一设置（提交后统一跳转与 Ajax 推送、统一数据推送、隐藏答题者来源、全局阅卷推送，只有企业主账号能用）；`company settings update --file company.json` 修改，文件只写要改的块（写法见 `--help`），先 `--validate-only` 把改动与效果告诉用户，同意后带 `--if-match <data.version>` 与 `--yes` 正式修改。
- 确认：发布、暂停、删除、修改设置或题目、设置逻辑或配额、导入答卷和修改备注等操作，正式写入需要 `--yes` 或交互确认。
- 预演：`--dry-run` 只打印脱敏后的请求计划，不发送请求。支持 `--validate-only` 的操作可以提交给服务端校验，不执行该操作的业务写入；本地文件的答卷导入仍需先上传文件。
- 幂等与重试：`create`、`copy`、`homepage create`、`asset import` 不带 `--idempotency-key` 时自动生成一个。遇到网络超时，或服务端返回可重试的结果（如服务暂时不可用、同一请求仍在执行、调用太频繁），按服务端建议的等待时间用同一个幂等键自动重试，最多 2 次；写入结果未知时不会重试。自动重试用尽后，stderr 会给出本次使用的幂等键，再次提交同一请求时带上它，不要换新键。`asset upload` 同样带幂等键，但直传或登记阶段失败时不要用上次的键重新上传（会取回已过期的直传表单），按回包的 `next_actions` 处理。`publish`、`pause`、`delete`、`settings update`、`content edit`、`content restore`、`homepage update`、`homepage publish`、`company settings update` 没有幂等键：服务端按问卷（企业设置按企业）占位、不按内容去重，网络超时不重发；同一问卷另一个写操作正在执行（`OPERATION_IN_PROGRESS`）时也不自动重试，先重新读取问卷（`survey get` / `settings get`）再决定是否再次调用。
- 输出：成功和失败都把结果信封（`ok`、`code`、`message`、`write_state`、`retryable`、`retry_after_seconds`、`data`、`previews`、`errors`、`warnings`、`next_actions`、`request_id`，服务端记了错误日志时另有 `error_id`，联系客服时提供）以 JSON 写到 stdout，这与其他命令把失败写到 stderr 不同。遇到不认识的 `next_actions` 类型时按 `stop` 处理。

退出码只在 `wjx agent` 命令组内使用：

| 退出码 | 含义 |
|---|---|
| 0 | 成功 |
| 2 | 需修正输入：`next_actions` 首项为 `fix_input`，或 `REQUEST_INVALID`、`SURVEY_INVALID`、`IDEMPOTENCY_KEY_REUSED`、`PAYLOAD_TOO_LARGE`、`UNSUPPORTED_MEDIA_TYPE` |
| 3 | 需重新授权：`AUTH_REQUIRED`、`TOKEN_EXPIRED`、`INSUFFICIENT_SCOPE`，或 `next_actions` 首项为 `reauthorize` |
| 4 | 可重试，自动重试已用尽 |
| 5 | 写入结果未知：先按 `next_actions` 确认结果，不要直接重试 |
| 1 | 其他，包括需要用户确认的发布、暂停、删除和修改设置，以及需要用户在问卷星网页确认的删除与发布（`CONFIRMATION_REQUIRED`） |

### 代子账号建卷与发布

企业主账号代建需要 `survey:delegate`。将完整子账号登录名写入 `survey.owner`，或在 PowerShell 中使用 `--creater 'qw$demo¤1234'`。`¤1234` 是企业编号后缀，属于登录名。

发布需要 `survey:publish`，且当前账号有权管理该问卷。令牌过期或缺少权限时，请有管理权限的账号在返回的站点链接新建 AgentToken，勾选“发布和暂停问卷”，运行 `wjx agent login` 保存，再运行 `wjx agent capabilities` 核对。若主账号无权管理，请问卷所属子账号本人在自己的环境中配置。找不到问卷时先核对编号、站点和账号。

### 本地 MCP（`wjx agent mcp`）

Cursor 可以自动启动本机的 `wjx agent mcp`，并通过已保存的 AgentToken 调用智能体 API。首次配置：

1. 自定义站点先设置 `WJX_AGENT_BASE_URL`（智能体 API）和 `WJX_BASE_URL`（网页管理站）。用 `wjx agent login` 保存 AgentToken，已保存的直接运行 `wjx agent capabilities` 核验。OpenAPI ApiKey 不能代替 AgentToken。
2. 运行 `wjx agent mcp --cursor-config`。将输出的 `mcpServers` 中的 `wjx-cli` 条目合并到项目的 `.cursor/mcp.json` 或用户的 `~/.cursor/mcp.json`，保留其他服务。命令使用本机 Node、CLI 的绝对路径和当前站点地址，不包含令牌，也不会修改配置文件。
3. 在 Cursor 的 MCP 设置中启用或重载 `wjx-cli`，调用 `capabilities_get` 验证。之后由 Cursor 拉起服务，不必单独开终端启动。默认读取当前用户的 `~/.wjx-agent-token`；若 Cursor 设置了 `WJX_TOKEN`，则它优先于文件。

若某个入口（例如 `user-wjx-agent`）停在 “Authenticating” 或显示 “Skipped authentication”，先核对 Cursor 中该服务的启动命令或 URL。独立远程服务的认证由宿主处理。已配置本地入口时，选用 `wjx-cli` 重新发起只读查询；写入结果未知时先读回核对，不要重复提交。

`wjx agent mcp` 启动 stdio MCP 服务器，每个智能体 API 操作对应一个同名工具。工具的名称、标题、说明、参数结构和注解来自服务端的操作清单；启动时读取一次最新清单，读取失败时使用随 CLI 发布的清单（`capabilities_get`、`survey_create`、`survey_copy`、`survey_publish`、`survey_get`、`survey_content_get`、`survey_content_edit`、`survey_content_restore`、`survey_settings_get`、`survey_settings_update`、`survey_pause`、`survey_delete`、`asset_upload`、`asset_import_url`、`asset_get`、`gallery_image_list`、`media_library_list`、`company_settings_get`、`company_settings_update` 等）。`asset_upload` 是本地工具：`file_path` 写本机文件的绝对路径，由本机读文件直传到 OSS 后自动登记；图片进图库，视频、音频、文档写 `purpose` 进多媒体素材库，实验文件写 `purpose=experiment`、`survey_id` 与 `experiment_type`；直传后登记没完成时，按回包提示只写 `upload_id` 再调一次完成登记。工具结果的 `structuredContent` 是结果信封，文字内容是信封的 `message` 与下一步提示，预览链接以资源链接给出，`isError` 表示失败。本地 MCP 不生成幂等键：宿主重发同一请求时，建卷、复制由服务端按内容去重；发布、暂停、删除、修改设置按问卷占位，重发会重新执行（已在目标状态时直接返回成功，修改设置以重发时的内容为准）。本地 MCP 不做确认：写操作是否先请用户审批由宿主按工具注解（`destructiveHint` 等）决定，服务端另有预演（`dry_run`）与版本核对（`if_match`，正式删除必须带）。删除还要带预演回包的 `confirm_token`：`data.confirmation.in_browser` 为 `true` 时先请用户在浏览器打开 `data.confirmation.url` 确认，还没确认时返回 `CONFIRMATION_REQUIRED`（不要自动重试、不要代替用户确认），令牌失效时重新 `dry_run` 预演。

```json
{
  "mcpServers": {
    "wjx-cli": {
      "command": "wjx",
      "args": ["agent", "mcp"]
    }
  }
}
```


## 开发

```bash
npm install
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-cli
npm test --workspace=wjx-cli
```

构建后可运行 `npm run test:acceptance --workspace=wjx-cli`，在本机验证内置的 49 个智能体 API 操作和复杂建卷流程。默认无需令牌。如何对照 npm 安装包、用真实服务校验问卷和检查已有草稿，见[功能验收测试集](https://github.com/wjxcom/wjx-ai-kit/blob/master/wjx-cli/TESTING.md)。

在测试站验收只读操作时，选择一份标题唯一、有题目、可查看答卷数的普通测试问卷。建议用草稿或已暂停的问卷，验收期间保持内容、状态和答卷数不变。设置 `WJX_AGENT_E2E=1`、`WJX_AGENT_BASE_URL`（测试站地址）、`WJX_AGENT_E2E_SURVEY_ID`（测试问卷的数字 `survey_id`），并通过环境变量 `WJX_TOKEN` 提供有 `survey:read` 权限的测试令牌。

构建后在仓库根目录运行 `node --test wjx-cli/__tests__/agent-real-e2e.test.mjs`。测试先核对 PAT 授权，再将旧命令 `survey list`、`survey get`、`survey settings`、`response count` 与对应的 `wjx agent` 读取结果比较，检查通道、列表顺序、题目、设置块版本和有效/总答卷数。测试隔离本机的 ApiKey 和 profile，输出各命令的 `request_id`。常规测试会跳过真实站点验收。

真实测试站的草稿逻辑和设置写入另行显式启用：逻辑验收设 `WJX_AGENT_LOGIC_E2E=1`（需要 `survey:write`），时间设置验收设 `WJX_AGENT_SETTINGS_E2E=1`（需要 `survey:write` 与 `survey:settings`）。两项可同时开启并共用同一份新建草稿，分别运行 `node --test wjx-cli/__tests__/agent-draft-logic-e2e.test.mjs`。逻辑测试验证增量替换、空模块和旧版本；设置测试只改新草稿的起止时间，验证字段合并与版本冲突。测试不会发布或删除草稿，结束后可按日志中的问卷编号人工清理。

许可证：[MIT](../LICENSE)


## Survey JSON 与逻辑

旧命令 `survey create` 接受 Survey JSON（JSONL）；OpenAPI 通道的 `survey update` 可用相同格式修改题目。智能体 API 的原生命令则使用上文的 JSON 请求体。旧命令涉及题目关联时增加可选节点：

```json
{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}
```

完整请求的 `jsonl` 是 JSONL 字符串；`dsl` 是对象，只包含 `logic`。无逻辑时省略 `dsl`。已有 `relation/referselect` 字段继续保留，冲突时 DSL 优先。

OpenAPI 通道：SDK 使用 `createSurveyByJson` / `updateSurveyByJson`，CLI 使用 `survey create` / `survey update`，MCP 使用 `create_survey_by_json` / `update_survey_by_json`；查询可读到可编辑的 `dsl.logic`。智能体 API 通道用 `wjx agent survey logic get <survey_id>` 读取逻辑。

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
