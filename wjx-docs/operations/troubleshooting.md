# 故障排查

## `wjx doctor` 失败

先运行 `wjx doctor` 检查配置，再用 `wjx agent capabilities` 查看当前账号的能力。令牌过期时在本机运行 `wjx agent login`。企业版主账号需要 OpenAPI 时，单独检查自己的 `WJX_API_KEY` 和 `WJX_BASE_URL`。子账号只使用自己的 AgentToken。私有化部署请核对 `WJX_AGENT_BASE_URL`。写入超时、断线或结果不确定时，先查询实际状态，不要换凭据重复提交。

## 升级后缺少 agent 或读到了其他账号

用 `wjx --version` 和 `wjx agent --help` 确认实际执行的是 0.4.9 或更新版本。Windows 用 `where.exe wjx`，macOS/Linux 用 `type -a wjx` 检查多个安装路径。核对 `WJX_TOKEN` 和 `WJX_AGENT_TOKEN_PATH` 的来源，`wjx agent logout` 不清除环境变量。`--profile` 只切换 OpenAPI，参见[配置参考](../reference/config.md)。

## 企业不匹配或自动切换失败

`wjx agent login` 在 stdout 返回 `code: "COMPANY_MISMATCH"`，其他命令在 stderr 返回 `error.code: "AUTH_ERROR"` 和 `error.reason: "COMPANY_MISMATCH"`。用 `wjx whoami` 查看 `agent_token.source`、`api_key.source` 与各自的 `status`。令牌有效时，即使 ApiKey 检查失败，`whoami` 也可能成功退出。

核对来源后，由凭据持有人决定更换哪一项，按[认证与安全](../concepts/authentication.md)更新，再运行 `wjx doctor`。不要通过指定其他 profile 绕过错误。兼容命令切换到 OpenAPI 后仍失败时，`error.agent_error` 保留第一次拒绝的原因和请求编号。先检查两次错误，再决定如何处理。

## 原生业务命令返回非零

先解析 stdout 的 JSON，保留 `request_id` 和返回的 `error_id`，分享日志前移除令牌、确认链接和签名地址。

| 退出码 | 下一步 |
| --- | --- |
| 1 | 检查 `code` 和 `next_actions`。`CONFIRMATION_REQUIRED` 需要用户按网页提示确认，`--yes` 仅处理本地确认 |
| 2 | 用 `wjx schema agent.survey.create` 等对应命令核对请求，修正输入 |
| 3 | 检查站点、当前账号和令牌权限，按需重新登录 |
| 4 | 按 `retry_after_seconds` 和返回指引处理。相同的幂等请求复用原键 |
| 5 | `write_state=unknown`，先读回问卷或核对答卷数，禁止自动重发或更换通道重试 |

## MCP 没有工具

检查客户端配置 JSON、构建路径和 stderr 日志；完全重启客户端。完成 initialize 后查看 `tools/list`。`wjx agent mcp` 使用 `capabilities_get` 和 `survey_list`，独立 `wjx-mcp-server` 使用 `list_surveys`。Cursor 找不到命令时，先用 `wjx agent mcp --cursor-config` 更新路径，再重载。内置清单包含扩展，工具数和站点清单可能不同。

## HTTP 返回 401

先区分两类凭据：

- `Authorization: Bearer` 必须与 `MCP_AUTH_TOKEN` 完全一致（如果服务端配置了 gate）。
- 单租户还要确认服务端配置了正确的 `WJX_API_KEY`；它不必与 `MCP_AUTH_TOKEN` 相同。
- `MCP_TENANT_MODE=1` 时，当前请求必须带 `X-WJX-API-Key`。服务端不会使用另一个租户的进程级 key；检查代理是否转发了该请求头，并为每个新 session 重新建立凭据上下文。
- 缺少上游 ApiKey 时，单租户默认回退到 Bearer，多租户默认关闭回退。设 `MCP_LEGACY_BEARER_API_KEY=0` 可关闭兼容回退。修改环境变量后重启 MCP Server。

`GET /health` 不需要 Bearer；它返回 200 只能说明 HTTP 进程存活，不能证明上游 API 凭据有效。

## 参数报错

运行 `wjx <command> --help`；CLI 当前使用 `--completely`、`--file_name`、`--file`、`--suffix`、`--jid` 等参数。旧文档中的同义参数已移除。
