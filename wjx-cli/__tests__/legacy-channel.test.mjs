import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { startFixture } from "./fixtures/http-fixture.mjs";

const jsonl = '{"qtype":"问卷基础信息","title":"通道测试"}\n{"qtype":"单选","title":"Q","select":["A","B"]}';
const html = "<!doctype html><html><head><title>主页</title></head><body>测试</body></html>";
const token = "test-routing-personal-token";
const apiKey = "test-routing-openapi-key";
const cases = [
  [["survey", "list"], "survey_list"],
  [["survey", "get", "--vid", "42"], "survey_get"],
  [["survey", "create", "--jsonl", jsonl], "survey_create"],
  [["survey", "update", "--vid", "42", "--dsl", JSON.stringify({ logic: 'logic { show "2"; };' })], "survey_logic_get"],
  [["survey", "delete", "--vid", "42"], "survey_delete"],
  [["survey", "status", "--vid", "42", "--state", "2"], "survey_pause"],
  [["survey", "settings", "--vid", "42"], "survey_settings_get"],
  [["survey", "update-settings", "--vid", "42", "--time_setting", '{"begin_words":"尚未开始"}'], "survey_settings_get"],
  [["survey", "create-ai-page", "--title", "主页", "--html_content", html], "ai_homepage_create"],
  [["survey", "update-ai-page", "--vid", "42", "--html_content", html], "ai_homepage_get"],
  [["survey", "upload", "--file_name", "sample.txt", "--file", "d2p4"], "asset_upload"],
  [["response", "count", "--vid", "42"], "survey_get"],
];

test("each migrated command selects the channel before its first real request", async (t) => {
  const fixture = await startFixture({
    response: ({ request }) => request.path.startsWith("/agent/v1/")
      ? { ok: false, code: "REQUEST_INVALID", message: "agent fixture", request_id: "fixture-id" }
      : { result: false, errormsg: "openapi fixture" },
  });
  t.after(() => fixture.close());
  for (const [args, operation] of cases) {
    const patOnly = { WJX_TOKEN: token, WJX_API_KEY: "" };
    const preview = await fixture.run(["--dry-run", ...args], { env: patOnly });
    assert.equal(preview.exitCode, 0, args.join(" ") + preview.stderr);
    const plan = JSON.parse(preview.stdout).data;
    assert.equal(plan.channel, "agent_api");
    assert.equal(plan.plans[0].action, operation);
    assert.ok(!preview.stdout.includes(token));
    for (const [key, pat] of [[apiKey, ""], ["", token], [apiKey, token], ["", ""]]) {
      const start = fixture.requests().length;
      const result = await fixture.run(["--yes", "--non-interactive", ...args], { env: { WJX_API_KEY: key, WJX_TOKEN: pat } });
      const requests = fixture.requests().slice(start);
      const reason = args.slice(0, 2).join(" ") + ": " + result.stderr;
      assert.equal(result.stdout, "", reason);
      const { error } = JSON.parse(result.stderr);
      if (!key && !pat) {
        assert.equal(requests.length, 0, reason);
        assert.equal(error.code, "AUTH_ERROR", reason);
        assert.match(error.message, /个人访问令牌/);
      } else {
        assert.equal(requests.length, 1, reason);
        assert.equal(requests[0].headers.authorization, `Bearer ${pat || key}`, reason);
        assert.equal(requests[0].path.startsWith("/agent/v1/"), Boolean(pat), reason);
        if (pat) {
          assert.equal(error.code, "INPUT_ERROR", reason);
          assert.equal(error.request_id, "fixture-id", reason);
        }
      }
    }
  }
});

const dual = { WJX_TOKEN: token, WJX_API_KEY: apiKey };
const capabilities = (is_sub_account, scopes = ["account:read"]) => ({
  ok: true, code: "OK", data: { account: { plan: "Professional", is_sub_account }, token: { scopes } },
});

