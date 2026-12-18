import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { executeAgentOperation, type AgentExecuteOptions, type AgentExecuteResult } from "./client.js";
import { localEnvelope, type AgentEnvelope, type AgentNextAction } from "./envelope.js";
import type { AgentOperation } from "./manifest.js";

/** Formal attempts after the user says the page is confirmed; then the command exits with the server's answer. */
export const MAX_BROWSER_CONFIRM_ATTEMPTS = 3;

export interface BrowserConfirmedWriteOptions {
  operation: AgentOperation;
  /** A configured website may differ from both the API and the account's own domain. */
  siteBaseUrl?: string;
  /** Arguments of the formal call without dry_run and confirm_token (if_match only when the user gave it). */
  args: Record<string, unknown>;
  execute: AgentExecuteOptions;
  /** `wjx agent ...` words of the command, used in the rerun hint (e.g. "agent survey delete"). */
  commandWords: string;
  /** stdin is a terminal and --non-interactive is not set: wait for the user instead of returning the link. */
  interactive: boolean;
  /** Local confirmation (--yes, or the terminal y/N prompt) and policy; throws when declined. */
  confirm: () => Promise<unknown>;
  /** Error thrown when the user cancels at the browser prompt (same as declining the y/N prompt). */
  cancelled: () => Error;
  input: Readable;
  output: Writable;
}

