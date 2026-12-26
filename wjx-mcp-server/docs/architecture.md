# wjx-mcp-server 架构设计

> 本页是 `wjx-mcp-server` 包的内部开发文档。面向使用者的统一入口、任务流程和能力边界请阅读 [`wjx-docs/concepts/architecture.md`](../../wjx-docs/concepts/architecture.md)。

> 版本：以 `wjx-mcp-server/package.json` 为准
> 技术栈：Node.js `>=20`、TypeScript、`@modelcontextprotocol/sdk`、Zod

## 1. 概述

`wjx-mcp-server` 是一个围绕问卷星 OpenAPI 构建的 MCP Server。它处于 secondary / maintenance-mode，面向原生 MCP 客户端提供问卷星核心业务子集；CLI 仍是完整的主入口。它把问卷管理、答卷查询、通讯录/用户体系管理、SSO 快速集成，以及本地分析能力统一暴露为 MCP 的三类原语：

- Tools、Resources、Prompts：以源码注册数为准

整体设计遵循“入口层选择传输、MCP Server 统一注册能力、模块层封装业务、核心层处理认证/重试/超时”的分层思路。各模块数量以注册源码为准；`survey`/`response`/`contacts`/`user-system`/`multi-user` 主要访问问卷星远程接口，`sso` 与 `analytics` 则以内存计算和 URL 组装为主，不依赖远程 OpenAPI。CLI-only 的初始化、诊断、profile、补全、reference/schema、更新和 Skill 安装不迁入 MCP；通用 `call_api` 也不暴露给 LLM，以免绕过 Tool schema、风险标注和 action 约束。完整差异以仓库 `capabilities/capability-matrix.json` 为准。

## 2. 整体架构

```mermaid
flowchart TD
    A[Client / MCP Host] --> B[src/index.ts]
    B --> C{Transport Selection}
    C -->|default| D[StdioServerTransport]
    C -->|--http / MCP_TRANSPORT=http| E[StreamableHTTPServerTransport]
    E --> E1[/health + /mcp + optional Bearer auth/]

    D --> F[src/server.ts createServer]
    E --> F

    F --> G[McpServer]
    G --> H[Resources 12]
    G --> I[Prompts 15]
    G --> J[Tools 63]

    J --> M1[survey]
    J --> M2[response]
    J --> M3[contacts]
    J --> M4[user-system]
    J --> M5[multi-user]
    J --> M6[sso]
    J --> M7[analytics]

    M1 --> N1[src/modules/*/client.ts]
    M2 --> N1
    M3 --> N1
    M4 --> N1
    M5 --> N1
    N1 --> O[src/core/api-client.ts → wjx-api-sdk]
    O --> Q[src/core/constants.ts]
    O --> R[(WJX OpenAPI default.aspx / usersystem.aspx)]

    M6 --> S[wjx-api-sdk/src/modules/sso/client.ts URL builders]
    M7 --> T[src/modules/analytics/compute.ts + push-decode.ts]
    J --> U[src/helpers.ts toolResult/toolError]
```

## 3. 启动流程

### 3.1 入口层

入口位于 `src/index.ts`，负责三件事：

1. 从包根目录加载可选 `.env` 文件。
2. 通过 `--http` 或 `MCP_TRANSPORT` 选择传输方式。
3. 调用 `createServer()` 构造 `McpServer`，并连接对应 transport。

默认模式是 `stdio`，用于 MCP 标准本地集成；HTTP 模式主要用于远程或服务化部署。

### 3.2 关闭流程

两种 transport 都在 `SIGINT` / `SIGTERM` 时触发关闭：

- HTTP 模式先关闭 Node HTTP server，再关闭 `McpServer`
- stdio 模式直接关闭 `McpServer`

这使 server 同时适配 CLI 生命周期和守护进程生命周期。

## 4. MCP Server 层

`src/server.ts` 是能力装配中心。`createServer()` 创建一个面向 MCP 核心业务子集的 `McpServer`：

- `tools`
- `resources`
- `prompts`

随后按固定顺序注册：

1. `registerResources(server)`
2. `registerPrompts(server)`
3. 七个业务模块的 `register*Tools(server)`

这种设计把“能力发现”和“业务实现”解耦，新增模块只需要补一个注册入口，不需要修改 transport 层。所有 tool handler 最终都通过 `src/helpers.ts` 中的 `toolResult()` / `toolError()` 统一返回 MCP 文本结果。

## 5. 模块层设计

### 5.1 模块总览

