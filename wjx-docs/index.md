# wjx-ai-kit 文档

wjx-ai-kit 以 SDK 作为共享业务基础层，并通过 CLI 和 MCP Server 提供两种使用入口。文档按用户目标组织：先选择入口，再按任务完成工作，最后查阅协议与运维参考。

从旧版 CLI 升级，请先看 [0.4.6 → 0.4.7 迁移指南](migration.md)，重点核对凭据、发布行为与脚本输出。

## 先选择入口

| 你的场景 | 推荐入口 | 原因 |
| --- | --- | --- |
| 终端、脚本、CI，或不确定 AI 是否支持 MCP | [CLI 快速开始](start/cli.md) | 默认入口，任何能执行 shell 的客户端都能用 |
| Claude Desktop、Claude Code、Cursor 等原生 MCP 客户端 | [MCP 快速开始](start/mcp.md) | 选择个人令牌本地服务或独立 OpenAPI 服务 |
| 在 Node.js/TypeScript 应用中集成 | [SDK 快速开始](start/sdk.md) | 类型安全的程序化调用 |
| 让 Claude Code 自动遵循问卷业务流程 | [Claude Code 集成](integrations/claude-code.md) | CLI/MCP 之上的 Agent 与 Skill 工作流 |

CLI 是默认入口并提供完整工作站能力；独立 MCP Server 提供核心业务子集；SDK 面向 Node.js/TypeScript 程序化集成。初始化、诊断、profile、补全、参考/schema、更新和 Skill 安装保持 CLI-only。完整差异见仓库 [能力矩阵](../capabilities/capability-matrix.json)。

## 常见目标

- [创建问卷](tasks/create-survey.md)
- [创建和更新 AI 主页](tasks/ai-page-api-integration.md)
- [分析答卷](tasks/analyze-responses.md)
- [导出答卷](tasks/export-responses.md)
- [配置 AI 客户端](tasks/configure-client.md)

## 能力边界

CLI 提供 **{{CLI_COMMAND_COUNT}} 个叶子命令**。独立 `wjx-mcp-server` 提供 **{{MCP_TOOL_COUNT}} 个 Tool**、**{{MCP_RESOURCE_COUNT}} 个 Resource** 和 **{{MCP_PROMPT_COUNT}} 个 Prompt**。SDK 的公开导出见 [SDK API 参考](reference/sdk.md)。

CLI 内置 {{AGENT_OPERATION_COUNT}} 项智能体操作，包含部分基于 OpenAPI 实现的扩展，定期与站点清单同步。使用 `wjx reference agent` 离线查本地支持范围，使用 `wjx agent capabilities` 联网查权限。`wjx agent mcp` 的实际工具以客户端发现结果为准。

原生 `wjx agent survey create` 提交一个完整 JSON 对象。兼容命令和 OpenAPI 创建及整卷修改使用 Survey JSON（JSONL），按需附加 `dsl.logic`，由服务端转换成 XML 原生逻辑。格式与流程见[题目关联逻辑](reference/wjx-xml-dsl-v1.md)。


## 相关链接

- [GitHub 仓库](https://github.com/wjxcom/wjx-ai-kit)
- [创建自己的 AgentToken](https://www.wjx.cn/NewWjx/manage/AgentTokens.aspx)
- [企业版主账号获取 OpenAPI 的 ApiKey](https://www.wjx.cn/weixinlogin.aspx?redirecturl=%2Fnewwjx%2Fmanage%2Fuserinfo.aspx%3FshowApiKey%3D1)
- [变更记录](changelog.md) · [迁移指南](migration.md)
