# 题型与 JSONL

本页适用于兼容命令 `wjx survey create` 和独立 MCP 工具 `create_survey_by_json`。JSONL 每行一个 JSON 对象，首行是问卷元数据，题目从第二行开始。

原生命令 `wjx agent survey create` 需要包含 `survey` 和 `questions` 的[单个 JSON 对象](cli.md)。请按 `wjx schema agent.survey.create` 核对支持的题型和字段。

```jsonl
{"qtype":"问卷基础信息","title":"客户满意度调查","atype":1}
{"qtype":"单选","title":"你使用过哪些服务？","select":["服务 A","服务 B","都没有"]}
{"qtype":"多项填空","title":"姓名 {_}，邮箱 {_}"}
{"qtype":"矩阵单选","title":"请评价服务","rowtitle":["响应速度","专业程度"],"select":["差","一般","好"]}
```

## 输入规则

- `qtype` 必须是 SDK 支持的中文题型名。不要把旧 API 的 `q_type`、`q_subtype`、`q_title`、`items` 直接复制到 JSONL。
- `title` 是题目标题；选择题通常使用 `select`，矩阵题使用 `rowtitle` 和 `select`。
- 表格/自增表格使用 `rowtitle` 和 `columntitle` 描述行列；自增表格的 `selects` 只有一行模板，行数边界使用 `min_rows` / `max_rows`。
- 题目默认必答。选填题写 `"requir":false` 或 `"required":false`，并在 `optionalTitles` 中列出完整题目标题。MCP 使用 `optional_titles`，CLI 传 JSON 数组，例如 Bash 中的 `--optional_titles '["其他建议"]'`。
- 两个字段都接受布尔值、数字 `0` 和 `1`，以及字符串 `"true"`、`"false"`、`"0"` 和 `"1"`。两个字段同时出现时含义必须一致。显式选填但未列出标题时，校验会拒绝该题。
- 每行都必须是合法 JSON；空行会被忽略。JSONL 总大小上限为 1 MB。
- `问卷基础信息` 行可设置 `title`、`introduction`、`endpageinformation`、`language` 和 `atype`。显式调用参数的 `atype` 优先级更高。创建接口支持 `1/2/3/4/5/6/7/9/10/11`，`8` 用户体系不能新建。

生成模板可运行 `wjx survey jsonl-template`。MCP 客户端的 `wjx://reference/question-types` 只提供 `get_survey` 读取结果的 `q_type/q_subtype` 映射，不是 JSONL 创建白名单；创建时以 SDK `JSONL_SUPPORTED_QTYPES` 与服务端校验为准。

## 基础题型

| qtype | 主要字段 | 用途 |
| --- | --- | --- |
| `单选` | `select` | 只能选择一个选项 |
| `多选` | `select` | 可选择多个选项 |
| `下拉框` | `select` | 下拉选择 |
| `排序` | `select` | 按顺序排列选项 |
| `单项填空` / `简答题` | `title` | 单行或多行文本；普通主观题使用 `简答题` |
| `多项填空` | `title` 中写多个 `{_}` | 一个题目包含多个填空 |
| `文件上传` | `ext`、`maxsize`、`uploadlimit` | 上传文件 |
| `日期` | `datelimitstart`、`datelimitend` | 日期输入 |
| `滑动条` | `minvalue`、`maxvalue` | 数值滑动输入 |
| `比重题` | `total` | 分配比例，总和由服务端校验 |

多项填空的占位符数量决定输入框数量。例如 `部门 {_}，岗位 {_}` 会生成两个输入框；不要把 `{_}` 放进 `select`。

## 矩阵与表格

| qtype | q_subtype | 主要字段 | 备注 |
| --- | ---: | --- | --- |
| `矩阵量表` | 701 | `rowtitle`、`select` | 每行一个分值 |
| `矩阵单选` | 702 | `rowtitle`、`select` | 每行选一列 |
| `矩阵多选` | 703 | `rowtitle`、`select` | 每行可选多列 |
| `矩阵填空` | 704 | `rowtitle` | 每行文本输入 |
| `矩阵滑动条` | 705 | `rowtitle`、`minvalue`、`maxvalue` | 每行滑动输入 |
| `矩阵数值题` | 706 | `rowtitle` | 仅可读取既有问卷或由 Web 编辑器配置；当前 JSONL 创建接口拒绝 |
| `表格数值` | 706 | `rowtitle`、`columntype` | 数值表格 |
| `表格填空` | 707 | `rowtitle`、`columntype` | 文本表格 |
| `表格下拉框` | 708 | `rowtitle`、`selects` | 每列独立选项 |
| `表格组合` | 709 | `rowtitle`、`types`、`selects` | 混合输入列 |
| `自增表格` | 710 | `rowtitle`、`columntitle`、`selects`、`min_rows`、`max_rows` | `columntitle` 定义列；`selects` 只有一行模板；可选行数边界 |
| `多项文件题` | 711 | `rowtitle` | 仅可读取既有问卷或由 Web 编辑器配置；当前 JSONL 创建接口拒绝 |
| `多项简答题` | 712 | `rowtitle` | 仅可读取既有问卷或由 Web 编辑器配置；当前 JSONL 创建接口拒绝 |

