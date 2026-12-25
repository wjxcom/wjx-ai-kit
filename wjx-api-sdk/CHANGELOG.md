# 更新日志

## [0.4.9] - 2026-12-23

- SDK 默认客户端版本标识更新为 `0.4.9`，并与工作区发布版本保持一致。
- `WjxCredentials` 新增可选的 `companyId`，传入后服务端拒绝不属于该企业的 ApiKey。失败回包类型新增 `errors`。

## [0.4.8] - 2026-12-21

- SDK 默认客户端版本标识更新为 `0.4.8`，并与工作区发布版本保持一致。

## [0.4.7]

- SDK 版本及其默认客户端版本标识更新为 `0.4.7`。
- 建卷时统一校验 `requir` 和 `required`，拒绝互相冲突的必答标记，避免将显式选填题误设为必答题。
- 导出 `validateExplicitOptionalQuestionsInJsonl` 和 `normalizeResponseScore`，供调用方复用选填题校验和十进制分数比较逻辑。

## [0.4.6] - 2026-11-11

- SDK、CLI、MCP Server 版本统一为 `0.4.6`。
- 创建和修改统一使用 Survey JSON，按需附加 dsl.logic；DSL 转换为原生 XML 逻辑，冲突时优先。
- 新增 updateSurveyByJson；问卷逻辑通过 Survey JSON 的可选 dsl.logic 提交并转换为 XML 原生逻辑。
- 修复 DSL 分页随机、矩阵更新读回核验和答案引用，并补充回归测试。

本文件记录项目的所有重要变更。

> 说明：以下 0.x 条目为历史版本记录；当前问卷创建统一使用 `createSurveyByJson`。

## [0.4.5] - 2026-09-14

- 强化 XML DSL v1 校验：要求唯一 `questionnaire` 根节点，检测未闭合块注释，并校验 gapfill 的 `GapCount`、行数和标题占位符数量。
- DSL 创建前校验可创建的问卷类型；更新请求使用 API 标准字段 `allow_breaking_changes`，同时保留 SDK 的 camelCase 兼容别名。
- 将 `{_}` 仅规范化为 gapfill 标题中的 `___`，避免改写普通标题和 `raw` 字段；补充对应回归测试并同步构建产物。

## [0.4.4] - 2026-09-07

- 增加问卷填写长链接转短信短链接的 `getShortLink` 能力。
- `submitResponse` 支持透传 OpenAPI 1001001 的 `submit_channel` 字段。
- 补充问卷类型、题型、状态、审核状态和设置参数枚举，并完善 JSONL 题型映射。
- 强化写操作的一次性请求、身份校验、读回验证和不确定结果处理。
- Exposed AI homepage source HTML and fixed page type in survey details.
- Rejected AI homepage page type changes before sending an update request.

## [0.4.3] - 2026-09-04

- Hardened AI homepage input validation and centralized shared page constraints.

## [0.4.2] - 2026-09-02

- 与 `wjx-mcp-server@0.4.2`、`wjx-cli@0.4.2` 对齐发布版本；本次安全修复集中在 monorepo 的 MCP 传递依赖锁定。

## [0.4.1] - 2026-09-02

- `wjx-api-sdk@0.4.1` 已发布到 npm；`0.4.0` 已废弃。
- 公开导出 `buildSubmitTemplate` 与 `decodePushPayload`，分别用于本地生成答卷模板和解密/验签推送载荷。

## [0.4.0] - 2026-08-30

### Breaking

- 问卷创建入口统一为 action `1000106` 的 `createSurveyByJson` JSONL 接口。
- `WjxCredentials`/请求选项支持按请求指定 `baseUrl`、`corpId` 和 `retryBudget`，并保留现有调用签名的默认行为。
- JSONL 题型清单、语法预检和必答/考试元数据校验统一由 JSONL 管道负责。

## [0.2.6] - 2026-04-24

### Added

- 支持表格类题型（matrix 系列）。
- 题目"必答"设置（is_requir）相关字段补齐。

## [0.2.4] - 2026-04-22

### Changed

- 版本号与 `wjx-mcp-server@0.2.4`、`wjx-cli@0.2.4` 对齐（本轮无 SDK 代码变更，仅 prompt 层调整，见 wjx-mcp-server CHANGELOG）

## [0.1.5] - 2026-04-02

### Added

- 导出 JSONL 题型映射和转换辅助函数。
- 导出类型 `WireQuestion`、`WireConversionResult`

### Changed

- JSONL 转换结果保留 `questions` 和被跳过的段落说明信息。
- 矩阵题 body 解析支持跨空行收集行/列选项
- Format 1（`行：`/`Rows:`）解析支持 scaleRange 和列选项
- **移除 `username` 参数**: user-system 模块的 6 个接口不再接受 `username`，与 C# 服务端对齐
- **移除 `clientIp` 凭据字段**: WjxCredentials 不再包含 clientIp
- **扩展 `additional_setting` 默认值**: getSurveySettings 默认从 `[1000-1005]` 扩展为 `[1000-1007]`

### Fixed

- **评分量表 0 分被覆写**: text-to-survey 解析器不再将 `item_score=0` 视为未设置

## [0.1.4] - 2026-04-01

### Added

- 导出 `LABEL_TO_TYPE` 和 `TYPE_MAP` 供消费方动态生成参考文档
- 导出类型 `WireQuestion`

## [0.1.3] - 2026-04-01

### Added

- JSONL 转换器扩展：支持 `行：`/`Rows:` 兼容写法

## [0.1.2] - 2026-03-31

### Changed

- **环境变量重命名**: `WJX_TOKEN` → `WJX_API_KEY`
- **类型重命名**: `WjxCredentials.token` → `WjxCredentials.apiKey`
- 新增 `WJX_CORP_ID` 环境变量支持（通讯录相关操作）

## [0.1.1] - 2026-03-30

### Fixed

- JSONL 题型映射扩展支持下拉框、评分单选、评分多选、排序题、判断题和比重题。
- 移除 `querySubAccounts`、`querySurveyBinding`、`queryUserSurveys` 中不存在的分页参数（`page_index`/`page_size`）
- `modifyParticipants` 新增 `auto_create_udept` 参数支持

## [0.1.0] - 2026-03-30

### Added

- **8 模块、50+ API 函数**，覆盖问卷星 OpenAPI 全部功能
  - Survey: 问卷 CRUD、状态管理、设置读写、标签、回收站、文件上传
  - Response: 答卷查询、下载、统计、代填、改分、360 报告、清空
  - Contacts: 联系人、管理员、部门、标签的增删改查
  - User System: 参与者管理、活动绑定、问卷分配查询
  - Multi-User: 子账号增删改恢复、列表查询
  - SSO: 子账号/用户体系/合作伙伴/问卷创建编辑的免登录链接生成
  - Analytics: 答卷解码、NPS、CSAT、异常检测、指标对比、推送解密
- **Survey JSON 转换器**：提供结构化问卷和题型映射类型
- **`buildPreviewUrl`** 生成问卷预览 URL
- **`setCredentialProvider`** 支持自定义凭据获取逻辑
- **完整类型定义**: 所有输入/输出均有 TypeScript 类型
- **598 个测试** 全部通过
