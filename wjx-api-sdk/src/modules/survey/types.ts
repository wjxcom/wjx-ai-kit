export interface SurveyDslJson {
  /** 只包含 logic { ... };，服务端转换成 XML 原生逻辑属性。 */
  logic: string;
}

export interface UpdateSurveyByJsonInput extends Omit<CreateSurveyByJsonInput, "jsonl" | "publish" | "creater"> {
  vid: string | number;
  /** 完整题目内容；仅修改逻辑时省略。 */
  jsonl?: string;
  publish?: boolean;
  allowBreakingChanges?: boolean;
}

export interface CreateSurveyByJsonInput {
  /** 可选题目逻辑模块，与 relation/referselect 冲突时优先。 */
  dsl?: SurveyDslJson;
  /** JSONL 格式的问卷内容（每行一个 JSON 对象，首行为问卷基础信息） */
  jsonl: string;
  /** 问卷标题（可选，不传则从"问卷基础信息"条目提取） */
  title?: string;
  /** 可创建问卷类型：1=调查, 2=测评, 3=投票, 4=360度评估, 5=360评估无测评关系, 6=考试, 7=表单, 9=教学评估, 10=量表, 11=民主评议；8=用户体系不支持新建 */
  atype?: number;
  /** 允许显式设为非必答的题目标题列表；未列入时，requir=false 会被拒绝 */
  optionalTitles?: string[];
  /** 是否立即发布；未指定时普通题型默认 true，纯框架题型默认 false */
  publish?: boolean;
  /** 创建者子账号用户名 */
  creater?: string;
}

export interface UploadFileInput {
  file_name: string;
  file: string;
}

export interface GetSurveyInput {
  vid: number;
  nocache?: 1;
  get_questions?: boolean;
  get_items?: boolean;
  get_exts?: boolean;
  get_setting?: boolean;
  get_page_cut?: boolean;
  get_tags?: boolean;
  showtitle?: boolean;
}

export interface ListSurveysInput {
  page_index?: number;
  page_size?: number;
  status?: number;
  atype?: number;
  name_like?: string;
  sort?: number;
  creater?: string;
  folder?: string;
  is_xingbiao?: boolean;
  query_all?: boolean;
  verify_status?: number;
  time_type?: number;
  begin_time?: number;
  end_time?: number;
}

export interface UpdateSurveyStatusInput {
  vid: number;
  /** 1=发布, 2=暂停, 3=删除并进入回收站（可恢复）。彻底删除使用 DeleteSurveyInput.completely_delete 或 ClearRecycleBinInput。 */
  state: number;
}

export interface GetSurveySettingsInput {
  vid: number;
  additional_setting?: string;
  /** 读取最新设置，跳过 OpenAPI 响应缓存。 */
  nocache?: 1;
}

export interface UpdateSurveySettingsInput {
  vid: number;
  api_setting?: string;
  after_submit_setting?: string;
  msg_setting?: string;
  sojumpparm_setting?: string;
  time_setting?: string;
}

export interface DeleteSurveyInput {
  vid: number;
  username: string;
  completely_delete?: boolean;
}

export interface GetQuestionTagsInput {
  username: string;
}

export interface GetTagDetailsInput {
  tag_id: number;
}

export interface ClearRecycleBinInput {
  username: string;
  vid?: number;
}

// ─── get_survey response types (action=1000001) ─────────────────────

/** A single option/item within a question. */
export interface SurveyQuestionItem {
  q_index: number;
  item_index: number;
  item_title: string;
  item_image?: string;
  /** Service may expose hidden/required/validation flags on matrix rows and options. */
  item_hide?: boolean;
  is_hide?: boolean;
  item_required?: boolean;
  is_item_required?: boolean;
  item_verify?: string | number;
  item_relation?: string | number;
  item_textbox?: boolean;
  allow_filltext?: boolean;
  item_placeholder?: string;
  item_label?: string;
  item_image_text?: boolean;
  item_score?: number;
  item_selected?: boolean;
}