题型名称后缀为“题”的别名（例如 `表格组合题`、`表格填空题`）仍被 SDK 接受，但新文档和新代码优先使用不带后缀的 canonical 名称。

## 纯框架题型（默认不发布）

以下题型可以通过 `create` 建立骨架，但仅凭 JSONL 示例不能完成素材、AI 参数或代码判题配置：`折叠栏目`、`轮播图`、`AI追问`、`AI处理`、`AI访谈`、`图片OCR`、`分页计时器`、`考试代码`。包含这些题型时，未显式指定发布选项会创建为草稿；创建后应先在编辑页完善，再由用户明确要求发布。

`VlookUp问卷关联`、`矩阵数值题`、`多项文件题`、`多项简答题` 和 `当前语音` 属于读取/Web 编辑器边界，当前 JSONL 创建接口直接拒绝，不能按草稿路径重试。CLI/MCP 会在本地预检阶段停止，不会重试服务端创建。

## 评分、模型与预设

- 评分：`量表题`、`NPS量表`、`评分单选`、`评分多选`、`评价题`。
- 专业模型：`BWS`、`MaxDiff`、`图片PK`、`联合分析`、`Kano模型`、`SUS模型`、`品牌漏斗`、`货架题`、`BPTO模型`、`PSM模型`、`价格断裂点`、`层次分析`、`选项分类`、`CATI调研`、`文字点睛`、`心理学实验`、`热力图`、`情景随机`。`VlookUp问卷关联`属于读取/Web 编辑器边界。
- 预设信息：`姓名`、`基本信息`、`身份证号`、`国家及地区`、`省市`、`省市区`、`邮箱`、`手机`、`高校`、`邮寄地址`、`社会阶层`、`企业信息`、`知情同意书`。
- AI 题型：`AI追问`、`AI处理`、`AI访谈`。
- 系统字段：`设备信息`、`城市级别`、`当前语言`、`答题录音`、`分页计时器`。`当前语音`属于读取/Web 编辑器边界。

地区、高校等预设题在缺少 `leveldata` 或关联字段时可能降级为普通填空；需要稳定的级联行为时使用 `多级下拉` 并提供 `leveldata`。

`循环评价` 需要在 Web 编辑器添加子题目。`答卷摄像` 已改在问卷发送页 → 作答模式 → 音视频设置中配置。两者均不能用 JSONL 创建。创建或更新后应使用真实预览/答题页验收。

## 投票与考试

投票题使用 `投票单选` / `投票多选`，并把问卷类型设为 `atype:3`。考试使用 `atype:6`，题目可以使用 `考试单选`、`考试判断`、`考试多选`、`考试单项填空`、`考试多项填空`、`考试简答`、`考试文件`、`考试绘图`、`考试代码`。

考试 JSONL 支持以下字段：

- `correctselect`：考试选择题或单项填空的正确答案；`考试单项填空` 必填，不要用于 `考试简答` 或 `考试代码`；
- `quizscore`：题目分值；
- `answeranalysis`：答案解析；
- `codetype`：`考试代码` 必填的编程语言字符串；JSONL 服务端不保存 `code` / `initialcode`，请在 Web 编辑器设置初始代码；
- `include`、`answerlists`、`isaigrading`、`aiansweranalysis`：按题型需要使用。

考试主观题使用 `考试简答`，有标准答案的填空才使用 `考试单项填空` 或 `考试多项填空`。`考试简答` 与 `考试单项填空` 在 `get_survey` 中目前可能都返回 `q_type=5,q_subtype=5`，因此 CLI 只报告协议级读回结果，不会仅凭数字编码宣称语义已确认；代码题的判题/运行设置需要 Web 编辑器补充。


题目内容使用 JSONL 表达，问卷级设置使用设置接口；可选的 `dsl.logic` 仅描述[题目关联逻辑](wjx-xml-dsl-v1.md)。

## 运行时来源

本文解释常用字段。`q_type/q_subtype` 读取编码映射可通过 MCP Resource `wjx://reference/question-types` 查看；完整 JSONL canonical 列表和创建校验请以 SDK 的 `JSONL_SUPPORTED_QTYPES` 为准。
