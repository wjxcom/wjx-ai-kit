# 问卷命令参考

本文记录旧命令和 OpenAPI 的 JSONL 格式。使用个人访问令牌时，优先查看 `wjx agent survey --help`。可用 `wjx schema agent.survey.create` 查看当前 CLI 随包提供的请求和响应结构，用 `wjx agent capabilities --qtypes 单选,矩阵量表` 查询题型约束。

> **全参数访问**: CLI 的显式 flags 是常用参数的子集。要使用 SDK 支持的全部参数，可通过 `--stdin` 传入 JSON：
> ```bash
> echo '{"vid":12345,"get_questions":true,"get_items":true}' | wjx survey get --stdin
> ```

## wjx survey create

用 JSONL 格式创建问卷（**唯一的 JSONL 创建方式**，登记 70+ 个 qtype；其中少数题型仅支持读取或 Web 编辑器配置）。每个非空行是一个完整 JSON 对象，首行必须是 `qtype` 为 `问卷基础信息` 的元数据。

```bash
wjx survey jsonl-template --type 1 --raw > survey.jsonl
# 编辑 survey.jsonl 后创建
wjx survey create --file survey.jsonl
wjx survey create --file survey.jsonl --type 6 --publish
wjx survey create --file survey.jsonl --dry-run    # 预览解析结果
```

| Flag | 必填 | 说明 |
|------|------|------|
| `--file <path>` | 推荐 | 从文件读取原始 JSONL，最不易受 shell 转义影响 |
| `--jsonl <s>` | 与 `--file` 二选一 | 直接传入 JSONL 字符串 |
| `--stdin` | 与上述来源二选一 | 全局选项；从 stdin 读取一个包含 `jsonl` 字段的 JSON 参数对象 |
| `--title <s>` | 否 | 覆盖 JSONL 中的问卷标题 |
| `--type <n>` | 否 | 1=调查, 2=测评, 3=投票, 6=考试, 7=表单, 10=量表（需 ApiKey）, 11=民主评议 |
| `--optional_titles <json>` | 否 | 允许设为选填的题目标题 JSON 数组 |
| `--publish` | 否 | 要求创建后立即发布，首次写入前需确认。默认行为见下方发布策略 |
| `--creater <s>` | 否 | 创建者子账号 |
| `--dry-run` | 否 | 预览解析结果，不实际创建 |

### JSONL 格式

```jsonl
{"qtype":"问卷基础信息","title":"服务满意度调查","introduction":"感谢您的参与","atype":1}
{"qtype":"单选","title":"您对本次服务是否满意？","select":["满意","一般","不满意"]}
{"qtype":"矩阵单选","title":"请评价以下方面","rowtitle":["响应速度","服务态度"],"select":["差","一般","好"]}
```

关键规则：

- 第一行使用 `qtype:"问卷基础信息"`；不要使用 `_meta`。
- 题型使用中文字符串 `qtype`；不要传 `q_type`、`q_subtype`、`q_title`、`items` 等旧接口结构。
- 普通选择题的选项写入 `select`，矩阵题的行和列分别写入 `rowtitle`、`select`。
- 默认题目必答。仅当题目标题同时列入 `--optional_titles` 时，才写 `"requir":false`。
- 先运行 `wjx survey jsonl-template --type <n> --raw`，从当前 CLI 模板开始生成调查、投票、考试、表单或量表。

### 发布策略

未传 `--publish` 时，使用个人令牌（PAT）创建的问卷默认为草稿，切换到 ApiKey 后也保留草稿。直接使用 ApiKey 时，普通题型默认立即发布。

显式传入 `--publish` 时，无论使用哪种凭据，都要在首次写入前确认。非交互模式下，显式发布或使用个人令牌创建带 `--dsl` 逻辑的问卷时，需在用户授权后传入 `--yes`，否则不会创建问卷。

下列纯框架题型只有骨架，必须在问卷星编辑页补充素材或配置，未指定 `--publish` 时 SDK 会以草稿创建：`折叠栏目`、`轮播图`、`AI追问`、`AI处理`、`AI访谈`、`图片OCR`、`分页计时器`、`考试代码`。`VlookUp问卷关联`、`矩阵数值题`、`多项文件题`、`多项简答题` 和 `当前语音` 只能读取既有问卷或由 Web 编辑器配置，当前 JSONL 创建接口直接拒绝，遇到它们应转 Web 编辑器，不要按草稿路径重试。`循环评价` 需要在 Web 编辑器添加子题目。`答卷摄像` 已改在问卷发送页 → 作答模式 → 音视频设置中配置。两者均不能用 JSONL 创建。

