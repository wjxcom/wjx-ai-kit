import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_COMMAND_BINDINGS } from "../dist/lib/agent/bindings.js";
import { patChecksum } from "../dist/lib/agent/credentials.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

const notes = AGENT_COMMAND_BINDINGS.find(binding => binding.operation === "survey_response_notes_get");

test("notes accepts overlapping ranges and positive Int64 indexes without losing precision", () => {
  // 98 distinct indexes plus two IDs, even though the ranges overlap and IDs repeat.
  const indexes = "1-96， 090 - 096, ,9007199254740992-9007199254740993";
  const ids = "abc，，abc, ";
  assert.deepEqual(notes.buildArgs({ survey_id: "42", indexes, ids }), {
    survey_id: "42", response_indexes: indexes, response_ids: ids.trim(),
  });
  assert.doesNotThrow(() => notes.buildArgs({ survey_id: "42", indexes: "9223372036854775806-9223372036854775807" }));
  assert.throws(() => notes.buildArgs({ survey_id: "42", indexes, ids: "abc,abc,abc" }), /100/);
});

test("notes rejects malformed indexes, empty selections and batches over 100", () => {
  for (const indexes of ["0", "-1", "4-3", "1.0", "+1", "1-2-3", "12-", "9223372036854775808"]) {
    assert.throws(() => notes.buildArgs({ survey_id: "42", indexes }), /--indexes/, indexes);
  }
  assert.throws(() => notes.buildArgs({ survey_id: "42", indexes: " ,，", ids: "， ，" }), /至少提供一个/);
  for (const selection of [{ indexes: "1-101" }, { indexes: "1-50，51-101" }, { ids: Array(101).fill("abc").join("，") }]) {
    assert.throws(() => notes.buildArgs({ survey_id: "42", ...selection }), /100/);
  }
  assert.doesNotThrow(() => notes.buildArgs({ survey_id: "42", indexes: "1-100,2-99" }));
});

test("notes rejects oversized selections before either planning or sending an HTTP request", async (t) => {
  const body = "wjx_pat_" + "x".repeat(43);
  const fixture = await startFixture({ env: { WJX_TOKEN: body + patChecksum(body) } });
  t.after(() => fixture.close());
  for (const flags of [[], ["--dry-run"]]) {
    const result = await fixture.run([...flags, "agent", "response", "notes", "42", "--indexes", "1-100", "--ids", "abc"]);
    assert.equal(result.exitCode, 2, result.stdout);
    assert.equal(JSON.parse(result.stdout).code, "REQUEST_INVALID");
  }
  assert.deepEqual(fixture.requests(), []);
});
