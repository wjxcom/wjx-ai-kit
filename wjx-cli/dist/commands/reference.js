import { JSONL_SUPPORTED_QTYPES } from "wjx-api-sdk";
import { CliError } from "../lib/errors.js";
import { executeRuntimeLocal } from "../lib/runtime/executor.js";
const qtypeList = [...JSONL_SUPPORTED_QTYPES].sort().join("、");
async function agentReference() {
    const { AGENT_COMMAND_BINDINGS } = await import("../lib/agent/bindings.js");
    const { loadBundledAgentManifest } = await import("../lib/agent/manifest.js");
    const paths = new Map(AGENT_COMMAND_BINDINGS.map(binding => [binding.operation, binding.command]));
    return loadBundledAgentManifest().operations.map(operation => {
        const path = paths.get(operation.name);
        if (!path)
            throw new CliError("API_ERROR", `内置操作 ${operation.name} 无对应的 CLI 命令`);
        return {
            command: "wjx " + path.replaceAll(".", " "),
            operation: operation.name,
            title: operation.title,
            scope: operation.scope,
            schema: "wjx schema " + path,
        };
    }).sort((left, right) => left.command < right.command ? -1 : left.command > right.command ? 1 : 0);
}
const TOPICS = {
    agent: { title: "智能体 API 命令、操作名和基础权限", content: agentReference },
    "question-types": {
        title: "JSONL 题型参考",
        content: `# create 题型参考

action 1000106 接受 JSONL：首行必须是 qtype="问卷基础信息"，后续每行一个题目。
使用智能体 API 时，题型和字段见 wjx agent survey create --help。可用 wjx agent capabilities --qtypes 查询指定题型的约束与示例。
题型名称由服务端 JSONL 解析器决定，CLI 会在发送前校验以下完整文档清单：

${qtypeList}

JSONL 使用中文 qtype、title、select、rowtitle、columntitle 等字段；原始字段会透传给服务端。不要填写旧接口的 q_type、q_subtype、q_title、items 字段。

普通题型未指定 publish 时默认发布；包含折叠栏目、轮播图、AI追问、AI处理、AI访谈、图片OCR 或分页计时器时默认保持草稿，待编辑页完善后再由用户明确授权发布。VlookUp问卷关联、矩阵数值题、多项文件题、多项简答题和当前语音只能读取既有问卷或由 Web 编辑器配置，当前 JSONL 创建接口直接拒绝。`,
    },
    survey: {
        title: "survey 模块命令参考",
        content: `# survey 模块命令参考

## wjx survey list
列出问卷列表。

## wjx survey get
获取问卷详情（含题目和选项）。

## wjx survey create
智能体 API 优先用 wjx agent survey create --file survey.json。请求结构见 wjx schema agent.survey.create。
旧命令接受 JSONL，优先使用 AgentToken。主账号在功能不支持或令牌缺少权限时可切换至 ApiKey，子账号仅使用 AgentToken。
  --jsonl <s>      JSONL 字符串内容
  --file <path>    从文件读取 JSONL
  --title <s>      覆盖 JSONL 中的问卷标题
  --type <n>       问卷类型：1=调查, 2=测评, 3=投票, 6=考试, 7=表单, 10=量表（需 ApiKey）, 11=民主评议
  --optional_titles <json> 允许设为选填的题目标题 JSON 数组
  --publish        显式要求创建后发布。走智能体 API 时默认建草稿；走 OpenAPI 时普通题型默认发布
  --creater <s>    创建者子账号

## 其他 survey 命令
delete、status、settings、update-settings、tags、tag-details、clear-bin、upload 和 url 的参数以各自 --help 为准。`,
    },
    response: {
        title: "response 模块命令参考",
        content: `# response 模块命令参考

count、query、realtime、download、submit、modify、clear、report、winners、submit-template 和 360-report 的参数以各自 --help 为准。`,
    },
    analytics: {
        title: "analytics 模块命令参考",
        content: `# analytics 模块命令参考

analytics 命令为本地计算，不需要 API Key。支持 decode、nps、csat、anomalies、compare 和 decode-push。`,
    },
};
export function registerReferenceCommands(program) {
    program
        .command("reference")
        .description("输出命令参考文档（JSONL 题型、命令参数等）")
        .argument("[topic]", `主题：${Object.keys(TOPICS).join(", ")}（默认列出所有主题）`)
        .action(async (_topic, _opts, cmd) => {
        await executeRuntimeLocal(program, cmd, (_input, command) => {
            const topic = command.args[0];
            if (!topic || topic === "topics") {
                return ["# wjx reference 可用主题", "", ...Object.entries(TOPICS).map(([name, entry]) => name.padEnd(17) + entry.title)].join("\n");
            }
            const entry = Object.hasOwn(TOPICS, topic) && TOPICS[topic];
            if (!entry) {
                throw new CliError("INPUT_ERROR", `未知主题: ${topic}\n可用主题: ${Object.keys(TOPICS).join(", ")}`);
            }
            return typeof entry.content === "function" ? entry.content() : entry.content;
        });
    });
}
//# sourceMappingURL=reference.js.map