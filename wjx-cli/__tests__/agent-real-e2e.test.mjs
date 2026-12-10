import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { test } from "node:test";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(__dirname, "..");
const CLI = resolve(packageRoot, "dist", "index.js");
const E2E_ENABLED = process.env.WJX_E2E === "1";
const AGENT_E2E_ENABLED = process.env.WJX_AGENT_E2E === "1";
const COMMAND_TIMEOUT_MS = 90_000;

function runCli(args, env = process.env) {
  return new Promise((resolveRun) => {
    execFile(process.execPath, [CLI, ...args], {
      cwd: packageRoot,
      env,
      encoding: "utf8",
      timeout: COMMAND_TIMEOUT_MS,
      maxBuffer: 2 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      resolveRun({
        code: error && typeof error.code === "number" ? error.code : error ? 1 : 0,
        stdout: stdout || "",
        stderr: stderr || "",
      });
    });
  });
}

function successfulData(result, label) {
  return successfulEnvelope(result, label).data;
}

function successfulEnvelope(result, label) {
  assert.equal(result.code, 0, `${label} failed (exit ${String(result.code)})`);
  let envelope;
  try {
    envelope = JSON.parse(result.stdout.trim());
  } catch {
    throw new Error(`${label} returned non-JSON output`);
  }
  assert.equal(envelope?.ok, true, `${label} returned an unsuccessful result`);
  return envelope;
}

function numericId(value) {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value);
  return undefined;
}

