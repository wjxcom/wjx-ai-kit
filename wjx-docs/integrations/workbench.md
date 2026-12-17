# 工作台与 Claw

Manus、WorkBuddy、QoderWork 及部分 Claw 工具的 MCP 支持和配置界面差异较大。它们只要能执行 shell，就直接使用 CLI。CLI 当前源码版本为 `0.4.7`，发布到 npm 后可直接安装：

```bash
npm install -g wjx-cli@latest
wjx skill install --force
wjx agent login
wjx agent capabilities
```

npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；请用 `wjx --version` 验证，不要运行 `wjx-cli --version`。

支持 stdio 的宿主可通过 `wjx agent mcp` 使用当前账号的 AgentToken。主账号需要 OpenAPI 时可按 [MCP 快速开始](../start/mcp.md) 配置。
