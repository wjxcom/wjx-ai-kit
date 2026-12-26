import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { patChecksum } from "../dist/lib/agent/credentials.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

const pat = (letter) => { const body = "wjx_pat_" + letter.repeat(43); return body + patChecksum(body); };
const ALPHA = { company: 101, token: pat("A"), key: "sk-wjx-alpha-0001" };
const BETA = { company: 202, token: pat("B"), key: "sk-wjx-beta-0002" };
const PERSONAL = { company: 0, token: pat("P") };
const RETIRED = "sk-wjx-retired-0003"; // 专业版以前生成的 ApiKey，服务端按版本拒绝
const MISMATCH = "ApiKey与个人访问令牌不属于同一企业，本次请求未执行。请换成同一企业主账号的ApiKey，或更换个人访问令牌";
const EDITION = "ApiKey主要用于基于OpenApi的接口调用，只有企业版能使用";

/** The server's rules: the edition is judged first, then the company in the request header. */
function reply({ request }, options) {
  const secret = request.headers.authorization.slice("Bearer ".length);
  if (request.path === "/agent/v1/capabilities") {
    const owner = [ALPHA, BETA, PERSONAL].find((account) => account.token === secret);
    return { ok: true, code: "OK", data: {
      account: { plan: owner.company ? "企业版" : "免费版", is_sub_account: false, openapi_key_allowed: owner.company > 0,
        ...(options.oldServer ? {} : { company_id: owner.company }) },
      token: { scopes: ["account:read"], expires_at: null },
    } };
  }
  if (request.path.startsWith("/agent/")) return { ok: false, code: "INSUFFICIENT_SCOPE", write_state: "not_written", message: "令牌缺少权限", request_id: "agent-request" };
  if (secret === RETIRED) return { result: false, errormsg: EDITION };
  const owner = [ALPHA, BETA].find((account) => account.key === secret);
  if (!owner) return { result: false, errormsg: "ApiKey无效或已过期" };
  const expected = request.headers["x-wjx-company-id"];
  if (!options.oldServer && expected !== undefined && expected !== String(owner.company)) {
    return { result: false, errormsg: MISMATCH, errors: { code: "COMPANY_MISMATCH" } };
  }
  return { result: true, data: { total_count: 2, activitys: {} } };
}

async function session(t, options = {}) {
  const fixture = await startFixture({ response: (call) => reply(call, options) });
  t.after(() => fixture.close());
  const files = { token: join(fixture.tempDir, "pat.json"), config: fixture.env.WJX_CONFIG_PATH };
  const base = { WJX_API_KEY: "", WJX_TOKEN: "", WJX_AGENT_TOKEN_PATH: files.token, WJX_PROFILES_PATH: join(fixture.tempDir, "profiles.json") };
  const read = async (path, field) => {
    try { return JSON.parse(await readFile(path, "utf8"))[field]; } catch (error) { if (error.code === "ENOENT") return undefined; throw error; }
  };
  /** The wizard needs a terminal: answer each prompt only after it has been printed. */
  const wizard = (answers, env, flags = []) => new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", "data:text/javascript,process.stdin.isTTY=true", CLI, ...flags, "init"],
      { cwd: fixture.tempDir, env: { ...fixture.env, ...base, ...env }, timeout: 15_000 });
    let stderr = "", from = 0;
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      while (answers.length > 0) {
        const at = stderr.indexOf(answers[0][0], from);
        if (at < 0) return;
        from = at + answers[0][0].length;
        const [, text] = answers.shift();
        setTimeout(() => child.stdin.write(text + "\r"), 50);
      }
    });
    child.on("close", (exitCode) => resolve({ exitCode, stderr }));
  });
  return {
    wizard, fixture, files, run: (args, env) => fixture.run(args, { env: { ...base, ...env } }),
    savedToken: () => read(files.token, "token"), savedKey: () => read(files.config, "apiKey"),
    configureKey: (apiKey) => writeFile(files.config, JSON.stringify({ apiKey })),
    configureToken: (token) => writeFile(files.token, JSON.stringify({ token })),
    openApiCalls: () => fixture.requests().filter((request) => request.path.startsWith("/openapi/")),
  };
}

const CLI = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const saveCommands = { init: (token) => ["init", "--token", token, "--no-install-skill"], login: (token) => ["agent", "login", "--token", token] };
const failure = (name, result) => name === "login" ? JSON.parse(result.stdout) : JSON.parse(result.stderr).error;