test("a main account uses its key only for an unsupported request or a missing Agent scope", async (t) => {
  let account = false, deny = false;
  const fixture = await startFixture({ env: dual, response: ({ request }) => {
    if (request.path === "/agent/v1/capabilities") return capabilities(account);
    if (request.path.startsWith("/agent/")) return { ok: false, code: "INSUFFICIENT_SCOPE" };
    return deny ? { result: false, errormsg: "OpenAPI denied" } : { result: true, data: { total_count: 2 } };
  } });
  t.after(() => fixture.close());
  const list = ["survey", "list"];
  const preview = await fixture.run(["--dry-run", ...list]);
  assert.equal(JSON.parse(preview.stdout).data.channel, "agent_api");
  assert.equal(fixture.requests().length, 0);
  const res = await fixture.run(list);
  assert.equal(res.exitCode, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).channel, "openapi");
  assert.deepEqual(fixture.requests().map(r => [r.path.split("?")[0], r.headers.authorization]), [
    ["/agent/v1/surveys", "Bearer " + token], ["/agent/v1/capabilities", "Bearer " + token],
    ["/openapi/default.aspx", "Bearer " + apiKey],
  ]);
  const only = await fixture.run(["account", "list", "--subuser", "qw$21"]);
  assert.equal(only.exitCode, 0, only.stderr);
  assert.equal(JSON.parse(fixture.requests().at(-1).body).subuser, "qw$21");
  deny = true;
  const denied = await fixture.run([...list, "--status", "4"]);
  assert.equal(denied.exitCode, 1);
  assert.match(denied.stderr, /OpenAPI denied/);
  assert.deepEqual(fixture.requests().slice(3).map(r => r.path.split("?")[0]), [
    "/agent/v1/capabilities", "/openapi/subuser.aspx", "/agent/v1/capabilities", "/openapi/default.aspx",
  ]);
  for (account of [true, undefined]) {
    const start = fixture.requests().length;
    const rejected = await fixture.run(list);
    assert.equal(JSON.parse(rejected.stderr).error.agent_code, "INSUFFICIENT_SCOPE");
    for (const args of [["--api-key", apiKey, ...list, "--status", "4"], ["account", "list"],
      ["api", "--service", "default", "--action", "1000002"], ["response", "submit-template", "--vid", "42"],
      ["sso", "partner-url", "--username", "test"]]) {
      const r = await fixture.run(args);
      assert.equal(JSON.parse(r.stderr).error.code, "AUTH_ERROR", r.stderr);
    }
    assert.ok(fixture.requests().slice(start).every(r => r.headers.authorization === "Bearer " + token));
  }
});

test("OpenAPI-only requests tell accounts without key access what to do, and a server rejection is shown verbatim", async (t) => {
  const rejected = "ApiKey主要用于基于OpenApi的接口调用，只有企业版能使用，您目前是专业版。请改用个人访问令牌（智能体 API），或升级到企业版";
  const fixture = await startFixture({ response: ({ request }) => request.path.startsWith("/agent/")
    ? { ok: true, code: "OK", data: { account: { plan: "免费版", is_sub_account: false }, token: { scopes: ["account:read"] } } }
    : { result: false, errormsg: rejected } });
  t.after(() => fixture.close());
  for (const pat of ["", token]) {
    for (const args of [["response", "query", "--vid", "42"], ["survey", "list", "--status", "4"]]) {
      const before = fixture.requests().length;
      const missing = await fixture.run(args, { env: { WJX_API_KEY: "", WJX_TOKEN: pat } });
      const { error } = JSON.parse(missing.stderr);
      assert.equal(error.code, "AUTH_ERROR", missing.stderr);
      assert.match(error.message, /此功能基于开放接口（OpenAPI），只有企业版能使用 ApiKey。免费版、专业版请改用 wjx agent 命令/);
      // 有令牌时为选文案读一次账号能力；没有令牌不读。两种情况都不发开放接口请求
      const added = fixture.requests().slice(before).map(r => `${r.method} ${r.path.split("?")[0]}`);
      assert.deepEqual(added, pat ? ["GET /agent/v1/capabilities"] : [], args.join(" "));
    }
  }
  for (const pat of ["", token]) {
    const denied = await fixture.run(["response", "query", "--vid", "42"], { env: { WJX_API_KEY: apiKey, WJX_TOKEN: pat } });
    assert.equal(denied.exitCode, 1);
    assert.equal(JSON.parse(denied.stderr).error.message, rejected);
  }
});