| 模块 | Tool 数量 | 主要职责 | 核心 API / 入口 |
| --- | ---: | --- | --- |
| `survey` | 14 | 问卷 JSONL/AI 主页创建和修改、题目逻辑、查询、设置读写、标签、回收站和文件上传 | `createSurveyByJson()`、`updateSurveyByJson()`、`getSurvey()`、`updateSurveySettings()`、`clearRecycleBin()` |
| `response` | 11 | 答卷查询、计数、下载、报告、提交、模板、修改、清空 | `queryResponses()`、`downloadResponses()`、`getReport()`、`submitResponse()`、`buildSubmitTemplate()` |
| `contacts` | 14 | 通讯录成员、管理员、部门、标签管理 | `queryContacts()`、`addContacts()`、`listDepartments()`、`listTags()` |
| `sso` | 6 | 子账号 SSO、用户体系 SSO、代理商 SSO、问卷创建/编辑/预览链接、问卷短链接 | `buildSsoSubaccountUrl()`、`buildSsoUserSystemUrl()`、`buildSsoPartnerUrl()`、`buildSurveyUrl()`、`buildPreviewUrl()`、`getShortLink()` |
| `user-system` | 6 | 参与者管理、活动绑定、问卷绑定查询、用户关联问卷查询 | `addParticipants()`、`bindActivity()`、`querySurveyBinding()`、`queryUserSurveys()` |
| `multi-user` | 5 | 子账号创建、修改、删除、恢复、查询 | `addSubAccount()`、`modifySubAccount()`、`querySubAccounts()` |
| `analytics` | 6 | 答卷解码、推送解密、NPS/CSAT、本地异常检测、指标对比 | `decodeResponses()`、`decodePushPayload()`、`calculateNps()`、`calculateCsat()`、`detectAnomalies()`、`compareMetrics()` |
| `server`（诊断） | 1 | 配置与运行环境诊断 | `get_config` |

业务模块中的 Tool 数量直接对应各 `src/modules/*/tools.ts` 中 `server.registerTool()` 的出现次数，共 62 个；`src/server.ts` 另注册 1 个 `get_config` 诊断工具，总计 63 个。资源数量以 `src/resources/index.ts` 的 12 个 `server.resource()` 注册为准。题目逻辑由 `survey` 模块的 JSON 创建、修改和普通查询接口处理。

### 5.2 survey 模块

`survey` 模块覆盖问卷生命周期管理：

- `get_survey`
- `list_surveys`
- `update_survey_status`
- `get_survey_settings`
- `update_survey_settings`
- `delete_survey`
- `get_question_tags`
- `get_tag_details`
- `upload_file`
- `clear_recycle_bin`
- `create_survey_by_json`（JSONL 创建，可选 `dsl.logic`）
- `update_survey_by_json`（修改题目内容或题目逻辑）
- `create_ai_page`
- `update_ai_page`


特点：

- `createSurveyByJson()` 在调用前校验 JSONL 元数据、题目行和题型字段。
- 设置更新工具要求至少传入一个设置块，避免空写请求。

### 5.3 response 模块

`response` 模块覆盖数据回收与报表：

- `query_responses`
- `count_responses`
- `query_responses_realtime`
- `download_responses`
- `get_report`
- `submit_response`
- `build_submit_template`
- `get_winners`
- `modify_response`
- `get_360_report`
- `clear_responses`

特点：

- 同时支持分页查询与实时队列式拉取。
- `download_responses` 兼容同步下载和 `taskid` 轮询两种模式。
- `query_responses_realtime`、`submit_response`、`modify_response`、`get_360_report`、`clear_responses` 等操作显式关闭自动重试，避免副作用请求被重复执行。

### 5.4 contacts 模块

`contacts` 模块负责企业通讯录域：

- 联系人查询、批量添加、批量管理
- 管理员增删恢复
- 部门查询、创建、修改、删除
- 标签查询、创建、修改、删除

这是工具数最多的模块，说明服务端设计优先把通讯录对象拆成稳定的细粒度操作，而不是把复杂变更塞进单一通用接口。

### 5.5 sso 模块

`sso` 模块是本地 URL 生成器，不走问卷星 OpenAPI：

- `sso_subaccount_url`
- `sso_user_system_url`
- `sso_partner_url`
- `build_survey_url`
- `build_preview_url`
- `get_short_link`

前三者使用 `URLSearchParams` 编码登录参数，不走问卷星 OpenAPI，也不生成签名；`build_survey_url` 和 `build_preview_url` 分别生成后台创建/编辑链接与答卷预览链接；`get_short_link` 调用 `openapi/shortlink.aspx` 将问卷填写长链接转换为短链接。

