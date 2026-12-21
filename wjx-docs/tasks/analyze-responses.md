# 分析答卷

## 用个人令牌查询统计

先读取问卷内容，确认实际题号。下面分别查询第 1 题的选项分布，以及按月份分组的第 1 题统计。

```bash
wjx agent survey content get 12345
wjx agent survey report get 12345 --kind statistics --topic 1
wjx agent survey report get 12345 --kind cross --group-by month --y-questions 1
```

`is_lazy_load=true` 表示使用统计快照，报告中要注明数据时效。多选题各选项的百分比之和可能超过 100%。需要逐份答卷时，按[导出答卷](export-responses.md)准备分析数据并下载文件。

## 导入已有答卷

向已有表单追加时，文件第一行是表头，后续各列按位置匹配题目。请先去掉序号、提交时间等答卷信息列。把 `12345` 换成表单编号，文件路径直接写在 `import` 后。

```bash
wjx --dry-run agent response import sample.csv --survey-id 12345
wjx agent response import sample.csv --survey-id 12345 --validate-only
```

第一条仅检查本地计划。第二条会先上传文件，再让服务端校验，不会导入答卷。含个人信息的文件须获准上传。若要按表头新建问卷，将 `--survey-id 12345` 换成 `--title "门店回访" --type form`。

确认目标、导入份数及跳过的行后，去掉 `--validate-only` 正式导入一次。非交互模式取得授权后加 `--yes`。**原文件重复导入会新增答卷。** 如果部分失败，先看 `failed_rows`，只将失败行整理为新文件追加到同一表单。结果未知时先用 `wjx agent survey get 12345` 核对答卷数。

## 读写答卷备注

以下示例为序号 1 的答卷添加备注。将内容保存为 UTF-8 的 `notes.json`。`response_index` 是答卷列表或导出文件中的序号，每次最多处理 100 份。

```json
{"items":[{"response_index":1,"note":"已核对"}]}
```

```bash
wjx agent response notes 12345 --indexes 1
wjx --dry-run agent response annotate 12345 --file notes.json
wjx agent response annotate 12345 --file notes.json --validate-only
```

开启对外查询时，答题者可能看到备注。清除备注或使用发送短信的模板时，先核对预演结果和短信费用，获得授权后带上 `--if-match` 和预演返回的 `data.if_match`。正式提交时去掉 `--validate-only`，非交互模式加 `--yes`。再用第一条命令读回核对。

## 兼容命令与本地分析

```bash
wjx response count --vid 12345
wjx response report --vid 12345
wjx response query --vid 12345 --page_size 50
wjx analytics nps --scores "[9,10,8,6,3]"
```

先获取问卷结构，再解释答案编码。`response query` 默认返回结构化 JSON；大量数据请分页读取，不要一次把全部答卷放入模型上下文。

## 独立 MCP 流程

让 AI 先调用 `get_survey` 确认问卷结构，再调用 `count_responses` 获取规模；根据总量决定是否分页读取 `query_responses`，然后调用 `get_report` 和本地分析 Tool，例如 `calculate_nps`、`calculate_csat`、`detect_anomalies` 或 `compare_metrics`。这样可以避免在只需要汇总时把全量答卷拉入上下文。

## 结果说明

报告应区分原始回收量、有效答卷、完成率和抽样口径；NPS 使用 0-10 分组，CSAT 标明 5 或 7 分量表。异常检测结果是提示，不是自动删除依据。

更多参数见 [CLI 命令](../reference/cli.md) 和 [MCP 工具](../reference/mcp-tools.md)。