test("without a key the wording follows the account behind the token", async (t) => {
  const enterpriseOnly = "此功能基于开放接口（OpenAPI），只有企业版能使用 ApiKey。免费版、专业版请改用 wjx agent 命令，或升级到企业版后使用。";
  const responseData = "答卷数据可用 wjx agent survey analysis prepare 生成下载链接（至少 5 份有效答卷），请先告诉用户，同意后再执行。";
  const openApiOnly = [
    ["response", "query", "--vid", "42"],
    ["response", "download", "--vid", "42"],
    ["survey", "list", "--status", "4"],
    ["response", "submit", "--vid", "42", "--inputcosttime", "30", "--submitdata", "1$男"],
    ["response", "submit-template", "--vid", "42"],
    ["api", "--service", "default", "--action", "1000002"],
  ];
  const accounts = {
    free: { reported: { plan: "免费版", is_sub_account: false, openapi_key_allowed: false }, wording: enterpriseOnly },
    pro: { reported: { plan: "专业版", is_sub_account: false, openapi_key_allowed: false }, wording: enterpriseOnly },
    sub: { reported: { plan: "旗舰版", is_sub_account: true, openapi_key_allowed: false }, wording: /子账号只能使用自己的 AgentToken/ },
    enterprise: { reported: { plan: "企业版", is_sub_account: false, openapi_key_allowed: true }, wording: /主账号的 ApiKey/ },
    // 旧服务端没有 openapi_key_allowed：不能由 plan 推断，保留原提示
    old: { reported: { plan: "免费版", is_sub_account: false }, wording: /主账号的 ApiKey/ },
  };
  for (const [name, { reported, wording }] of Object.entries(accounts)) {
    const fixture = await startFixture({ response: ({ request }) => request.path.startsWith("/agent/")
      ? { ok: true, code: "OK", data: { account: reported, token: { scopes: ["account:read"] } } }
      : { result: false, errormsg: "openapi fixture" } });
    try {
      for (const args of openApiOnly) {
        const before = fixture.requests().length;
        const result = await fixture.run(args, { env: { WJX_API_KEY: "", WJX_TOKEN: token } });
        const { error } = JSON.parse(result.stderr);
        const label = name + " " + args.join(" ");
        assert.equal(error.code, "AUTH_ERROR", label);
        // 读答卷的命令在同一句后面补一条可走的路，其他命令只有那一句
        const readsResponses = args[0] === "response" && (args[1] === "query" || args[1] === "download");
        if (typeof wording === "string") assert.equal(error.message, wording + (readsResponses ? responseData : ""), label);
        else assert.match(error.message, wording, label);
        assert.equal(error.message.endsWith(responseData), readsResponses, label);
        // 只读一次账号能力选文案，没有发出开放接口请求
        assert.deepEqual(fixture.requests().slice(before).map(r => `${r.method} ${r.path.split("?")[0]}`), ["GET /agent/v1/capabilities"], label);
      }
    } finally {
      await fixture.close();
    }
  }
  // 查不到账号时保留原提示，不让报错路径卡住；没有令牌时不读账号
  const down = await startFixture({ response: () => ({ ok: false, code: "SERVICE_UNAVAILABLE", retryable: true, message: "暂时不可用" }) });
  t.after(() => down.close());
  const unreachable = await down.run(["response", "query", "--vid", "42"], { env: { WJX_API_KEY: "", WJX_TOKEN: token } });
  assert.equal(JSON.parse(unreachable.stderr).error.code, "AUTH_ERROR");
  assert.match(JSON.parse(unreachable.stderr).error.message, /主账号的 ApiKey/);
  assert.match(JSON.parse(unreachable.stderr).error.message, /答卷数据可用 wjx agent survey analysis prepare/);
  assert.equal(down.requests().length, 1, "查不到就停，不重试");
  const none = await down.run(["response", "query", "--vid", "42"], { env: { WJX_API_KEY: "", WJX_TOKEN: "" } });
  assert.match(JSON.parse(none.stderr).error.message, /WJX_API_KEY 未设置/);
  assert.match(JSON.parse(none.stderr).error.message, /答卷数据可用 wjx agent survey analysis prepare/, "没有令牌时同样补上读答卷的路");
  const noneOther = await down.run(["survey", "list", "--status", "4"], { env: { WJX_API_KEY: "", WJX_TOKEN: "" } });
  assert.doesNotMatch(JSON.parse(noneOther.stderr).error.message, /survey analysis prepare/, "不读答卷的命令不补");
  assert.equal(down.requests().length, 1, "没有令牌不读账号");
});