function firstSurveyId(value) {
  if (!value || typeof value !== "object") return undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstSurveyId(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  const record = value;
  for (const key of ["vid", "activity_id", "activityid"]) {
    const found = numericId(record[key]);
    if (found !== undefined) return found;
  }

  for (const [key, child] of Object.entries(record)) {
    if (key === "activitys" || key === "activities") {
      if (child && typeof child === "object" && !Array.isArray(child)) {
        for (const [activityId, activity] of Object.entries(child)) {
          const found = firstSurveyId(activity) ?? numericId(activityId);
          if (found !== undefined) return found;
        }
      }
      continue;
    }
    if (child && typeof child === "object") {
      const found = firstSurveyId(child);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

test("real API read-only smoke is opt-in through WJX_E2E=1", {
  skip: !E2E_ENABLED,
}, async (t) => {
  // This branch deliberately exercises reads only. Writes require a separate
  // explicitly reviewed test and are never enabled by WJX_E2E alone.
  successfulData(await runCli(["doctor"]), "doctor");
  const listed = successfulData(
    await runCli(["survey", "list", "--page", "1", "--page_size", "5"]),
    "survey list",
  );

  const configuredVid = process.env.WJX_E2E_VID?.trim();
  const vid = configuredVid ? numericId(configuredVid) : firstSurveyId(listed);
  if (configuredVid && vid === undefined) {
    throw new Error("WJX_E2E_VID must be a positive integer");
  }
  if (vid === undefined) {
    t.skip("No survey was returned; set WJX_E2E_VID to exercise detail and response reads");
    return;
  }

  successfulData(await runCli(["survey", "get", "--vid", String(vid)]), "survey get");
  successfulData(await runCli(["response", "count", "--vid", String(vid)]), "response count");
  successfulData(
    await runCli([
      "response", "query", "--vid", String(vid), "--page_index", "1", "--page_size", "2",
    ]),
    "response query",
  );
});

test("test site Agent API and legacy PAT reads agree (opt-in through WJX_AGENT_E2E=1)", {
  skip: !AGENT_E2E_ENABLED,
}, async (t) => {
  const baseUrl = process.env.WJX_AGENT_BASE_URL?.trim();
  assert.ok(baseUrl && URL.canParse(baseUrl), "WJX_AGENT_BASE_URL must explicitly identify the Agent API test site");
  const url = new URL(baseUrl);
  assert.ok(
    (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password && !url.search && !url.hash,
    "WJX_AGENT_BASE_URL must be an HTTP(S) base URL without credentials, query or fragment",
  );
  assert.ok(!/(^|\.)wjx\.cn\.?$/i.test(url.hostname), "WJX_AGENT_BASE_URL must use a test host");
  assert.ok(process.env.WJX_TOKEN?.trim().startsWith("wjx_pat_"), "WJX_TOKEN must explicitly contain a test-site PAT");

  const configuredId = process.env.WJX_AGENT_E2E_SURVEY_ID?.trim();
  const surveyId = numericId(configuredId);
  assert.ok(surveyId && surveyId <= 2_147_483_647, "WJX_AGENT_E2E_SURVEY_ID must be an encoded test survey ID");
  const id = String(surveyId);

  // A developer's saved ApiKey/profile must never redirect these legacy commands to OpenAPI.
  const configDir = await mkdtemp(join(tmpdir(), "wjx-pat-smoke-"));
  t.after(() => rmdir(configDir));
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^WJX_/i.test(name))),
    WJX_AGENT_BASE_URL: baseUrl, WJX_TOKEN: process.env.WJX_TOKEN,
    WJX_CONFIG_PATH: join(configDir, ".wjxrc"), WJX_PROFILES_PATH: join(configDir, "profiles.json"),
    WJX_AGENT_TOKEN_PATH: join(configDir, "token.json"),
    WJX_BASE_URL: "http://127.0.0.1:1",
  };
  const read = async (label, args) => {
    const result = await runCli(["--non-interactive", "--format", "json", ...args], env);
    const envelope = successfulEnvelope(result, label);
    if (args[0] !== "agent") {
      assert.equal(envelope.channel, "agent_api", label + " did not use the Agent API");
      assert.ok(!result.stderr.trim(), label + " wrote unexpected stderr");
    }
    assert.ok(typeof envelope.request_id === "string" && envelope.request_id.trim(), label + " is missing request_id");
    t.diagnostic(label + ": exit 0, request_id=" + envelope.request_id);
    return envelope.data;
  };
  const capabilities = await read("agent capabilities", ["agent", "capabilities"]);
  assert.ok(
    capabilities?.token?.auth_type === "pat" && Array.isArray(capabilities.token.scopes) &&
      capabilities.token.scopes.includes("account:read"),
    "agent capabilities did not confirm PAT authorization",
  );

  const detail = await read("agent survey get", ["agent", "survey", "get", id, "--detailed"]);
  assert.ok(detail?.survey_id === id && typeof detail.status === "string", "agent survey get did not return the test survey");
  const state = { draft: "0", collecting: "1", paused: "2" }[detail.status];
  assert.ok(state && detail.title, "choose a draft, collecting or paused test survey with a unique title");
  const listed = await read("agent survey list", ["agent", "survey", "list", "--keyword", detail.title,
    "--status", detail.status, "--sort", "id_asc", "--page-size", "2"]);
  const legacyList = await read("survey list", ["survey", "list", "--name_like", detail.title,
    "--status", state, "--sort", "0", "--page_size", "2"]);
  assert.ok(Array.isArray(listed?.items) && listed.items.some(item => item.survey_id === id),
    "test survey was not found on the first page of its title search; use a unique title");
  assert.ok(Array.isArray(legacyList?.items) && isDeepStrictEqual(
    legacyList.items.map(item => item.survey_id), listed.items.map(item => item.survey_id)),
    "legacy list returned different surveys or ordering");

  const content = await read("agent survey content get", ["agent", "survey", "content", "get", id, "--content-format", "create"]);
  const joined = await read("survey get", ["survey", "get", "--vid", id]);
  assert.ok(joined?.survey?.survey_id === id && joined.survey.status === detail.status && joined.survey.title === detail.title,
    "legacy survey get returned different survey details");
  assert.ok(Array.isArray(content?.questions) && content.questions.length > 0 &&
    isDeepStrictEqual(joined.content?.questions, content.questions) && isDeepStrictEqual(joined.content?.survey, content.survey),
    "legacy survey get returned different create-format content or the test survey has no questions");
  const sections = "time,after_submit,data_push,url_params,partner_limits";
  const modernSettings = await read("agent survey settings get", [
    "agent", "survey", "settings", "get", id, "--sections", sections,
  ]);
  const legacySettings = await read("survey settings", ["survey", "settings", "--vid", id]);
  assert.ok(isDeepStrictEqual(legacySettings, modernSettings),
    "legacy survey settings did not return the same Agent API blocks and versions");
  const count = await read("response count", ["response", "count", "--vid", id]);
  for (const field of ["response_count", "response_total"]) {
    assert.ok(Number.isInteger(detail[field]) && detail[field] >= 0, "test survey must expose " + field);
    assert.ok(count?.[field] === detail[field], "legacy " + field + " differs; keep the survey unchanged during this check");
  }
});
