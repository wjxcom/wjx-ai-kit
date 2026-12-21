# Contributing to wjx-ai-kit

感谢你对本项目的关注！以下指南将帮助你快速参与开发。

---

## 开发环境搭建

### 前置条件

- **Node.js >= 20**（推荐使用 [nvm](https://github.com/nvm-sh/nvm) 管理版本）
- **npm**（随 Node.js 一同安装）
- **Git**

### 初始化

```bash
git clone https://github.com/wjxcom/wjx-ai-kit.git
cd wjx-ai-kit
npm install
```

### 构建

构建顺序很重要 — **wjx-api-sdk 必须先构建**（其他两个包都依赖它）：

```bash
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-mcp-server
npm run build --workspace=wjx-cli
```

### 运行测试

```bash
npm test --workspace=wjx-api-sdk
npm test --workspace=wjx-mcp-server
npm test --workspace=wjx-cli
```

### Agent API 测试站验收

使用测试账号与专用测试问卷。记录 CLI 版本、测试站 manifest、命令的退出码和响应里的 `request_id`。先运行 CLI README 中的 PAT 只读测试，再按下表验收。涉及网页确认时，请执行人核对目标和预演结果后在网页完成确认。[PAT 只读测试用法](wjx-cli/README.md#开发)

以下测试站场景可以独立运行。在仓库根目录构建 CLI 后，将 `WJX_AGENT_BASE_URL` 设为测试站的 Agent API 地址，并只启用这次要验收的场景。未启用时，各测试文件只运行本地模拟服务。

| 场景 | 启用条件 | 命令与结果 |
|---|---|---|
| 草稿逻辑增量修改 | `WJX_AGENT_LOGIC_E2E=1`；通过 `WJX_TOKEN` 提供有 `survey:write` 权限的测试 PAT | `node --test wjx-cli/__tests__/agent-draft-logic-e2e.test.mjs`。每次新建一份草稿，不使用已有问卷。验证只修改一个显示目标、空模块不改变版本、旧版本预演被拒绝，并读回检查。结束后草稿保留，可按日志中的问卷编号人工清理。 |
| 草稿设置字段映射 | `WJX_AGENT_SETTINGS_E2E=1`；通过 `WJX_TOKEN` 提供有 `survey:write`、`survey:settings` 权限的测试 PAT | 同上。可以与逻辑验收一起运行，也可只开此开关单独验收。只修改新建草稿的时间字段，检查其他设置保持不变，并验证旧版本被拒绝。 |
| 最低 CLI 版本 | `WJX_AGENT_VERSION_E2E=1`；测试站已配置生效的非零最低版本，且不高于当前 CLI | `node --test wjx-cli/__tests__/agent-version-gate.test.mjs`。不需要 PAT。对同一个公开 manifest，当前 CLI 应读取成功，携带版本 `0.0.0` 的请求应返回 HTTP 400、`UPGRADE_REQUIRED`、与 manifest 一致的最低版本及升级命令。 |
| 答卷导入与备注 | `WJX_AGENT_IMPORT_E2E=1`；通过 `WJX_TOKEN` 提供有 `survey:write` 权限的测试 PAT | `node --test wjx-cli/__tests__/agent-import-notes-e2e.test.mjs`。只向本次创建的表单导入两份 CSV 答卷，读回备注并验证过期版本不生效，不发送短信；测试表单和答卷保留，可按日志中的编号人工清理。 |

| 场景 | 验收内容 |
|---|---|
| 令牌与通道 | PAT 只读测试已自动核对旧 `survey list`、`survey get`、`response count` 的通道、请求标识及与原生命令一致的读取结果。用 `init`、`whoami`、`doctor` 检查令牌权限，再分别配置 ApiKey、PAT、两种凭据及空配置，验证迁移对照表中的其他组合。OpenAPI 调用成功后只在 stderr 打印迁移提示。 |
| 问卷与题目 | 建草稿、读取内容、修改设置、发布、暂停，再用专用测试卷验证删除。为两道题设置显示条件，只提交其中一道的增量规则，读回确认另一道保持原样。用旧版本预演，确认冲突后没有写入或发布。 |
| 配额与报告 | 在测试卷用 `survey quota get` 取得版本，`quota set --validate-only` 核对变化，确认提交后再读取。选有答卷的题目，用 `survey report get` 分别读取逐题统计和交叉分析，与该题的站内报告核对。 |
| AI 主页与素材 | 创建主页草稿，修改后发布并读取版本。验证旧素材上传和 `asset upload`，核对上传登记返回的素材编号。用主题 CSS 上传场景核对主题文件名，在测试卷应用后用 `user ai-themes` 和问卷设置读回核对。 |
| 导入、备注与图片 | 使用独立表单和小份 CSV 验证导入预演与正式导入，对照答卷数。读取备注，再用指定测试答卷验证批量标注及版本冲突。图片生成用测试点数，取得任务号后查询任务状态。 |
| 发布与版本门控 | 运行 `npm run release:check --workspace=wjx-cli`。在配置了最低版本的测试站，用低版本客户端确认 `UPGRADE_REQUIRED` 包含最低版本和升级命令，再用满足版本要求的包完成同一读请求。 |

### 定期同步智能体 API 清单

CLI 内置清单包含部分基于 OpenAPI 实现的扩展，允许与站点的公开清单不同。发布时校验本地命令、协议和安装包，不需要访问线上清单。

1. 定期运行 `npm run agent-manifest:check --workspace=wjx-cli`。可用 `WJX_AGENT_BASE_URL` 选择站点。仅本地存在的操作会列出并保留。新增操作、共享定义变化或抓取失败时，检查返回非零。
2. 确认需要更新时运行 `npm run agent-manifest:sync --workspace=wjx-cli`，检查 `git diff -- wjx-cli/manifest/agent-api.json`。同步保留本地独有的操作和 schema，同名定义采用站点版本。复核共享字段对扩展的影响，新操作要补齐命令绑定。确需下线时单独检查引用并显式移除。
3. 运行 `npm test --workspace=wjx-cli`、`npm run docs:build`、`npm run docs:check` 和 `npm run release:check --workspace=wjx-cli`。定期同步不改变 `wjx agent mcp` 的启动行为。

---

## 项目结构

```
wjx-ai-kit/
├── wjx-api-sdk/       # 零依赖 TypeScript SDK（基础层）
├── wjx-mcp-server/    # MCP Server（依赖 SDK）
├── wjx-cli/           # CLI 命令行工具（依赖 SDK）
├── wjx-agents/        # Claude Code Agent 定义
├── wjx-skills/        # Agent Skill 文件
└── package.json       # npm workspaces 根配置
```

---

## 代码规范

### TypeScript

- **Strict 模式** — `tsconfig.json` 已启用 `"strict": true`
- **ESM-only** — `"type": "module"`，导入路径必须带 `.js` 后缀
- **Target** — ES2022，Module 为 NodeNext
- **Style** — 2 空格缩进、双引号、分号

### Commit 规范

遵循 [Conventional Commits](https://www.conventionalcommits.org/)：

```
<type>: <description>

# 常用 type:
# feat     — 新功能
# fix      — Bug 修复
# docs     — 文档变更
# test     — 测试相关
# refactor — 重构（无功能变更）
# chore    — 构建或辅助工具变更
```

### 测试

- 使用 Node.js 内置测试运行器（`node:test`），无需额外框架
- 测试文件使用 `.test.mjs` 扩展名（编译后的 JS）
- 新增功能必须有对应测试
- 提交前确保全部测试通过

---

## 贡献流程

### 1. 创建分支

```bash
git checkout master
git pull origin master
git checkout -b feat/your-feature-name
```

### 2. 开发与提交

确保代码通过构建和测试：

```bash
npm run build --workspace=<package-name>
npm test --workspace=<package-name>
```

### 3. 推送并创建 PR

```bash
git push origin feat/your-feature-name
```

在 GitHub 上创建 Pull Request，目标分支为 `master`。

---

## 新增功能指引

### SDK 新增 API 函数

1. 在 `wjx-api-sdk/src/modules/<module>/types.ts` 定义输入/输出类型
2. 在 `wjx-api-sdk/src/modules/<module>/client.ts` 实现函数
3. 在 `wjx-api-sdk/src/index.ts` 导出
4. 在 `__tests__/` 添加测试

### MCP Server 新增 Tool

1. 在 `wjx-mcp-server/src/modules/<module>/tools.ts` 使用 `server.registerTool()` 注册
2. 使用 Zod 定义 `inputSchema`
3. 使用 `toolResult()`/`toolError()` 统一返回格式
4. 在 `__tests__/` 添加测试
5. 更新 README 中的工具计数

### CLI 新增命令

1. 确认 SDK 函数已导出
2. 在 `wjx-cli/src/commands/<module>.ts` 中注册命令
3. 使用 `executeCommand()` 统一处理流程
4. 在 `__tests__/cli.test.mjs` 添加测试

---

## 需要帮助？

- 查看各包的 README 了解详细用法
- 查看 [MCP 架构文档](wjx-mcp-server/docs/architecture.md) 了解整体结构
- 提交 Issue 讨论新功能或报告问题
