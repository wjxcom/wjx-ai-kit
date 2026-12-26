# wjx-ai-kit

问卷星官方开源 AI 工具包：SDK 提供共享业务基础层，CLI 是完整的主入口，MCP Server 提供面向原生 MCP 客户端的核心业务子集。

## 从这里开始

| 需求 | 文档 |
| --- | --- |
| 从 0.4.6 升级，核对凭据、发布行为与脚本输出 | [CLI 0.4.7 迁移指南](wjx-docs/migration.md) |
| 终端、脚本、CI，或不确定客户端是否支持 MCP | [CLI 快速开始](wjx-docs/start/cli.md) |
| Claude Desktop/Code、Cursor 等 MCP 客户端 | [MCP 快速开始](wjx-docs/start/mcp.md) |
| Node.js/TypeScript 程序集成 | [SDK 快速开始](wjx-docs/start/sdk.md) |
| 直接按目标完成工作 | [文档总览](wjx-docs/index.md) |
| 需要一个浏览器可打开的单页 | [wjx-kit.html](wjx-docs/wjx-kit.html) |

CLI 是默认入口：它不要求客户端支持 MCP，适合 AI Agent、自动化脚本和人工终端操作。MCP 处于 secondary / maintenance-mode 定位，只覆盖核心业务子集；初始化、诊断、profile、补全、参考/schema、更新和 Skill 安装保持 CLI-only。SDK 用于程序化集成；Agent/Skill 只是工作流层，不是独立 API 层。完整差异见 [能力矩阵](capabilities/capability-matrix.json)。

## 安装

当前源码版本为 `0.4.9`。npm 源提供该版本后可按下方步骤安装。若实际版本仍过低，请按迁移指南从源码构建。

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

把下面整段话发给你的 AI 助手，凭据只在本机终端输入。

```text
请帮我安装并配置问卷星 CLI（wjx-cli）：

0. 预检当前操作系统和 shell。检查 `node --version`、`npm --version`，并在命令可用时先检查 `wjx --version`。Windows 还要用 `Get-Command node,npm,wjx -ErrorAction SilentlyContinue`、`where.exe node`、`where.exe npm`、`where.exe wjx`，并检查 `C:\Program Files\nodejs\node.exe` 和 `%LOCALAPPDATA%\Programs\nodejs\node.exe`。同时记录 `npm prefix -g`，确认 npm 全局 bin 在当前 PATH。一个 shell 报“找不到命令”不能证明软件未安装。

1. 若绝对路径能找到 Node.js，直接用该路径验证版本；若只是当前 shell 的 PATH 未刷新，刷新 PATH 或启动新的 shell 后重新检查。只有确认 Node.js 不存在时才引导我从 https://nodejs.org 安装 LTS；版本低于 20 时停止并引导升级。不要在证据不足时运行 winget、安装器或后台安装进程。安装/升级后必须在新进程再次验证 `node --version` 和 `npm --version`。

2. Node.js >= 20 且 npm 可用后，先检查 `wjx --version`。若 wjx 已存在且版本 >= 0.4.9，并且 `wjx agent --help` 可用，跳过重复安装；若 wjx 缺失、版本过低或命令不可用，才执行 `npm install -g wjx-cli@latest`。npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；npm 退出码为 0 不等于安装完成，必须刷新 PATH（如有需要）并再次运行 `wjx --version`。每个命令都要读取自身的真实退出码，不要用 `head`/`tail` 管道的退出码代替。禁止运行 `wjx-cli --version`。确认版本达到 0.4.9 且 `wjx agent --help` 可用后，再执行 `wjx skill install --force`，并确认技能文件已落盘。

3. 建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。在本机终端运行 wjx init。需要 AgentToken 时请到 https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx 按用途创建。私有化部署用户请换成自己的站点域名。粘贴完整令牌原文，看到 **** 后按回车。不要在回复、日志或文件中回显完整 API Key 或令牌，勿要求我把凭据发到聊天里。

4. 企业版主账号需要 OpenAPI 时，从 https://www.wjx.cn/weixinlogin.aspx?redirecturl=%2Fnewwjx%2Fmanage%2Fuserinfo.aspx%3FshowApiKey%3D1 获取自己的 ApiKey。私有化部署用户将链接中的站点域名和 OpenAPI 地址设为自己的域名。

5. 用 `wjx doctor` 检查已配置的凭据。两种凭据都没配置时，两项均显示失败。只配置一种时，按实际用途验证该通道。已配置令牌时用 wjx agent capabilities 查看账号能力，优先展示 token.scope_names 中的中文功能名。

6. 用 `wjx survey list --format table` 做人工验收。表格只供人工查看，需要判断总数、分页或填写链接时读取 JSON。
```

需要从源码开发时，再克隆仓库并构建工作区：

```bash
git clone https://github.com/wjxcom/wjx-ai-kit.git
cd wjx-ai-kit
npm install
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-cli
```

建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。运行 `wjx init`，粘贴完整的令牌原文，看到 `****` 后按回车。格式有误可重新输入。若服务端确认令牌与默认 ApiKey 分属不同企业，CLI 会停止保存并提示如何更换。若已设置 `WJX_TOKEN`，当前终端优先使用环境变量。

## 创建和分析

Windows PowerShell 5.1 请用 `wjx survey jsonl-template --raw | Set-Content -Encoding UTF8 survey.jsonl` 保存模板，避免 `>` 写出 UTF-16 文件。

```bash
wjx survey jsonl-template --raw > survey.jsonl
wjx --dry-run survey create --file survey.jsonl
wjx response report --vid 12345
wjx response query --vid 12345 --page_size 50
```

兼容命令 `survey create` 通过 AgentToken 创建时默认保存草稿，自动切换到 ApiKey 也保留草稿。直接用 ApiKey 创建普通问卷时，省略 `--publish` 默认立即发布。先用 `--dry-run` 核对计划。

原生命令 `wjx agent survey create` 使用单个 JSON 对象，创建草稿。可用 `wjx reference agent` 离线查命令，用 `wjx agent capabilities` 联网查权限。详见 [CLI 参考](wjx-docs/reference/cli.md)。


## 开发

```bash
npm install
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-mcp-server
npm run build --workspace=wjx-cli
npm test --workspace=wjx-api-sdk
npm test --workspace=wjx-mcp-server
npm test --workspace=wjx-cli
```

完整文档请从 [文档总览](wjx-docs/index.md) 开始；需要浏览器打开的单页版本见 [wjx-kit.html](wjx-docs/wjx-kit.html)。

## 许可证

[MIT](LICENSE)
