# 宿主中立握手与路由

本参考适用于 WorkBuddy、Cowork、Codex Work 和 Qianwen Work。宿主名称不代表当前会话已经提供某项能力；每次任务都必须检查实际可用的 MCP 工具/资源和 shell。不要猜测宿主专用的环境变量、配置路径、插件 API 或密钥位置。

## 握手顺序

按下面顺序完成一次握手，并在报告中说明探测到的能力：

1. 检查当前会话实际暴露的 MCP tools 和 resources。智能体 API 用 `survey_create`、`survey_list`，OpenAPI MCP 用 `create_survey_by_json`、`list_surveys`。按工具所属通道的授权和输入格式执行。
2. 如果有 shell，运行 `wjx --version` 并记录退出状态和版本；命令不可用只说明当前 shell 不能调用 CLI，不足以证明 Node.js 或 CLI 未安装。
3. 为本次任务选择一个业务协议：
   - 任务已经使用 CLI 或 MCP 时，继续使用已选协议。
   - 两者都可用且尚未选定时，CLI 用于 setup、local design 和 local file workflows；MCP 用于 connected business reads/writes。
   - 只可用 CLI 时，用 CLI 完成可发现的本地和业务流程；只可用 MCP 时，用 MCP 完成已暴露的业务工具，并说明 CLI-only 的 setup 能力不可用。
   - 选择后只使用一个协议；只有当前协议报告 capability failure 时才重新握手并切换。
4. 如果既没有可用 MCP 工具/资源，也没有 shell，停止业务操作，请宿主启用所需能力；不要编造工具、命令或结果。
5. 安装或写入 Skill 时，优先使用明确的 `--target-dir`。没有明确目标目录时，只使用宿主提供的工作区/Skill 目录；目标不明确就停止并请求目录，不要猜测路径。

## 四个宿主的使用方式

WorkBuddy、Cowork、Codex Work、Qianwen Work 都遵循同一握手。对每个宿主只检查当前会话能实际调用的能力，并使用宿主自己的环境/密钥配置界面；本文不假定任何宿主专用变量或固定文件位置。

## 账号与权限

所有账号都优先使用自己的 AgentToken。只有确认当前操作者是主账号，且智能体 API 不支持该操作或明确返回权限不足时，支持切换的命令才会自动使用该主账号已配置的 ApiKey。子账号只能使用自己的 AgentToken，不能生成、借用或切换到 ApiKey。OpenAPI 专属操作请由主账号本人执行。

AgentToken 和 ApiKey 的权限相互独立，调整一方的授权不会改变另一方的权限，也不能从一方的授权推断另一方能否执行操作。宿主提供某个工具只说明工具可调用，实际权限以当前账号和对应通道的授权结果为准。写入超时、断线或结果不确定时，先查询实际状态，不要换凭据重复提交。

## 业务生命周期

先识别用户意图，再按已选协议执行：setup -> design -> create -> publish -> collect -> analyze -> admin。创建、发布、提交、设置替换和清理前说明目标与副作用；写入完成后读取结构、状态、计数或经校验的链接作为证据。协议切换、凭据失败和能力缺失都要明确报告，不能用另一个协议的猜测结果补齐。

按宿主的工具名查找 CLI 命令时，运行 `wjx reference agent`；`operation` 是智能体 API 操作名，`command` 是 CLI 命令，按行给出的 `schema` 命令可离线查看参数与回包（例如 `wjx schema agent.survey.create`）。`scope` 是操作声明的基础权限；根据问卷状态或参数还可能需要附加权限。用 `wjx agent capabilities` 查看当前令牌的授权，或查询题型。OpenAPI 的旧命令和 JSONL 参考见 [CLI 使用指南](../SKILL.md)。
