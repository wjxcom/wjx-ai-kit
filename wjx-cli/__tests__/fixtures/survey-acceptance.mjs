import { readFileSync } from "node:fs";

// Synthetic inputs shared by the local CLI recorder and the opt-in validation run.
export const library = JSON.parse(readFileSync(new URL("./library-survey.json", import.meta.url), "utf8"));
export const libraryLogic = readFileSync(new URL("./library-survey.dsl", import.meta.url), "utf8").trim().replaceAll("\r\n", "\n");
export const journey = {
  survey: { type: "survey", title: "门店体验 · A/B & 返访", introduction: "预计 3 分钟。\n请按最近一次体验回答。" },
  questions: [
    { qtype: "单选", title: "到店渠道", select: ["线上预约", "直接到店"], required: true },
    { qtype: "多选", title: "使用过的服务", select: ["咨询", "试用", "退换货"] },
    { qtype: "下拉框", title: "门店区域", select: ["华北", "华东", "华南"] },
    { qtype: "分页栏" },
    { qtype: "量表题", title: "总体满意度", select: ["很差", "差", "一般", "好", "很好"] },
    { qtype: "矩阵量表", title: "各环节评价", rowtitle: ["等候时间", "服务态度"], select: ["差", "中", "好"] },
    { qtype: "排序", title: "最想优先改进什么", select: ["价格", "效率", "体验"] },
    { qtype: "NPS量表", title: "向朋友推荐的可能性" },
    { qtype: "分页栏" },
    { qtype: "单项填空", title: "预约时段", required: false },
    { qtype: "简答题", title: "关于“试用”与售后，您还有哪些建议？", required: false },
  ],
};

const survey = (type, questions) => ({ survey: { type, title: "CLI 验收 · " + type }, questions });
const sample = journey.questions[0];
const quiz = { qtype: "考试单选", title: "2+3=?", select: ["4", "5"], correctselect: ["5"], score: "2" };
const count = n => survey("survey", Array.from({ length: n }, (_, i) => ({ ...sample, title: "渠道 " + (i + 1) })));

export const validSurveys = [
  ["survey-3-pages", journey, 9],
  ["library-3-pages", library, 12],
  ["transport-grid", survey("survey", [
    { qtype: "矩阵多选", title: "各地期望", rowtitle: ["地点甲", "地点乙"], select: ["甲", "乙", "丙"] },
    { qtype: "矩阵滑动条", title: "项目评价", rowtitle: ["环境", "交通"], minvalue: 0, maxvalue: 100, steps: 5 },
    { qtype: "比重题", title: "预算分配", rowtitle: ["交通", "体验", "住宿"], total: 100 },
    { qtype: "表格组合", title: "出行方式", rowtitle: ["去程", "返程"], columntitle: ["起点", "交通方式"],
      types: ["文本", "下拉"], selects: [[], ["动车", "公交"]] },
  ]), 4],
  ["vote", survey("vote", [
    { qtype: "投票单选", title: "首选主题", select: ["技术", "产品"] },
    { qtype: "投票多选", title: "可选场次", select: ["上午", "下午", "晚间"] },
  ]), 2],
  ["exam", survey("exam", [
    quiz,
    { qtype: "考试多选", title: "选择偶数", select: ["2", "3", "4"], correctselect: ["2", "4"], score: "3" },
    { qtype: "考试单项填空", title: "2 的三次方", answer: "8", score: "5" },
  ]), 3],
  ["form", survey("form", [{ qtype: "姓名", title: "姓名" }, { qtype: "手机", title: "手机" },
    { qtype: "邮箱", title: "电子邮箱", required: false }, { qtype: "日期", title: "预约日期" }]), 4],
  ["limit-100", count(100), 100],
];

// Require a field-specific diagnostic. A generic transport or permission error never counts as a rejection.
export const invalidSurveys = [
  ["empty", survey("survey", []), ["/questions", "QUESTION_REQUIRED"]],
  ["unknown-type", survey("survey", [{ ...sample, qtype: "single-choice" }]), ["/questions/0/qtype", "UNKNOWN_QTYPE"]],
  ["limits-on-create", survey("survey", [{ ...journey.questions[1], limits: { max_select: 2 } }]), ["/questions/0/limits", "FIELD_NOT_ALLOWED"]],
  ["missing-rows", survey("survey", [{ ...sample, qtype: "矩阵单选" }]), ["/questions/0/rowtitle", "ROWTITLE_REQUIRED"]],
  ["wrong-survey-type", survey("survey", [quiz]), ["/survey/type", "QTYPE_SURVEY_TYPE_MISMATCH"]],
  ["answer-not-listed", survey("exam", [{ ...quiz, correctselect: ["6"] }]), ["/questions/0/correctselect", "CORRECTSELECT_NOT_FOUND"]],
  ["empty-options", survey("survey", [{ ...sample, select: [] }]), ["/questions/0/select", "SELECT_REQUIRED"]],
  ["blank-title", survey("survey", [{ ...sample, title: "   " }]), ["/questions/0/title", "QUESTION_TITLE_REQUIRED"]],
  ["wrong-boolean", survey("survey", [{ ...sample, required: "false" }]), ["/questions/0/required", "FIELD_TYPE_INVALID"]],
  ["legacy-spelling", survey("survey", [{ ...sample, requir: false }]), ["/questions/0/requir", "FIELD_NOT_ALLOWED"]],
  ["wrong-nps-scale", survey("survey", [{ ...journey.questions[7], select: ["0", "5", "10"] }]), ["/questions/0/select", "NPS_SCALE_INVALID"]],
  ["multiple-errors", survey("survey", [{ ...sample, options: ["1", "2"], page: 2 }, { ...sample, qtype: "矩阵量表" }]),
    ["/questions/0/options", "FIELD_NOT_ALLOWED"], ["/questions/0/page", "FIELD_NOT_ALLOWED"], ["/questions/1/rowtitle", "ROWTITLE_REQUIRED"]],
  ["limit-101", count(101), ["/questions", "QUESTION_COUNT_LIMIT"]],
];

// No documented rejection contract. Report what the validator does without asserting either outcome.
export const probes = [
  ["duplicate-labels", survey("survey", [{ ...sample, select: ["线上", "线上"] }])],
  ["inverted-range", survey("survey", [{ qtype: "滑动条", title: "程度", minvalue: 80, maxvalue: 10 }])],
];
