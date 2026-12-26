# 配置 AI 客户端

先决定客户端是“能执行 CLI”还是“原生支持 MCP”。能执行 shell 的客户端统一走 CLI；MCP 只在客户端明确支持协议时启用。

## CLI 配置

CLI 当前源码版本为 `0.4.9`，发布到 npm 后可直接安装并配置：

```bash
npm install -g wjx-cli@latest
wjx --version
wjx agent --help
wjx skill install --force
wjx agent login
wjx agent capabilities
wjx doctor
```

npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；请用 `wjx --version` 验证，不要运行 `wjx-cli --version`。

所有账号都优先使用自己的 AgentToken。只有确认当前操作者是企业版主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由企业版主账号本人执行。详见[认证与安全](../concepts/authentication.md)。

## MCP 配置形状

本机已登录 AgentToken 后，支持 stdio 的 MCP 客户端可将 `command` 设为 `wjx`、`args` 设为 `["agent", "mcp"]`。子账号请使用自己的令牌。

以下配置仅适用于企业版主账号通过 `wjx-mcp-server` 使用 OpenAPI。

```json
{
  "mcpServers": {
    "wjx": {
      "command": "node",
      "args": ["/absolute/path/wjx-mcp-server/dist/index.js"],
      "env": { "WJX_API_KEY": "你的 API Key" }
    }
  }
}
```

保存后完全重启客户端。智能体 API 用 `survey_list` 验证，OpenAPI 用 `list_surveys` 验证。客户端特定路径见 [Claude Code](../integrations/claude-code.md)、[Claude Desktop](../integrations/claude-desktop.md) 和 [IDE](../integrations/ide.md)。

## 凭据提醒

AgentToken 和 API Key 不应出现在截图、Prompt、仓库或 CI 日志中。对话式安装提示可以引导用户获取 Key，但不应要求把 Key 发给第三方服务。
