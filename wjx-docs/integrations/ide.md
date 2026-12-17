# IDE 客户端

Cursor、Windsurf、Cline 等客户端的配置文件路径和字段名会随版本变化。使用个人令牌请先运行 `wjx agent login`，将客户端的 `command` 设为 `wjx`、`args` 设为 `["agent", "mcp"]`。以下使用 OpenAPI 的配置仅供主账号使用。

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

优先查阅客户端当前版本的 MCP 配置文档；保存后完全重启。若 IDE 能执行终端命令，CLI 是更稳定的替代入口。
