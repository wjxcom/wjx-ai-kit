# 工作台与 Claw

Manus、WorkBuddy、QoderWork 及部分 Claw 工具的 MCP 支持和配置界面差异较大。它们只要能执行 shell，就直接使用 CLI。CLI 当前源码版本为 `0.4.9`，发布到 npm 后可直接安装：

```bash
npm install -g wjx-cli@latest
wjx --version
wjx agent --help
wjx skill install --force
wjx agent login
wjx agent capabilities
```

npm 包名是 `wjx-cli`，安装后的命令名是 `wjx`；确认 `wjx --version` 至少为 `0.4.9` 且 `wjx agent --help` 成功后再安装 Skill。版本不符请按[迁移指南](../migration.md)检查安装来源。

支持 stdio 的宿主可通过 `wjx agent mcp` 使用当前账号的 AgentToken。企业版主账号需要 OpenAPI 时可按 [MCP 快速开始](../start/mcp.md) 配置。
