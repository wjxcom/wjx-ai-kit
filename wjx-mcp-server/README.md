# wjx-mcp-server

问卷星 MCP Server，供 Claude Desktop、Claude Code、Cursor 等原生 MCP 客户端直接调用。CLI 是默认入口；MCP 处于 secondary / maintenance-mode，只覆盖核心业务子集，工作站能力保持 CLI-only。

## 安装与发布

当前源码版本为 `0.4.9`。独立服务需要企业版主账号的 ApiKey。使用个人令牌时，通过 `wjx agent mcp` 接入，参见 [MCP 快速开始](../wjx-docs/start/mcp.md)。在 npm 上可用后，运行以下命令安装并启动独立服务。

```bash
npm install -g wjx-mcp-server
WJX_API_KEY="你的 API Key" wjx-mcp-server
```

如果 npm 尚未提供目标版本，可从 GitHub 克隆仓库，依次构建 `wjx-api-sdk` 与 `wjx-mcp-server`。

```bash
git clone https://github.com/wjxcom/wjx-ai-kit.git
cd wjx-ai-kit
npm install
npm run build --workspace=wjx-api-sdk
npm run build --workspace=wjx-mcp-server
```

## stdio 配置

全局安装后，客户端可以直接使用命令入口，并通过环境变量传入 API Key：

```json
{
  "mcpServers": {
    "wjx": {
      "command": "wjx-mcp-server",
      "args": [],
      "env": { "WJX_API_KEY": "你的 API Key" }
    }
  }
}
```

如果使用源码构建，将 `command` 改为 `node`，`args` 改为构建产物的绝对路径：
`["/absolute/path/wjx-mcp-server/dist/index.js"]`。

保存后完全重启客户端，再调用 `list_surveys` 验证。当前 Server 提供 63 个工具、12 个资源和 15 个提示词。与 CLI 的差异见 [MCP 工具参考](../wjx-docs/reference/mcp-tools.md) 与仓库 `capabilities/capability-matrix.json`。

## HTTP

```bash
MCP_TRANSPORT=http MCP_AUTH_TOKEN="独立的 HTTP 访问令牌" \
WJX_API_KEY="你的问卷星 API Key" MCP_LEGACY_BEARER_API_KEY=0 \
PORT=3000 npm start --workspace=wjx-mcp-server
```

客户端通过 Bearer 令牌访问 MCP 入口，服务端使用 `WJX_API_KEY` 调用问卷星。示例显式关闭旧版 Bearer 回退。HTTP 详情见 [HTTP 部署](../wjx-docs/operations/http.md) 和 [认证与安全](../wjx-docs/concepts/authentication.md)。生产环境应使用 HTTPS、反向代理和网络白名单。

## 开发

```bash
npm install
npm run build --workspace=wjx-mcp-server
npm test --workspace=wjx-mcp-server
```

许可证：[MIT](../LICENSE)
