# Changelog

## [0.4.9] - 2026-12-23

- 切换通道前若账号核验失败，保留智能体 API 的原始错误和请求编号。
- 只有企业版主账号能使用 ApiKey，免费版和专业版改为提示使用 AgentToken 或升级，不再给出 ApiKey 获取链接。
- 在支持企业核对的站点，配置默认凭据时拒绝跨企业组合，自动切换到 ApiKey 时由服务端再次核对。同时更换两项时，令牌写入失败会回滚 ApiKey。
- 自动切换到 ApiKey 后仍失败时，错误中保留智能体 API 拒绝的原因（`agent_error`）。
- 避免认证路由在不满足条件时自动切换到 ApiKey。
- SDK、MCP Server 与 CLI 的包版本统一为 `0.4.9`。

## [0.4.8] - 2026-12-21

- CLI 修复图片导入预览中的签名链接泄露，预览隐藏敏感链接，同时保留实际请求所需的完整 URL。
- 补齐 49 项智能体操作、复杂建卷流程和故障恢复验收测试，并完善发布产物检查。
- 修正双通道写入与读回校验，补齐发布确认、选填题和改分核验。
- SDK、MCP Server 与 CLI 的包版本统一为 `0.4.8`。

## [0.4.7]

- [CLI 0.4.6 → 0.4.7 升级与回退](wjx-docs/migration.md)。兼容命令优先用个人令牌，直接用 ApiKey 建普通问卷与用令牌建草稿的默认发布行为不同。
- `wjx agent` 支持问卷内容与逻辑、配额、来源、统计分析、答卷导入和备注、AI 主页、点数、素材与企业设置。`wjx reference agent` 和 `wjx schema` 可离线查命令和结构。
- 新增 `wjx agent mcp` 本地服务与 Cursor 配置导出。原独立 MCP 服务继续使用 OpenAPI。
- 补齐发布前确认、写入结果未知时的处理、预演脱敏和读回校验。脚本迁移时请核对输出流、退出码和实际业务字段。
- 修复 Windows 上安装 Skill 时因目录被短暂占用而失败的问题。
- SDK、MCP Server 与 CLI 的包版本统一为 `0.4.7`。

## [0.4.6] - 2026-11-11

- SDK、CLI、MCP Server 版本统一为 `0.4.6`。
- 创建和修改统一使用 Survey JSON，按需附加 dsl.logic；DSL 转换为原生 XML 逻辑，冲突时优先。
- 新增 updateSurveyByJson、survey update、update_survey_by_json；问卷逻辑随 Survey JSON 的可选 dsl.logic 提交并转换为 XML 原生逻辑。
- 修复 DSL 分页随机、矩阵更新读回核验和答案引用，补齐相关回归覆盖。
- 升级 MCP SDK、Zod 及其 HTTP 传递依赖，修复发布前依赖审计发现的已知漏洞。
- 修复 Node 20/22 CI 的 YAML 配置，并将 Agent contract、JSONL 能力元数据的源码一致性检查纳入发布门禁。
- 统一文档生成和校验的跨平台换行处理，避免 Windows 与 Linux 的 HTML 产物不一致，并增加生成确定性、只读校验和过期内容检测的回归测试。
- 修复自更新和 PPT 协议测试的跨平台夹具，使 Windows、Linux 均使用隔离替身，并验证 dry-run 不调用 npm。

本项目使用 [Conventional Commits](https://www.conventionalcommits.org/) 规范。

各包的详细变更记录请参阅：

- [wjx-api-sdk CHANGELOG](wjx-api-sdk/CHANGELOG.md)
- [wjx-mcp-server CHANGELOG](wjx-mcp-server/CHANGELOG.md)
- [wjx-cli CHANGELOG](wjx-cli/CHANGELOG.md)

---

## [0.4.5] - 2026-09-14

- 统一 `wjx-api-sdk`、`wjx-mcp-server` 和 `wjx-cli` 的版本与工作区依赖至 `0.4.5`。
- 强化 XML DSL v1 的结构与题目语义校验，收紧 gapfill 占位符规范化，并在 SDK、CLI、MCP 创建链路中统一可创建问卷类型和更新字段。
- 同步 DSL 文档、Skill 镜像、发布产物与回归测试，减少导出、校验和创建流程之间的语义偏差。

## [0.4.4] - 2026-09-07

### Changed

- Made AI PPT output use fixed, paginated slides by default.
- Added draft AI homepage source retrieval for in-place updates.
- Prevented AI homepage creation from creating or linking surveys.
- Rejected AI homepage type conversion without replacing or deleting the original page.

## [0.4.3] - 2026-09-04

### Changed

- Unified the three workspace package versions at `0.4.3`.
- Hardened AI homepage validation across SDK, CLI, and MCP.

## [0.4.2] - 2026-09-02

### Security

- 升级 MCP 运行时依赖链中的 Hono、Express、`qs`、`fast-uri`、`ip-address` 等 12 个包，解决 Dependabot/npm audit 报告的漏洞路径。

### Infrastructure

- 三个工作区包统一使用 `0.4.2`，继续按 SDK → MCP Server → CLI 顺序发布。
- CI 增加完整 `npm audit` 门禁，并启用每周 Dependabot 扫描。

---

## [0.4.1] - 2026-09-02

### 已发布

- 三个工作区包统一使用 `0.4.1`，已按 SDK → MCP Server → CLI 顺序发布到 npm，registry 的 `latest` 均指向 `0.4.1`。
- 延续 `0.4.0` 的 JSONL-only 创建接口清理和统一输出协议。
- 明确 SDK 基础层、CLI 主入口与 MCP 核心业务子集的边界；新增能力矩阵和文档/消费者一致性门禁。
- CLI 增加 `survey preview-url`；MCP 核心业务子集包含 `count_responses`、`build_submit_template` 和 `decode_push_payload`。

---

## [0.4.0] - 2026-08-30

### 统一发布

- `wjx-api-sdk@0.4.0`、`wjx-mcp-server@0.4.0`、`wjx-cli@0.4.0` 曾按 SDK → MCP Server → CLI 顺序发布；该版本现已废弃。
- 问卷创建统一使用 action `1000106` 的 JSONL 链路，题目逻辑通过可选 dsl.logic 提交。
- CLI、SDK、MCP Server 的题型、协议和下游 Skill/Agent 文档已同步。

---

## [0.1.0] - 2026-04-06

### 首次开源发布

- **wjx-api-sdk@0.1.6** — 零依赖 TypeScript SDK（50+ 函数、70+ 类型）
- **wjx-mcp-server@0.1.5** — MCP Server（57 tools / 8 resources / 19 prompts）
- **wjx-cli@0.1.13** — CLI 命令行工具（69 子命令）
- 2 个 Agent 定义（wjx-mcp-expert、wjx-cli-expert）
- 2 套 Skill（wjx-mcp-use、wjx-cli-use）
- 7 篇使用文档 + 9 篇 AI 工具配置指南
- 完整开源基础设施（MIT 许可证、贡献指南、行为准则、安全策略）