test("a failed capability lookup during fallback preserves the original Agent rejection", async (t) => {
  const fixture = await startFixture({ env: dual, response: ({ request }) => request.path === "/agent/v1/capabilities"
    ? { ok: false, code: "SERVICE_UNAVAILABLE", request_id: "lookup" }
    : { ok: false, code: "INSUFFICIENT_SCOPE", message: "缺少读取权限", request_id: "original" } });
  t.after(() => fixture.close());
  const result = await fixture.run(["survey", "list"]);
  const { error } = JSON.parse(result.stderr);
  assert.equal(error.agent_code, "INSUFFICIENT_SCOPE");
  assert.equal(error.request_id, "original");
  assert.ok(fixture.requests().every(r => r.path.startsWith("/agent/")));
});

test("an account whose keys are rejected keeps the Agent error instead of switching", async (t) => {
  const fixture = await startFixture({ env: dual, response: ({ request }) => request.path === "/agent/v1/capabilities"
    ? { ok: true, code: "OK", data: { account: { plan: "免费版", is_sub_account: false, openapi_key_allowed: false }, token: { scopes: ["account:read", "survey:write"] } } }
    : request.path.startsWith("/agent/v1/")
      ? { ok: false, code: "INSUFFICIENT_SCOPE", write_state: "not_written", message: "令牌缺少权限", request_id: "fixture-id" }
      : { result: false, errormsg: "openapi fixture" } });
  t.after(() => fixture.close());
  for (const args of [["survey", "list"], ["--yes", "--non-interactive", "survey", "create", "--jsonl", jsonl, "--publish"]]) {
    const result = await fixture.run(args);
    assert.notEqual(result.exitCode, 0);
    const { error } = JSON.parse(result.stderr);
    assert.match(error.message, /令牌缺少权限/);
    assert.doesNotMatch(error.message, /openapi fixture/);
  }
  assert.ok(fixture.requests().every(r => r.path.startsWith("/agent/v1/")));
});

test("the Agent plan alone never disables the key fallback", async (t) => {
  // 能不能用 ApiKey 只看 openapi_key_allowed，不由 plan 推断。旧服务端没有这个字段，也照常切换。
  for (const openapi_key_allowed of [true, undefined]) {
    const fixture = await startFixture({ env: dual, response: ({ request }) => request.path === "/agent/v1/capabilities"
      ? { ok: true, code: "OK", data: { account: { plan: "免费版", is_sub_account: false, openapi_key_allowed }, token: { scopes: ["account:read"] } } }
      : request.path.startsWith("/agent/v1/")
        ? { ok: false, code: "INSUFFICIENT_SCOPE", write_state: "not_written", message: "令牌缺少权限", request_id: "fixture-id" }
        : { result: true, data: { total_count: 0, activitys: {} } } });
    try {
      const result = await fixture.run(["survey", "list"]);
      assert.equal(result.exitCode, 0, result.stderr);
      assert.equal(fixture.requests().at(-1).headers.authorization, `Bearer ${apiKey}`);
    } finally {
      await fixture.close();
    }
  }
});

