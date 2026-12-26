import { CliErrorHandled } from "../lib/errors.js";
import { findAgentCommandBinding, SETTINGS_READ_BLOCKS } from "../lib/agent/bindings.js";
import { AgentInputError, AGENT_BASE_URL_ENV, DEFAULT_AGENT_BASE_URL } from "../lib/agent/client.js";
import { AGENT_TOKEN_ENV, SUB_ACCOUNT_LOGIN_HINT } from "../lib/agent/credentials.js";
import { errorEnvelope } from "../lib/agent/failures.js";
import { findAgentOperation, loadBundledAgentManifest } from "../lib/agent/manifest.js";
import { runAgentLogin, runAgentLogout, runAgentMcp, runAgentOperationCommand, writeAgentEnvelope, } from "../lib/agent/runtime.js";
const AGENT_HELP = `
创建问卷：wjx agent survey create --help 里有问卷 JSON 写法与题型速查（全部题型名与字段），
  按它写好文件直接创建即可，不需要先查 capabilities 或 --validate-only。
  例外：按调研需求表（带题号、选项编码、显示条件、终止、随机、配额说明）建卷或核对已建问卷时，
  支持调研指南的站点可用 wjx agent capabilities --guide research_spec；旧站点请用 capabilities 和 survey create --help。
读取设置：wjx agent survey settings get <survey_id> --sections time,share_query（--sections 必须写，只列要看的块，全部块名见该命令的 --help）。
看结果：某几道题各选项的人数、比例用 survey report get，直接返回；整卷分析或要答卷数据文件用 survey analysis prepare，在后台生成。

输出（仅 wjx agent 命令组）：
  结果信封以 JSON 写到 stdout，失败时同样写到 stdout（其他 wjx 命令把失败写到 stderr）。
  信封字段：ok、code、message、write_state、retryable、retry_after_seconds、data、
  previews、errors、warnings、next_actions、request_id、error_id（服务端记了错误日志时的编号，联系客服时提供）；空字段不输出。
  wjx agent mcp 的 stdout 只用于 MCP 协议，启动失败信息写到 stderr；加 --cursor-config 只输出 Cursor 配置。

退出码（仅 wjx agent 命令组）：
  0 成功；2 需修正输入；3 需重新授权；4 可重试（自动重试已用尽）；
  5 写入结果未知（不要直接重试，先确认结果）；1 其他，包括需要用户确认（CONFIRMATION_REQUIRED，按 next_actions 处理）。

凭据与地址：
  业务命令只使用 ${AGENT_TOKEN_ENV} 或 wjx agent login 保存的个人访问令牌。登录时如有默认 ApiKey，会联网核对所属企业。
  需要自动切换凭据时，请使用对应的 wjx survey 或 wjx response 命令。
  ${AGENT_BASE_URL_ENV} 指定智能体 API 地址，默认 ${DEFAULT_AGENT_BASE_URL}。
  WJX_AGENT_TOKEN_PATH 指定个人令牌文件位置。WJX_AGENT_TIMEOUT_MS 设置单次请求超时（1–600000 毫秒，默认 65000）。

预演与校验：
  --dry-run 只打印脱敏后的请求计划，不发送请求；
  --validate-only 让服务端校验但不执行本次修改；response import 校验本地文件时仍需先上传文件，
  不需要确认。建卷、复制一般不需要先校验：直接提交时做同样的完整校验，不通过不会写入，
  并一次列出全部问题。修改设置建议先 --validate-only，把改动告诉用户；删除不带 --confirm-token 时自动预演。

确认：publish、pause、delete、settings update、content edit、content restore、logic set、quota set、response import、response annotate、homepage update、homepage publish、company settings update
  会改变答题者能否填写、问卷或企业设置、题目或对外的页面，需要 --yes 或在终端交互确认（--validate-only 除外）。delete 另要用户在问卷星网页确认（见 survey delete --help），
  开启了发布验证的账号 publish、homepage publish 也要用户在网页确认（见 survey publish --help），--yes 不能代替网页确认。
  wjx agent mcp 不做本地确认：由宿主按工具注解（destructiveHint 等）请用户审批，
  服务端另有预演（dry_run）、版本核对（if_match）与删除的网页确认（confirm_token）。

重试：create、copy、homepage create、asset import 带幂等键，遇到可重试的结果用同一个键自动重试；publish、pause、delete、
  settings update、content edit、content restore、homepage update、homepage publish、company settings update 按问卷或企业占位、不按内容去重，
  另一个写操作正在执行（OPERATION_IN_PROGRESS）时不自动重试，先重新读取再决定是否再次调用。
  homepage publish 遇到 AI 审核中（AI_REVIEW_PENDING）时按回包的等待时间原样重试，接着等同一次审核、不重复扣点。
  asset upload 带幂等键；文件一律先申请直传、直传到 OSS 后再登记，直传或登记失败时按回包的 next_actions 处理
  （登记没完成的用 wjx agent asset complete <upload_id>），不要用上次的幂等键重新上传。
`;
/** Extra help for `asset upload`: where each kind of file goes and when it can be used. */
const ASSET_UPLOAD_HELP = `
文件去向（都是先申请直传、把文件直传到 OSS、再自动登记）：
  --scene survey_responses_import：xlsx、xls、csv，非空且不超过 4 MB；--purpose 省略或写 document。
    将 data.asset.url 交给 response import --url；也可直接用 response import <本地文件>。
  --scene ai_theme_css --survey-id <问卷ID>：非空 .css 文件，不超过 200 KB，不传 --purpose。
    将 data.asset.file_name 填入同一问卷的 ai_theme.file_name，不能同时提交 css。
  图片 png、jpg、jpeg、gif、webp，不超过 10 MB，按文件头判断类型。上传后在网页“图库选择”中查看。
  ready 表示已登记。上传成功后只需告知素材编号。用户需要直链时再核对 url_status，仅 verified 时提供链接。
  --purpose video（mp4、avi、mov、wmv）、audio（mp3）、document（pdf、doc、docx、xls、xlsx、ppt、pptx、txt）：进多媒体素材库，
    只对企业版付费用户开放、按个数计配额；视频要转码、音频文档要客服审核，asset get 的 status 为 ready 后才能放进题干（文档不能放进题干）。
  --purpose experiment --survey-id <问卷编号> --experiment-type jsPsych|PsychoPy：实验嵌入题的实验文件（zip，根目录要有 index.html，
    不超过 50 MB），只能用在这份问卷里；回包 status 为 processing 时过几秒用 wjx agent asset get <asset_id> 再查，ready 后再写进实验嵌入题。
  --purpose online_sign --survey-id <问卷编号>：在线签署题的签署文件（pdf、doc、docx、jpg、jpeg、png，不超过 20 MB）：图片在本机先转成单页 PDF（同网页），PNG 最多 8,388,608 像素，解压后最多 40 MiB。Word 由服务端转成 PDF，
    回包带每页尺寸，只能用在这份问卷的在线签署题里。
`;
/** Extra help for `company settings update`: the request file shape and the if_match rule. */
const COMPANY_SETTINGS_UPDATE_HELP = `
设置 JSON 写法（--file 指向的文件，内容原样作为请求体；if_match 用 --if-match 传）：
  {"hide_source": true,
   "redirect": {"url": "https://example.com/done", "delivery": "get"},
   "data_push": {"url": "https://example.com/push", "secret": "s1"},
   "exam_push_global": {"survey_id": "305186523"}}
  只写要改的块，按字段合并，没写的不变；null 清除整块（exam_push_global 为 null 取消全局）。
  设置跳转、推送、全局阅卷推送会把答卷发到外部，关闭隐藏来源会让结果里显示答题者来源：
  先 --validate-only 把 data.changes、data.effects 与 data.following 告诉用户，同意后带 --if-match <data.version> 与 --yes 正式修改；
  返回 SURVEY_CHANGED 说明企业设置已被修改，重新读取后再决定。
`;
/** Extra help for `survey settings update`: the request file shape and the if_match rule. */
const SETTINGS_UPDATE_HELP = `
设置 JSON 写法（--file 指向的文件，内容原样作为请求体）：
  {"time": {"end_at": "2026-11-30T18:00:00+08:00"},
   "answer_limits": {"per_device": {"max": 1, "period": "total"}},
   "if_match": {"time": "<versions.time>"}}
  块名与字段名同 wjx agent survey settings get 的返回：只写要改的块和字段，省略的不变，null 表示清除；
  一次可以改多个块，全部校验通过才写入。
  ai_theme 设置外观主题。custom_result 首次生成自定义答卷结果页：先读取 has_page 和 versions.custom_result。
  has_page=false 时写 custom_result.html（完整 HTML，最多 200000 字符），带 if_match.custom_result 预演；
  正式保存会立即对提交者生效。已有页面只能到网页设计器修改。--validate-only 不保存。
  自定义结果页草稿预览：用 wjx-cli-use 的 references/preview-result.mjs 加 --serve，返回 preview_url 供本机浏览器打开。
  会把答卷发到外部、公开结果、动用奖品资金或不可撤销的修改必须带 if_match
  （块名 → 版本，取自 settings get 或 --validate-only 回包的 data.versions）。
  先 --validate-only 查看 data.changes 与 data.effects，再带 --yes 正式修改。
  若回包要求网页确认，请用户打开 data.confirmation.url。确认后保留原设置块，用预演返回的 data.versions 填 if_match，
  去掉 --validate-only，带 --confirm-token <data.confirm_token> 和 --yes 正式提交。
`;
/** Extra help for `survey content edit`: the operations file and the version rule. */
const CONTENT_EDIT_HELP = `
修改操作 JSON 写法（--file 指向的文件：操作数组，或 {"operations": [...]}）：
  [{"op": "update", "index": 2, "expect_title": "您通常在", "set": {"required": true, "limits": {"max_select": 3}}},
   {"op": "update_option", "index": 2, "option": 1, "set": {"title": "工作日午餐"}},
   {"op": "add_options", "index": 2, "options": [{"title": "其他"}]},
   {"op": "insert", "after": 2, "question": {"qtype": "单选", "title": "是否愿意回访", "select": ["愿意", "不愿意"]}}]
  --if-match 取最近一次建卷、复制、读取或修改回包的 data.editing.version。刚建好的问卷可从 data.questions_map 核对题号。
  缺少版本或不清楚题目内容时，先 wjx agent survey content get <survey_id> --content-format full，index 用回包的 index。
  一批里的编号都指读取时的内容；整批全部生效或都不生效，问题一次列全。
  {"op": "move", "index": 5, "after": 0}（after 写题目编号，0 表示最前，"end" 表示末尾）
  {"op": "duplicate", "index": 3}、{"op": "convert_qtype", "index": 5, "qtype": "多选"}
  op 还有 update_survey、delete、delete_options、set_options、resync_linked，字段写法见操作说明（wjx agent mcp 的工具说明）。
  图片先在图库里找（wjx agent asset gallery），没有时用 wjx agent asset upload 上传或 asset import 按网址导入：
  题干写 set.media [{"asset_id": …}]，选项写 update_option 的 set.image {"asset_id": …}；
  题干里的视频、音频用多媒体素材库里 status 为 ready 的素材（wjx agent asset media）；
  选项与行的文字在所有操作里都叫 title：insert 的选项写成 {"title": "选项文字", "image": {"asset_id": …}}。
  计分题（量表等）追加选项要带 value；改译文加 --language <语言代码>。
  整题自动计算可用 update 的 set.js_function：{"code":"function gs(q1,q2){return Number(q1)+Number(q2);}","allow_edit":false}。
  先用 content get --content-format full --include-js-code 核对原公式和题号。需企业尊享版，保存会替换目标题原公式。
  改了 js_function 的，保存后带相同读取参数核对，并在预览中验证结果；其他修改看回包的 data.questions（改后的题目文本），要精确字段值（选项分值、limits）时用 content get 核对。行或空上的 row_js_functions 只读。
  已获授权且没有答卷的草稿可直接带 --yes 修改。已发布或已有答卷时，先 --validate-only 查看 data.changes 与 data.impacts，告知用户并确认后再带 --yes 正式修改。
  返回 SURVEY_CHANGED 时重新 content get 后再改，不要原样重试。修改前的内容存为 data.history_version，
  可用 wjx agent survey content restore <survey_id> --history-version <n> --if-match <当前 data.editing.version> 撤销。
`;
/** Extra help for `survey delete`: the browser confirmation of the delete. */
const SURVEY_DELETE_HELP = `
删除要用户在问卷星网页上确认（--yes 只是本地确认，不能代替网页确认）：
  wjx agent survey delete <survey_id>
    在终端里运行：先预演并显示将删除的问卷（标题、状态、答卷数），打印确认链接；
    用户在已登录问卷星的浏览器打开链接、核对后点“确认删除”，回到终端按回车即删除。
    被其他程序或智能体调用（没有终端，或 --non-interactive）：不等待，输出预演结果、确认链接与 confirm_token，
    退出码 1、code 为 CONFIRMATION_REQUIRED、next_actions 为 user_action。请用户打开链接确认后执行：
  wjx --yes agent survey delete <survey_id> --if-match <data.if_match> --confirm-token <data.confirm_token>
  令牌 10 分钟内有效、只能用一次。还没确认时返回 CONFIRMATION_REQUIRED：请用户确认后原样重新执行，不要自动重试，
  也不要自己打开链接代替用户确认。令牌失效（errors[0].code 为 CONFIRMATION_INVALID）时去掉 --confirm-token 重新执行，重新预演。
  --validate-only 只预演，同样返回确认链接与 confirm_token。问卷已在回收站时直接返回成功（already_deleted）。
`;
/** Extra help for `survey publish` and `homepage publish`: the browser confirmation of publishing. */
const PUBLISH_CONFIRM_HELP = `
发布验证：问卷星开启了发布验证时，个人访问令牌的发布要用户先在问卷星网页确认（--yes 只是本地确认，不能代替网页确认）：
  第一次执行返回 CONFIRMATION_REQUIRED（退出码 1），data.confirmation.url 是确认页，data.confirm_token 是确认令牌；
  请用户在已登录问卷星的浏览器打开确认页核对并确认，然后用相同参数加 --confirm-token <data.confirm_token> 重新执行。
  不要自动重试，也不要自己打开链接代替用户确认。没有开启发布验证时不需要 --confirm-token。
`;
/** Extra help for the homepage commands: the page file and the publish forms. */
const HOMEPAGE_HELP = `
页面文件（--file）：完整页面的 HTML 源码（含 <html>、<head>、<body>），最长 200000 个字符，按 UTF-8 读取，原样作为 html_content。
  为通过安全检查：不写 onclick=、onload= 这类 on 开头紧跟等号的写法（事件用 addEventListener），不写 javascript: 链接；
  页面有 <script> 时不出现 innerHTML、outerHTML、document.write、location.hash、sendBeacon 或键盘事件监听。
流程：homepage create 建草稿（访问者打不开）→ 用户看过预览、明确要求发布时 homepage publish（发布前有 AI 内容审核，扣 AI 点数）。
  还没发布过的草稿用 homepage update 整页替换（--if-match 用 homepage get --no-html 或上次回包的 data.if_match）；
  发布过的主页用 homepage publish --file 新页面 --if-match 发布新版本，或 homepage publish --version-id 把历史版本放回线上
  （版本见 homepage versions）。不带 --file、--version-id 时发布当前页面（草稿首次发布或恢复发布已暂停的主页）；
  恢复发布时页面与暂停前上线的相同不重新审核，暂停期间改过的要审核。
`;
/**
 * Answer limits are not part of survey_create (the API rejects them with
 * FIELD_NOT_ALLOWED); they are set afterwards through content edit. Without
 * this note callers conclude the limit cannot be set at all.
 */
