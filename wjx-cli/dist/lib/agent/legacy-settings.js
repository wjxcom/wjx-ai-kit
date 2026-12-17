import { CliError } from "../errors.js";
export const LEGACY_SETTINGS_SECTIONS = "time,after_submit,data_push,url_params,partner_limits";
function invalid(field) {
    throw new CliError("INPUT_ERROR", `旧字段 ${field} 没有可安全换算的智能体 API 值，请使用 wjx agent survey settings update，或由主账号使用 ApiKey。`, { field });
}
function integer(value, field) {
    const n = typeof value === "string" && /^[+-]?\d+$/.test(value.trim()) ? Number(value) : value;
    if (typeof n !== "number" || !Number.isSafeInteger(n))
        invalid(field);
    return n;
}
/** Legacy command normalization provides JSON strings. Never silently drop an unrecognized field. */
function fields(input, block, allowed) {
    if (input[block] === undefined)
        return {};
    const parsed = typeof input[block] === "string" ? JSON.parse(input[block]) : input[block];
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        invalid(block);
    for (const key of Object.keys(parsed))
        if (!allowed.split(" ").includes(key))
            invalid(`${block}.${key}`);
    return parsed;
}
function copy(input, output, names) {
    for (const [old, name] of Object.entries(names))
        if (input[old] !== undefined)
            output[name] = input[old];
}
/** Map the supplied fields only; daily_windows is an array replacement, so retain unmentioned periods/endpoints. */
export function mapLegacySettings(input, current) {
    const result = {};
    const block = (name) => (result[name] ??= {});
    const time = fields(input, "time_setting", "begin_time end_time begin_words end_words daily_outoftime_words daily_start_time1 daily_end_time1 daily_start_time2 daily_end_time2 max_answer_seconds max_no_operat_seconds max_tab_screen_count");
    if (Object.keys(time).length) {
        const t = {};
        copy(time, t, { begin_words: "not_started_message", end_words: "ended_message", daily_outoftime_words: "outside_window_message" });
        for (const [old, name] of [["begin_time", "start_at"], ["end_time", "end_at"]]) {
            if (time[old] !== undefined)
                t[name] = time[old] === "" ? null : time[old];
        }
        // The old endpoint applies these three fields only to exams. A non-exam
        // can also have a time_limit on the Agent API, so check before writing it.
        for (const [old, name] of [["max_answer_seconds", "time_limit"], ["max_no_operat_seconds", "max_idle_seconds"], ["max_tab_screen_count", "max_tab_switches"]]) {
            const raw = time[old];
            if (raw == null)
                continue;
            const value = integer(raw, `time_setting.${old}`);
            if (value < 0)
                invalid(`time_setting.${old}`);
            if (current && current.anti_cheat === null)
                invalid(`time_setting.${old}`);
            if (current && (!current.anti_cheat || typeof current.anti_cheat !== "object" || Array.isArray(current.anti_cheat))) {
                throw new CliError("API_ERROR", "未读到考试防作弊设置，无法确认这份问卷是否适用考试时间限制");
            }
            if (name === "time_limit")
                t.time_limit = value === 0 ? null : { seconds: value };
            else
                block("anti_cheat")[name] = value === 0 ? null : value;
        }
        if (Object.keys(time).some((key) => /^daily_(start|end)_time/.test(key))) {
            const stored = current?.time?.daily_windows;
            if (current && !Array.isArray(stored))
                throw new CliError("API_ERROR", "未读取到现有每日作答时段，无法合并时间设置");
            const windows = Array.isArray(stored) ? stored.map((w) => ({ start: w.start, end: w.end })) : [];
            for (const i of [1, 2]) {
                const start = time[`daily_start_time${i}`], end = time[`daily_end_time${i}`];
                if (start === undefined && end === undefined)
                    continue;
                const window = { start: start === undefined ? windows[i - 1]?.start : start, end: end === undefined ? windows[i - 1]?.end : end };
                if (current && Boolean(window.start) !== Boolean(window.end))
                    invalid(`time_setting.daily_start_time${i}/daily_end_time${i}`);
                windows[i - 1] = window;
            }
            t.daily_windows = windows.filter((w) => w.start || w.end);
        }
        if (Object.keys(t).length)
            result.time = t;
    }
    const after = fields(input, "after_submit_setting", "show_thanks thank_words go_redirect redirect_url redirect_words redirect_with_answer redirect_with_activitycontent redirect_with_ajaxanswer");
    if (Object.keys(after).length) {
        const a = block("after_submit");
        for (const key of ["go_redirect", "show_thanks"]) {
            if (after[key] != null && typeof after[key] !== "boolean")
                invalid(`after_submit_setting.${key}`);
        }
        if (after.go_redirect === false && after.redirect_url)
            invalid("after_submit_setting.go_redirect/redirect_url");
        const redirect = after.go_redirect === true || (after.go_redirect == null && Boolean(after.redirect_url));
        if (redirect && after.show_thanks === true)
            invalid("after_submit_setting.show_thanks/go_redirect");
        if (after.show_thanks === true)
            a.configured_action = "thanks";
        if (redirect)
            a.configured_action = "redirect";
        if (after.thank_words !== undefined && after.thank_words !== null && after.thank_words !== "")
            a.thanks_message = after.thank_words;
        const settings = {};
        for (const key of ["redirect_with_answer", "redirect_with_ajaxanswer", "redirect_with_activitycontent"]) {
            if (after[key] !== undefined && typeof after[key] !== "boolean")
                invalid(`after_submit_setting.${key}`);
        }
        copy(after, settings, { redirect_url: "url", redirect_words: "message", redirect_with_activitycontent: "include_questionnaire" });
        const suppliesUrl = redirect && after.redirect_url !== undefined;
        if (suppliesUrl || after.redirect_with_answer !== undefined || after.redirect_with_ajaxanswer !== undefined) {
            if (!current) {
                settings.delivery = "<读取当前跳转设置后合并>";
            }
            else {
                const prior = current.after_submit?.redirect;
                if (prior === undefined || (prior !== null && prior.scope !== "survey" && prior.scope !== "company")) {
                    throw new CliError("API_ERROR", "未读取到当前问卷的跳转设置，无法合并提交方式");
                }
                const own = prior?.scope === "survey" ? prior : undefined;
                const delivery = own ? own.delivery : "get";
                if (!["get", "form_post", "ajax", "ajax_request"].includes(String(delivery)) || (own && typeof own.include_questionnaire !== "boolean")) {
                    throw new CliError("API_ERROR", "当前跳转方式无法识别，未修改设置");
                }
                const hadAnswers = delivery === "form_post" || delivery === "ajax";
                const wasAjax = delivery === "ajax" || delivery === "ajax_request";
                // The settings GET reveals only the origin. A supplied URL can target a
                // different receiver even when the old and new origins match.
                if (suppliesUrl && hadAnswers && after.redirect_with_answer === undefined) {
                    throw new CliError("INPUT_ERROR", "当前跳转会转发答卷；传 redirect_url 时请明确指定 redirect_with_answer 为 true 或 false。");
                }
                if (suppliesUrl && wasAjax && after.redirect_with_ajaxanswer === undefined) {
                    throw new CliError("INPUT_ERROR", "当前跳转会发起 Ajax 请求；传 redirect_url 时请明确指定 redirect_with_ajaxanswer 为 true 或 false。");
                }
                const sendsAnswers = after.redirect_with_answer === undefined ? hadAnswers : after.redirect_with_answer === true;
                if (suppliesUrl && sendsAnswers && own?.include_questionnaire === true && after.redirect_with_activitycontent === undefined) {
                    throw new CliError("INPUT_ERROR", "当前跳转会转发问卷内容；请明确指定 redirect_with_activitycontent 为 true 或 false。");
                }
                const ajax = after.redirect_with_ajaxanswer === undefined ? wasAjax : after.redirect_with_ajaxanswer === true;
                settings.delivery = ajax ? (sendsAnswers ? "ajax" : "ajax_request") : (sendsAnswers ? "form_post" : "get");
                if (!sendsAnswers)
                    settings.include_questionnaire = false;
            }
        }
        if (Object.keys(settings).length)
            a.redirect = settings;
        if (!Object.keys(a).length) {
            if (Object.keys(after).length !== 1 || !Object.hasOwn(after, "thank_words"))
                invalid("after_submit_setting");
            delete result.after_submit;
        }
    }
    const msg = fields(input, "msg_setting", "post_url retry");
    if (Object.keys(msg).length) {
        if (msg.post_url != null && typeof msg.post_url !== "string")
            invalid("msg_setting.post_url");
        if (msg.retry != null && typeof msg.retry !== "boolean")
            invalid("msg_setting.retry");
        if (msg.post_url === "") {
            if (msg.retry != null)
                invalid("msg_setting.retry");
            result.data_push = null;
        }
        else {
            if (msg.post_url != null)
                block("data_push").url = msg.post_url;
            if (msg.retry != null)
                block("data_push").retry = msg.retry;
        }
    }
    const url = fields(input, "sojumpparm_setting", "join_limit only_limit_join expiresec signature_verify allow_queryresult allow_edit_result global_set over_redirect_url over_tips");
    if (Object.keys(url).length) {
        const u = {};
        copy(url, u, { only_limit_join: "only_from_link", signature_verify: "verify_signature", allow_queryresult: "allow_query_result",
            allow_edit_result: "allow_edit_answer" });
        if (url.signature_verify === false) {
            u.allow_query_result = false;
            u.allow_edit_answer = false;
        }
        if (url.global_set === true)
            u.apply_to_company = true;
        if (url.expiresec !== undefined) {
            const seconds = url.expiresec === "" ? 0 : integer(url.expiresec, "sojumpparm_setting.expiresec");
            if (seconds < 0 || seconds > 31536000)
                invalid("sojumpparm_setting.expiresec");
            u.generated_link_expire_seconds = seconds || null;
        }
        for (const key of ["over_redirect_url", "over_tips"]) {
            if (url[key] != null && typeof url[key] !== "string")
                invalid(`sojumpparm_setting.${key}`);
        }
        if (url.over_redirect_url)
            u.over_limit_redirect = { url: url.over_redirect_url };
        if (url.join_limit !== undefined) {
            const limit = integer(url.join_limit, "sojumpparm_setting.join_limit");
            if (Math.abs(limit) > 5 && limit !== 999)
                invalid("sojumpparm_setting.join_limit");
            u.per_link = limit === 999 ? { max: 1, period: "total", counted_on: "open" } : limit === 0 ? null : { max: Math.abs(limit), period: limit < 0 ? "daily" : "total" };
        }
        if (Object.keys(u).length)
            result.url_params = u;
        if (url.over_tips)
            block("answer_limits").repeat_message = url.over_tips;
    }
    const api = fields(input, "api_setting", "limit_type passing_score");
    if (Object.keys(api).length) {
        const limit = api.limit_type === undefined ? undefined : integer(api.limit_type, "api_setting.limit_type");
        if (limit !== undefined && ![0, 1, -1, -9999].includes(limit))
            invalid("api_setting.limit_type");
        if (limit === undefined || limit === -9999) {
            const previous = current?.partner_limits?.block_after_passing;
            const previousScore = previous?.passing_score;
            if (current && (limit === undefined || api.passing_score === undefined)) {
                if (previous === undefined || (previous !== null && (typeof previousScore !== "number" || !Number.isInteger(previousScore)))) {
                    throw new CliError("API_ERROR", "未读取到现有及格限制，无法合并 api_setting");
                }
                if (limit === undefined && previous === null)
                    invalid("api_setting.passing_score");
            }
            const score = api.passing_score === undefined
                ? previousScore ?? (current ? 60 : "<按读回结果保留及格分，首次开启为 60>")
                : integer(api.passing_score, "api_setting.passing_score");
            if (typeof score === "number" && (score < 0 || score > 999))
                invalid("api_setting.passing_score");
            result.partner_limits = { ...(limit === -9999 ? { per_api_joiner: null } : {}), block_after_passing: { passing_score: score } };
        }
        else {
            if (api.passing_score != null)
                invalid("api_setting.passing_score");
            result.partner_limits = { per_api_joiner: limit ? { max: 1, period: limit < 0 ? "daily" : "total" } : null, block_after_passing: null };
        }
    }
    if (!Object.keys(result).length && Object.hasOwn(after, "thank_words"))
        invalid("after_submit_setting.thank_words");
    if (!Object.keys(result).length)
        throw new CliError("INPUT_ERROR", "请提供需要更新的设置字段");
    return result;
}
//# sourceMappingURL=legacy-settings.js.map