# AI 主页接口

## 功能

AI 主页由 AI 或其他编辑器生成 HTML，再通过 OpenAPI 写入问卷星。后端接口已经存在：

| 操作 | Action | 客户端入口 |
| --- | --- | --- |
| 创建 AI 主页 | `A1000107` | CLI `survey create-ai-page`、MCP `create_ai_page`、SDK `createAiPage` |
| 更新 AI 主页 | `A1000108` | CLI `survey update-ai-page`、MCP `update_ai_page`、SDK `updateAiPage` |

## 创建

```powershell
wjx survey create-ai-page `
  --title "中秋节 AI 主页" `
  --file .\mid-autumn.html `
  --page_type 0 `
  --publish `
  --yes --non-interactive
```

`--html_content` 和 `--file` 二选一。`page_type` 为 `0` 网页、`1` 海报、`2` PPT；省略时由服务端使用默认值。省略 `--publish` 时创建草稿。AI 主页是独立的纯展示内容，创建它不会创建或关联表单/问卷。

PPT 默认应使用逐页幻灯片结构：每张幻灯片使用独立、固定比例画布，首屏只展示一页并提供逐页切换，不应把全部幻灯片拼成单个纵向长页面。

## 更新

使用个人访问令牌时，运行 `wjx agent homepage get 123456` 读取主页原稿和页面类型。只配置 ApiKey 时可用 `wjx survey get --vid 123456`，部分站点只提供元数据。局部修改需基于原 HTML。整页替换时提交完整的新文件。

```powershell
wjx survey update-ai-page `
  --vid 123456 `
  --file .\revised.html `
  --title "更新后的主页" `
  --yes --non-interactive
```

`vid` 必须是传统数字问卷编号，不能使用 `sid`。页面类型不可修改；网页、海报、PPT之间的转换请求会直接失败，不会创建替代主页或删除原主页。后端会校验目标存在、类型为 AI 主页并且属于当前企业。使用 OpenAPI 更新已发布主页时，需要先使用 `survey status --vid <vid> --state 2` 暂停，再执行更新；客户端不会自动暂停。

## 输入约束

- HTML 最长 200000 个字符。
- 标题最长 100 个字符，不能包含“问卷星”。
- 创建时 `page_type` 只能是 `0`、`1`、`2`，更新时不能传入或修改。
- 创建/更新请求不自动重试，避免重复写入。
- `--dry-run` 只输出脱敏后的请求计划，不访问服务器。

## 结果

创建和更新成功响应包含 `vid`、`sid`、`status`、`verify_status`、填写路径和 iframe 地址。OpenAPI 返回完整内容时，CLI 核对 HTML 和页面类型。在只返回元数据的站点，确认回执与读回变化后会标记 `outcome: accepted`，仍需预览核对页面。若返回 `unknown`，请先检查当前页面，避免重复写入。CLI 默认以统一 `ok/data/meta` envelope 输出，SDK 保持问卷星原始 `result/data` 响应结构。