const LIMITS_HELP = `
限选、字数、数值范围（如“最多选 3 项”）：建卷时不能写（写了回 FIELD_NOT_ALLOWED），建好后用 content edit 设置，不要只写进题干：
  wjx agent survey content edit <survey_id> --if-match <version> --file ops.json --yes（version 取建卷回包的 data.editing.version），ops.json 如
  [{"op": "update", "index": 1, "set": {"limits": {"max_select": 3}}}]
  limits 的键：多选 min_select、max_select；矩阵多选 min_select_per_row、max_select_per_row；
  填空 min_length、max_length（数字、小数验证的填空为 min_value、max_value）。
`;
/** Line the API starts the qtype catalog with inside the survey_create description. */
const QTYPE_CATALOG_HEADING = "\n题型速查（";
/**
 * Extra help for `survey create`: the request file shape plus the qtype
 * catalog (canonical qtype names and their fields) taken from the bundled
 * manifest, so a caller can write a correct file without probing first.
 */
function surveyCreateHelp() {
    const description = findAgentOperation(loadBundledAgentManifest(), "survey_create")?.description ?? "";
    const start = description.indexOf(QTYPE_CATALOG_HEADING);
    const catalog = start >= 0 ? `${description.slice(start)}\n` : "";
    return `
问卷 JSON 写法（--file 指向的文件，内容原样作为请求体）：
  {"survey": {"title": "门店满意度调查", "type": "survey"},
   "questions": [{"qtype": "单选", "title": "您光顾的门店", "select": ["人民广场店", "徐家汇店"]},
                 {"qtype": "简答题", "title": "其他建议", "required": false}]}
  其他常用题型：
    {"qtype": "量表题", "title": "请为服务打分", "select": ["1分", "2分", "3分", "4分", "5分"]}（打分、打星都用量表题）
    {"qtype": "NPS量表", "title": "您有多大可能推荐给朋友"}（固定 0–10 分，不写 select）
    {"qtype": "滑动条", "title": "每周使用几小时", "minvalue": 0, "maxvalue": 40}
    {"qtype": "比重题", "title": "请分配预算", "rowtitle": ["餐饮", "交通", "住宿"], "total": 100}
    {"qtype": "分页栏"}（插在两题之间，后面的题从新一页开始）
  考试（type 写 exam）：
    {"qtype": "考试多选", "title": "哪些是偶数", "select": ["1", "2", "4"], "correctselect": ["2", "4"], "score": "10"}
    {"qtype": "考试单项填空", "title": "中国的首都是", "answer": "北京", "score": "5"}
  全部题目一次提交；survey.type 取 survey、assessment、vote、exam、form、democratic_review 或 checkin，缺省 survey。
  活动签到 checkin 的 questions 写 []，题目由签到设置生成。企业主账号代子账号建卷时填写 survey.owner
  （子账号登录名，需 survey:delegate 权限），给自己建卷时省略。
  ${SUB_ACCOUNT_LOGIN_HINT}例如 "owner": "qw$demo¤1234"。

直接创建即可，不需要先 --validate-only 或 capabilities：校验不通过时不会创建任何问卷，
并一次列出全部问题（path 定位、fix 给改法、example 是正确写法），改完重新提交一次即可。
创建成功后从 data.questions_map 核对题号，从 data.editing.version 取编辑版本，从 data.links 查看预览链接。
题目过多时 data.questions_map 只含题号对照。缺少版本或需核对精确字段时，用 content get --content-format full 读取。
${catalog}${LIMITS_HELP}`;
}
function bindingFor(command) {
    const binding = findAgentCommandBinding(command);
    if (!binding)
        throw new Error(`missing agent command binding: ${command}`);
    return binding;
}
/** Parse errors inside the group keep the agent output contract: envelope on stdout, exit 2. */
function agentExitOverride(error) {
    if (error.code === "commander.helpDisplayed" || error.code === "commander.version")
        throw error;
    const message = error.code === "commander.help"
        ? "缺少子命令，运行 wjx agent --help 查看可用命令"
        : error.message.replace(/^error:\s*/i, "");
    writeAgentEnvelope(errorEnvelope(new AgentInputError(message)));
    throw new CliErrorHandled();
}
export function registerAgentCommands(program) {
    const agent = program
        .command("agent")
        .description("问卷星智能体 API：查询能力，查询、创建、复制、发布、读取问卷，读取、修改与恢复题目，读取与修改设置、暂停、删除到回收站，"
        + "准备与读取分析数据，AI 主页，AI 点数，图库与多媒体素材库，企业统一设置，以及本地 MCP 服务器")
        .exitOverride(agentExitOverride)
        .addHelpText("after", AGENT_HELP);
    const capabilities = bindingFor("agent.capabilities");
    agent
        .command("capabilities")
        .description("查询账号可用的问卷类型、题型、发布前缺少的条件和令牌权限范围（建卷前不必调用，题型名与字段见 survey create --help）")
        .option("--qtypes <list>", "逗号分隔的题型名（最多 20 个），返回这些题型的字段、约束和示例")
        .option("--guide <name>", "research_spec：支持此参数的站点额外返回调研需求表建卷指南 research_spec_guide。旧站点仅返回基础能力并提示")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, capabilities);
    });
    const survey = agent.command("survey").description("问卷操作（智能体 API）");
    const create = bindingFor("agent.survey.create");
    survey
        .command("create")
        .description("按完整问卷结构创建草稿问卷（不会发布），返回答题预览链接")
        .option("--file <path>", "问卷 JSON 文件：{\"survey\": {...}, \"questions\": [...]}，内容原样作为请求体（写法与题型速查见下方）")
        .option("--validate-only", "只校验与发布预检，不创建（请求体 dry_run: true）；一般不需要，直接创建时做同样的校验，不通过不会创建")
        .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", () => surveyCreateHelp())
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, create);
    });
    const copy = bindingFor("agent.survey.copy");
    survey
        .command("copy")
        .description("把一份能管理的问卷复制为新的草稿问卷（同网页“复制问卷”）")
        .argument("<survey_id>", "源问卷编号")
        .option("--title <title>", "新问卷标题；不传时用原标题加“（副本）”")
        .option("--target-account <owner>", "复制到本企业的其他账号（survey list 里的 owner）；只有企业版的系统管理员、未分组的问卷管理员可用")
        .option("--copy-settings", "问卷设置一并复制（同网页“复制问卷内容及设置”）；默认只复制问卷内容")
        .option("--copy-workflow", "一并复制流程审批设置（只有企业版的系统管理员、未分组的问卷管理员复制开通了流程审批的问卷时可用，这时默认复制）")
        .option("--no-copy-workflow", "不复制流程审批设置")
        .option("--validate-only", "只让服务端校验，不复制（请求体 dry_run: true）")
        .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, copy, { survey_id: surveyId });
    });
    const publish = bindingFor("agent.survey.publish");
    survey
        .command("publish")
        .description("发布问卷；需要 --yes 或交互确认。发布成功后仍可能待审核或受限，请核对 fillable 和 not_fillable_reasons")
        .argument("<survey_id>", "要发布的问卷编号")
        .option("--confirm-token <token>", "开启了发布验证时：上次回包（CONFIRMATION_REQUIRED）的 data.confirm_token，用户在网页确认后带上（见下方）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", PUBLISH_CONFIRM_HELP)
        .addHelpText("after", "代建权限不等于发布权限。发布需要 survey:publish 和该问卷的管理权限。若当前账号无权管理，请按 next_actions 由问卷所属账号配置自己的 AgentToken。")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, publish, { survey_id: surveyId });
    });
    const list = bindingFor("agent.survey.list");
    survey
        .command("list")
        .description("分页查询自己的问卷：标题、类型、状态、审核状态、答卷数、时间、文件夹；按名称找问卷编号用 --keyword")
        .option("--keyword <text>", "问卷标题里包含的文字（按原文匹配，最多 30 字）")
        .option("--survey-id <id>", "只查这一份问卷")
        .option("--type <list>", "问卷类型，逗号分隔：survey、assessment、vote、evaluation_360、exam、form、user_system、teaching_evaluation、democratic_review、ai_homepage")
        .option("--status <list>", "状态，逗号分隔：draft、collecting、paused、deleted、blocked、pending_confirmation；不写时为 draft,collecting,paused,pending_confirmation")
        .option("--review-status <status>", "审核状态：approved、pending、rejected、realname_required")
        .option("--owner <owner>", "me（默认）、all（可查看范围内的全部问卷）或账号名")
        .option("--folder <name>", "文件夹名（包含其中的子文件夹；--owner all 时不能用）")
        .option("--starred", "只列加了星标的问卷")
        .option("--time-field <field>", "--from、--to 按哪个时间筛选：created（默认）、updated、published")
        .option("--from <time>", "起始时间（含），如 2026-10-01 或 2026-10-01T08:00:00+08:00，不带时区按北京时间")
        .option("--to <time>", "截止时间（不含），格式同 --from")
        .option("--sort <order>", "updated_desc（默认）、updated_asc、created_desc、created_asc、published_desc、published_asc、id_desc、id_asc、responses_desc、responses_asc（按答卷数，答卷数相同时编号小的在前；依据库里定时同步的答卷数，要精确比较以各项的 response_count 为准）")
        .option("--page <n>", "页码（从 1 开始）；has_more 为 true 时翻页。翻页期间有问卷新建、删除或被修改时后面的页会错位：要逐份处理一批问卷时先取完各页、按 survey_id 去重再处理，不要边翻页边修改")
        .option("--page-size <n>", "每页份数（1-100，默认 20）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, list);
    });
    const get = bindingFor("agent.survey.get");
    survey
        .command("get")
        .description("读取问卷基本信息与状态：能否填写及原因、审核结论、题数、答卷数、开始与截止时间和各类链接")
        .argument("<survey_id>", "问卷编号")
        .option("--detailed", "附逐题摘要（response_format=detailed）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, get, { survey_id: surveyId });
    });
    const content = survey.command("content").description("问卷题目：读取、修改、恢复历史版本（智能体 API）");
    const contentGet = bindingFor("agent.survey.content.get");
    content
        .command("get")
        .description("读取问卷题目；要修改题目时用 --content-format full，回包 data.editing.version 作为修改的 --if-match")
        .argument("<survey_id>", "问卷编号")
        .option("--content-format <format>", "text（默认，适合阅读）、full（修改用，带 index 与 editing）、create（整卷重建用，不能与 --questions 同用；先查看 omitted 中的差异）")
        .option("--include-page-html", "返回 AI 页面题的整页 HTML，需要 --content-format full")
        .option("--include-js-code", "返回题目 JS 源码，需要 --content-format full")
        .option("--questions <range>", "只读这些题：单题 5、一段 3-8 或 21-，多段用逗号隔开，如 5,10-12")
        .option("--language <code>", "多语言问卷的语言版本代码")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, contentGet, { survey_id: surveyId });
    });
    const contentEdit = bindingFor("agent.survey.content.edit");
    content
        .command("edit")
        .description("按题修改问卷题目（改字段、改选项、插入、复制、删除、移动题目，转换题型，追加、删除、重排选项，改译文）；需要 --yes 或交互确认")
        .argument("<survey_id>", "问卷编号")
        .option("--file <path>", "修改操作 JSON 文件：操作数组或 {\"operations\": [...]}（写法见下方）")
        .option("--if-match <version>", "必填：最近一次建卷、复制、读取或修改回包的 data.editing.version")
        .option("--validate-only", "只校验并返回 changes、impacts，不写入（请求体 dry_run: true），不需要确认")
        .option("--language <code>", "改某个语言版本的译文（只能改文字）：语言代码；--if-match 用 content get 带同一个 --language 读到的 data.editing.version")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", CONTENT_EDIT_HELP)
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, contentEdit, { survey_id: surveyId });
    });
    const contentRestore = bindingFor("agent.survey.content.restore");
    content
        .command("restore")
        .description("把题目恢复到某个历史版本（撤销 content edit）；需要 --yes 或交互确认")
        .argument("<survey_id>", "问卷编号")
        .option("--history-version <n>", "必填：要恢复的历史版本号，用 wjx agent survey content history <survey_id> 列出，或取修改回包的 data.history_version")
        .option("--if-match <version>", "必填：当前版本 data.editing.version")
        .option("--validate-only", "只返回会恢复哪些改动（changes），不写入，不需要确认")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, contentRestore, { survey_id: surveyId });
    });
    const contentHistory = bindingFor("agent.survey.content.history");
    content
        .command("history")
        .description("按页列出题目的历史版本（新的在前）：version、保存时间、原因与当时的答卷数，version 用于 content restore")
        .argument("<survey_id>", "问卷编号")
        .option("--before-version <n>", "翻页：上一页回包的 data.next_before_version；第一页不写")
        .option("--page-size <n>", "每页个数（1-50，默认 20）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, contentHistory, { survey_id: surveyId });
    });
    const logic = survey.command("logic").description("读取或增量替换问卷逻辑");
    const quota = survey.command("quota").description("读取或设置问卷配额");
    const report = survey.command("report").description("看某道题各选项的人数、比例（逐题统计）或交叉分析，直接返回结果");
    const response = agent.command("response").description("导入答卷与管理答卷备注");
    const image = agent.command("image").description("生成图片并查询任务");
    const user = agent.command("user").description("当前账号的资源");
    // These operations have no client-side flow beyond their binding. Keep their
    // detailed help in the same manifest used for the request.
    function bind(command, path, positional) {
        const binding = bindingFor(path);
        if (positional)
            command.argument(positional === "file" ? "[file]" : "<survey_id>", positional === "file" ? "本地答卷表格" : "问卷编号");
        command.option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
            .addHelpText("after", () => "\n" + (findAgentOperation(loadBundledAgentManifest(), binding.operation)?.description ?? "") + "\n")
            .action(async (...args) => {
            await runAgentOperationCommand(program, args.at(-1), binding, positional ? { [positional]: args[0] } : {});
        });
    }
    bind(logic.command("get").description("读取逻辑 DSL 与当前版本"), "agent.survey.logic.get", "survey_id");
    bind(logic.command("set").description("增量替换逻辑；未涉及的规则保留，同一显示目标的关联条件整组提交")
        .option("--file <path>", "包含本次 logic { ... }; 模块的 DSL 文件")
        .option("--if-match <version>", "logic get 返回的当前 version")
        .option("--validate-only", "仅预演并列出变化，确认后用相同 DSL 和版本正式提交"), "agent.survey.logic.set", "survey_id");
    const source = survey.command("source").description("自定义来源、协作员与密码分发");
    bind(source.command("list").description("查询来源、答卷数及权限")
        .option("--page <n>", "页码，从 1 开始")
        .option("--page-size <n>", "每页 1–500 条，默认 100"), "agent.survey.source.list", "survey_id");
    bind(source.command("create").description("添加来源，重名时先请用户决定新名称")
        .option("--file <path>", "JSON 对象：{\"names\":[\"教师\",\"学生\"]}")
        .option("--validate-only", "仅预演，不写入"), "agent.survey.source.create", "survey_id");
    bind(source.command("delete").description("删除未收到答卷的来源，不可撤销；先预演，经确认后再提交")
        .option("--file <path>", "JSON 对象：{\"source_ids\":[1,2]}，一次最多 200 个")
        .option("--validate-only", "仅预演，不写入"), "agent.survey.source.delete", "survey_id");
    bind(source.command("handler-set").description("修改协作员权限；先预演，经确认后再提交")
        .option("--file <path>", "JSON 对象：仅含 view_stat、view_summary、modify_answer、modify_remarks 中要变更的布尔值")
        .option("--validate-only", "仅预演，不写入"), "agent.survey.source.handler-set", "survey_id");
    bind(source.command("password-set").description("设置来源结果查看密码和权限；先预演，经确认后再提交")
        .option("--file <path>", "JSON 对象：passwords 为含 source_id、password 的数组；generate 及查看和修改权限为布尔值。密码只写入本地文件")
        .option("--validate-only", "仅预演，不写入"), "agent.survey.source.password-set", "survey_id");
    bind(source.command("features-set").description("设置来源链接限制及标题显示；先预演，经确认后再提交")
        .option("--file <path>", "JSON 对象：仅含 only_from_source_link、source_name_in_title 中要变更的布尔值")
        .option("--validate-only", "仅预演，不写入"), "agent.survey.source.features-set", "survey_id");
    const predefine = survey.command("predefine-params").description("预填问卷的链接参数");
    bind(predefine.command("get").description("查询预定义参数，先检查 available 是否可用"), "agent.survey.predefine-params.get", "survey_id");
    bind(quota.command("get").description("读取问卷配额和版本"), "agent.survey.quota.get", "survey_id");
    bind(quota.command("set").description("替换整份配额规则，空数组删除全部配额")
        .option("--file <path>", "含 quotas 数组的 JSON 文件")
        .option("--if-match <version>", "quota get 返回的当前 version")
        .option("--validate-only", "校验并预演，不写入"), "agent.survey.quota.set", "survey_id");
    bind(report.command("get").description("看某道题各选项的人数、比例（逐题统计）或交叉分析，直接返回结果")
        .option("--kind <kind>", "statistics 或 cross")
        .option("--topic <n>", "指定 --kind statistics 时必填，每次返回一道题的统计结果")
        .option("--x-questions <list>", "自变量题号，逗号分隔")
        .option("--group-by <dimension>", "交叉分析的系统分组，与 --x-questions 二选一")
        .option("--y-questions <list>", "因变量题号，逗号分隔")
        .option("--exclude-empty", "排除未作答项")
        .option("--include-jump", "纳入跳题项"), "agent.survey.report.get", "survey_id");
    bind(response.command("import").description("导入 xlsx、xls 或 csv；同一文件重复导入会新增答卷")
        .option("--url <url>", "公网 HTTPS 下载链接，与本地文件二选一")
        .option("--survey-id <id>", "追加到已有表单")
        .option("--title <title>", "用文件新建问卷的标题")
        .option("--type <type>", "新建问卷类型 survey 或 form")
        .option("--language <code>", "新建问卷的语言，如 zh、en；不能与 --survey-id 同用")
        .option("--introduction <text>", "新建问卷的纯文本说明，最多 2000 字符；不能与 --survey-id 同用")
        .option("--validate-only", "仅校验，不导入答卷；本地文件会先上传"), "agent.response.import", "file");
    bind(response.command("notes").description("读取指定答卷的备注，最多 100 份")
        .option("--indexes <list>", "答卷序号，逗号分隔，可写区间")
        .option("--ids <list>", "加密答卷编号，逗号分隔"), "agent.response.notes", "survey_id");
    bind(response.command("annotate").description("写入或清除答卷备注，最多 100 份")
        .option("--file <path>", "含 items 数组的 JSON 文件")
        .option("--if-match <version>", "清除备注或发送短信时传预演返回的 if_match")
        .option("--validate-only", "校验并预演，不写入"), "agent.response.annotate", "survey_id");
    bind(image.command("generate").description("创建图片任务或按 task_id 查询；每次创建都是新任务")
        .option("--prompt <text>", "创建时与 --ratio 一起必填；查询时只用 --task-id")
        .option("--ratio <ratio>", "创建时必填：1:1、4:3、3:4、9:7、7:9、3:2、2:3、16:9、9:16、21:9、9:21")
        .option("--task-id <id>", "查询已有任务，不重新创建"), "agent.image.generate");
    bind(user.command("ai-themes").description("列出当前账号可用的 AI 外观主题"), "agent.user.ai-themes");
    const settings = survey.command("settings").description("问卷设置与状态（智能体 API）");
    const settingsGet = bindingFor("agent.survey.settings.get");
    settings
        .command("get")
        .description("读取问卷设置块与发布、审核状态（必须带 --sections，如 --sections time,share_query），回包的 versions 是修改设置、暂停、删除时的 if_match")
        .argument("<survey_id>", "问卷编号")
        .option("--sections <list>", `必填：要读取的块，逗号分隔。签到用 checkin；外观用 appearance,ai_theme（摘要见 appearance_display，空字段不代表网页无图）；自定义结果页用 custom_result。全部块名：${SETTINGS_READ_BLOCKS.join("、")}。只传和问题相关的块；不认识的块名会被服务端拒绝并列出可用的块`)
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, settingsGet, { survey_id: surveyId });
    });
    const settingsUpdate = bindingFor("agent.survey.settings.update");
    settings
        .command("update")
        .description("修改问卷设置（时间、答题密码、作答次数、提交控制、提交后显示、分享与查询、微信、自定义链接等）；需要 --yes 或交互确认")
        .argument("<survey_id>", "问卷编号")
        .option("--file <path>", "设置 JSON 文件：{\"<块名>\": {...}, \"if_match\": {...}}，内容原样作为请求体（写法见下方）")
        .option("--confirm-token <token>", "网页确认后传回 data.confirm_token")
        .option("--validate-only", "只校验并返回改动清单、效果与版本，不写入（请求体 dry_run: true），不需要确认")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", SETTINGS_UPDATE_HELP)
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, settingsUpdate, { survey_id: surveyId });
    });
    const pause = bindingFor("agent.survey.pause");
    survey
        .command("pause")
        .description("暂停收集中的问卷（答题者立即不能填写，并退出互填社区）；需要 --yes 或交互确认")
        .argument("<survey_id>", "要暂停的问卷编号")
        .option("--if-match <version>", "可选：survey settings get --sections publish_status 回包的 data.versions.publish_status；问卷在读取后变化时返回 SURVEY_CHANGED")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, pause, { survey_id: surveyId });
    });
    const remove = bindingFor("agent.survey.delete");
    survey
        .command("delete")
        .description("把问卷删除到回收站（可在网页回收站还原）；需要用户在问卷星网页确认，并带 --yes 或交互确认")
        .argument("<survey_id>", "要删除的问卷编号")
        .option("--if-match <version>", "预演回包的 data.if_match；带 --confirm-token 时必填，不带时自动预演取得")
        .option("--confirm-token <token>", "预演回包的 data.confirm_token（用户已在网页确认后带上，10 分钟内有效、只能用一次）；不带时自动预演并给出确认链接")
        .option("--validate-only", "只校验并返回将删除的问卷、if_match、confirm_token 与确认链接，不删除（请求体 dry_run: true），不需要确认")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", SURVEY_DELETE_HELP)
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, remove, { survey_id: surveyId });
    });
    const analysis = survey.command("analysis").description("整卷分析或下载答卷数据：在后台生成数据文件；只看某题的人数、比例用 survey report get（智能体 API）");
    const analysisPrepare = bindingFor("agent.survey.analysis.prepare");
    analysis
        .command("prepare")
        .description("准备整卷分析数据与答卷数据文件（会在后台生成文件，至少 5 份有效答卷）。已可用时返回 ready；后台处理中返回 preparing，用 analysis get --task-id 查看进度，不要重复准备")
        .argument("<survey_id>", "要分析的问卷编号")
        .option("--mode <mode>", "auto（默认）与 async 相同：后台准备，立即返回")
        .option("--refresh", "已有可用数据时也重新生成；只在数据不对、要最新数据时使用")
        .option("--include <list>", "回包带的部分，逗号分隔：summary、files、questions、survey_text；默认 summary,files")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, analysisPrepare, { survey_id: surveyId });
    });
    const analysisGet = bindingFor("agent.survey.analysis.get");
    analysis
        .command("get")
        .description("读取 analysis prepare 准备的分析数据与进度（只读，不触发生成；not_prepared 或 expired 时改用 analysis prepare）")
        .argument("<survey_id>", "问卷编号")
        .option("--task-id <id>", "analysis prepare 返回的任务编号（an_ 开头）；不写时返回这份问卷当前的分析数据")
        .option("--include <list>", "回包带的部分，逗号分隔：summary、files、questions、survey_text；默认 summary,questions,files")
        .option("--download-dir <dir>", "将可用的 CSV 压缩包保存到指定目录，返回完整绝对路径；默认仅查询远端文件信息，不下载。需要 response:export")
        .option("--q-offset <n>", "逐题统计从第几项开始（翻页传上一页的 questions.next_offset）")
        .option("--q-limit <n>", "逐题统计每页项数（1-50，默认 20）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, analysisGet, { survey_id: surveyId });
    });
    const homepage = agent.command("homepage").description("AI 主页（活动介绍、落地页、海报、幻灯片）：创建草稿、读取、修改、发布与版本（智能体 API）");
    const homepageCreate = bindingFor("agent.homepage.create");
    homepage
        .command("create")
        .description("把一份完整的 HTML 页面建成 AI 主页草稿（不会发布），返回预览与编辑链接")
        .option("--file <path>", "页面 HTML 文件（完整页面，原样作为 html_content；写法见下方）")
        .option("--title <title>", "主页标题，不能包含“问卷星”；不写时取页面 <title>，两者都写时必须一致")
        .option("--page-type <type>", "web（默认，网页）、poster（海报）、ppt（幻灯片）；创建后不能切换")
        .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", HOMEPAGE_HELP)
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, homepageCreate);
    });
    const homepageGet = bindingFor("agent.homepage.get");
    homepage
        .command("get")
        .description("读取 AI 主页：标题、页面类型、状态、访问者能否打开、页面源码与修改、发布用的 data.if_match")
        .argument("<survey_id>", "AI 主页的编号（survey list --type ai_homepage 可查）")
        .option("--no-html", "不返回页面源码（只要 if_match、状态时用，页面可能很长）")
        .option("--version-id <id>", "读某个历史版本的页面（homepage versions 的 version_id）；if_match 仍是当前页面的")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, homepageGet, { survey_id: surveyId });
    });
    const homepageUpdate = bindingFor("agent.homepage.update");
    homepage
        .command("update")
        .description("用完整的新页面整页替换还没发布过的 AI 主页草稿（原页面被覆盖，仍是草稿）；需要 --yes 或交互确认")
        .argument("<survey_id>", "要修改的 AI 主页编号（只能是还没发布过的草稿）")
        .option("--file <path>", "修改后的完整页面 HTML 文件（不是片段）")
        .option("--title <title>", "新标题，不能包含“问卷星”；页面有 <title> 时两者必须一致")
        .option("--if-match <version>", "必填：homepage get（可带 --no-html）、创建或上次修改回包的 data.if_match")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", HOMEPAGE_HELP)
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, homepageUpdate, { survey_id: surveyId });
    });
    const homepagePublish = bindingFor("agent.homepage.publish");
    homepage
        .command("publish")
        .description("发布 AI 主页（对外生效：访问者即可打开；新页面要先过 AI 内容审核并扣 AI 点数）；需要 --yes 或交互确认")
        .argument("<survey_id>", "要发布的 AI 主页编号")
        .option("--file <path>", "把这个新页面发布成新版本（完整 HTML）；主页在发布中时直接替换线上页面，必须同时带 --if-match")
        .option("--title <title>", "新标题，只能与 --file 一起用")
        .option("--version-id <id>", "把这个历史版本放到线上（homepage versions 的 version_id），与 --file 只能写一个")
        .option("--if-match <version>", "homepage get、创建、修改或上次发布回包的 data.if_match；带 --file 时必填")
        .option("--confirm-token <token>", "开启了发布验证时：上次回包（CONFIRMATION_REQUIRED）的 data.confirm_token，用户在网页确认后用相同参数带上（确认在 AI 审核之前，不扣点）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", `${HOMEPAGE_HELP}${PUBLISH_CONFIRM_HELP}`)
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, homepagePublish, { survey_id: surveyId });
    });
    const homepageVersions = bindingFor("agent.homepage.versions");
    homepage
        .command("versions")
        .description("列出 AI 主页发布过的版本（最近 5 个，新的在前），展示版本、发布时间、状态和页面大小")
        .argument("<survey_id>", "AI 主页的编号")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (surveyId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, homepageVersions, { survey_id: surveyId });
    });
    const points = agent.command("points").description("AI 点数：余额、交易记录与用量汇总（智能体 API）");
    const pointsGet = bindingFor("agent.points.get");
    points
        .command("get")
        .description("查询当前账号可用的 AI 点数余额（与网页“个人信息 → AI点数”一致）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, pointsGet);
    });
    const pointsTransactions = bindingFor("agent.points.transactions");
    points
        .command("transactions")
        .description("分页查询 AI 点数交易记录，汇总见 points_display.summary，消费分布用 points usage")
        .option("--period <period>", "today、yesterday、last_7_days、last_30_days、this_month（默认）、last_month、last_3_months；不能与 --from、--to 同用")
        .option("--from <time>", "起始时间（含），ISO 8601，不带时区按北京时间；最早 1 年前")
        .option("--to <time>", "截止时间（不含）；翻页时传首页回包的 range.to")
        .option("--username <name>", "只看这个操作人的记录")
        .option("--survey-id <id>", "只看与这份问卷有关的记录；none 只看未关联问卷的消费")
        .option("--feature <name>", "功能名（如 洞察、问卷生成、AI样本），只匹配消费记录")
        .option("--keyword <text>", "备注里包含的文字")
        .option("--kind <list>", "类型，逗号分隔：consume、purchase、grant、adjust、clawback")
        .option("--source <source>", "agent（智能体产生的消费）或 other")
        .option("--view <view>", "own（默认，本账号余额）或 sub_accounts（全部子账号，需企业主账号且开了子账号独立余额）")
        .option("--page <n>", "页码（1-20，默认 1）；超过 20 页请缩小查询时间范围")
        .option("--page-size <n>", "每页条数（1-100，默认 10）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, pointsTransactions);
    });
    const pointsUsage = bindingFor("agent.points.usage");
    points
        .command("usage")
        .description("按功能、问卷、操作人、日、月或来源汇总 AI 点数消费，点数、笔数与占比见 points_display.rows")
        .option("--group-by <dimension>", "feature（默认）、survey、member、day、month、source、balance_account（只能与 --view sub_accounts 同用）")
        .option("--period <period>", "today、yesterday、last_7_days、last_30_days、this_month（默认）、last_month、last_3_months；不能与 --from、--to 同用")
        .option("--from <time>", "起始时间（含），ISO 8601，不带时区按北京时间；最早 1 年前")
        .option("--to <time>", "截止时间（不含）")
        .option("--username <name>", "只统计这个操作人的消费")
        .option("--survey-id <id>", "只统计这份问卷的消费；none 只统计未关联问卷的消费")
        .option("--feature <name>", "只统计这个功能的消费")
        .option("--source <source>", "agent（智能体产生的消费）或 other")
        .option("--view <view>", "own（默认）或 sub_accounts")
        .option("--limit <n>", "最多返回多少组（1-31，默认 10），其余组的合计在 others")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, pointsUsage);
    });
    const asset = agent.command("asset")
        .description("图库（图片）与多媒体素材库（视频、音频、文档）：上传、按网址导入图片、查看与列出（智能体 API），题目里按 asset_id 引用");
    const assetUpload = bindingFor("agent.asset.upload");
    asset
        .command("upload")
        .description("上传本机文件：图片进图库，视频、音频、文档进多媒体素材库，实验嵌入题的 zip 归属问卷；直传到 OSS 后自动登记，返回 asset_id")
        .argument("<file>", "本地文件路径")
        .option("--scene <scene>", "media_library（默认）、survey_responses_import（答卷导入文件）或 ai_theme_css（外观主题 CSS，必填 --survey-id）")
        .option("--purpose <purpose>", "image（默认，图片进图库）、video、audio、document（进多媒体素材库）、experiment（实验嵌入题的实验文件）或 online_sign（在线签署题的签署文件）")
        .option("--survey-id <id>", "--purpose experiment、online_sign 或 --scene ai_theme_css 时必填：所在问卷的编号")
        .option("--experiment-type <type>", "--purpose experiment 时必填：jsPsych 或 PsychoPy")
        .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", ASSET_UPLOAD_HELP)
        .action(async (file, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, assetUpload, { file });
    });
    const assetImport = bindingFor("agent.asset.import");
    asset
        .command("import")
        .description("按公网 https 网址导入一张图片到图库（png、jpg、gif、webp，不超过 10 MB），返回 asset_id 和链接验证结果")
        .argument("<url>", "图片的公网 https 网址（直接指向图片文件；服务端不跟随跳转）")
        .option("--name <name>", "图库里的显示名；不写时取网址最后一段")
        .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (url, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, assetImport, { url });
    });
    const assetComplete = bindingFor("agent.asset.complete");
    asset
        .command("complete")
        .description("直传中断后补做收尾：核对已传到 OSS 的文件并登记（asset upload 正常结束时会自动调用）")
        .argument("<upload_id>", "asset upload 回包的 data.upload.upload_id")
        .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (uploadId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, assetComplete, { upload_id: uploadId });
    });
    const assetGet = bindingFor("agent.asset.get");
    asset
        .command("get")
        .description("按 asset_id 查看文件：img_ 图库图片，med_ 多媒体文件，exp_ 实验文件，osf_ 在线签署文件（看 status 是否 ready）")
        .argument("<asset_id>", "asset upload、asset gallery 或 asset media 回包里的 asset_id")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (assetId, _opts, cmd) => {
        await runAgentOperationCommand(program, cmd, assetGet, { asset_id: assetId });
    });
    const assetGallery = bindingFor("agent.asset.gallery");
    asset
        .command("gallery")
        .description("列出图库里的图片（新的在前）。链接未逐张验证，可用 asset get <asset_id> 核验")
        .option("--before <asset_id>", "翻页：上一页回包的 data.next_before")
        .option("--page-size <n>", "每页张数（1-50，默认 20）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, assetGallery);
    });
    const assetMedia = bindingFor("agent.asset.media");
    asset
        .command("media")
        .description("列出多媒体素材库里可用的视频、音频、文档（新的在前；只对企业版开放，转码或审核中的不在列表里，用 asset get 查看）")
        .option("--kind <kind>", "只列一类：video、audio 或 document；不写列出全部")
        .option("--before <asset_id>", "翻页：上一页回包的 data.next_before")
        .option("--page-size <n>", "每页个数（1-50，默认 20）")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, assetMedia);
    });
    const company = agent.command("company").description("企业（智能体 API）");
    const companySettings = company.command("settings").description("尊享企业的统一设置：只有企业主账号能用（智能体 API）");
    const companySettingsGet = bindingFor("agent.company.settings.get");
    companySettings
        .command("get")
        .description("查看企业统一设置：提交后统一跳转与 Ajax 推送、统一数据推送、隐藏答题者来源、全局阅卷推送；回包的 version 是修改时的 --if-match")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, companySettingsGet);
    });
    const companySettingsUpdate = bindingFor("agent.company.settings.update");
    companySettings
        .command("update")
        .description("修改企业统一设置（影响企业里所有没有单独设置的问卷）；需要 --yes 或交互确认")
        .option("--file <path>", "设置 JSON 文件：只写要改的块，内容原样作为请求体（写法见下方）")
        .option("--if-match <version>", "company settings get 或 --validate-only 回包的 data.version；改跳转、推送、全局阅卷推送或关闭隐藏来源时必填")
        .option("--validate-only", "只校验并返回改动、效果与跟随企业设置的问卷数，不写入（请求体 dry_run: true），不需要确认")
        .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
        .addHelpText("after", COMPANY_SETTINGS_UPDATE_HELP)
        .action(async (_opts, cmd) => {
        await runAgentOperationCommand(program, cmd, companySettingsUpdate);
    });
    agent
        .command("login")
        .description("在本机输入并保存个人访问令牌（输入隐藏），供 wjx agent 命令与本地 MCP 使用")
        .option("--token <token>", "个人访问令牌。保存前检查格式、长度与校验码。已配置默认 ApiKey 时会联网核对所属企业")
        .action(async (_opts, cmd) => {
        await runAgentLogin(program, cmd);
    });
    agent
        .command("logout")
        .description("删除 wjx agent login 保存的个人访问令牌")
        .action(async (_opts, cmd) => {
        await runAgentLogout(program, cmd);
    });
    agent
        .command("mcp")
        .description("启动本地 stdio MCP 服务器：每个智能体 API 操作对应一个工具")
        .option("--cursor-config", "输出不含凭据的 Cursor mcp.json 配置。合并到 mcpServers 后启用 wjx-cli，自动读取已保存的 AgentToken")
        .action(async (_opts, cmd) => {
        await runAgentMcp(program, cmd);
    });
}
//# sourceMappingURL=agent.js.map