### 5.6 user-system 模块

`user-system` 模块连接问卷星的用户体系接口：

- `add_participants`
- `modify_participants`
- `delete_participants`
- `bind_activity`
- `query_survey_binding`
- `query_user_surveys`

它通过 `callWjxUserSystemApi()` 访问独立的 `usersystem.aspx` 端点，而不是默认的 `default.aspx`。

### 5.7 multi-user 模块

`multi-user` 模块针对主账号下的子账号体系：

- `add_sub_account`
- `modify_sub_account`
- `delete_sub_account`
- `restore_sub_account`
- `query_sub_accounts`

设计上和 `contacts`、`user-system` 一致，继续复用核心层认证、超时和重试策略。

### 5.8 analytics 模块

`analytics` 模块完全本地执行，不依赖远程 API：

- `decode_responses`
- `decode_push_payload`
- `calculate_nps`
- `calculate_csat`
- `detect_anomalies`
- `compare_metrics`

它提供了面向 AI Agent 的二次处理能力：

- 将 `submitdata` 字符串解码为结构化答案
- 在本地计算 NPS / CSAT
- 基于答卷时长、答案一致性、IP+内容重复做异常检测
- 解密推送密文并可选校验签名

这让 server 不只是“API 包装器”，而是“API + 分析工具箱”的组合。

## 6. 核心层设计

### 6.1 常量与类型

`src/core/constants.ts` 维护：

- 默认 API 地址
- `Action` 编码表
- 超时与重试默认值

`src/core/types.ts` 定义：

- 凭证结构
- WJX 成功/失败响应联合类型
- 可注入 `fetch` 接口
- 请求选项和日志类型

### 6.2 API Client

`src/core/api-client.ts` 是远程调用总入口，承担：

1. 读取请求上下文中的 `WJX_API_KEY`（HTTP tenant 请求来自 `X-WJX-API-Key`，stdio/单租户来自进程配置）
2. 生成 32 位无连字符 `traceid`
3. 将 `traceid` 与 `action` 放入 URL 查询参数
4. 使用 `Authorization: Bearer <WJX_API_KEY>` 发起 POST JSON 请求；HTTP transport 的 `MCP_AUTH_TOKEN` 只负责入口 gate
5. 处理超时、重试、响应解析和错误归一化

关键设计点：

- MCP 的 `src/core/api-client.ts` 是 SDK API 的 re-export；实际请求实现位于 `wjx-api-sdk/src/core/api-client.ts`。
- `callWjxApi()` 默认访问 `default.aspx`；`callWjxUserSystemApi()`、`callWjxSubuserApi()` 和 `callWjxContactsApi()` 切换到对应端点。
- `traceid` 只用于链路排障，不进入 POST body。
- 重试采用指数退避并加入随机抖动。
- 只有 `429` 和 `5xx` 属于可重试 HTTP 状态。
- 网络错误和超时可重试；业务失败响应不会自动重试。
- `fetchImpl`、`credentials` 和 `logger` 都可注入，方便单元测试和协议级验证。

### 6.3 URL 构建器

`wjx-api-sdk/src/modules/sso/client.ts` 提供 SSO、创建、编辑和预览 URL 构建器：

- 使用 `URLSearchParams` 编码参数
- 使用 `WJX_BASE_URL` 或对应 URL 环境变量
- 当前 URL 构建不生成 `appid`、`ts` 或 `sign`
- `build_preview_url` 优先使用服务端返回的 `sid`；没有 `sid` 时才接受正整数 `vid`

## 7. Tool 注册模式

各模块 `tools.ts` 文件都遵循同一个模式：

1. 用 Zod 描述 `inputSchema`
2. 在 `server.registerTool()` 中声明标题、描述和 annotations
3. 在 handler 内调用对应 client 或本地计算函数
4. 使用 `toolResult()` / `toolError()` 统一包装返回值

抽象形式如下：

```ts
server.registerTool("tool_name", { inputSchema }, async (args) => {
  try {
    const result = await someClient(args);
    return toolResult(result, result.result === false);
  } catch (error) {
    return toolError(error);
  }
});
```

这一模式的价值在于：

- Schema 校验统一前置
- MCP 返回格式统一
- 业务逻辑与错误展示风格一致
- 每个 tool 的副作用与幂等提示可以在 annotations 中显式声明

## 8. Resources 与 Prompts 设计

### 8.1 Resources

当前注册了 12 个只读资源：

