import assert from "node:assert/strict";
import test from "node:test";
import { parseAgentManifest } from "../dist/lib/agent/manifest.js";
import { startFixture } from "./fixtures/http-fixture.mjs";

test("offline schemas describe the settings, logic changes and survey links returned to the CLI", async t => {
  const fixture = await startFixture();
  t.after(() => fixture.close());
  async function schema(action) {
    const result = await fixture.run(["schema", "agent.survey." + action]);
    assert.equal(result.exitCode, 0, result.stderr);
    return JSON.parse(result.stdout).data;
  }
  const get = await schema("settings.get");
  for (const block of ["ai_theme", "custom_result"]) {
    assert.ok(get.input_schema.properties.sections.description.includes(block));
    assert.ok(get.data_schema.properties[block]);
  }
  const update = await schema("settings.update");
  assert.ok(update.params.body.includes("custom_result"));
  assert.ok(update.input_schema.properties.custom_result);
  for (const block of ["ai_theme", "exam_push"]) {
    assert.deepEqual(new Set(update.input_schema.properties[block].type), new Set(["object", "null"]));
  }
  const logic = (await schema("logic.set")).data_schema.properties;
  assert.equal(logic.affected_questions.type, "array");
  assert.equal(logic.changes.properties.added.type, "array");
  assert.equal(logic.changes.properties.removed.type, "array");
  const survey = (await schema("get")).data_schema.properties;
  assert.equal(survey.ai_report_generated.type, "boolean");
  for (const link of ["ai_report_url", "custom_result_url"]) assert.equal(survey.links.properties[link].type, "string");
  const examples = (await schema("content.edit")).examples.flatMap(example => example.request.operations);
  const options = [examples.find(op => op.op === "update_option").set, ...examples.find(op => op.op === "add_options").options];
  for (const option of options) {
    assert.ok(option.title);
    assert.equal(Object.hasOwn(option, "text"), false);
  }
  assert.equal(fixture.requests().length, 0);
});

test("schema corrections leave a deployment without AI theme support and unrelated examples alone", () => {
  const original = {
    operations: [{ name: "survey_content_edit", method: "POST", path: "/example", examples: [
      { request: { operations: [{ op: "update_option", set: { text: "A" } }, { op: "update", set: { text: "B" } }] } },
    ] }],
    schemas: {
      SurveySettingsGetInput: { properties: { sections: { type: "string", description: "time" } } },
      SurveySettingsUpdateInput: { properties: { exam_push: { type: "object" } } },
    },
  };
  const parsed = parseAgentManifest(original);
  assert.deepEqual(parsed.schemas, original.schemas);
  assert.deepEqual(parsed.operations[0].examples[0].request.operations.map(op => op.set), [{ title: "A" }, { text: "B" }]);
  assert.equal(original.operations[0].examples[0].request.operations[0].set.text, "A");
});
