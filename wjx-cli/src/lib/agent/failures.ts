import { CliError, isCompanyMismatch } from "../errors.js";
import { AgentInputError } from "./client.js";
import { agentTokenSetup, savedTokenProblem, type AgentTokenResolution } from "./credentials.js";
import { localEnvelope, type AgentEnvelope } from "./envelope.js";

const NOT_SENT = "本次请求未发送";

/** Preserve the server's diagnosis: changing a PAT cannot grant an account management rights. */
export function withPublishGuidance(
  envelope: AgentEnvelope, operation: string,
  options: { env?: NodeJS.ProcessEnv; profile?: string; baseUrl?: string } = {},
): AgentEnvelope {
  if (operation !== "survey_publish" || envelope.ok ||
      (envelope.write_state && envelope.write_state !== "not_written")) return envelope;
  const actions = envelope.next_actions ?? [];
  const denied = envelope.code === "PERMISSION_DENIED";
  const missing = envelope.code === "SURVEY_NOT_FOUND";
  const auth = ["AUTH_REQUIRED", "TOKEN_EXPIRED", "INSUFFICIENT_SCOPE"].includes(envelope.code);
  if (!denied && !missing && !auth) return envelope;
  if (envelope.code === "INSUFFICIENT_SCOPE" && actions.some(a => a.type === "stop")) return envelope;

  const { url } = agentTokenSetup(options);
  const reason = missing
    ? "先核对问卷编号、站点和当前账号；找不到问卷也可能是当前账号不可见。仅在确认问卷归其他账号且需切换时，"
    : denied
      ? "请先核对当前账号对该问卷的管理权限。更换同一账号的令牌不能扩大管理范围。若问卷归子账号且当前账号无权管理，"
      : "";
  const who = auth ? "请有权管理该问卷的账号" : "请问卷所属账号本人";
  const hint = reason + who + `登录 ${url}，新建 AgentToken，勾选“发布和暂停问卷”（survey:publish）。`
    + "在本人本机终端运行 wjx agent login 保存，再用 wjx agent capabilities 核对账号和权限。"
    + ((options.env ?? process.env).WJX_TOKEN?.trim() ? "当前 WJX_TOKEN 优先于登录文件，请同步更新或取消该环境变量。" : "")
    + "不要在聊天中发送令牌，不要自动重试发布。";
  return { ...envelope, next_actions: [...actions, {
    type: missing ? "ask_user" : "user_action", hint, url,
  }] };
}

/** No usable Agent API token; the OpenAPI ApiKey is deliberately not a fallback. */
export function missingTokenEnvelope(credential: AgentTokenResolution, isWrite: boolean, scope?: string, env?: NodeJS.ProcessEnv, profile?: string): AgentEnvelope {
  const problem = savedTokenProblem(credential);
  const setup = agentTokenSetup({ scope, env, profile });
  return localEnvelope({
    code: "AUTH_REQUIRED",
    message: `${problem ?? "未配置问卷星智能体 API 令牌。"}${NOT_SENT}。`,
    writeState: isWrite ? "not_written" : undefined,
    nextActions: [{
      type: "reauthorize",
      hint: problem ?? setup.hint,
      ...(!problem && { url: setup.url, ...(scope && { scopes: [scope] }) }),
    }],
  });
}

export interface ErrorEnvelopeOptions {
  /** The command would have written through the API; adds write_state: not_written. */
  isWrite?: boolean;
  /** Credential commands may have already checked the account, so omit the pre-send note. */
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
  if (options.local && error instanceof CliError &&
      (error.details?.agent_code === "TOKEN_EXPIRED" || error.details?.agent_code === "AUTH_REQUIRED")) {
    return localEnvelope({
      code: error.details.agent_code,
      message: `令牌未保存。${error.message}`,
      nextActions: [{ type: "reauthorize", hint: "请使用有效的个人访问令牌重新登录。" }],
    });
  }
  if (isCompanyMismatch(error)) {
    return localEnvelope({
      code: "COMPANY_MISMATCH",
      message: error.message,
      writeState,
      nextActions: [{ type: "ask_user", hint: "向用户说明两项凭据不属于同一企业，由用户决定更换哪一项；不要自行删除或替换凭据。" }],
    });
  }
  return localEnvelope({
    code: "CLIENT_ERROR",
    message: `wjx-cli 本地错误：${error instanceof Error ? error.message : String(error)}${suffix}`,
    writeState,
    nextActions: [{ type: "stop", hint: "向用户说明错误原因；不要重复执行。" }],
  });
}

