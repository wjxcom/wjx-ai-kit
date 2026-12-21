import { startFixture } from "./fixtures/http-fixture.mjs";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { Command } from "commander";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");

test("active documentation and AI consumers satisfy the current contract", () => {
  const output = execFileSync(process.execPath, [resolve(root, "scripts", "check-documentation-contract.mjs")], {
    cwd: root,
    encoding: "utf8",
  });
  assert.match(output, /Documentation consumer contract passed/);
});

test("CLI reference lists each registered leaf command exactly once and publishes the correct count", async () => {
  const program = new Command();
  for (const file of readdirSync(resolve(root, "wjx-cli/dist/commands")).filter(name => name.endsWith(".js"))) {
    const mod = await import(`../dist/commands/${file}`);
    for (const [name, register] of Object.entries(mod)) {
      if (/^register.*Commands$/.test(name)) register(program);
    }
  }
  function leaves(cmd, path) {
    return cmd.commands.length ? cmd.commands.flatMap(child => leaves(child, path + " " + child.name())) : [path];
  }
  const expected = leaves(program, "wjx");
  const html = readFileSync(resolve(root, "wjx-docs/wjx-kit.fragment.html"), "utf8");
  assert.equal(Number(html.match(/(\d+) 个叶子命令/)?.[1]), expected.length);
  const reference = readFileSync(resolve(root, "wjx-docs/reference/cli.md"), "utf8");
  function listed(heading, prefix) {
    const section = reference.split(heading)[1].split(/\r?\n##/)[0];
    return section.split(/\r?\n/).filter(row => row.startsWith("| `")).flatMap(row => {
      const [, group, commands] = row.split("|");
      const name = group.trim().slice(1, -1);
      const base = name === prefix.split(" ").at(-1) ? prefix : prefix + " " + name;
      return [...commands.matchAll(/`([^`]+)`/g)].map(match => base + " " + match[1]);
    });
  }
  const documented = [...listed("## 顶层命令与常用任务", "wjx"), ...listed("### 按任务查找命令", "wjx agent")];
  assert.deepEqual(documented.sort(), expected.sort());
});

test("the CLI migration path distinguishes native and compatible commands and both MCP servers", () => {
  const doc = path => readFileSync(resolve(root, "wjx-docs", path), "utf8");
  const migration = doc("migration.md");
  for (const term of ["wjx reference agent", "wjx agent capabilities", "channel", "write_state", "--publish", "wjx agent mcp", "wjx-mcp-server"]) {
    assert.ok(migration.includes(term), term);
  }
  const tools = doc("reference/mcp-tools.md").split("## Tool 模块")[1].split("###")[0];
  const listed = tools.split(/\r?\n/).filter(row => /^\| [a-z-]+（/.test(row))
    .flatMap(row => [...row.split("|")[2].matchAll(/`([^`]+)`/g)].map(match => match[1]));
  const src = resolve(root, "wjx-mcp-server/src");
  const registered = readdirSync(src, { recursive: true }).filter(file => file.endsWith(".ts"))
    .flatMap(file => [...readFileSync(resolve(src, file), "utf8").matchAll(/server\.registerTool\s*\(\s*"([^"]+)"/g)].map(match => match[1]));
  assert.ok(registered.length > 0);
  assert.deepEqual(listed.sort(), registered.sort());
});

test("documented JSON and JSONL survey examples run offline using their documented commands", async t => {
  const fixture = await startFixture({ env: { WJX_API_KEY: "", WJX_TOKEN: "" } });
  t.after(() => fixture.close());
  for (const [file, format, command] of [
    ["reference/cli.md", "json", "wjx --dry-run agent survey create --file survey.json"],
    ["tasks/create-survey.md", "jsonl", "wjx --dry-run survey create --file survey.jsonl"],
  ]) {
    const source = readFileSync(resolve(root, "wjx-docs", file), "utf8").replaceAll("\r\n", "\n");
    const example = source.split("```" + format + "\n")[1]?.split("\n```")[0];
    assert.ok(example && source.includes("\n" + command + "\n"), file);
    writeFileSync(resolve(fixture.tempDir, "survey." + format), example + "\n");
    const result = await fixture.run(command.split(" ").slice(1), { cwd: fixture.tempDir });
    assert.equal(result.exitCode, 0, result.stderr + result.stdout);
    assert.equal(JSON.parse(result.stdout).ok, true, file);
  }
  assert.deepEqual(fixture.requests(), []);
});

test("documented edit and restore plans keep the current version separate from the historical version", async t => {
  const fixture = await startFixture({ env: { WJX_API_KEY: "", WJX_TOKEN: "" } });
  t.after(() => fixture.close());
  const source = readFileSync(resolve(root, "wjx-docs/reference/cli.md"), "utf8").replaceAll("\r\n", "\n")
    .split("### 修改题目与恢复历史版本")[1].split("\n## ")[0];
  const operations = JSON.parse(source.split("```json\n")[1].split("\n```")[0]);
  writeFileSync(resolve(fixture.tempDir, "ops.json"), JSON.stringify(operations));
  for (const [action, body] of [["edit", { operations }], ["restore", { version: 3 }]]) {
    const command = source.split("\n").find(line => line.startsWith("wjx --dry-run agent survey content " + action + " "));
    assert.ok(command, action);
    const args = command.replace("VERSION", "current-version").split(" ").slice(1);
    const result = await fixture.run(args, { cwd: fixture.tempDir });
    assert.equal(result.exitCode, 0, result.stderr + result.stdout);
    const { data } = JSON.parse(result.stdout);
    assert.equal(data.operation, "survey_content_" + action);
    assert.deepEqual(JSON.parse(data.plans[0].body), { if_match: "current-version", ...body });
  }
  assert.deepEqual(fixture.requests(), []);
});

test("response import and annotation examples preview the intended form without uploading", async t => {
  const fixture = await startFixture({ env: { WJX_API_KEY: "", WJX_TOKEN: "" } });
  t.after(() => fixture.close());
  const source = readFileSync(resolve(root, "wjx-docs/tasks/analyze-responses.md"), "utf8").replaceAll("\r\n", "\n");
  const notes = source.split("## 读写答卷备注")[1].split("```json\n")[1].split("\n```")[0];
  writeFileSync(resolve(fixture.tempDir, "notes.json"), notes);
  writeFileSync(resolve(fixture.tempDir, "sample.csv"), "姓名,城市\n测试,上海\n");
  for (const [command, operation] of [["import", "survey_responses_import"], ["annotate", "survey_response_annotate"]]) {
    const line = source.split("\n").find(s => s.startsWith("wjx --dry-run agent response " + command + " "));
    assert.ok(line, command);
    const result = await fixture.run(line.split(" ").slice(1), { cwd: fixture.tempDir });
    assert.equal(result.exitCode, 0, result.stderr + result.stdout);
    const { data } = JSON.parse(result.stdout);
    assert.equal(data.operation, operation);
    const plan = data.plans[0];
    const body = JSON.parse(plan.body);
    if (command === "import") {
      assert.equal(body.survey_id, "12345");
      assert.doesNotMatch(result.stdout, /sample\.csv|上海/);
    } else {
      assert.ok(plan.url.endsWith("/responses/12345/annotate"));
      assert.deepEqual(body.items, [{ response_index: 1, note: "已核对" }]);
    }
  }
  assert.deepEqual(fixture.requests(), []);
});
