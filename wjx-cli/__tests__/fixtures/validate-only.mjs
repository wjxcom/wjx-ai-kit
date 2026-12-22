// Preloaded in the real CLI child. Even a regression that drops --validate-only
// must stop here before contacting the service.
const origin = "https://agent-api.wjx.cn";
const surveys = "/agent/v1/surveys";
const target = process.env.WJX_ACCEPTANCE_DRAFT_ID;
const id = /^[1-9]\d*$/.test(target) ? target : undefined;
const reads = new Set(["/agent/v1/capabilities"]);
if (id) {
  for (const suffix of ["", "/content", "/logic", "/settings"]) reads.add(surveys + "/" + id + suffix);
}
const send = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const url = new URL(input);
  const read = init.method === "GET" && (reads.has(url.pathname) ||
    (id && url.pathname === surveys && url.searchParams.getAll("survey_id").join(",") === id));
  const validate = init.method === "POST" && url.pathname === surveys && !url.search && JSON.parse(init.body).dry_run === true;
  if (url.origin !== origin || url.username || url.password || !(read || validate)) {
    throw new Error("Unexpected request in survey validation");
  }
  return send(input, { ...init, redirect: "error" });
};
