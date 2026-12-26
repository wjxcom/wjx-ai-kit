# wjx-cli-expert

问卷星 CLI 专家子 Agent —— 通过 `wjx` 命令行工具完成问卷创建、数据回收、分析等全部操作。

## 设计理念

本 Agent 遵循**渐进式披露**原则：

1. **Agent 定义（`wjx-cli-expert.md`）** — 职责、工作原则和安全规范
2. **Skill（`skills/wjx-cli-use/SKILL.md`）** — 命令总览、核心工作流和 Agent 行为规则
3. **References（`skills/wjx-cli-use/references/`）** — 详细参数，按需加载

Agent 不重复 Skill 中的命令参数内容，而是在需要时读取对应的 reference 文件。

## 与 wjx-mcp-expert 的区别

| | wjx-mcp-expert | wjx-cli-expert |
|---|---|---|
| **交互方式** | MCP 工具调用 | `wjx` 命令行执行 |
| **适用场景** | 支持 MCP 的 AI 客户端 | 任意终端 / CI / 通用 Agent |
| **依赖** | wjx-mcp-server 运行中 | `wjx-cli >= 0.4.9` |

## 前置条件

### 一键安装（推荐）

从 npm 安装后，用 `wjx init --help` 和 `wjx agent --help` 确认当前版本支持的凭据和命令。

> 安装后命令名是 `wjx`。请用 `wjx --version` 和 `wjx agent --help` 检查，缺失或版本过低时运行 `npm install -g wjx-cli@latest`。确认版本达到 0.4.9 且帮助可用后，再执行 `wjx skill install --force`。若 `wjx init` 再次询问是否安装该技能，选择 `n`。

```bash
npm install -g wjx-cli@latest
wjx --version
wjx agent --help
wjx skill install --force
wjx init
wjx doctor
```

让 AI 协助安装时，可发送下面的任务提示。用户在本机配置目标通道的凭据，然后验证连接。

```text
请帮我安装并配置问卷星 CLI（wjx-cli）：

0. 预检当前操作系统和 shell。检查 `node --version`、`npm --version`，并在命令可用时先检查 `wjx --version`。Windows 还要用 `Get-Command node,npm,wjx -ErrorAction SilentlyContinue`、`where.exe node`、`where.exe npm`、`where.exe wjx`，并检查 `C:\Program Files\nodejs\node.exe` 和 `%LOCALAPPDATA%\Programs\nodejs\node.exe`。同时记录 `npm prefix -g`，确认 npm 全局 bin 在当前 PATH。一个 shell 报“找不到命令”不能证明软件未安装。

1. 若绝对路径能找到 Node.js，直接用该路径验证版本；若只是当前 shell 的 PATH 未刷新，刷新 PATH 或启动新的 shell 后重新检查。只有确认 Node.js 不存在时才引导我从 https://nodejs.org 安装 LTS；版本低于 20 时停止并引导升级。不要在证据不足时运行 winget、安装器或后台安装进程。安装/升级后必须在新进程再次验证 `node --version` 和 `npm --version`。

2. Node.js >= 20 且 npm 可用后，先检查 `wjx --version`。若 wjx 已存在且版本 >= 0.4.9，并且 `wjx agent --help` 可用，跳过重复安装；若 wjx 缺失、版本过低或命令不可用，才执行 `npm install -g wjx-cli@latest`。npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；npm 退出码为 0 不等于安装完成，必须刷新 PATH（如有需要）并再次运行 `wjx --version`。每个命令都要读取自身的真实退出码，不要用 `head`/`tail` 管道的退出码代替。禁止运行 `wjx-cli --version`。确认版本达到 0.4.9 且 `wjx agent --help` 可用后，再执行 `wjx skill install --force`，并确认技能文件已落盘。

3. 建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。在本机终端运行 wjx init。需要 AgentToken 时请到 https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx 按用途创建。私有化部署用户请换成自己的站点域名。粘贴完整令牌原文，看到 **** 后按回车。不要在回复、日志或文件中回显完整 API Key 或令牌，勿要求我把凭据发到聊天里。

4. 所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。AgentToken 和 ApiKey 的权限相互独立，调整一方的授权不会改变另一方的权限，也不能从一方的授权推断另一方能否执行操作。不要在回复、日志或文件中回显完整 API Key 或令牌。

5. 用 `wjx doctor` 检查已配置的凭据。两种凭据都没配置时，两项均显示失败。只配置一种时，按实际用途验证该通道。已配置令牌时用 wjx agent capabilities 查看账号能力，优先展示 token.scope_names 中的中文功能名。

6. 人工验收用 wjx agent survey list，旧命令可用 `wjx survey list --format table`。统计总数和分页时读取 JSON。写入超时、断线或结果不确定时，先查询实际状态，不要换凭据重复提交。
```

从源码开发时才执行下面的构建命令：

```bash
git clone https://github.com/wjxcom/wjx-ai-kit.git
cd wjx-ai-kit
npm install
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-cli
npm link ./wjx-cli
```

构建完成后，用 `wjx init` 配置目标通道的凭据，再运行 `wjx skill install` 安装 Agent 和 Skill。

`skill install` 会自动完成：
- 创建 `.claude/agents/wjx-cli-expert.md`（Agent 定义）
- 复制 `skills/wjx-cli-use/`（通用 Skill 目录）
- 同步 `.claude/skills/wjx-cli-use/`（Claude Code 自动发现的 Skill 镜像）

### 手动安装

如果无法使用 npm，可下载 [wjx-cli-use-skill-latest.zip](https://pubdz.paperol.cn/wjx-ai-kit/skills/wjx-cli-use-skill-latest.zip)，解压后将 `wjx-cli-use` 目录放到项目根目录的 `skills/` 下，并将 `wjx-cli-expert.md` 复制到 `.claude/agents/`；使用 Claude Code 时还应将同一目录同步到 `.claude/skills/wjx-cli-use/`。

> **注意：** Agent 通过相对路径 `skills/wjx-cli-use/` 引用 Skill 文件，因此 `skills/` 目录必须位于项目根目录下。

## 使用方式

### 方式一：Claude Code 中委派

```
请使用 wjx-cli-expert Agent 帮我创建一份客户满意度调查问卷
```

### 方式二：命令行直接指定

```bash
claude --agent wjx-cli-expert "创建一份英语考试问卷，包含单选、多选、判断和填空题"
```

### 方式三：团队协作

```
创建一个团队，让 wjx-cli-expert agent 负责问卷操作，我来审核内容。
```

## 典型场景

**创建考试问卷：**
子 Agent 按本机 `wjx agent survey create --help` 准备问卷 JSON，创建草稿并返回服务端给出的预览链接。使用旧版 OpenAPI 时，按 `references/question-types.md` 准备 JSONL 并用 `wjx survey create --file survey.jsonl` 创建。

**分析问卷数据：**
`response report` 概览 → `response query` 明细 → `analytics nps/csat` 计算 → `analytics anomalies` 检测异常

**批量导入通讯录：**
读取数据文件 → 查阅 `references/contacts-commands.md` 确认参数 → `contacts add` 导入 → `contacts query` 验证

## 文件说明

```
wjx-cli-expert/
├── README.md              ← 本文件
└── wjx-cli-expert.md      ← Agent 定义（复制到 .claude/agents/ 使用）
```
