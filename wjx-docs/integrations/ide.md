# IDE 客户端

Cursor、Windsurf、Cline 等客户端的配置文件路径和字段名会随版本变化。使用个人令牌请先运行 `wjx agent login`，将客户端的 `command` 设为 `wjx`、`args` 设为 `["agent", "mcp"]`。

在 Cursor 中，运行 `wjx agent mcp --cursor-config` 可生成含绝对路径的配置。将 `mcpServers.wjx-cli` 合并到用户级 `~/.cursor/mcp.json` 或项目级 `.cursor/mcp.json`。重新加载后调用 `capabilities_get`、`survey_list` 验证。安装路径或站点变更后请重新生成配置。不要把个人令牌写入文件。

以下使用独立 `wjx-mcp-server` 的配置仅供企业版主账号使用，验证命令为 `list_surveys`。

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
