# 配置项参考

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `WJX_TOKEN` | 无 | 当前账号的 AgentToken，优先于本机保存的个人令牌 |
| `WJX_AGENT_TOKEN_PATH` | `~/.wjx-agent-token` | `wjx agent login` 保存、读取和注销时使用的文件 |
| `WJX_AGENT_TIMEOUT_MS` | `65000` | 智能体 API 单次请求超时，单位毫秒，整数范围 1–600000 |
| `WJX_AGENT_BASE_URL` | `https://agent-api.wjx.cn` | 智能体 API 站点地址，私有化部署使用自己的域名 |
| `WJX_API_KEY` | 无 | 企业版主账号调用 OpenAPI 的独立凭据，免费版、专业版及子账号只使用个人令牌 |
| `WJX_CREDENTIAL_<REF>` | 无 | 命名 profile 的凭据；`<REF>` 对应 `profiles.json` 中的 `credentialRef` |
| `WJX_CONFIG_PATH` | `~/.wjxrc` | 企业版主账号的默认 OpenAPI 配置文件，含 ApiKey 和可选部署信息。个人令牌单独保存 |
| `WJX_PROFILES_PATH` | `~/.wjx/profiles.json` | CLI 命名 profile 配置文件路径 |
| `WJX_CORP_ID` | 无 | 企业通讯录相关操作 |
| `WJX_BASE_URL` | `https://www.wjx.cn` | 私有化部署基础地址 |
| `MCP_TRANSPORT` | `stdio` | MCP 传输模式；也可用 `--http` |
| `PORT` | `3000` | HTTP 模式端口 |
| `MCP_AUTH_TOKEN` | 无 | HTTP 单租户 Bearer gate |
| `MCP_TENANT_MODE` | `0` | 设置为 `1` 后要求每个请求使用 `X-WJX-API-Key`，不回退进程级 API Key |
| `MCP_LEGACY_BEARER_API_KEY` | 单租户开启，多租户关闭 | 缺少上游 ApiKey 时是否回退到 Bearer。`1` 开启，`0` 关闭 |
| `MCP_SESSION` | stateful | 设置为 `stateless` 禁用会话 |

`WJX_AGENT_TOKEN_PATH` 和 `WJX_CONFIG_PATH` 必须指向不同文件。`WJX_TOKEN` 优先于令牌文件。`wjx agent logout` 只删除保存的令牌，仍需在当前终端或宿主中清除环境变量才能停用该来源。`--profile` 只选择 OpenAPI 配置。私有化部署应分别确认智能体 API 地址与网站地址 `WJX_BASE_URL`，只更改后者不会切换智能体 API。

`MCP_*` 与 `PORT` 用于独立 `wjx-mcp-server`。`wjx agent mcp` 是本地 stdio 服务，沿用 CLI 的个人令牌和站点配置。

CLI 还支持 `wjx init` 写入用户级配置。环境变量优先于配置文件；选择命名 profile 时，profile 的 `baseUrl`/`corpId` 优先于旧版 `.wjxrc` 的默认路由字段。配置了 `credentialRef` 的 profile 必须提供对应的 `WJX_CREDENTIAL_<REF>`，缺失时不会回退到全局 `WJX_API_KEY`，以免误用其他租户凭据；命令行 `--api-key` 仍可显式覆盖。CLI 将选中的地址作为每次请求的显式路由，不会为切换 profile 临时修改全局环境。