test("switching channels never publishes a draft or replays a partial or ambiguous write", async (t) => {
  let reply;
  const fixture = await startFixture({ env: dual, response: ({ request }) => {
    if (request.path === "/agent/v1/capabilities") return capabilities(false, ["account:read", "survey:write", "survey:publish"]);
    if (request.path.endsWith("/publish")) return { ok: false, code: "INSUFFICIENT_SCOPE", write_state: "not_written" };
    if (request.path.startsWith("/agent/")) return reply;
    return { result: true, data: { vid: 42 } };
  } });
  t.after(() => fixture.close());
  const args = ["--yes", "survey", "create-ai-page", "--title", "主页", "--html_content", html];
  reply = { ok: false, code: "INSUFFICIENT_SCOPE", write_state: "not_written" };
  const fallback = await fixture.run(args);
  assert.equal(fallback.exitCode, 0, fallback.stderr);
  assert.equal(fixture.requests().at(-1).headers.authorization, "Bearer " + apiKey);
  assert.equal(JSON.parse(fixture.requests().at(-1).body).publish, false);
  const start = fixture.requests().length;
  for (reply of [
    { ok: false, code: "INSUFFICIENT_SCOPE", write_state: "unknown" },
    { ok: false, code: "PERMISSION_DENIED", write_state: "not_written" },
    { ok: false, code: "CONFIRMATION_REQUIRED", write_state: "not_written" },
    { ok: true, code: "OK", data: { survey_id: "42" } },
  ]) {
    const result = await fixture.run(reply.ok ? [...args, "--publish"] : args);
    assert.notEqual(result.exitCode, 0);
    if (reply.ok) assert.equal(JSON.parse(result.stderr).error.survey_id, "42");
  }
  assert.ok(fixture.requests().slice(start).every(r => r.headers.authorization === "Bearer " + token));
});

test("a PAT cannot replace a tenant credential or authorize OpenAPI-only commands", async (t) => {
  const fixture = await startFixture({ env: { WJX_API_KEY: "", WJX_TOKEN: token } });
  t.after(() => fixture.close());
  for (const args of [
    ["survey", "create", "--jsonl", jsonl, "--type", "10"],
    ["survey", "list", "--atype", "4"],
    ["survey", "list", "--atype", "5"],
    ["survey", "list", "--status", "4"],
    ["survey", "list", "--verify_status", "1"],
    ["survey", "list", "--verify_status", "2"],
    ["survey", "get", "--vid", "42", "--get_tags"],
    ["survey", "get", "--vid", "42", "--get_exts"],
    ["survey", "get", "--vid", "42", "--get_setting"],
    ["survey", "update", "--vid", "42", "--jsonl", jsonl],
    ["survey", "delete", "--vid", "42", "--completely"],
    ["survey", "create-ai-page", "--creater", "sub", "--html_content", html],
    ["survey", "shortlink", "--url", "https://www.wjx.cn/vm/test.aspx"],
    ["response", "query", "--vid", "42"], ["department", "list"], ["sso", "partner-url", "--username", "test"],
  ]) {
    const result = await fixture.run(["--yes", ...args]);
    assert.equal(result.exitCode, 1, args.join(" ") + result.stderr);
    assert.match(JSON.parse(result.stderr).error.message, /ApiKey/);
  }
  for (const field of ["get_questions", "get_items"]) {
    const result = await fixture.run(["--stdin", "survey", "get"], { input: JSON.stringify({ vid: 42, [field]: false }) });
    assert.equal(result.exitCode, 1, result.stderr);
    assert.equal(JSON.parse(result.stderr).error.code, "AUTH_ERROR");
  }
  const profiles = join(fixture.tempDir, "profiles.json");
  await writeFile(profiles, JSON.stringify({ version: 1, profiles: { tenant: { credentialRef: "UNSET_ROUTING_TEST" } } }));
  const beforeSelected = fixture.requests().length;
  const selected = await fixture.run(["--profile", "tenant", "survey", "list"], { env: { WJX_PROFILES_PATH: profiles, WJX_CREDENTIAL_UNSET_ROUTING_TEST: "" } });
  assert.equal(selected.exitCode, 1);
  assert.match(selected.stderr, /WJX_CREDENTIAL_UNSET_ROUTING_TEST/);
  assert.equal(fixture.requests().length, beforeSelected, "凭据引用没配好时直接报错，不读账号");
  // 没有 ApiKey 的命令只读账号能力选文案，没有发出任何开放接口请求
  assert.ok(fixture.requests().every(r => r.method === "GET" && r.path.startsWith("/agent/v1/capabilities")));
});