test("a token is saved next to an ApiKey of the same company", async (t) => {
  for (const [name, args] of Object.entries(saveCommands)) {
    const s = await session(t);
    await s.configureKey(ALPHA.key);
    const result = await s.run(args(ALPHA.token));
    assert.equal(result.exitCode, 0, name + result.stdout + result.stderr);
    assert.equal(await s.savedToken(), ALPHA.token);
    assert.deepEqual(s.openApiCalls().map((r) => [r.headers.authorization, r.headers["x-wjx-company-id"]]), [["Bearer " + ALPHA.key, "101"]]);
  }
});

test("a token of another company or of a personal account is refused and nothing is changed", async (t) => {
  for (const [name, args] of Object.entries(saveCommands)) {
    for (const [other, configured] of [[BETA, "file"], [PERSONAL, "file"], [BETA, "WJX_API_KEY"]]) {
      const s = await session(t);
      if (configured === "file") await s.configureKey(ALPHA.key);
      await s.configureToken(ALPHA.token);
      const result = await s.run(args(other.token), configured === "file" ? {} : { WJX_API_KEY: ALPHA.key });
      const label = `${name} ${other.company} ${configured}: ${result.stdout}${result.stderr}`;
      assert.equal(result.exitCode, 1, label);
      const error = failure(name, result);
      assert.match(error.message, /不属于同一企业，令牌未保存/, label);
      assert.match(error.message, configured === "file" ? /同时更换两项：wjx init --token .* --api-key/ : /来源：WJX_API_KEY/, label);
      assert.equal(/个人账号/.test(error.message), other === PERSONAL, label);
      if (name === "login") assert.equal(error.code, "COMPANY_MISMATCH");
      assert.equal(await s.savedToken(), ALPHA.token, label);
      for (const secret of [ALPHA.key, other.token]) assert.ok(!(result.stdout + result.stderr).includes(secret), label);
    }
  }
});

test("an ApiKey of another company is refused; replacing both credentials together works", async (t) => {
  const s = await session(t);
  await s.configureToken(ALPHA.token);
  const other = await s.run(["init", "--api-key", BETA.key, "--no-install-skill"]);
  assert.equal(other.exitCode, 1);
  assert.match(JSON.parse(other.stderr).error.message, /不属于同一企业/);
  assert.equal(await s.savedKey(), undefined);

  assert.equal((await s.run(["init", "--api-key", ALPHA.key, "--no-install-skill"])).exitCode, 0);
  const mixed = await s.run(["init", "--token", BETA.token, "--api-key", ALPHA.key, "--no-install-skill"]);
  const { error } = JSON.parse(mixed.stderr);
  assert.match(error.message, /个人访问令牌和 ApiKey 都没有保存/);
  assert.deepEqual([error.agent_token_saved, error.api_key_saved], [false, false]);
  assert.deepEqual([await s.savedToken(), await s.savedKey()], [ALPHA.token, ALPHA.key]);

  // 新 ApiKey 无效时原 ApiKey 继续生效，所以新令牌也不能单独保存
  const invalid = await s.run(["init", "--token", BETA.token, "--api-key", "sk-wjx-invalid", "--no-install-skill"]);
  assert.match(JSON.parse(invalid.stderr).error.message, /ApiKey无效或已过期.*令牌未保存/);
  assert.equal(JSON.parse(invalid.stderr).error.agent_token_saved, false);
  assert.equal(await s.savedToken(), ALPHA.token);

  const both = await s.run(["init", "--token", BETA.token, "--api-key", BETA.key, "--no-install-skill"]);
  assert.equal(both.exitCode, 0, both.stderr);
  assert.deepEqual([await s.savedToken(), await s.savedKey()], [BETA.token, BETA.key]);
});

test("only a company mismatch blocks saving; other key failures are reported and an older server is not checked", async (t) => {
  for (const [name, args] of Object.entries(saveCommands)) {
    const s = await session(t);
    await s.configureKey(RETIRED);
    const saved = await s.run(args(PERSONAL.token));
    assert.equal(saved.exitCode, 0, name + saved.stdout + saved.stderr);
    assert.equal(await s.savedToken(), PERSONAL.token);
    assert.match(name === "login" ? JSON.parse(saved.stdout).warnings[0].message : saved.stderr, /未能确认已配置的 ApiKey.*只有企业版能使用/);
    if (name === "init") assert.doesNotMatch(saved.stderr, /建议同时配置/);

    const old = await session(t, { oldServer: true });
    await old.configureKey(ALPHA.key);
    assert.equal((await old.run(args(BETA.token))).exitCode, 0);
    assert.equal(old.openApiCalls().length, 0);
  }
  const offline = await session(t);
  assert.equal((await offline.run(saveCommands.login(ALPHA.token))).exitCode, 0);
  assert.equal(offline.fixture.requests().length, 0, "没有配置 ApiKey 时登录不联网");
});