创建后请先获取问卷详情和编辑入口，完成二次编辑并由用户明确要求发布时，再使用发布操作；AI 不得为这些题型自行追加 `--publish`。

完整字段、中文题型名和示例见 [question-types.md](question-types.md)。

### 通过 stdin 传参

`--stdin` 读取的是一个 JSON 参数对象，**不是**原始 JSONL 文本。优先使用 `--file`。必须使用 stdin 时，将完整 JSONL 编码为对象的 `jsonl` 字符串：

```bash
printf '%s\n' '{"jsonl":"{\"qtype\":\"问卷基础信息\",\"title\":\"客户需求调查\",\"atype\":1}\n{\"qtype\":\"单选\",\"title\":\"请选择使用频率\",\"select\":[\"每天\",\"每周\"]}"}' \
  | wjx survey create --stdin --dry-run
```

### 创建响应中的填写地址字段

创建问卷后的回复默认提供可点击的预览链接，例如「[预览《问卷标题》](实际地址)」，并标明草稿或已发布状态；草稿及含 DSL 逻辑的问卷也适用。用户明确要求编辑入口时再补充编辑链接。地址获取与校验遵循以下流程，无法取得可靠路径时明确说明。

`create` 成功后先保留并结构化解析完整 JSON 响应。当前 CLI 只格式化服务端原始字段，不会自动从这些字段派生 `fill_url`；不要把字段不存在误判成没有填写地址，也不要因此用 `vid` 猜路径。常见字段含义如下（字段可能位于响应的 `data` 或问卷记录对象中）：

| 字段 | 含义 | 用途 |
|------|------|------|
| `vid` | 后台问卷编号 | 定位问卷、后续 API 操作；不能直接放入填写路径 |
| `sid` | 服务端生成的填写短编号 | 校验公开填写地址中的标识 |
| `activity_domain` | 服务端返回的填写域名 | 作为 URL 的 base，不要擅自替换为其他域名 |
| `pc_path` | 服务端返回的电脑端填写路径 | 有效时优先用于桌面端填写地址 |
| `mobile_path` | 服务端返回的移动端填写路径 | 没有 `pc_path` 时可使用 |
| `fill_url` | API/CLI 已归一化的填写地址（可能不存在） | 存在且通过校验时可直接使用 |

当响应没有可用的 `fill_url` 时，只用同一条记录返回的域名和路径组合地址；等价于：

```js
const fillUrl = new URL(record.pc_path || record.mobile_path, record.activity_domain).toString();
```

组合前必须确认 `activity_domain` 是 API 返回的合法 `http(s)` 域名，`path` 是 API 返回且以允许的填写路由（例如 `/m/`、`/vm/` 或 `/jq/`）开头，并核对路径中的公开标识是短 `sid`。路径不能是把数字 `vid` 插入这些路由得出的猜测值；字段缺失或校验失败时，报告“服务端未提供可验证的填写路径”。不要从 `survey get` 或 `survey url --help` 探索填写地址。

获取刚创建问卷的推荐流程：

1. 保存 `create` 的完整 JSON 成功响应，不要用 `head` 截断或用文本搜索提取字段。
2. 在创建响应中先查找已归一化的 `fill_url`；没有时，用同一记录的 `activity_domain` 与 `pc_path`/`mobile_path` 按上面的规则组合并校验。
3. 如果创建响应没有可验证路径，取其中的 `vid`/`sid`，保持筛选和排序条件不变，按 `survey list` 的 `page_index`、`page_size`、`total_count` 逐页查找相同 `vid` 的记录，再从该记录读取短路径。
4. 列表中也没有服务端路径时，明确报告暂时无法取得填写链接；不要改用编辑地址、创建地址或数字 `vid` 路径。

## wjx survey list

查询问卷列表。