test("PAT-backed shortcuts preserve successful responses and the complete upload sequence", async (t) => {
  const uploadId = "00000000000000000000000000000001";
  const completePath = `/agent/v1/assets/uploads/${uploadId}/complete`;
  const draft = { survey_id: "42", status: "draft" };
  const deleted = { survey_id: "42", status: "deleted", already_deleted: true };
  const paused = { survey_id: "42", status: "paused" };
  const settings = { time: { not_started_message: "尚未开始" }, versions: { time: "v1" } };
  const counts = { response_count: 2, response_total: 3 };
  const asset = { asset: { asset_id: "document-1", url: "https://example.test/sample.txt" } };
  const replies = {
    "/agent/v1/surveys": draft,
    "/agent/v1/surveys/42/delete": deleted,
    "/agent/v1/surveys/42/pause": paused,
    "/agent/v1/surveys/42/settings": settings,
    "/agent/v1/ai-homepages": draft,
    "/agent/v1/surveys/42": { survey_id: "42", ...counts },
    [completePath]: asset,
  };
  const fixture = await startFixture({
    env: { WJX_API_KEY: "", WJX_TOKEN: token, WJX_SUPPRESS_DEPRECATION: "0" },
    response: ({ request }) => {
      const path = request.path.split("?")[0];
      const data = path === "/agent/v1/assets"
        ? { upload: { upload_id: uploadId, host: `${fixture.baseUrl}/oss`, fields: { key: "sample.txt", "Content-Type": "text/plain" } } }
        : replies[path];
      return path === "/oss" ? {} : data
        ? { ok: true, code: "OK", request_id: path, data }
        : { ok: false, code: "REQUEST_INVALID" };
    },
  });
  t.after(() => fixture.close());

  // List/get, update, update-settings, and update-ai-page have success-path checks in legacy-agent-workflows.test.mjs.
  const successCases = [
    [["survey", "create", "--jsonl", jsonl], [["POST", "/agent/v1/surveys", {
      survey: { title: "通道测试", type: "survey", language: "zh" }, questions: [{ qtype: "单选", title: "Q", select: ["A", "B"], required: true }],
    }]], draft],
    [["survey", "delete", "--vid", "42"], [["POST", "/agent/v1/surveys/42/delete", { dry_run: true }]], deleted],
    [["survey", "status", "--vid", "42", "--state", "2"], [["POST", "/agent/v1/surveys/42/pause", {}]], paused],
    [["survey", "settings", "--vid", "42"], [["GET", "/agent/v1/surveys/42/settings?sections=time%2Cafter_submit%2Cdata_push%2Curl_params%2Cpartner_limits"]], settings],
    [["survey", "create-ai-page", "--title", "主页", "--html_content", html, "--page_type", "1"], [["POST", "/agent/v1/ai-homepages", {
      title: "主页", html_content: html, page_type: "poster",
    }]], draft],
    [["survey", "upload", "--file_name", "sample.txt", "--file", "d2p4"], [
      ["POST", "/agent/v1/assets", { purpose: "document", file_name: "sample.txt", size: 3 }],
      ["POST", "/oss"],
      ["POST", completePath, {}],
    ], asset],
    [["response", "count", "--vid", "42"], [["GET", "/agent/v1/surveys/42"]], counts],
  ];

  for (const [args, expectedRequests, data] of successCases) {
    const before = fixture.requests().length;
    const result = await fixture.run(["--yes", "--non-interactive", ...args]);
    const label = args.slice(0, 2).join(" ");
    assert.equal(result.exitCode, 0, `${label}: ${result.stderr}`);
    assert.equal(result.stderr, "", label);
    const requests = fixture.requests().slice(before);
    assert.deepEqual(requests.map(({ method, path, body }) =>
      path !== "/oss" && body ? [method, path, JSON.parse(body)] : [method, path]), expectedRequests, label);
    assert.deepEqual(JSON.parse(result.stdout), {
      ok: true, channel: "agent_api", request_id: requests.at(-1).path.split("?")[0], data,
    }, label);
    for (const request of requests) {
      assert.equal(request.headers.authorization, request.path === "/oss" ? undefined : `Bearer ${token}`, label);
      if (request.path === "/oss") {
        assert.match(request.headers["content-type"], /^multipart\/form-data; boundary=/);
        assert.match(request.body, /filename="sample\.txt"\r\nContent-Type: text\/plain\r\n\r\nwjx\r\n/);
      }
    }
  }
});

