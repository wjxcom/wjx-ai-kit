import type { Command } from "commander";
import type { WjxCredentials } from "wjx-api-sdk";
import { inspectApiKey } from "../auth.js";
import { type CommandMetadata } from "../command-metadata.js";
import { CliError } from "../errors.js";
import { ensureConfirmation } from "../runtime/confirmation.js";
import type { RuntimeContext } from "../runtime/context.js";
import { AGENT_TOKEN_SETUP, resolveAgentToken, savedTokenProblem } from "./credentials.js";

interface LegacyRoute {
  handled?: boolean;
  credentials?: WjxCredentials;
  warning?: string;
  channel?: "openapi";
}

export async function routeLegacyCommand(
  metadata: CommandMetadata, input: Record<string, unknown>, options: ReturnType<Command["opts"]>, context: RuntimeContext,
): Promise<LegacyRoute> {
  if (!metadata.replacedBy) return {};
  const { legacyReplacement, executeLegacyAgent } = await import("./legacy-routing.js");
  const replacement = legacyReplacement(metadata.path, input);
  const credentials = context.credentials ?? inspectApiKey(options).credentials;
  if (credentials) {
    const warning = replacement && process.env.WJX_SUPPRESS_DEPRECATION !== "1"
      ? `[提示] 可改用 ${replacement}（智能体 API，需要个人访问令牌，见 wjx agent --help）` : undefined;
    return { channel: "openapi", credentials, warning };
  }
  if (!replacement) {
    if (options.dryRun) return { channel: "openapi" };
    throw new CliError("AUTH_ERROR", "此用法需要 ApiKey。请使用 --api-key、WJX_API_KEY 或 wjx init --api-key 配置。");
  }
  const credential = resolveAgentToken();
  if (!credential.token) {
    if (options.dryRun && credential.source === "missing") return { channel: "openapi" };
    throw new CliError("AUTH_ERROR", savedTokenProblem(credential) ?? AGENT_TOKEN_SETUP);
  }
  await executeLegacyAgent({
    command: metadata.path, input, options, streams: context.streams, token: credential.token,
    confirm: async ({ outward, afterPreview, requireFresh } = {}) => {
      await ensureConfirmation({
        command: metadata.path,
        metadata: outward || afterPreview ? { ...metadata, risk: "high-risk-write" } : metadata,
        input, options: { ...options, yes: !requireFresh && options.yes === true },
        policy: context.policy, inputStream: context.streams.stdin, outputStream: context.streams.stderr,
      });
    },
  });
  return { handled: true };
}
