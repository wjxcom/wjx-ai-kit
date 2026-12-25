# 认证与安全

## CLI 和账号权限

建议企业版主账号同时配置 AgentToken 和 ApiKey，两者必须属于同一企业。只用智能体 API 时可仅配 AgentToken，只用 OpenAPI 时可仅配 ApiKey。子账号、免费版和专业版只能配置自己的 AgentToken。运行 `wjx init`，粘贴完整的令牌原文，看到 `****` 后按回车。格式有误可重新输入，通过验证后立即保存。若已设置 `WJX_TOKEN`，当前终端优先使用环境变量。

`wjx doctor` 在两种凭据都没配置时把两项都标为失败。已配置令牌时，`wjx agent capabilities` 返回的 `data.token.scope_names` 按顺序列出中文功能名，如“创建和编辑问卷”。脚本仍可读取原始权限标识 `data.token.scopes`。

`wjx init` 和 `wjx agent login` 保存令牌前，会用已配置的 ApiKey 查询一次，确认两者属于同一企业。不属于同一企业时不保存，并说明 ApiKey 的来源。换成另一企业时，用 `wjx init --token <令牌> --api-key <ApiKey>` 同时更换两项，也可以运行 `wjx init`，按提示接着输入令牌所属企业的 ApiKey。命令执行时服务端也会核对，不一致则拒绝并返回 `COMPANY_MISMATCH`。单次命令显式传入 `--api-key` 或 `--profile` 时，以传入的凭据为准，不做核对。

所有账号都优先使用自己的 AgentToken。只有确认当前操作者是主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由主账号本人执行。

用 `wjx agent login` 配置个人访问令牌（AgentToken），自动化环境可使用 `WJX_TOKEN`。`wjx agent capabilities` 查询当前账号和令牌的能力。AgentToken 和 ApiKey 的权限相互独立，调整一方的授权不会改变另一方的权限，也不能从一方的授权推断另一方能否执行操作。例如，令牌没有管理问卷的权限，并不能说明主账号的 ApiKey 是否获准修改问卷。

`wjx survey list`、`wjx survey get`、`wjx response count` 等兼容命令会自动选用凭据。JSON 结果中的 `channel` 为 `agent_api` 时使用了 AgentToken，为 `openapi` 时已切换到 ApiKey。`wjx agent` 指定智能体 API，`wjx api` 指定 OpenAPI。仅配置 ApiKey 的主账号仍可调用 OpenAPI。

主账号用 `wjx account` 管理子账号时，`--subuser` 指定管理对象。账号身份尚未确认时，不能根据本地是否已有 ApiKey 推断操作者是主账号。写入超时、断线或结果不确定时，先查询实际状态，不要换凭据重复提交。

## SDK 和本地 MCP

个人令牌可配合 `wjx agent mcp` 使用。使用 OpenAPI 的 SDK 或 `wjx-mcp-server` 时，企业版主账号在本机配置 `WJX_API_KEY`，SDK 也接受显式传入的凭据。请勿把凭据提交到 Git、写入示例日志或发送到聊天中。

## MCP HTTP

HTTP transport 有两个独立的凭据边界：

- `MCP_AUTH_TOKEN` 只保护 MCP `/mcp` 入口。客户端发送 `Authorization: Bearer <MCP_AUTH_TOKEN>`，服务端用常量时间比较校验访问权限。
- 问卷星上游 API 使用 `WJX_API_KEY`（或嵌入式调用传入的 `upstreamApiKey`）。单租户模式下它是进程级配置，和 transport gate 可以是不同值。
- 启用 `MCP_TENANT_MODE=1` 后，每个请求必须携带自己的 `X-WJX-API-Key`；它会绑定到该请求及其 MCP session，不能回退到进程级 `WJX_API_KEY`。
- 只有显式设置 `MCP_LEGACY_BEARER_API_KEY=1`，才允许把 Bearer token 兼作问卷星 API Key。未设置时，单租户保留旧版兼容回退；tenant 模式默认关闭该回退。

```bash
MCP_TRANSPORT=http \
MCP_AUTH_TOKEN="独立的 HTTP 访问令牌" \
WJX_API_KEY="你的问卷星 API Key" \
PORT=3000 \
npm start --workspace=wjx-mcp-server
```

多租户示例：

```bash
MCP_TRANSPORT=http \
MCP_TENANT_MODE=1 \
MCP_AUTH_TOKEN="独立的 HTTP 访问令牌" \
PORT=3000 \
npm start --workspace=wjx-mcp-server
```

请求 `/mcp` 时同时发送 `Authorization: Bearer <MCP_AUTH_TOKEN>` 和 `X-WJX-API-Key: <tenant-key>`。`/health` 不要求 Bearer，适合健康探针；生产环境仍应使用 HTTPS、反向代理、网络白名单和密钥管理，避免把任何密钥放入 URL、日志、镜像层或提交内容。