function firstUserActionUrl(envelope: AgentEnvelope): string | undefined {
  const action = (envelope.next_actions ?? []).find((item) => item?.type === "user_action" && typeof item.url === "string" && item.url);
  if (action) return action.url as string;
  // Publish puts the confirmation page in data.confirmation.url.
  const data = envelope.data && typeof envelope.data === "object" ? envelope.data as Record<string, unknown> : undefined;
  const confirmation = data?.confirmation && typeof data.confirmation === "object" ? data.confirmation as Record<string, unknown> : undefined;
  return typeof confirmation?.url === "string" && confirmation.url ? confirmation.url : undefined;
}

function firstErrorCode(envelope: AgentEnvelope): string | undefined {
  const first = Array.isArray(envelope.errors) ? envelope.errors[0] : undefined;
  return first && typeof first === "object" && typeof (first as { code?: unknown }).code === "string"
    ? (first as { code: string }).code
    : undefined;
}

/**
 * Extra guidance for the server-side confirmation of a write (confirm_token of survey_delete, and of
 * survey_publish / ai_homepage_publish when the account requires publish confirmation):
 * CONFIRMATION_REQUIRED (the user has not confirmed on the wjx.cn page yet) and
 * CONFIRMATION_INVALID (expired, used or stale token). `cli` is the stderr line of `wjx agent`;
 * `mcp` is appended to the tool result text of `wjx agent mcp`.
 */
export function confirmationHint(envelope: AgentEnvelope, surface: "cli" | "mcp", operationName?: string): string | undefined {
  if (envelope.ok) return undefined;
  if (envelope.code === "CONFIRMATION_REQUIRED") {
    const url = firstUserActionUrl(envelope);
    const open = url ? `请用户在已登录问卷星的浏览器打开 ${url} 核对并确认` : "请用户按 next_actions 在问卷星网页上核对并确认";
    if (operationName === "survey_settings_update") {
      const token = surface === "cli" ? "--confirm-token <data.confirm_token>" : "confirm_token";
      return `${open}。确认后用相同设置块、预演返回的版本（if_match）和 ${token} 重新提交。`;
    }
    const again = surface === "cli"
      ? "确认后用同样的参数重新执行（删除带同样的 --if-match 与 --confirm-token；发布加上 --confirm-token <data.confirm_token>）"
      : "确认后用完全相同的参数再调用一次（发布时带上 data.confirm_token）";
    return `需要用户在问卷星网页确认，本次没有执行：${open}，${again}。不要自动重试，也不要自己打开链接代替用户确认。`;
  }
  if (envelope.code === "REQUEST_INVALID" && firstErrorCode(envelope) === "CONFIRMATION_INVALID") {
    if (operationName === "survey_settings_update") {
      return "设置确认令牌已失效。用相同的设置块重新预演，核对新的版本和变更，再请用户在新的确认页确认。";
    }
    return surface === "cli"
      ? "确认令牌已失效（过期、已用过，或问卷在预演后有变化），没有执行：去掉 --confirm-token 重新执行（问卷有变化时同时去掉 --if-match），会重新预演并给出新的确认链接。"
      : "确认令牌已失效（过期、已用过，或问卷在预演后有变化），没有执行：重新带 dry_run=true 预演，拿新的 confirm_token 与确认链接。";
  }
  return undefined;
}