- `wjx://reference/jsonl-qtypes`
- `wjx://reference/survey-types`
- `wjx://reference/question-types`
- `wjx://reference/survey-statuses`
- `wjx://reference/text-validation-types`
- `wjx://reference/matrix-display-types`
- `wjx://reference/table-display-types`
- `wjx://reference/survey-setting-types`
- `wjx://reference/analysis-methods`
- `wjx://reference/response-format`
- `wjx://reference/user-roles`
- `wjx://reference/push-format`

资源层的作用是把稳定字典、格式规范和分析基准放进 MCP 上下文，而不是每次让模型重复猜测编码意义。

### 8.2 Prompts

当前注册的 prompts 分为通用、分析和 JSONL 生成三组，数量以 `src/prompts/**/*.ts` 为准：

- 通用/运维 prompts（6）：`design-survey`、`analyze-results`、`create-nps-survey`、`configure-webhook`、`anomaly-detection`、`user-system-workflow`
- 分析型 prompts（6）：`nps-analysis`、`csat-analysis`、`cross-tabulation`、`sentiment-analysis`、`survey-health-check`、`comparative-analysis`
- JSONL 生成 prompts（3）：`generate-survey-json`、`generate-exam-json`、`generate-form-json`

这些 prompts 本质上是”最佳实践工作流模板”，把工具调用顺序、分页要求、分析口径提前固化。

## 9. 安全设计

### 9.1 API 调用安全

远程 API 安全基础来自上游 API 凭据与传输控制：

- `Authorization: Bearer <WJX_API_KEY>` 传递问卷星 API Key
- `traceid` 便于链路排障
- HTTPS、反向代理和网络白名单由部署方负责

### 9.2 HTTP Transport 认证

HTTP 模式把凭据分成两个边界：`MCP_AUTH_TOKEN` 只保护 `/mcp` 的 Bearer gate；单租户上游 API key 来自 `WJX_API_KEY`/`upstreamApiKey`。启用 `MCP_TENANT_MODE=1` 后，请求必须提供 `X-WJX-API-Key`，并在 session 内隔离保存，不能回退进程级 key。缺少上游 ApiKey 时，单租户默认回退到 Bearer，多租户默认关闭回退。`MCP_LEGACY_BEARER_API_KEY=0` 关闭回退，`MCP_LEGACY_BEARER_API_KEY=1` 开启回退。服务端使用 `timingSafeEqual()` 校验 gate，并且只在诊断中显示脱敏凭据状态。

### 9.3 推送解密与验签

`decodePushPayload()` 内置了问卷星推送的完整解密流程：

1. `MD5(appKey)` 后取前 16 个字符作为 AES key
2. Base64 解码密文
3. 前 16 字节作为 IV
4. 使用 `AES-128-CBC` + `PKCS7` 解密
5. 将明文解析为 JSON 或字符串
6. 如提供 `signature` 与 `rawBody`，则校验 `SHA1(rawBody + appKey)`

签名比较同样使用 `timingSafeEqual()`。

### 9.4 敏感信息日志策略

从当前源码实现看，日志仅输出：

- `action`
- `traceid`
- retry 次数
- HTTP 状态或 API 错误信息

不会输出：

- `appKey`
- Bearer token
- 请求 body 原文
- 推送密文解密后的原始敏感数据

这是通过“限制日志字段”而不是“事后脱敏”实现的。该结论基于当前源码行为观察。

## 10. 传输层设计

### 10.1 stdio

`stdio` 是默认模式，适合本地 MCP Host 直接拉起：

- 无需额外端口
- 生命周期简单
- 最符合 MCP 本地标准接入方式

### 10.2 HTTP

HTTP 模式基于 `StreamableHTTPServerTransport`，提供：

- `/mcp`：MCP 主入口
- `/health`：健康检查
- 请求体默认限制为 10 MiB；超限请求在 JSON 解析前返回 HTTP 413。嵌入式调用可通过 `startHttpTransport()` 的 `maxBodyBytes` 调整该上限。
- Bearer 认证（`MCP_AUTH_TOKEN` gate，与上游 `WJX_API_KEY` 可独立）
- tenant 模式下的 `X-WJX-API-Key` 请求级凭据隔离
- 可选 session 模式
- 未命中路由时统一返回 `404` JSON

当 `MCP_SESSION !== "stateless"` 时会生成随机 `sessionId`；否则进入无状态模式。这使同一实现同时适配本地会话型接入和无状态网关接入。
嵌入式调用 `startHttpTransport()` 会返回 `httpServer` 与幂等的 `close()`；关闭时先停止接收新请求，再清理活动 MCP session，适合宿主在 SIGINT/SIGTERM 中执行优雅停机。