test("configured credentials of two companies are reported and never used together", async (t) => {
  const s = await session(t);
  const env = { WJX_TOKEN: ALPHA.token, WJX_API_KEY: BETA.key };
  const init = await s.run(["--non-interactive", "init"], env);
  assert.match(JSON.parse(init.stderr).error.message, /不属于同一企业。ApiKey 来源：WJX_API_KEY/);
  const who = JSON.parse((await s.run(["whoami"], env)).stdout).data;
  assert.equal(who.api_key.status, "fail");
  assert.ok(who.checks.some((check) => check.status === "fail" && /不属于同一企业/.test(check.detail)));

  const only = JSON.parse((await s.run(["account", "list"], env)).stderr).error;
  assert.deepEqual([only.code, only.reason, only.agent_error], ["AUTH_ERROR", "COMPANY_MISMATCH", undefined]);
  // 令牌缺权限后改用 ApiKey 也失败时，两个原因都要看得到
  const switched = JSON.parse((await s.run(["survey", "list"], env)).stderr).error;
  assert.equal(switched.reason, "COMPANY_MISMATCH");
  assert.deepEqual([switched.agent_error.code, switched.agent_error.message, switched.agent_error.request_id], ["INSUFFICIENT_SCOPE", "令牌缺少权限", "agent-request"]);

  const page = JSON.parse((await s.run(["--yes", "survey", "update-ai-page", "--vid", "42", "--html_content", "<!doctype html><html><head><title>T</title></head><body>B</body></html>"], env)).stderr).error;
  assert.deepEqual([page.code, page.reason], ["AUTH_ERROR", "COMPANY_MISMATCH"]);

  assert.equal((await s.run(["survey", "list"], { ...env, WJX_API_KEY: ALPHA.key })).exitCode, 0);
  assert.ok(s.openApiCalls().every((r) => r.headers["x-wjx-company-id"] === "101"));
});

test("a key or profile named in the command is the caller's choice", async (t) => {
  const s = await session(t);
  await writeFile(join(s.fixture.tempDir, "profiles.json"), JSON.stringify({ version: 1, profiles: { beta: { credentialRef: "BETA", baseUrl: s.fixture.baseUrl } } }));
  const env = { WJX_TOKEN: ALPHA.token, WJX_CREDENTIAL_BETA: BETA.key };
  for (const flags of [["--api-key", BETA.key], ["--profile", "beta"]]) {
    const result = await s.run([...flags, "account", "list"], env);
    assert.equal(result.exitCode, 0, flags[0] + result.stderr);
  }
  assert.ok(s.openApiCalls().every((r) => r.headers["x-wjx-company-id"] === undefined));

  await s.configureKey(BETA.key);
  const count = s.openApiCalls().length;
  const current = await s.run(["--profile", "beta", "--non-interactive", "init"], env);
  assert.equal(current.exitCode, 0, current.stderr);
  assert.match(current.stderr, /WJX_CREDENTIAL_BETA/);
  assert.equal(s.openApiCalls().length, count, "inspecting a named profile must not probe the default key");

  // 令牌文件由所有 profile 共用，保存时只和默认的 ApiKey 核对
  await s.configureKey(ALPHA.key);
  for (const [name, args] of Object.entries(saveCommands)) {
    const own = await s.run(["--profile", "beta", ...args(ALPHA.token)], { WJX_CREDENTIAL_BETA: BETA.key });
    assert.equal(own.exitCode, 0, name + own.stdout + own.stderr);
    const other = await s.run(["--profile", "beta", ...args(BETA.token)], { WJX_CREDENTIAL_BETA: BETA.key });
    assert.match(failure(name, other).message, /令牌未保存/);
    assert.equal(await s.savedToken(), ALPHA.token);
  }
});

test("an explicit default profile still validates the key the wizard will save", async (t) => {
  const s = await session(t);
  await writeFile(join(s.fixture.tempDir, "profiles.json"), JSON.stringify({ version: 1, profiles: { default: {} } }));
  await s.configureToken(ALPHA.token);
  await s.configureKey(ALPHA.key);
  const result = await s.wizard([["WJX_API_KEY [", BETA.key], ["WJX_BASE_URL", ""],
    ["[Y/n]: ", "n"], ["[y/N]: ", "n"]], {}, ["--profile", "default"]);
  assert.equal(result.exitCode, 1, result.stderr);
  assert.match(result.stderr, /不属于同一企业/);
  assert.equal(await s.savedKey(), ALPHA.key);
});

