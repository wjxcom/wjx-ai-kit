import type { Command } from "commander";
import type { WjxCredentials } from "wjx-api-sdk";
import { bindTokenCompany, ENTERPRISE_ONLY_HINT, inspectApiKey, noApiKeyMessage } from "../auth.js";
import { type CommandMetadata } from "../command-metadata.js";
import { CliError, type ErrorDetails } from "../errors.js";
import { ensureConfirmation } from "../runtime/confirmation.js";
import type { RuntimeContext } from "../runtime/context.js";
import { agentTokenSetup, resolveAgentToken, savedTokenProblem } from "./credentials.js";
import type { AgentEnvelope } from "./envelope.js";

interface LegacyRoute {
  handled?: boolean;
  credentials?: WjxCredentials;
  warning?: string;
  channel?: "openapi";
  switched?: boolean;
  /** Why the Agent API refused, reported if the OpenAPI request that replaces it fails too. */
  agentError?: ErrorDetails;
}

export async function routeLegacyCommand(
  metadata: CommandMetadata, input: Record<string, unknown>, options: ReturnType<Command["opts"]>, context: RuntimeContext,
): Promise<LegacyRoute> {
  if (!metadata.replacedBy) return {};
  const { legacyReplacement, executeLegacyAgent } = await import("./legacy-routing.js");
  const replacement = legacyReplacement(metadata.path, input);
  const credential = resolveAgentToken();
  const problem = savedTokenProblem(credential);
  if (problem) throw new CliError("AUTH_ERROR", problem);
  // Resolve configured tenant references before issuing any request. Never send
  // the OpenAPI key to the Agent endpoint or use its permissions as Agent scopes.
  const credentials = context.credentials ?? inspectApiKey(options).credentials;
  const token = credential.token;
  const needsContentEdit = metadata.path === "survey.update" && input.jsonl === undefined &&
    (input.removeRules !== undefined || input.title !== undefined);
  if (needsContentEdit && !token) {
    throw new CliError("AUTH_ERROR", "仅提交逻辑时改标题或删除规则需要 AgentToken，请先运行 wjx agent login。使用 ApiKey 改标题需要完整 JSONL。");
  }
  if (!token) {
    if (credentials || options.dryRun) {
      const warning = replacement && process.env.WJX_SUPPRESS_DEPRECATION !== "1"
        ? `[提示] 可改用 ${replacement}（智能体 API，需要个人访问令牌，见 wjx agent --help）` : undefined;
      return { channel: "openapi", credentials, warning };
    }
    throw new CliError("AUTH_ERROR", replacement ? agentTokenSetup({ profile: options.profile }).hint
      : "此用法需要主账号的 ApiKey。子账号只能使用自己的 AgentToken。" + ENTERPRISE_ONLY_HINT);
  }

  // Avoid a capabilities round trip for simple Agent requests that succeed.
  const { readCapabilities } = await import("./credential-diagnostics.js");
  let identity: ReturnType<typeof readCapabilities> | undefined;
  const capabilities = () => identity ??= readCapabilities(token);
  const canSwitch = async () => !!credentials && (await capabilities())?.account?.is_sub_account === false;
  // After an Agent rejection, a key the server will not accept only hides the actual reason,
  // such as a missing token scope. Keep the Agent error instead. Only the server can tell:
  // account.plan follows Agent rules and must not be used here. Older servers omit the field.
  const canFallBack = async () => await canSwitch() && (await capabilities())?.account?.openapi_key_allowed !== false;
  let rejected: AgentEnvelope | undefined;
  const openApi = async (): Promise<LegacyRoute> => {
    // A fallback must not turn a draft into an implicit publication.
    if ((metadata.path === "survey.create" || metadata.path === "survey.create-ai-page") && input.publish === undefined) {
      input.publish = false;
    }
    // A dry run stays offline. Otherwise the identity was already read to allow the switch.
    const account = options.dryRun || context.credentials ? undefined : (await capabilities())?.account;
    return {
      channel: "openapi", switched: true,
      credentials: credentials && bindTokenCompany(credentials, account, options),
      ...(rejected ? { agentError: { code: rejected.code, message: rejected.message, request_id: rejected.request_id, next_actions: rejected.next_actions } } : {}),
    };
  };

  if (!replacement) {
    if (options.dryRun) return openApi();
    if (!credentials) {
      throw new CliError("AUTH_ERROR", await noApiKeyMessage(token, "此用法需要主账号的 ApiKey。子账号只能使用自己的 AgentToken。" + ENTERPRISE_ONLY_HINT));
    }
    if (await canSwitch()) return openApi();
    throw new CliError("AUTH_ERROR", (await capabilities())?.account?.is_sub_account === true
      ? "子账号只能使用自己的 AgentToken。此用法需要 ApiKey，请由主账号处理。"
      : "无法确认当前令牌属于主账号，未切换到 ApiKey。");
  }

  // For a compound command, choose the channel before creating a draft or
  // changing its logic. A failure at the publish step cannot undo that write.
  if (!options.dryRun && credentials && input.publish === true &&
      ["survey.create", "survey.create-ai-page", "survey.update"].includes(metadata.path)) {
    const data = await capabilities();
    const scopes = data?.token?.scopes;
    if (await canFallBack() && Array.isArray(scopes) &&
        (!scopes.includes("survey:publish") || !scopes.includes("survey:write"))) return openApi();
  }

  const fallback = await executeLegacyAgent({
    command: metadata.path, input, options, streams: context.streams, token,
    siteBaseUrl: typeof context.profile?.baseUrl === "string" ? context.profile.baseUrl : undefined,
    canSwitch: async (envelope) => {
      // A failed identity check cannot authorize a switch or replace the original operation error.
      if (needsContentEdit || !await canFallBack().catch(() => false)) return false;
      rejected = envelope;
      return true;
    },
    confirm: async ({ outward, afterPreview, requireFresh } = {}) => {
      await ensureConfirmation({
        command: metadata.path,
        metadata: outward || afterPreview ? { ...metadata, risk: "high-risk-write" } : metadata,
        input, options: { ...options, yes: !requireFresh && options.yes === true },
        policy: context.policy, inputStream: context.streams.stdin, outputStream: context.streams.stderr,
      });
    },
  });
  return fallback === "openapi" ? openApi() : { handled: true };
}