列表返回的 `activitys` 记录通常包含 `vid`、`sid`、`activity_domain`、`pc_path`、`mobile_path` 等原始字段，实际版本可能没有 `fill_url`。填写地址优先使用 API/CLI 已提供并通过校验的 `fill_url`；否则按上一节用同一记录的 `activity_domain` 与 `pc_path`（或 `mobile_path`）组合。**禁止**用数字 `vid` 自行拼接 `/m/<vid>.aspx`、`/vm/<vid>.aspx` 或 `/jq/<vid>.aspx`。

```bash
wjx survey list
wjx survey list --name_like "满意度" --status 1
```

| Flag | 说明 |
|------|------|
| `--page <n>` | 页码（默认 1） |
| `--page_size <n>` | 每页数量（默认 10） |
| `--status <n>` | 状态筛选：0=未发布, 1=已发布, 2=已暂停, 3=已删除（回收站，可恢复）, 4=彻底删除（不可恢复）, 5=被审核 |
| `--atype <n>` | 类型筛选：1=调查, 2=测评, 3=投票, 4=360度评估, 5=360评估无测评关系, 6=考试, 7=表单, 8=用户体系, 9=教学评估, 10=量表, 11=民主评议 |
| `--name_like <s>` | 名称模糊搜索（最多 10 字符） |

**--stdin 可用的额外参数**: `sort`(0-5 排序), `creater`(子账号筛选), `folder`(文件夹), `is_xingbiao`(星标), `query_all`(包含子账号问卷，仍然分页), `verify_status`(1=已通过/2=审核中/3=未通过/4=待实名), `time_type`(0=不按时间查询（默认）/1=按问卷开始时间/2=按问卷创建时间), `begin_time`/`end_time`(毫秒时间戳)

### 分页响应与 AI 处理规则

成功响应的分页结构如下，`activitys` 是以问卷编号为键的对象：

```json
{
  "ok": true,
  "data": {
    "page_index": 1,
    "page_size": 10,
    "total_count": 23,
    "sort": 1,
    "activitys": {
      "12345": {
        "vid": 12345,
        "title": "示例问卷",
        "sid": "AbC123x",
        "activity_domain": "https://www.wjx.cn",
        "pc_path": "/vm/AbC123x.aspx",
        "mobile_path": "/m/AbC123x.aspx"
      }
    }
  }
}
```

上例中的路径表示服务端原样返回的字段，仅用于说明响应结构；不得把 `AbC123x` 替换成数字 `vid`，也不得脱离 API 响应套用路径模板。

- 将 `total_count` 作为当前筛选条件下的问卷总数，将 `Object.keys(activitys).length` 作为本页实际数量。
- 普通列表请求可以只展示当前页，但必须报告总数和页码：总页数为 `Math.ceil(total_count / page_size)`。
- 用户要求全部结果时，保持所有筛选和排序参数不变，查询第 1 页到总页数，并核对累计数量等于 `total_count`。
- 不要把 `--query_all` 当作自动翻页开关；它只扩大账号查询范围。
- 机器解析、分页或链接查找不要为问卷列表使用 `--format table`；该模式只展示部分问卷行，可能隐藏 `sid`、域名、填写路径以及 `total_count`、`page_index`、`page_size`。安装完成后可以额外用它做人工可读验收，但不能从表格推断总数或链接。
- 使用 JSON 解析器读取完整响应，不要用 `head` 截断 JSON 或用 `grep` 搜索字段。为刚创建的问卷找链接时，先用创建响应里的 `vid`/`sid`；仅在创建响应没有可验证路径时按页定位目标记录。

## wjx survey get

获取问卷详情。

```bash
wjx survey get --vid 12345
```

| Flag | 必填 | 说明 |
|------|------|------|
| `--vid <n>` | 是 | 问卷编号 |


`survey get` 用于读取问卷内容、设置或题目详情，不是获取填写地址的必经步骤。填写地址应先使用创建响应或列表记录中的 `fill_url`/`activity_domain`/`pc_path`/`mobile_path`。

## wjx survey status

修改问卷发布状态。

```bash
wjx survey status --vid 12345 --state 1   # 发布
wjx survey status --vid 12345 --state 2   # 暂停
wjx survey status --vid 12345 --state 3   # 删除
```

| Flag | 必填 | 说明 |
|------|------|------|
| `--vid <n>` | 是 | 问卷编号 |
| `--state <n>` | 是 | 1=发布, 2=暂停, 3=删除 |

## wjx survey settings / update-settings

