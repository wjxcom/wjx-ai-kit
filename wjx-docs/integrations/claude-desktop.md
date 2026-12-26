# Claude Desktop

使用自己的 AgentToken 时，先运行 `wjx agent login`，再将客户端的 `command` 设为 `wjx`、`args` 设为 `["agent", "mcp"]`。企业版主账号需要 OpenAPI 时，可按 [MCP 快速开始](../start/mcp.md) 配置以下入口。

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

Windows 配置通常位于 `%APPDATA%\\Claude\\claude_desktop_config.json`，macOS 位于 `~/Library/Application Support/Claude/claude_desktop_config.json`。保存后完全退出并重启 Claude Desktop，智能体 API 用 `survey_list` 验证，OpenAPI 用 `list_surveys` 验证。