## 11. 扩展性与兼容性

### 11.1 模块扩展

新增模块时，只需要增加：

1. `src/modules/<name>/types.ts`
2. `src/modules/<name>/client.ts`
3. `src/modules/<name>/tools.ts`
4. 在 `src/server.ts` 注册 `register<Name>Tools()`

核心层无需修改。

### 11.2 向后兼容

项目保留了几层 re-export 兼容入口：

- `src/wjx-client.ts`
- `src/resources.ts`
- `src/prompts.ts`

这些文件把旧入口映射到新的模块化路径，说明当前代码库已经从“单文件聚合”演进到“核心层 + 模块层”的结构，但仍兼顾旧调用方。

## 12. 关键源文件索引

| 文件 | 作用 |
| --- | --- |
| `src/index.ts` | 启动入口、环境加载、transport 选择 |
| `src/server.ts` | `McpServer` 创建与能力注册 |
| `src/transports/http.ts` | HTTP transport、认证、健康检查 |
| `src/core/api-client.ts` | 凭证读取、traceid、超时、重试、远程调用 |
| `src/core/constants.ts` | API 地址、Action、默认超时/重试参数 |
| `src/helpers.ts` | `toolResult()` / `toolError()` 统一返回格式 |
| `src/modules/*/tools.ts` | Zod schema + tool 注册层 |
| `src/modules/*/client.ts` | 业务 API/URL 构建层 |
| `wjx-api-sdk/src/modules/sso/client.ts` | SSO、创建、编辑和预览 URL 构建 |
| `src/modules/analytics/compute.ts` | 本地分析计算 |
| `src/modules/analytics/push-decode.ts` | 推送解密与验签 |

## 13. 总结

`wjx-mcp-server` 的核心价值不在于简单映射问卷星接口，而在于把三种能力统一进一个稳定架构：

- 远程 API 能力：通过 Bearer 认证、超时、重试层调用问卷星
- 本地智能能力：通过 analytics 模块直接做结构化计算和解密
- MCP 原语能力：通过 tools、resources、prompts 让 Agent 既能“调用”，也能“理解”和“规划”

因此，它本质上是一个面向 AI Agent 的问卷运营中台接入层，而不是传统的 OpenAPI SDK 包装器。


## Survey JSON 与逻辑

问卷创建统一使用 Survey JSON（JSONL），修改使用同一内容格式。涉及题目关联时增加可选节点：

```json
{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}
```

完整请求的 `jsonl` 是 JSONL 字符串；`dsl` 是对象，只包含 `logic`。无逻辑时省略 `dsl`。已有 `relation/referselect` 字段继续保留，冲突时 DSL 优先。

SDK 使用 `createSurveyByJson` / `updateSurveyByJson`；CLI 使用 `survey create` / `survey update`；MCP 使用 `create_survey_by_json` / `update_survey_by_json`。普通查询 `getSurvey` / `survey get` / `get_survey` 从实际 XML 返回可编辑的 `dsl.logic`。

仅修改逻辑时提交 `vid + dsl`；修改题目时提交 `vid + jsonl`，可同时提交 `dsl`。修改不会隐式重新发布或迁移创建者。修改请求执行一次，之后从普通查询验证实际保存结果。

服务端将 DSL 解析并转换为 XML 的 Relation、ItemRelation、AnytimeJumpto、ReferTopic 等原生逻辑属性。XML 中不保存 DSL 原文或新增的 DSL 节点。仅修改逻辑时在原 XML 上更新对应属性，保留题目、选项、分页、设置和扩展数据。

```text
创建：Survey JSON -> 题目 XML；dsl.logic -> 原生 XML 逻辑；校验后保存 XML
修改逻辑：实际 XML -> dsl.logic -> AI 修改 -> 原生 XML 逻辑 -> 更新原 XML
```

CLI 示例：

```powershell
wjx survey create --file survey.jsonl --dsl '{"logic":"logic { if \"2::1\" then show \"3\"; };"}'
wjx survey get --vid 12345
wjx --yes survey update --vid 12345 --dsl '{"logic":"logic { if \"2::2\" then show \"3\"; };"}'
wjx --yes survey update --vid 12345 --file survey.jsonl
```

修改问卷结构时，已有的答卷索引保护继续生效；无答卷问卷确需结构变更时显式使用 `--allow-breaking-changes`（SDK 为 `allowBreakingChanges`，MCP 为 `allow_breaking_changes`）。