```bash
wjx survey settings --vid 12345
wjx survey update-settings --vid 12345 --time_setting '{"max_answer_seconds":3600}' --dry-run
```

获取设置只需 `--vid`。更新设置的 flags：

| Flag | 说明 |
|------|------|
| `--vid <n>` | 问卷编号（必填） |
| `--api_setting <json>` | API 参与次数限制，例如 `{"limit_type":1}`。启用及格限制用 `{"limit_type":-9999,"passing_score":60}`。不支持 `api_state`。 |
| `--after_submit_setting <json>` | 提交后处理设置 JSON；字段以当前返回为准 |
| `--msg_setting <json>` | 数据推送设置，例如 `{"post_url":"https://example.com/hook","quick_post":true,"retry":true}`。不支持通知邮件主题 `email_subject`。 |
| `--sojumpparm_setting <json>` | 直接传入自定义链接的限制字段，例如 `{"join_limit":2}`。查询结果中的 `sojumpparm_activity_setting` 和 `sojumpparm_global_setting` 分别表示问卷和企业设置，可单独提交 `{"sojumpparm_activity_setting":{"join_limit":2}}`。企业级更新需直接传字段并指定 `global_set: true`。不能混合提交不同范围，也不支持 `sjmid`。 |
| `--time_setting <json>` | 开放和截止时间分别使用 `begin_time`、`end_time`，例如 `{"begin_time":"2026-12-20 00:00:00","end_time":"2026-12-21 23:59:59"}`。未设置时查询结果可能省略整组。 |

OpenAPI（ApiKey）每次调用只更新一个设置组；有多个组要改时，分别运行命令，避免服务端部分写入。AgentToken 路径按智能体 API 的原子更新契约处理多个设置块。CLI 先读取受影响的设置，再合并提交并读回验证。若致谢语仍为写入前的值，CLI 最多等待约 30 秒重新查询，期间不会重复写入。若接口没有返回 API 参与限制或目标范围的自定义链接设置，CLI 会在写入前停止。仅供读取的说明、版本和完整回包不应作为旧设置参数传回。

### 旧字段与智能体 API 的对应关系

下表适用于已支持个人令牌通道的 `survey update-settings`。原生 `wjx agent survey settings update --file settings.json` 直接使用右列字段，可用 `wjx schema agent.survey.settings.update` 查看本机版本的契约。

| 旧参数 | JSON 中的旧字段 | 智能体 API 写入与条件 |
|---|---|---|
| `time_setting` | `begin_time`、`end_time` | 分别写 `time.start_at`、`time.end_at`，空字符串取消对应的时间。 |
| `time_setting` | `begin_words`、`end_words`、`daily_outoftime_words` | 分别写 `time.not_started_message`、`time.ended_message`、`time.outside_window_message`。 |
| `time_setting` | `daily_start_time1/2`、`daily_end_time1/2` | 读取 `time.daily_windows`，合并对应时段的起止值，保留其他时段。清除某段时将该段两个端点同时设为 `null`。 |
| `time_setting` | `max_answer_seconds`、`max_no_operat_seconds`、`max_tab_screen_count` | 仅适用于考试。依次写 `time.time_limit.seconds`、`anti_cheat.max_idle_seconds`、`anti_cheat.max_tab_switches`。传 0 取消对应限制。 |
| `after_submit_setting` | `show_thanks`、`go_redirect`、`thank_words` | 选择 `after_submit.configured_action` 的 `thanks` 或 `redirect`；两种动作不可同时开启。非空感谢语写 `thanks_message`。 |
| `after_submit_setting` | `redirect_url`、`redirect_words` | 写 `after_submit.redirect.url` 和 `.message`。只提供新地址会选择跳转模式。 |
| `after_submit_setting` | `redirect_with_answer`、`redirect_with_ajaxanswer`、`redirect_with_activitycontent` | 前两个布尔值决定 `redirect.delivery`（普通跳转、表单 POST、Ajax 转发或仅 Ajax 请求），第三个控制 `redirect.include_questionnaire`。单改开关时参考问卷现有设置。更换地址时，按提示明确是否继续向该地址发请求、转发答卷或携带问卷内容。 |
| `msg_setting` | `post_url`、`retry` | 写 `data_push.url`、`data_push.retry`。`false` 关闭失败重发，`null` 保留对应旧值。空字符串地址关闭问卷自己的推送，此时省略 `retry`。 |
| `sojumpparm_setting` | `join_limit`、`only_limit_join`、`expiresec` | `url_params.per_link` 接受 0（不限）、1～5（总次数）、−1～−5（每日次数）或 999（打开链接计一次）。后两项分别写 `only_from_link`、`generated_link_expire_seconds`，0 或空字符串取消有效期。 |
| `sojumpparm_setting` | `signature_verify`、`allow_queryresult`、`allow_edit_result`、`global_set` | 前三项分别对应 `url_params.verify_signature`、`allow_query_result`、`allow_edit_answer`。关闭签名时同时关闭凭链接查询及修改答卷。指定 `global_set:true` 更新企业默认值时，需使用主账号 ApiKey。CLI 读取企业设置，合并指定字段，再写入并读回核验。 |
| `sojumpparm_setting` | `over_redirect_url`、`over_tips` | 非空时分别写 `url_params.over_limit_redirect.url`、`answer_limits.repeat_message`；空值保留已有设置。 |
| `api_setting` | `limit_type`、`passing_score` | 0 取消限制，1 或 −1 分别将 `partner_limits.per_api_joiner` 设为总计或每日一次，−9999 启用 `block_after_passing`。仅改及格分（0～999）时，原模式必须已开启。显式开启但不填分数时保留已有阈值，首次开启用 60。 |

