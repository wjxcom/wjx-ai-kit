import { journey } from "./survey-acceptance.mjs";

// These expectations are independent of the manifest and the CLI argument builders.
// Arguments without whitespace stay in the command string. File cases use the fixture's cwd.
const html = "<html><head><title>验收</title></head><body>内部页面样本</body></html>";
const logic = 'logic { if "1::1" then show "8"; if "1::2" then hide "8"; };';
const operations = [
  { op: "update", index: 2, set: { limits: { max_select: 2 } } },
  { op: "update_option", index: 1, option: 2, set: { title: "未预约" } },
];
const settings = { time: { end_at: null }, after_submit: { show_thanks: true }, if_match: { time: "t1", after_submit: "a1" } };
const company = { hide_source: false, data_push: { url: "https://example.test/push", secret: "mock-private-key" } };
const quotas = [{ type: "cross", question_a: 1, question_b: 3, cells: { "1|1": 15, "2|3": 30 } }];
const items = [{ response_index: 4, note: "待复核" }, { response_index: 5, clear: true }];
const sheet = "https://files.example.test/a.xlsx?signature=mock-private-sheet%2B";
const image = "https://files.example.test/a.png?signature=mock-private-image%2B";
const confirm = "mock-private-confirm";
const csv = "Q1,Q2\r\nA,B\r\n";

export const inputs = {
  "survey.json": journey, "logic.dsl": logic, "edits.json": operations, "settings.json": settings,
  "page.html": html, "data.csv": csv, "company.json": company, "notes.json": { items }, "quota.json": { quotas },
  "names.json": { names: ["线下门店", "线上 & 联营"] }, "delete.json": { source_ids: [1, 9] },
  "handler.json": { view_stat: true, modify_remarks: false },
  "passwords.json": { passwords: [{ source_id: 9, password: "mock-private-pass" }], view_stat: false },
  "features.json": { only_from_source_link: false, source_name_in_title: true },
};

