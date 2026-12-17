# CLI 快速开始

本页只完成一条可验证路径：安装、配置凭据、列出问卷。

## 前置条件

- Node.js 20 或更高版本
- 当前账号的[个人访问令牌（AgentToken）](https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx)。请在自己的站点按用途创建，私有化部署需使用本企业的域名。

如果尚未安装 Node.js：Windows/macOS 可从 [Node.js 官方下载页](https://nodejs.org/) 安装 LTS 版本；macOS 也可使用 `brew install node@20`，Ubuntu/Debian 可按 NodeSource 的 Node 20 安装说明配置。安装后重新打开终端并运行 `node --version`，确认版本为 20 或更高。

## 安装与配置

当前源码版本为 `0.4.7`。发布到 npm 后，registry 的 `latest` 将指向 `0.4.7`。直接安装：

> 通过 AI 安装并启用 wjx-cli：先执行 `npm install -g wjx-cli@latest`，成功后再执行 `wjx skill install --force`；安装后命令名是 `wjx`，请用 `wjx --version` 验证，不要运行 `wjx-cli --version`。

```bash
npm install -g wjx-cli@latest
wjx skill install --force
wjx agent login
wjx agent capabilities
```

## 让 AI 自动完成安装

可以把下面整段提示发给 AI，凭据只在自己的终端输入。

```text
请帮我安装并配置问卷星 CLI（wjx-cli）：

0. 预检当前操作系统和 shell。检查 `node --version`、`npm --version`，并在命令可用时先检查 `wjx --version`。Windows 还要用 `Get-Command node,npm,wjx -ErrorAction SilentlyContinue`、`where.exe node`、`where.exe npm`、`where.exe wjx`，并检查 `C:\Program Files\nodejs\node.exe` 和 `%LOCALAPPDATA%\Programs\nodejs\node.exe`。同时记录 `npm prefix -g`，确认 npm 全局 bin 在当前 PATH。一个 shell 报“找不到命令”不能证明软件未安装。

1. 若绝对路径能找到 Node.js，直接用该路径验证版本；若只是当前 shell 的 PATH 未刷新，刷新 PATH 或启动新的 shell 后重新检查。只有确认 Node.js 不存在时才引导我从 https://nodejs.org 安装 LTS；版本低于 20 时停止并引导升级。不要在证据不足时运行 winget、安装器或后台安装进程。安装/升级后必须在新进程再次验证 `node --version` 和 `npm --version`。

2. Node.js >= 20 且 npm 可用后，先检查 `wjx --version`。若 wjx 已存在且版本 >= 0.4.1，跳过重复安装；若 wjx 缺失、版本过低或执行失败，才执行 `npm install -g wjx-cli@latest`。npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；npm 退出码为 0 不等于安装完成，必须刷新 PATH（如有需要）并再次运行 `wjx --version`。每个命令都要读取自身的真实退出码，不要用 `head`/`tail` 管道的退出码代替。禁止运行 `wjx-cli --version`。确认 CLI 可执行后，再执行 `wjx skill install --force`，并确认技能文件已落盘。

3. 请先检查 wjx doctor 报告的个人令牌状态。如果没有自己的 AgentToken，引导我到 https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx 创建。私有化部署用户请换成自己的站点域名。让我在本机终端运行 wjx agent login 输入令牌。不要在回复、日志或文件中回显完整 API Key 或令牌。

4. 所有账号都优先使用自己的 AgentToken。只有确认当前操作者是主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由主账号本人执行。

5. 运行 `wjx agent capabilities` 核实当前账号能力。AgentToken 和 ApiKey 的权限相互独立，调整一方的授权不会改变另一方的权限，也不能从一方的授权推断另一方能否执行操作。

6. 最后用 `wjx agent survey list` 验证问卷列表读取。旧命令 `wjx survey list --format table` 可用于人工验收，不能用表格推断总数、分页或填写链接。
```

需要从源码开发时，才按仓库 README 构建并链接 CLI。

自动化环境可通过 `WJX_TOKEN` 配置 AgentToken。私有化部署用 `WJX_AGENT_BASE_URL` 指定智能体 API 地址。主账号如需 OpenAPI，可另行配置自己的 `WJX_API_KEY` 和 `WJX_BASE_URL`。详见[认证与安全](../concepts/authentication.md)。

配置后可运行以下命令检查连接和列表。

```bash
wjx doctor
wjx agent survey list
```

看到真实问卷列表即配置成功。JSON 是默认输出格式，脚本中建议保留默认格式并用 `--format table` 仅用于人工查看。

## 第一个任务

用 JSONL 创建问卷（推荐路径）：

```bash
wjx survey jsonl-template --raw > survey.jsonl
# 编辑 survey.jsonl 后：
wjx survey create --file survey.jsonl --publish
```

命令的完整选项见 [CLI 命令参考](../reference/cli.md)；按目标操作见 [创建问卷](../tasks/create-survey.md)。

创建请求会携带当前 CLI 名称和版本。若服务端以结构化信号要求升级，CLI 会返回 `UPGRADE_REQUIRED`；服务端提供最低版本或升级命令时，`error.hint` 才会包含对应信息。低于 `0.4.1` 的旧 CLI 需要先更新后再创建。

创建成功后可用 `wjx survey preview-url --sid <sid>` 生成答卷人填写/预览链接；只有没有 `sid` 时才使用正整数 `vid`，编辑链接仍使用 `wjx survey url --mode edit --activity <vid>`。

## Windows 提示

PowerShell、macOS 和 Linux 都支持 CLI。跨平台脚本使用 `wjx ...` 命令和 `--file`，不要复制只适用于 Bash 的 `export`、`$(...)` 或 `for ...; do` 片段。
