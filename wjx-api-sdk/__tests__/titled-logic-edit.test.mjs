import assert from "node:assert/strict";
import test from "node:test";
import { prepareTitledLogicEdit } from "../dist/index.js";

const edit = (body, title = " 用户反馈 ") => prepareTitledLogicEdit(`logic { ${body} };`, title);

test("title and conditional display produce one targeted content edit without rewriting questions", () => {
  assert.deepEqual(edit('if "1::1" then show "3";'), [
    { op: "update_survey", set: { title: "用户反馈" } },
    { op: "update", index: 3, set: { display_condition: { match: "all", conditions: [{ question: 1, selected_any: [1] }] } } },
  ]);
});

test("show clears both kinds of hiding and hide uses only the intended field", () => {
  assert.deepEqual(edit('show "3"; hide "4";').slice(1), [
    { op: "update", index: 3, set: { hidden: false, display_condition: null } },
    { op: "update", index: 4, set: { hidden: true } },
  ]);
});

test("conditional hiding negates both the option tests and the grouping", () => {
  const operations = edit('if ("1::1" and "1::2") or "2::1" then hide "3";');
  const { match, conditions } = operations[1].set.display_condition;
  assert.equal(match, "all");
  assert.deepEqual(new Set(conditions), new Set([
    { question: 1, not_all_selected: [1, 2] }, { question: 2, none_selected: [1] },
  ]));
});

test("reject a whole batch for unsupported rules, invalid references, or limits", () => {
  for (const body of ["", 'show "2::1";', 'show "2"; jump from "1" to "3";', 'show "3" raw "1,1";',
    'if "2::1" then show "1";', 'if ("1::1" or "2::1") and "3::1" then show "4";']) {
    assert.throws(() => edit(body), TypeError, body);
  }
  assert.throws(() => edit('hide "3";', "   "), /标题/);
  assert.throws(() => edit(Array.from({ length: 50 }, (_, i) => `hide "${i + 1}";`).join(" ")), /49/);
});