test("a higher-priority environment credential cannot silently mix two companies during init", async (t) => {
  for (const env of [{ WJX_TOKEN: ALPHA.token }, { WJX_API_KEY: ALPHA.key }]) {
    const s = await session(t);
    await s.configureToken(ALPHA.token);
    await s.configureKey(ALPHA.key);
    const result = await s.run(["init", "--token", BETA.token, "--api-key", BETA.key, "--no-install-skill"], env);
    assert.equal(result.exitCode, 1, result.stderr);
    const { error } = JSON.parse(result.stderr);
    assert.equal(error.reason, "COMPANY_MISMATCH");
    assert.deepEqual([error.agent_token_saved, error.api_key_saved], [false, false]);
    assert.deepEqual([await s.savedToken(), await s.savedKey()], [ALPHA.token, ALPHA.key]);
  }
});

test("the original credential pair is preserved when saving the token fails", async (t) => {
  const s = await session(t);
  const args = ["init", "--token", BETA.token, "--api-key", BETA.key, "--no-install-skill"];
  const missing = join(s.fixture.tempDir, "missing", "pat.json");
  const first = await s.run(args, { WJX_AGENT_TOKEN_PATH: missing });
  assert.equal(first.exitCode, 1);
  assert.doesNotMatch(first.stderr, /已保存到/);
  assert.equal(await s.savedKey(), undefined);
  const original = JSON.stringify({ apiKey: ALPHA.key, corpId: "old", extra: true });
  await writeFile(s.files.config, original);
  for (const path of [missing, s.files.config]) {
    const result = await s.run(args, { WJX_AGENT_TOKEN_PATH: path });
    assert.notEqual(result.exitCode, 0);
    assert.equal(await readFile(s.files.config, "utf8"), original);
    assert.ok(!result.stderr.includes(BETA.key) && !result.stderr.includes(BETA.token));
  }
  for (const args of [saveCommands.init(ALPHA.token), saveCommands.login(ALPHA.token), ["agent", "logout"]]) {
    const result = await s.run(args, { WJX_AGENT_TOKEN_PATH: s.files.config });
    assert.notEqual(result.exitCode, 0);
    assert.match(result.stderr + result.stdout, /必须指向不同文件/);
    assert.equal(await readFile(s.files.config, "utf8"), original);
  }
});

test("the wizard replaces both credentials when moving to another company, or neither", async (t) => {
  const s = await session(t);
  await writeFile(s.files.config, JSON.stringify({ apiKey: ALPHA.key, corpId: "alpha-corp" }));
  const steps = (key) => [["个人访问令牌（回车跳过）> ", BETA.token], ["WJX_API_KEY > ", key]];
  const kept = await s.wizard(steps(""));
  assert.equal(kept.exitCode, 1, kept.stderr);
  assert.match(kept.stderr, /暂未保存。请接着输入令牌所属企业主账号的 ApiKey/);
  const wrong = await s.wizard([...steps(ALPHA.key), ["WJX_BASE_URL", ""]]);
  assert.match(wrong.stderr, /API Key 验证失败.*不属于同一企业/);
  assert.deepEqual([await s.savedToken(), await s.savedKey()], [undefined, ALPHA.key]);

  const moved = await s.wizard([...steps(BETA.key), ["WJX_BASE_URL", ""], ["[Y/n]: ", "n"], ["[y/N]: ", "n"]]);
  assert.equal(moved.exitCode, 0, moved.stderr);
  assert.deepEqual([await s.savedToken(), await s.savedKey()], [BETA.token, BETA.key]);
  assert.doesNotMatch(await readFile(s.files.config, "utf8"), /alpha-corp/);
  for (const secret of [ALPHA.key, BETA.key, BETA.token]) assert.ok(!(kept.stderr + wrong.stderr + moved.stderr).includes(secret));

  const personal = await session(t);
  await personal.configureKey(ALPHA.key);
  const refused = await personal.wizard([["个人访问令牌（回车跳过）> ", PERSONAL.token]]);
  assert.match(refused.stderr, /令牌未保存.*令牌属于个人账号/);
  assert.equal(await personal.savedToken(), undefined);
});

test("an account that cannot use an ApiKey is told so and gets no link to obtain one", async (t) => {
  const s = await session(t);
  for (const command of [["whoami"], ["doctor"], ["--non-interactive", "init"]]) {
    const result = await s.run(command, { WJX_TOKEN: PERSONAL.token });
    assert.equal(result.exitCode, 0, command + result.stderr);
    const text = result.stdout + result.stderr;
    assert.doesNotMatch(text, /weixinlogin|showApiKey|建议同时配置/, command.join(" "));
    if (command.length === 1) assert.match(text, /当前账号不能获取或使用 ApiKey/);
  }
});
