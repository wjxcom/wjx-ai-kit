# CLI 快速开始

首次使用请按下方步骤安装、配置凭据和列出问卷。已有脚本请先看 [0.4.6 → 0.4.7 迁移指南](../migration.md)。

## 前置条件

- Node.js 20 或更高版本
- 建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。可在当前站点创建[个人访问令牌（AgentToken）](https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx)。

如果尚未安装 Node.js：Windows/macOS 可从 [Node.js 官方下载页](https://nodejs.org/) 安装 LTS 版本；macOS 也可使用 `brew install node@20`，Ubuntu/Debian 可按 NodeSource 的 Node 20 安装说明配置。安装后重新打开终端并运行 `node --version`，确认版本为 20 或更高。

## 安装与配置

当前源码版本为 `0.4.9`。请确认 npm 源已提供该版本。若安装后的版本偏低或缺少 `agent`，请按迁移指南从源码构建。

> 安装后命令名是 `wjx`。请用 `wjx --version` 和 `wjx agent --help` 检查，缺失或版本过低时运行 `npm install -g wjx-cli@latest`。确认版本达到 0.4.9 且帮助可用后，再执行 `wjx skill install --force`。若 `wjx init` 再次询问是否安装该技能，选择 `n`。

```bash
npm install -g wjx-cli@latest
wjx --version
wjx agent --help
wjx skill install --force
wjx init
wjx doctor
```

## 让 AI 自动完成安装

可以把下面整段提示发给 AI，凭据只在自己的终端输入。

```text
请帮我安装并配置问卷星 CLI（wjx-cli）：

0. 预检当前操作系统和 shell。检查 `node --version`、`npm --version`，并在命令可用时先检查 `wjx --version`。Windows 还要用 `Get-Command node,npm,wjx -ErrorAction SilentlyContinue`、`where.exe node`、`where.exe npm`、`where.exe wjx`，并检查 `C:\Program Files\nodejs\node.exe` 和 `%LOCALAPPDATA%\Programs\nodejs\node.exe`。同时记录 `npm prefix -g`，确认 npm 全局 bin 在当前 PATH。一个 shell 报“找不到命令”不能证明软件未安装。

1. 若绝对路径能找到 Node.js，直接用该路径验证版本；若只是当前 shell 的 PATH 未刷新，刷新 PATH 或启动新的 shell 后重新检查。只有确认 Node.js 不存在时才引导我从 https://nodejs.org 安装 LTS；版本低于 20 时停止并引导升级。不要在证据不足时运行 winget、安装器或后台安装进程。安装/升级后必须在新进程再次验证 `node --version` 和 `npm --version`。

2. Node.js >= 20 且 npm 可用后，先检查 `wjx --version`。若 wjx 已存在且版本 >= 0.4.9，并且 `wjx agent --help` 可用，跳过重复安装；若 wjx 缺失、版本过低或命令不可用，才执行 `npm install -g wjx-cli@latest`。npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；npm 退出码为 0 不等于安装完成，必须刷新 PATH（如有需要）并再次运行 `wjx --version`。每个命令都要读取自身的真实退出码，不要用 `head`/`tail` 管道的退出码代替。禁止运行 `wjx-cli --version`。确认版本达到 0.4.9 且 `wjx agent --help` 可用后，再执行 `wjx skill install --force`，并确认技能文件已落盘。

3. 建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。在本机终端运行 wjx init。需要 AgentToken 时请到 https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx 按用途创建。私有化部署用户请换成自己的站点域名。粘贴完整令牌原文，看到 **** 后按回车。不要在回复、日志或文件中回显完整 API Key 或令牌，勿要求我把凭据发到聊天里。

4. 所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。

5. 用 `wjx doctor` 检查已配置的凭据。两种凭据都没配置时，两项均显示失败。只配置一种时，按实际用途验证该通道。已配置令牌时用 wjx agent capabilities 查看账号能力，优先展示 token.scope_names 中的中文功能名。

6. 用 `wjx survey list --format table` 做人工验收。表格只供人工查看，需要判断总数、分页或填写链接时读取 JSON。
```

需要从源码开发时，才按仓库 README 构建并链接 CLI。

自动化环境可通过 `WJX_TOKEN` 配置 AgentToken。私有化部署用 `WJX_AGENT_BASE_URL` 指定智能体 API 地址。企业版主账号如需 OpenAPI，可另行配置自己的 `WJX_API_KEY` 和 `WJX_BASE_URL`。详见[认证与安全](../concepts/authentication.md)。

配置后列出问卷。使用 AgentToken 时还可以用 `wjx agent capabilities` 核对权限。

```bash
wjx survey list
```

返回成功且列表为空也表示请求成功。JSON 是默认输出格式，脚本中建议保留默认格式并用 `--format table` 仅用于人工查看。

## 第一个任务

用 JSONL 预演建卷。下面的 Bash 命令只生成模板并检查请求计划。请在空目录中操作，以免覆盖同名文件。

```bash
wjx survey jsonl-template --raw > survey.jsonl
# 编辑 survey.jsonl 后：
wjx --dry-run survey create --file survey.jsonl
```

Windows PowerShell 5.1 的 `>` 会写出 UTF-16 文件。请用以下方式把中文模板保存为 UTF-8。

```powershell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
wjx survey jsonl-template --raw | Set-Content -Encoding UTF8 survey.jsonl
wjx --dry-run survey create --file survey.jsonl
```

兼容命令 `survey create` 通过 AgentToken 创建时默认保存草稿，自动切换到 ApiKey 也保留草稿。直接用 ApiKey 创建普通问卷时，省略 `--publish` 默认立即发布。先用 `--dry-run` 核对计划。

使用原生命令 `wjx agent survey create` 时，请改用完整 JSON 对象。命令的完整选项见 [CLI 命令参考](../reference/cli.md)；按目标操作见 [创建问卷](../tasks/create-survey.md)。

创建请求会携带当前 CLI 名称和版本。若服务端以结构化信号要求升级，CLI 会返回 `UPGRADE_REQUIRED`；服务端提供最低版本或升级命令时，`error.hint` 才会包含对应信息。低于 `0.4.1` 的旧 CLI 需要先更新后再创建。

创建成功后可用 `wjx survey preview-url --sid <sid>` 生成答卷人填写/预览链接；只有没有 `sid` 时才使用正整数 `vid`，编辑链接仍使用 `wjx survey url --mode edit --activity <vid>`。

## Windows 提示

PowerShell、macOS 和 Linux 都支持 CLI。跨平台脚本使用 `wjx ...` 命令和 `--file`，不要复制只适用于 Bash 的 `export`、`$(...)` 或 `for ...; do` 片段。