export interface BrowserConfirmedWriteResult extends AgentExecuteResult {
  /** The flow already told the user on stderr what to do next. */
  hinted: boolean;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

const STATUS_TEXT: Readonly<Record<string, string>> = Object.freeze({
  draft: "草稿（未发布）",
  collecting: "收集中",
  paused: "已暂停",
  deleted: "已在回收站",
});

/** What the preview says will be deleted, for the terminal. */
function describeTarget(data: Record<string, unknown>, surveyId: string): string {
  const title = text(data.title);
  const status = text(data.status);
  const details = [
    status ? `状态：${STATUS_TEXT[status] ?? status}` : undefined,
    typeof data.response_count === "number" ? `有效答卷：${data.response_count} 份` : undefined,
    data.in_join_back === true ? "删除后退出互填社区" : undefined,
    data.restorable === true ? "删除后可在网页回收站还原" : undefined,
  ].filter(Boolean);
  return `将删除问卷：${title ? `${title}（${surveyId}）` : surveyId}\n${details.length > 0 ? `  ${details.join("；")}\n` : ""}`;
}

function quoteArg(value: string): string {
  return /^[A-Za-z0-9._:-]+$/.test(value) ? value : `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}

/** The command that completes the write once the user has confirmed in the browser. */
export function rerunCommand(commandWords: string, surveyId: string, ifMatch: string | undefined, token: string): string {
  return `wjx --yes ${commandWords} ${quoteArg(surveyId)}${ifMatch ? ` --if-match ${quoteArg(ifMatch)}` : ""} --confirm-token ${token}`;
}

/** Line reader that keeps lines typed before the prompt is shown (one interface for the whole flow). */
function lineReader(input: Readable): { next: () => Promise<string | undefined>; close: () => void } {
  const readline = createInterface({ input, terminal: false });
  const iterator = readline[Symbol.asyncIterator]();
  return {
    next: async () => {
      const item = await iterator.next();
      return item.done ? undefined : String(item.value);
    },
    close: () => readline.close(),
  };
}

/** Local envelope for a caller that cannot wait: the preview, the link and the token to come back with. */
function pendingEnvelope(
  preview: AgentEnvelope,
  data: Record<string, unknown>,
  url: string,
  rerun: string,
): AgentEnvelope {
  const serverAction = (preview.next_actions ?? []).find((action) => action?.type === "user_action" && action.url === url);
  const action: AgentNextAction = {
    ...(serverAction ?? {}),
    type: "user_action",
    label: text(serverAction?.label) ?? "在问卷星确认删除",
    url,
    hint: `请用完整 url 提供一个“确认删除”链接，不要截断或替换域名。用户在网页核对并确认后执行 ${rerun}。` +
      "不要自动重试，也不要自己打开链接代替用户确认；令牌 10 分钟内有效、只能用一次，过期后去掉 --confirm-token 重新执行以重新预演。",
  };
  return {
    ...localEnvelope({
      code: "CONFIRMATION_REQUIRED",
      message: "删除要用户先在问卷星网页上确认，本次只做了预演，没有删除。",
      writeState: "not_written",
      data,
      nextActions: [action],
      warnings: Array.isArray(preview.warnings) ? preview.warnings as Array<{ code: string; message: string }> : undefined,
    }),
    ...(preview.request_id ? { request_id: preview.request_id } : {}),
  };
}

/**
 * Formal write that needs a confirm_token issued by its own dry_run (survey_delete):
 * preview → (already in the target state: done) → local confirmation → the user confirms the
 * token on the wjx.cn page → formal call with if_match and confirm_token.
 * Without a terminal the link and token are returned instead of waiting.
 */
export async function runBrowserConfirmedWrite(options: BrowserConfirmedWriteOptions): Promise<BrowserConfirmedWriteResult> {
  const { operation, args, execute, output } = options;
  const surveyId = String(args.survey_id ?? "");
  const preview = await executeAgentOperation(operation, { ...args, dry_run: true }, execute);
  const data = record(preview.envelope.data);
  if (preview.envelope.ok !== true || !data || data.already_deleted === true) return { ...preview, hinted: false };

  // The version the user saw wins; otherwise the one the preview checked (the token is bound to it).
  const ifMatch = text(args.if_match) ?? text(data.if_match);
  const token = text(data.confirm_token);
  const formalArgs = { ...args, ...(ifMatch ? { if_match: ifMatch } : {}) };
  if (!token) {
    // The API did not issue a token: the formal call needs only if_match.
    await options.confirm();
    return { ...(await executeAgentOperation(operation, formalArgs, execute)), hinted: false };
  }
  const tokenArgs = { ...formalArgs, confirm_token: token };
  const confirmation = record(data.confirmation);
  const url = confirmation?.in_browser === true ? text(confirmation.url) : undefined;
  if (!url) {
    // Issued already in effect (no browser step for this caller).
    await options.confirm();
    return { ...(await executeAgentOperation(operation, tokenArgs, execute)), hinted: false };
  }

  // The URL carries a single-use token. Never forward it to another origin.
  const site = options.siteBaseUrl;
  if (site && URL.canParse(site) && URL.canParse(url) && new URL(site).origin !== new URL(url).origin) {
    const message = `返回的确认站点 ${new URL(url).origin} 与配置的网页站点 ${new URL(site).origin} 不同。请核对账号和站点后再确认，不要改写确认链接。`;
    output.write(message + "\n");
    preview.envelope.warnings = [...(preview.envelope.warnings ?? []), { code: "CONFIRMATION_SITE_MISMATCH", message }];
  }
  const rerun = rerunCommand(options.commandWords, surveyId, ifMatch, token);
  if (!options.interactive) {
    output.write(`需要用户在问卷星网页确认删除，本次没有删除。请用户在已登录问卷星的浏览器打开：\n  ${url}\n确认后执行：${rerun}\n`);
    return { envelope: pendingEnvelope(preview.envelope, data, url, rerun), local: true, attempts: preview.attempts, hinted: true };
  }

  output.write(describeTarget(data, surveyId));
  await options.confirm();
  const expiresAt = text(confirmation?.expires_at);
  output.write(`请在已登录问卷星的浏览器打开下面的链接，核对后点“确认删除”${expiresAt ? `（${expiresAt} 前有效）` : "（10 分钟内有效）"}：\n  ${url}\n`);
  const reader = lineReader(options.input);
  try {
    let prompt = "在浏览器确认后按回车继续（输入 n 取消）：";
    for (let attempt = 1; ; attempt += 1) {
      output.write(prompt);
      const answer = await reader.next();
      if (answer === undefined || /^(n|no|q)$/i.test(answer.trim())) {
        output.write("已取消，没有删除。\n");
        throw options.cancelled();
      }
      const result = await executeAgentOperation(operation, tokenArgs, execute);
      if (result.envelope.code !== "CONFIRMATION_REQUIRED") return { ...result, hinted: false };
      if (attempt >= MAX_BROWSER_CONFIRM_ATTEMPTS) {
        output.write(`问卷星还没有收到网页上的确认，没有删除。确认后执行：${rerun}\n`);
        return { ...result, hinted: true };
      }
      prompt = `问卷星还没有收到网页上的确认。请在浏览器点“确认删除”后按回车重试（还可重试 ${MAX_BROWSER_CONFIRM_ATTEMPTS - attempt} 次，输入 n 取消）：`;
    }
  } finally {
    reader.close();
  }
}