// operation, command after 'agent', arguments, HTTP method and route, decoded query or JSON body
export const cases = [
  ["capabilities_get", "capabilities", "--qtypes 单选,矩阵量表", "GET /capabilities", { qtypes: "单选,矩阵量表" }],
  ["survey_create", "survey create", "--file survey.json", "POST /surveys", journey],
  ["survey_copy", "survey copy", "42 --title 副本 --copy-settings --no-copy-workflow", "POST /surveys/42/copy",
    { title: "副本", copy_settings: true, copy_workflow: false }],
  ["survey_responses_import", "response import", "--url " + sheet + " --survey-id 42", "POST /responses/import", { url: sheet, survey_id: "42" }],
  ["survey_publish", "survey publish", "42 --confirm-token " + confirm, "POST /surveys/42/publish", { confirm_token: confirm }],
  ["survey_get", "survey get", "42 --detailed", "GET /surveys/42", { response_format: "detailed" }],
  ["survey_list", "survey list", "--keyword A+B&门店 --starred --status draft,paused --page 2 --page-size 8", "GET /surveys",
    { keyword: "A+B&门店", starred: "true", status: "draft,paused", page: "2", page_size: "8" }],
  ["survey_content_get", "survey content get", "42 --content-format full --questions 2-4 --include-js-code --include-page-html", "GET /surveys/42/content",
    { format: "full", questions: "2-4", include_js_code: "true", include_page_html: "true" }],
  ["survey_logic_get", "survey logic get", "42", "GET /surveys/42/logic"],
  ["survey_logic_set", "survey logic set", "42 --if-match v1 --file logic.dsl", "PUT /surveys/42/logic", { if_match: "v1", logic }],
  ["survey_content_edit", "survey content edit", "42 --if-match v1 --file edits.json", "POST /surveys/42/content/edit", { if_match: "v1", operations }],
  ["survey_content_restore", "survey content restore", "42 --if-match v2 --history-version 3", "POST /surveys/42/content/restore", { if_match: "v2", version: 3 }],
  ["survey_content_history", "survey content history", "42 --before-version 7 --page-size 5", "GET /surveys/42/content/history", { before_version: "7", page_size: "5" }],
  ["survey_settings_get", "survey settings get", "42 --sections time,after_submit", "GET /surveys/42/settings", { sections: "time,after_submit" }],
  ["survey_settings_update", "survey settings update", "42 --file settings.json", "PATCH /surveys/42/settings", settings],
  ["survey_pause", "survey pause", "42 --if-match v2", "POST /surveys/42/pause", { if_match: "v2" }],
  ["survey_delete", "survey delete", "42 --if-match v1 --confirm-token " + confirm, "POST /surveys/42/delete", { if_match: "v1", confirm_token: confirm }],
  ["ai_homepage_create", "homepage create", "--file page.html --title 活动 --page-type web", "POST /ai-homepages", { html_content: html, title: "活动", page_type: "web" }],
  ["ai_homepage_get", "homepage get", "42 --no-html --version-id 3", "GET /ai-homepages/42", { include_html: "false", version_id: "3" }],
  ["ai_homepage_update", "homepage update", "42 --file page.html --if-match v3", "PATCH /ai-homepages/42", { html_content: html, if_match: "v3" }],
  ["ai_homepage_publish", "homepage publish", "42 --version-id 3 --if-match v4", "POST /ai-homepages/42/publish", { version_id: "3", if_match: "v4" }],
  ["ai_homepage_versions", "homepage versions", "42", "GET /ai-homepages/42/versions"],
  ["ai_points_get", "points get", "", "GET /account/ai-points"],
  ["ai_points_transaction_list", "points transactions", "--kind consume --period this_month --page-size 4", "GET /account/ai-points/transactions",
    { kind: "consume", period: "this_month", page_size: "4" }],
  ["ai_points_usage_summary", "points usage", "--group-by day --period this_month --limit 7", "GET /account/ai-points/usage",
    { group_by: "day", period: "this_month", limit: "7" }],
  ["survey_analysis_prepare", "survey analysis prepare", "42 --mode async --refresh --include questions", "POST /surveys/42/analysis",
    { mode: "async", refresh: true, include: "questions" }],
  ["survey_analysis_get", "survey analysis get", "42 --task-id an_24 --q-offset 0 --q-limit 5", "GET /surveys/42/analysis", { task_id: "an_24", q_offset: "0", q_limit: "5" }],
  ["survey_report_get", "survey report get", "42 --kind cross --x-questions 1 --y-questions 2,3 --exclude-empty", "GET /surveys/42/report",
    { kind: "cross", x_questions: "1", y_questions: "2,3", exclude_empty: "true" }],
  ["image_generate", "image generate", "--prompt 山水 --ratio 16:9", "POST /images/generate", { action: "create", prompt: "山水", ratio: "16:9" }],
  ["asset_upload", "asset upload", "data.csv --scene survey_responses_import", "POST /assets",
    { file_name: "data.csv", size: Buffer.byteLength(csv), purpose: "document", scene: "survey_responses_import" }],
  ["asset_upload_complete", "asset complete", "up_42", "POST /assets/uploads/up_42/complete"],
  ["asset_import_url", "asset import", image + " --name 封面", "POST /assets/import", { url: image, name: "封面" }],
  ["asset_get", "asset get", "74", "GET /assets/74"],
  ["gallery_image_list", "asset gallery", "--before 55 --page-size 4", "GET /gallery/images", { before: "55", page_size: "4" }],
  ["media_library_list", "asset media", "--kind audio --before 55", "GET /media-library", { kind: "audio", before: "55" }],
  ["company_settings_get", "company settings get", "", "GET /company/settings"],
  ["company_settings_update", "company settings update", "--file company.json --if-match v3", "PATCH /company/settings", { ...company, if_match: "v3" }],
  ["survey_response_annotate", "response annotate", "42 --file notes.json --if-match v1", "POST /responses/42/annotate", { items, if_match: "v1" }],
  ["survey_response_notes_get", "response notes", "42 --indexes 1,4-6 --ids abc,def", "GET /responses/42/notes", { response_indexes: "1,4-6", response_ids: "abc,def" }],
  ["survey_quota_get", "survey quota get", "42", "GET /surveys/42/quota"],
  ["survey_quota_set", "survey quota set", "42 --file quota.json --if-match v1", "PUT /surveys/42/quota", { quotas, if_match: "v1" }],
  ["survey_source_list", "survey source list", "42 --page 2 --page-size 5", "GET /surveys/42/sources", { page: "2", page_size: "5" }],
  ["survey_source_create", "survey source create", "42 --file names.json", "POST /surveys/42/sources", inputs["names.json"]],
  ["survey_source_delete", "survey source delete", "42 --file delete.json", "POST /surveys/42/sources/delete", inputs["delete.json"]],
  ["survey_source_handler_set", "survey source handler-set", "42 --file handler.json", "PATCH /surveys/42/sources/handler-permissions", inputs["handler.json"]],
  ["survey_source_password_set", "survey source password-set", "42 --file passwords.json", "PATCH /surveys/42/sources/password-share", inputs["passwords.json"]],
  ["survey_source_features_set", "survey source features-set", "42 --file features.json", "PATCH /surveys/42/sources/features", inputs["features.json"]],
  ["survey_predefine_params_get", "survey predefine-params get", "42", "GET /surveys/42/predefine-params"],
  ["user_ai_themes_list", "user ai-themes", "", "GET /users/me/ai-themes"],
];