test("legacy survey list supports each output format using a PAT", async (t) => {
  const data = { items: [{ survey_id: "42", title: "格式测试" }, { survey_id: "41", title: "第二份问卷" }], total: 2 };
  const fixture = await startFixture({
    env: { WJX_API_KEY: "", WJX_TOKEN: token, WJX_SUPPRESS_DEPRECATION: "0" },
    response: { ok: true, code: "OK", request_id: "format-id", data },
  });
  t.after(() => fixture.close());
  for (const format of ["json", "pretty", "table", "ndjson", "csv"]) {
    const result = await fixture.run(["--format", format, "survey", "list"]);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(result.stderr, "");
    if (format === "json") {
      assert.deepEqual(JSON.parse(result.stdout), { ok: true, channel: "agent_api", request_id: "format-id", data });
    } else if (format === "pretty") {
      assert.deepEqual(JSON.parse(result.stdout), data);
    } else if (format === "ndjson") {
      assert.deepEqual(result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line)), data.items);
    } else if (format === "csv") {
      assert.deepEqual(result.stdout.trim().split(/\r?\n/), ['"survey_id","title"', '"42","格式测试"', '"41","第二份问卷"']);
    } else {
      assert.match(result.stdout, /格式测试/);
      assert.match(result.stdout, /问卷ID/);
    }
  }
});

test("survey list renders OpenAPI activity maps as separate records and no lines for an empty page", async t => {
  const item = { vid: 42, title: "姓名\n调查" };
  const fixture = await startFixture({
    env: { WJX_API_KEY: "list-test" },
    response: ({ requests }) => ({ result: true, data: { activitys: requests.length > 2 ? {} : { 42: item } } }),
  });
  t.after(() => fixture.close());
  const run = format => fixture.run(["survey", "list", "--format", format]);
  assert.deepEqual(JSON.parse((await run("ndjson")).stdout), item);
  assert.match((await run("table")).stdout, /问卷ID/);
  const empty = await run("ndjson");
  assert.equal(empty.exitCode, 0, empty.stderr);
  assert.equal(empty.stdout, "");
});

test("explicit publish requires confirmation before creating on either channel or falling back", async t => {
  const fixture = await startFixture({ response: () => capabilities(false, ["survey:write"]) });
  t.after(() => fixture.close());
  const page = ["create-ai-page", "--title", "主页", "--html_content", html];
  for (const command of [["create", "--jsonl", jsonl], page, [...page, "--creater", "owner"]]) {
    for (const env of command.includes("--creater") ? [dual] : [dual, { WJX_TOKEN: token, WJX_API_KEY: "" }, { WJX_TOKEN: "", WJX_API_KEY: apiKey }]) {
      const result = await fixture.run(["--non-interactive", "survey", ...command, "--publish"], { env });
      assert.equal(result.exitCode, 3, result.stderr);
      assert.equal(JSON.parse(result.stderr).error.code, "CONFIRMATION_REQUIRED");
    }
  }
  for (const [publish, expected] of [[true, 3], ["false", 2]]) {
    const result = await fixture.run(["--non-interactive", "--stdin", "survey", "create"], {
      env: dual, input: JSON.stringify({ jsonl, publish }),
    });
    assert.equal(result.exitCode, expected, result.stderr);
  }
  assert.ok(fixture.requests().every(r => r.method === "GET" && r.path === "/agent/v1/capabilities"));
});