`msg_setting.quick_post` 和 `msg_setting.post_url_global` 需要 ApiKey。旧的 `after_submit_setting.show_scores`、`invalid_answer_words` 不提供自动换算。个人令牌通道遇到未支持的字段会返回 `INPUT_ERROR` 并指出字段名；只读取推送配置时服务端不会返回完整地址。

## wjx survey delete

普通删除进入回收站（status=3，可恢复）。使用个人令牌且未指定用户名时，按提示在网页确认。指定 `--username` 或使用 `--completely` 彻底删除（status=4，不可恢复）需要主账号 ApiKey。

```bash
wjx survey delete --vid 12345 --username admin
wjx survey delete --vid 12345 --completely   # 未传用户名时从问卷 creater 读回
```

使用 ApiKey 时，删除请求只发送一次。CLI 会在写后以有界只读轮询等待服务端状态收敛：普通删除必须读回 `status=3`，`--completely` 必须读回 `status=4`。仅返回“问卷不存在”不能证明任一删除状态，结果会报告为 `unknown`。

| Flag | 必填 | 说明 |
|------|------|------|
| `--vid <n>` | 是 | 问卷编号 |
| `--username <s>` | 否 | 指定用户名时会传给接口校验归属，若与读回的创建者冲突则停止删除。使用 ApiKey 且省略用户名时，必须能读到 `creater` |
| `--completely` | 否 | 彻底删除（不进回收站） |

## wjx survey url

只生成问卷的创建或后台编辑链接（无需 API 签名），**不会生成答卷人填写链接**。填写链接必须来自 API 返回的短 `sid` 和填写路径，不能用本命令探查或推导。

```bash
wjx survey url --mode create --name "新问卷"
wjx survey url --mode edit --activity 12345
```

| Flag | 必填 | 说明 |
|------|------|------|
| `--mode <s>` | 否 | "create"（默认）或 "edit" |
| `--name <s>` | 否 | 问卷名称（create 模式） |
| `--activity <n>` | edit 模式是 | 问卷编号（edit 模式） |

三类地址的用途：

| 地址类型 | 来源 | 面向对象 |
|------|------|------|
| 填写地址 | 创建/列表响应的 `fill_url`，或 `activity_domain` + `pc_path`/`mobile_path` | 答卷人 |
| 编辑地址 | `wjx survey url --mode edit --activity <vid>` | 问卷管理员 |
| 创建地址 | `wjx survey url --mode create --name <name>` | 创建问卷的管理页面 |

## wjx survey preview-url

仅传 `--vid` 时，返回值包含 `verified: false`、`fallback: "vid"` 和 `warning`。该地址可能返回 404，请使用真实的 `sid` 并确认可以填写后再分发。

生成答卷人使用的填写/预览链接。优先传 API 返回的 `sid`，同时传入两者时以 `sid` 为准。`--vid` 仅是为旧脚本保留的兼容 fallback：CLI 会推导一个 `/vm/<vid>.aspx` 地址，但它没有经过服务端 `sid` 或填写路径验证，必须标注为未验证的兼容预览地址，不能作为已确认的公开填写链接交付。