/** A question in the flat questions array returned by get_survey. */
export interface SurveyQuestion {
  q_index: number;
  /** 1=分页, 2=段落说明, 3=单选, 4=多选, 5=填空, 6=多项填空, 7=矩阵, 8=文件上传, 9=比重, 10=滑动条 */
  q_type: number;
  /**
   * Sub-type within q_type. Common values:
   * 3→单选, 301→下拉框, 302→量表, 303→评分单选, 304→情景题, 305→判断题,
   * 4→多选, 401→评分多选, 402→排序, 403→商品题,
   * 5→填空, 501→多级下拉,
   * 6→多项填空,
   * 7→矩阵(generic), 701→矩阵量表, 702→矩阵单选, 703→矩阵多选, 704-712→矩阵变体,
   * 8→文件上传, 801→绘图,
   * 9→比重, 10→滑动条.
   *
   * NOTE: The API may normalise subtypes (e.g. 301→3, 701→7) depending on
   * how the survey was created.
   */
  q_subtype: number;
  q_title: string;
  is_requir: boolean;
  has_jump: boolean;
  is_hide?: boolean;
  /** Optional prompt/default and rich-text values returned by the service. */
  prompt?: string;
  default_value?: string;
  item_placeholder?: string;
  verify?: string | number;
  has_value?: boolean;
  is_reverse?: boolean;
  is_half_score?: boolean;
  vector_level?: number;
  style?: number;
  min_value_text?: string;
  max_value_text?: string;
  level_data?: string;
  level_data_external_url?: string;
  only_search?: boolean;
  search?: boolean;
  fuzzy_query?: boolean;
  no_repeat?: boolean;
  num_per_row?: number;
  alone_answer?: boolean;
  is_random_label?: boolean;
  is_random_label_choice?: boolean;
  item_huchi?: boolean;
  position_info?: unknown;
  relation?: string | number;
  title_topic?: number;
  refer_topic?: number;
  item_rows?: SurveyQuestionItem[];
  item_right_rows?: SurveyQuestionItem[];
  item_columns?: SurveyQuestionItem[];

  /** Items / options (for selection-type, ranking, weight questions). */
  items?: SurveyQuestionItem[];

  // ── page-break (q_type=1) specific ──
  is_zhenbie?: boolean;
  min_time?: number;
  max_time?: number;

  // ── fill-in (q_type=5) specific ──
  need_only?: boolean;

  // ── multi-fill (q_type=6) specific ──
  gap_count?: number;

  // ── matrix (q_type=7) specific ──
  matrix_mode?: number;
  table_mode?: number;
  style_mode?: number;

  // ── true/false (q_subtype=305) specific ──
  is_panduan?: boolean;

  // ── weight (q_type=9) specific ──
  total?: number;
  row_width?: number;

  // ── slider (q_type=10) specific ──
  min_value?: number;
  max_value?: number;

  // ── ranking (q_subtype=402) specific ──
  check_mode?: number;

  /** Raw service-owned fields retained for advanced/exam question variants. */
  is_ceshi?: boolean;
  ce_shi_value?: number;
  ce_shi_desc?: string;
  ext?: string;
  max_size?: number;
  max_length?: number;
  random_mode?: number;
  part_set?: string;
}

/** The `data` payload returned by get_survey (action=1000001). */
export interface SurveyDetail {
  /** 查询传统问卷题目时从实际 XML 提取；没有规则时返回空 logic 模块。 */
  dsl?: SurveyDslJson;
  vid: number;
  begin_time: string;
  update_time: string;
  atype: number;
  title: string;
  description: string;
  notes: string;
  version: number;
  answer_valid: number;
  answer_total: number;
  /** 0=未发布, 1=已发布, 2=已暂停, 3=已删除（回收站，可恢复）, 4=彻底删除（不可恢复）, 5=被审核。 */
  status: number;
  verify_status: number;
  creater: string;
  total_score: number;

  /** Complete source HTML for AI homepages (atype=12), including drafts. */
  html_content?: string;
  /** Fixed AI homepage type: 0=web, 1=poster, 2=PPT. Present when atype=12. */
  page_type?: number;

  /**
   * Flat array of questions. Page breaks are represented as q_type=1 entries.
   * Present when get_questions=true.
   */
  questions?: SurveyQuestion[];
}