test("a username condition survives deletion and never falls back for a sub-account", async t => {
  let sub = true, creater = "other", status = 1;
  const deleted = [];
  const fixture = await startFixture({ env: dual, response: ({ request }) => {
    if (request.path === "/agent/v1/capabilities") return capabilities(sub);
    const body = JSON.parse(request.body);
    if (body.action === "1000301") {
      deleted.push(body.username);
      status = 3;
    }
    return { result: true, data: { vid: 42, status, creater } };
  } });
  t.after(() => fixture.close());
  const args = ["--yes", "--non-interactive", "survey", "delete", "--vid", "42", "--username", "owner"];
  assert.equal((await fixture.run(args, { env: { WJX_API_KEY: "" } })).exitCode, 1);
  assert.deepEqual(fixture.requests().map(r => r.path), ["/agent/v1/capabilities"], "没有 ApiKey：只读账号能力选文案");
  assert.equal((await fixture.run(args)).exitCode, 1);
  assert.deepEqual(fixture.requests().map(r => r.path), ["/agent/v1/capabilities", "/agent/v1/capabilities"]);
  sub = false;
  const mismatch = await fixture.run(args);
  assert.equal(mismatch.exitCode, 1);
  assert.match(mismatch.stderr, /创建者.*不匹配/);
  assert.deepEqual(deleted, []);
  for (creater of ["owner", undefined]) {
    status = 1;
    const result = await fixture.run(args);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).channel, "openapi");
  }
  assert.deepEqual(deleted, ["owner", "owner"]);
});

test("company defaults use their own snapshot and push nulls retain OpenAPI values", async t => {
  const company = { signature_verify: true, expiresec: "360", join_limit: 1, allow_queryresult: true, allow_edit_result: false };
  const activity = { signature_verify: false, expiresec: "120", join_limit: 5 };
  const original = { post_url: "https://example.test/original", retry: true, quick_post: false };
  const writes = [];
  const fixture = await startFixture({ env: dual, response: ({ request }) => {
    if (request.path === "/agent/v1/capabilities") return capabilities(false, ["survey:write"]);
    const body = JSON.parse(request.body);
    if (body.action === "1000103") writes.push(body);
    return { result: true, data: { vid: 42,
      msg_setting: { ...original, retry: writes.length < 2 },
      sojumpparm_setting: {
        sojumpparm_activity_setting: activity,
        sojumpparm_global_setting: { ...company, join_limit: writes.length ? 2 : 1 },
      },
    } };
  } });
  t.after(() => fixture.close());
  const args = ["--yes", "survey", "update-settings", "--vid", "42"];
  const global = [...args, "--sojumpparm_setting", '{"global_set":true,"join_limit":2}'];
  const refused = await fixture.run(global, { env: { WJX_API_KEY: "" } });
  assert.equal(refused.exitCode, 1);
  assert.deepEqual(fixture.requests().map(r => r.path), ["/agent/v1/capabilities"], "没有 ApiKey：只读账号能力选文案");
  const changed = await fixture.run(global);
  assert.equal(changed.exitCode, 0, changed.stderr);
  assert.deepEqual(JSON.parse(writes[0].sojumpparm_setting), { ...company, global_set: true, join_limit: 2 });
  const pushed = await fixture.run([...args, "--msg_setting", '{"post_url":null,"retry":false}'], { env: { WJX_TOKEN: "" } });
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  assert.deepEqual(JSON.parse(writes[1].msg_setting), { ...original, retry: false });
  assert.deepEqual(fixture.requests().filter(r => r.method === "POST").map(r => JSON.parse(r.body).action),
    ["1000003", "1000103", "1000003", "1000003", "1000103", "1000003"]);
});
