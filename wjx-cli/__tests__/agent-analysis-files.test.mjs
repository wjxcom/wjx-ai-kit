import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { analysisFilesDisplay } from "../dist/lib/agent/analysis-files.js";

const zip = Buffer.from("UEsDBBQAAAAAAMuMkV290EFdCQAAAAkAAAAKAAAAMTkzNDQ1LmNzdklELEFuc3dlclBLAQIUABQAAAAAAMuMkV290EFdCQAAAAkAAAAKAAAAAAAAAAAAAACAAQAAAAAxOTM0NDUuY3N2UEsFBgAAAAABAAEAOAAAADEAAAAAAA==", "base64");
const signed = n => "https://downdoc.wjx.cn/exceldown/193445csv" + n + "/193445_21_21_" + n +
  ".csv.zip?Expires=4102444800&OSSAccessKeyId=fixture&Signature=a%2Bb%3D";
const ready = {
  ok: true, code: "OK", request_id: "test-id", warnings: [{ code: "PREVIOUS" }],
  data: { survey_id: "193445", status: "ready", files: {
    format: "csv_zip", answers_text_url: signed(1), answers_code_url: signed(2),
  } },
};
const run = (envelope, downloadDir, fetchImpl) => analysisFilesDisplay(envelope, { downloadDir, survey_id: "193445" }, {}, {
  token: "not-for-storage", fetchImpl, timeoutMs: 5000,
});
async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), "wjx-answers-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("analysis makes no downloads by default, and signed downloads show absolute paths without overwriting files", async t => {
  const dir = await directory(t);
  const calls = [];
  const download = async (url, init) => {
    calls.push({ url, init });
    return new Response(zip);
  };
  const remote = await run(ready, undefined, download);
  assert.equal(remote.analysis_files.status, "remote");
  assert.match(remote.message, /未保存.*--download-dir/);
  assert.equal(calls.length, 0);
  const saved = await run(ready, dir, download);
  assert.equal(saved.ok, true, saved.message);
  assert.deepEqual(saved.data, ready.data);
  assert.deepEqual(saved.warnings, ready.warnings);
  assert.deepEqual(calls.map(r => r.url), [signed(1), signed(2)]);
  for (const { init } of calls) {
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers, undefined);
    assert.ok(init.signal);
  }
  const expected = ["text", "code"].map(k => join(dir, "193445_answers_" + k + ".csv.zip"));
  assert.deepEqual(saved.analysis_files.paths, expected);
  const repeat = await run(ready, dir, download);
  assert.equal(repeat.ok, false);
  assert.match(repeat.message, /未覆盖/);
  assert.equal(calls.length, 2);
  for (const path of expected) assert.deepEqual(await readFile(path), zip);
});

test("unready, unsigned, expired and untrusted links never trigger a download", async t => {
  const dir = await directory(t);
  let calls = 0;
  const download = async () => { calls++; return new Response(zip); };
  const cases = [signed(1).split("?")[0], signed(1).replace("https:", "http:"), signed(1).replace("4102444800", "1"),
    signed(1).replace(".cn/", ".cn.example.org/"), signed(1).replace("exceldown", "not-an-export")];
  for (const data of [{ ...ready.data, status: "preparing" }, { ...ready.data, survey_id: "42" }, { ...ready.data, files: undefined },
    ...cases.map(url => ({ ...ready.data, files: { ...ready.data.files, answers_code_url: url } }))]) {
    const result = await run({ ...ready, data }, dir, download);
    assert.equal(result.ok, false);
    assert.deepEqual(result.analysis_files.paths, []);
  }
  assert.equal(calls, 0);
});

test("failed or truncated ZIP responses keep their diagnostics and leave no partial downloads", async t => {
  const dir = await directory(t);
  for (const response of [new Response("<html>denied</html>"), new Response(zip.subarray(0, 32)), new Response(null, { status: 302 })]) {
    const result = await run(ready, dir, async url => url === signed(1) ? new Response(zip) : response);
    assert.equal(result.ok, false);
    assert.equal(result.request_id, ready.request_id);
    assert.doesNotMatch(result.message, /Signature/);
    assert.deepEqual(await readdir(dir), []);
  }
});
