import { CliError } from "../errors.js";
import { AgentInputError } from "./client.js";
import { AGENT_TOKEN_ENV, type AgentTokenResolution } from "./credentials.js";
import { localEnvelope, type AgentEnvelope } from "./envelope.js";

const NOT_SENT = "本次请求未发送";

/** No usable Agent API token; the OpenAPI ApiKey is deliberately not a fallback. */
export function missingTokenEnvelope(credential: AgentTokenResolution, isWrite: boolean): AgentEnvelope {
  const reason = credential.source === "invalid-file"
    ? `保存的令牌文件无法解析（${credential.path}）`
    : "未配置问卷星智能体 API 令牌";
  return localEnvelope({
    code: "AUTH_REQUIRED",
    message: `${reason}，${NOT_SENT}。`,
    writeState: isWrite ? "not_written" : undefined,
    nextActions: [{
      type: "reauthorize",
      hint: `请用户在问卷星用户中心创建个人访问令牌后运行 wjx agent login --token <令牌>，或设置环境变量 ${AGENT_TOKEN_ENV}；WJX_API_KEY 不能用于 wjx agent。`,
    }],
  });
}

export interface ErrorEnvelopeOptions {
  /** The command would have written through the API; adds write_state: not_written. */
  isWrite?: boolean;
  /** Local commands (login/logout) never send a request, so the note is omitted. */
  local?: boolean;
}

/** Convert a pre-send failure into an envelope whose code drives the agent exit code. */
export function errorEnvelope(error: unknown, options: ErrorEnvelopeOptions = {}): AgentEnvelope {
  const writeState = options.isWrite ? "not_written" as const : undefined;
  const suffix = options.local ? "。" : `；${NOT_SENT}。`;
  if (error instanceof AgentInputError || (error instanceof CliError && error.code === "INPUT_ERROR")) {
    return localEnvelope({
      code: "REQUEST_INVALID",
      message: `${error.message}${suffix}`,
      writeState,
      nextActions: [{ type: "fix_input", hint: "按 message 修正命令参数后重新执行。" }],
    });
  }
  if (error instanceof CliError && error.code === "CONFIRMATION_REQUIRED") {
    const target = typeof error.details?.target === "string" ? error.details.target : undefined;
    return localEnvelope({
      code: "CONFIRMATION_REQUIRED",
      message: `该命令会对外生效，需要用户确认后才执行${suffix}`,
      writeState,
      data: target ? { command: error.details?.command, target } : undefined,
      nextActions: [{
        type: "ask_user",
        question: "是否确认执行？",
        hint: "用户明确同意后带 --yes 重新执行；不要未经用户同意自行添加 --yes。",
      }],
    });
  }
  if (error instanceof CliError && error.code === "POLICY_DENIED") {
    return localEnvelope({
      code: "POLICY_DENIED",
      message: `${error.message}${suffix}`,
      writeState,
      nextActions: [{ type: "stop", hint: "本地策略禁止执行该命令，向用户说明原因。" }],
    });
  }
  return localEnvelope({
    code: "CLIENT_ERROR",
    message: `wjx-cli 本地错误：${error instanceof Error ? error.message : String(error)}${suffix}`,
    writeState,
    nextActions: [{ type: "stop", hint: "向用户说明错误原因；不要重复执行。" }],
  });
}