```bash
wjx survey preview-url --sid <sid>
wjx survey preview-url --vid 12345  # 仅兼容 fallback，结果未经过服务端验证
```

该命令不是后台编辑链接；编辑问卷请使用 `wjx survey url --mode edit --activity <vid>`。不要自行用数字 `vid` 拼接 `/m/`、`/vm/` 或 `/jq/` 路径。

## wjx survey shortlink

将问卷填写长链接转换为适合短信发送的短链接。`--url` 必须是问卷填写地址，支持带查询参数的 URL；参数会由 SDK 使用标准 URL 编码后传给问卷星短链接接口。自定义域名可用，但路径必须是 `/m/<sid>.aspx`、`/vm/<sid>.aspx` 或 `/jq/<sid>.aspx`。

```bash
wjx survey shortlink --url "https://www.wjx.cn/vm/w4GZh.aspx?source=短信&campaign=春季"
```

该操作由主账号使用自己的企业 ApiKey 执行。用 `--dry-run` 可离线查看 GET 请求和编码后的 `url` 参数。

## 其他 Survey 命令

| 命令 | 用法 |
|------|------|
| `wjx survey tags --username user` | 获取题目标签列表 |
| `wjx survey tag-details --tag_id 123` | 获取标签下的题目详情 |
| `wjx survey clear-bin --username user` | 清空回收站；不传 `--vid` 执行批量清理，传 `--vid N` 使用彻底删除动作并验证该问卷进入 `status=4` |
| `wjx survey upload --file_name img.png --file <base64>` | 上传文件（png/jpg/gif/bmp/webp，~4MB） |


## Survey JSON 与逻辑

问卷内容的创建和修改统一使用 Survey JSON（JSONL）；涉及关联、显示隐藏、跳题、引用或随机时，必须通过独立的 `dsl.logic` 提交逻辑：

```json
{"dsl":{"logic":"logic { if \"2::1\" then show \"3\"; };"}}
```

完整请求的 `jsonl` 是只定义问卷内容的 JSONL 字符串；`dsl` 是对象，只包含 DSL 文本字符串 `logic`。无逻辑时省略 `dsl`。不要将 `relation`、`referselect` 等 JSON 逻辑字段作为创建或修改逻辑的方式；具体规则见 [题目逻辑与引用方向](logic.md)。服务端将 DSL 转换为原生逻辑属性。

SDK 使用 `createSurveyByJson` / `updateSurveyByJson`；CLI 使用 `survey create` / `survey update`；MCP 使用 `create_survey_by_json` / `update_survey_by_json`。普通查询 `getSurvey` / `survey get` / `get_survey` 从实际 XML 返回可编辑的 `dsl.logic`。

仅修改逻辑时提交 `vid + dsl`；修改题目时提交 `vid + jsonl`，可同时提交 `dsl`。修改不会隐式重新发布或迁移创建者。修改请求执行一次，之后从普通查询验证实际保存结果。

服务端将 DSL 解析并转换为 XML 的 Relation、ItemRelation、AnytimeJumpto、ReferTopic 等原生逻辑属性。XML 中不保存 DSL 原文或新增的 DSL 节点。仅修改逻辑时在原 XML 上更新对应属性，保留题目、选项、分页、设置和扩展数据。

```text
创建：Survey JSON -> 题目 XML；dsl.logic -> 原生 XML 逻辑；校验后保存 XML
修改逻辑：实际 XML -> dsl.logic -> AI 修改 -> 原生 XML 逻辑 -> 更新原 XML
```

CLI 示例：

```powershell
wjx --dry-run survey create --file survey.jsonl --dsl '{"logic":"logic { if \"2::1\" then show \"3\"; };"}'
wjx survey get --vid 12345
wjx --yes survey update --vid 12345 --dsl '{"logic":"logic { if \"2::2\" then show \"3\"; };"}'
wjx --yes survey update --vid 12345 --file survey.jsonl
```

修改问卷结构时，已有的答卷索引保护继续生效；无答卷问卷确需结构变更时显式使用 `--allow-breaking-changes`（SDK 为 `allowBreakingChanges`，MCP 为 `allow_breaking_changes`）。
