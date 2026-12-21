import { Command } from "commander";
import {
  callWjxApi,
  callWjxContactsApi,
  callWjxSubuserApi,
  callWjxUserSystemApi,
  type WjxApiResponse,
  type WjxCredentials,
} from "wjx-api-sdk";
import { applyProfileCredentials, applyProfileDefaults, getCredentials, getProfileApiUrl, type ApiService } from "../lib/auth.js";
import { formatOutput } from "../lib/output.js";
import { handleError, CliError, ensureApiSuccess } from "../lib/errors.js";
import { findCatalogEntry } from "../catalog/catalog.js";
import { buildRequestPlan } from "../lib/runtime/request-plan.js";
import { renderDryRun } from "../lib/runtime/dry-run.js";
import { readInput } from "../lib/runtime/fileio.js";
import { getMerged } from "../lib/command-helpers.js";
import { createRuntimeContext } from "../lib/runtime/context.js";
import { ensureConfirmation } from "../lib/runtime/confirmation.js";
import { getCommandMetadata } from "../lib/command-metadata.js";
import { resolveProfile } from "../lib/profiles.js";

type CatalogRequestOptions = {
  retryBudget?: number;
  idempotency: "safe" | "unsafe" | "unknown";
  httpRetryable: boolean;
};

async function callCatalogTransport(
  service: ApiService,
  params: Record<string, unknown>,
  credentials: WjxCredentials,
  requestOptions: CatalogRequestOptions,
): Promise<WjxApiResponse<unknown>> {
  switch (service) {
    case "contacts": return callWjxContactsApi(params, { credentials, ...requestOptions });
    case "subuser": return callWjxSubuserApi(params, { credentials, ...requestOptions });
    case "user-system": return callWjxUserSystemApi(params, { credentials, ...requestOptions });
    default: return callWjxApi(params, { credentials, ...requestOptions });
  }
}

function parseJson(value: unknown, field: string): Record<string, unknown> {
  if (value === undefined || value === null || value === "") return {};
  try {
    const parsed = typeof value === "string" ? JSON.parse(readInput(value)) : value;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  }
  catch { throw new CliError("INPUT_ERROR", `${field} 必须是 JSON、@file 或对象`); }
}

export function registerApiCommands(program: Command): void {
  program.command("api").description("通过静态 Catalog 调用 WJX action")
    .option("--service <service>", "服务名")
    .option("--action <action>", "Catalog action id")
    .option("--params <json>", "参数 JSON、@file")
    .option("--body <json>", "请求体 JSON、@file")
    .action(async (_opts, actionCommand) => {
      try {
        const opts = getMerged(actionCommand);
        if (opts.service === undefined || opts.service === null || opts.service === "") {
          throw new CliError("INPUT_ERROR", "Missing required option: --service");
        }
        if (opts.action === undefined || opts.action === null || opts.action === "") {
          throw new CliError("INPUT_ERROR", "Missing required option: --action");
        }
        const found = findCatalogEntry(String(opts.action ?? ""));
        const service = String(opts.service ?? "");
        const action = String(opts.action ?? "");
        if (!found || found.source !== "api" || found.service !== service) {
          throw new CliError("INPUT_ERROR", `未知或不允许的 action: ${service}/${action}`);
        }
        const commandPath = found.command ?? found.id;
        const body = { ...parseJson(opts.params, "params"), ...parseJson(opts.body, "body"), action: found.action };
        const context = createRuntimeContext({
          profile: { ...resolveProfile({ profile: program.opts().profile }) },
        });
        const routedBody = applyProfileDefaults(body, context.profile);
        const metadata = getCommandMetadata(commandPath, routedBody);
        const credentials = program.opts().dryRun ? undefined : applyProfileCredentials(await getCredentials(program.opts()), context.profile);
        await ensureConfirmation({
          command: commandPath,
          metadata,
          input: routedBody,
          options: {
            yes: program.opts().yes === true,
            nonInteractive: program.opts().nonInteractive === true,
            dryRun: program.opts().dryRun === true,
          },
          policy: context.policy,
          inputStream: context.streams.stdin,
          outputStream: context.streams.stderr,
        });
        if (!credentials) {
          const plan = buildRequestPlan({
            service: found.service,
            action: found.action,
            url: getProfileApiUrl(context.profile, found.service),
            body: routedBody,
          });
          formatOutput(renderDryRun([plan]), program.opts());
          return;
        }
        const requestOptions: CatalogRequestOptions = found.risk === "read"
          ? {
            // A read risk alone does not prove replay safety. Keep endpoints
            // without an explicit idempotency declaration fail-closed.
            idempotency: metadata.idempotent === true ? "safe" : "unknown",
            httpRetryable: metadata.httpRetryable === true,
          }
          : {
            // Raw Catalog writes are never safe to replay after an ambiguous
            // network failure, regardless of their HTTP response policy.
            retryBudget: 0,
            idempotency: "unsafe",
            httpRetryable: false,
          };
        const result = await callCatalogTransport(
          found.service,
          routedBody,
          credentials,
          requestOptions,
        );
        ensureApiSuccess(result);
        formatOutput(result, program.opts());
      } catch (error) { handleError(error); }
    });
}
