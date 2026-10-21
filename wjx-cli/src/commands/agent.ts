import type { Command, CommanderError } from "commander";
import { CliErrorHandled } from "../lib/errors.js";
import { findAgentCommandBinding, type AgentCommandBinding } from "../lib/agent/bindings.js";
import { AgentInputError, AGENT_BASE_URL_ENV, DEFAULT_AGENT_BASE_URL } from "../lib/agent/client.js";
import { AGENT_TOKEN_ENV } from "../lib/agent/credentials.js";
import { errorEnvelope } from "../lib/agent/failures.js";
import {
  runAgentLogin,
  runAgentLogout,
  runAgentMcp,
  runAgentOperationCommand,
  writeAgentEnvelope,
} from "../lib/agent/runtime.js";

const AGENT_HELP = `
输出（仅 wjx agent 命令组）：
  结果信封以 JSON 写到 stdout，失败时同样写到 stdout（其他 wjx 命令把失败写到 stderr）。
  信封字段：ok、code、message、write_state、retryable、retry_after_seconds、data、
  previews、errors、warnings、next_actions、request_id；空字段不输出。
  wjx agent mcp 的 stdout 只用于 MCP 协议，启动失败信息写到 stderr。

退出码（仅 wjx agent 命令组）：
  0 成功；2 需修正输入；3 需重新授权；4 可重试（自动重试已用尽）；
  5 写入结果未知（不要直接重试，先确认结果）；1 其他。

凭据与地址：
  只读取环境变量 ${AGENT_TOKEN_ENV} 或 wjx agent login 保存的个人访问令牌；
  不使用 WJX_API_KEY、--api-key 或 --profile。
  ${AGENT_BASE_URL_ENV} 指定智能体 API 地址，默认 ${DEFAULT_AGENT_BASE_URL}。

预演与校验：
  --dry-run 只打印脱敏后的请求计划，不发送请求；
  --validate-only（create、copy）让服务端完整校验但不写入。
`;

function bindingFor(command: string): AgentCommandBinding {
  const binding = findAgentCommandBinding(command);
  if (!binding) throw new Error(`missing agent command binding: ${command}`);
  return binding;
}

/** Parse errors inside the group keep the agent output contract: envelope on stdout, exit 2. */
function agentExitOverride(error: CommanderError): never {
  if (error.code === "commander.helpDisplayed" || error.code === "commander.version") throw error;
  const message = error.code === "commander.help"
    ? "缺少子命令，运行 wjx agent --help 查看可用命令"
    : error.message.replace(/^error:\s*/i, "");
  writeAgentEnvelope(errorEnvelope(new AgentInputError(message)));
  throw new CliErrorHandled();
}

export function registerAgentCommands(program: Command): void {
  const agent = program
    .command("agent")
    .description("问卷星智能体 API：查询能力，创建、复制、发布、读取问卷，以及本地 MCP 服务器")
    .exitOverride(agentExitOverride)
    .addHelpText("after", AGENT_HELP);

  const capabilities = bindingFor("agent.capabilities");
  agent
    .command("capabilities")
    .description("查询账号可用的问卷类型、题型、发布前缺少的条件和令牌权限范围")
    .option("--qtypes <list>", "逗号分隔的题型名（最多 20 个），返回这些题型的字段、约束和示例")
    .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
    .action(async (_opts, cmd: Command) => {
      await runAgentOperationCommand(program, cmd, capabilities);
    });

  const survey = agent.command("survey").description("问卷操作（智能体 API）");

  const create = bindingFor("agent.survey.create");
  survey
    .command("create")
    .description("按完整问卷结构创建草稿问卷（不会发布），返回答题预览链接")
    .option("--file <path>", "问卷 JSON 文件：{\"survey\": {...}, \"questions\": [...]}，内容原样作为请求体")
    .option("--validate-only", "只让服务端完整校验与发布预检，不创建（请求体 dry_run: true）")
    .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
    .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
    .action(async (_opts, cmd: Command) => {
      await runAgentOperationCommand(program, cmd, create);
    });

  const copy = bindingFor("agent.survey.copy");
  survey
    .command("copy")
    .description("把自己的一份问卷复制为新的草稿问卷")
    .argument("<survey_id>", "源问卷编号")
    .option("--title <title>", "新问卷标题；不传时用原标题加“（副本）”")
    .option("--validate-only", "只让服务端校验，不复制（请求体 dry_run: true）")
    .option("--idempotency-key <key>", "幂等键（8-64 位字母、数字或 -）；不传时自动生成，重试时复用")
    .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
    .action(async (surveyId: string, _opts, cmd: Command) => {
      await runAgentOperationCommand(program, cmd, copy, { survey_id: surveyId });
    });

  const publish = bindingFor("agent.survey.publish");
  survey
    .command("publish")
    .description("发布问卷（对外生效：发布后答题者即可填写）；需要 --yes 或交互确认")
    .argument("<survey_id>", "要发布的问卷编号")
    .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
    .action(async (surveyId: string, _opts, cmd: Command) => {
      await runAgentOperationCommand(program, cmd, publish, { survey_id: surveyId });
    });

  const get = bindingFor("agent.survey.get");
  survey
    .command("get")
    .description("读取问卷状态、题数、答卷数和各类链接")
    .argument("<survey_id>", "问卷编号")
    .option("--detailed", "附逐题摘要（response_format=detailed）")
    .option("--client-request-id <id>", "客户端关联 id，原样回显（X-Client-Request-Id）")
    .action(async (surveyId: string, _opts, cmd: Command) => {
      await runAgentOperationCommand(program, cmd, get, { survey_id: surveyId });
    });

  agent
    .command("login")
    .description("保存个人访问令牌（wjx_pat_ 开头），供 wjx agent 命令与本地 MCP 使用")
    .option("--token <token>", "个人访问令牌；保存前检查格式、长度与校验码")
    .action(async (_opts, cmd: Command) => {
      await runAgentLogin(program, cmd);
    });

  agent
    .command("logout")
    .description("删除 wjx agent login 保存的个人访问令牌")
    .action(async (_opts, cmd: Command) => {
      await runAgentLogout(program, cmd);
    });

  agent
    .command("mcp")
    .description("启动本地 stdio MCP 服务器：每个智能体 API 操作对应一个工具")
    .action(async (_opts, cmd: Command) => {
      await runAgentMcp(program, cmd);
    });
}
