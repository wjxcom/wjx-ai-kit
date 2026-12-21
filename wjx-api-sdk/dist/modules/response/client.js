import { Action, LONG_TIMEOUT_MS } from "../../core/constants.js";
import { callWjxApi, getWjxCredentials, assignDefined } from "../../core/api-client.js";
export async function queryResponses(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    const params = {
        action: Action.QUERY_RESPONSES,
        vid: input.vid,
    };
    assignDefined(params, input, [
        "nocache", "valid", "page_index", "page_size", "sort", "min_index", "jid",
        "sojumpparm", "qid", "begin_time", "end_time", "file_view_expires",
        "query_note", "distinct_user", "distinct_sojumpparm", "conds",
    ]);
    return callWjxApi(params, {
        credentials,
        fetchImpl,
        idempotency: "safe",
        httpRetryable: true,
    });
}
export async function queryResponsesRealtime(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    const params = {
        action: Action.QUERY_RESPONSES_REALTIME,
        vid: input.vid,
    };
    if (input.count !== undefined)
        params.count = input.count;
    return callWjxApi(params, {
        credentials,
        fetchImpl,
        maxRetries: 0,
        idempotency: "unknown",
        httpRetryable: false,
    });
}
export async function downloadResponses(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    const params = {
        action: Action.DOWNLOAD_RESPONSES,
        vid: input.vid,
    };
    assignDefined(params, input, [
        "taskid", "valid", "query_count", "begin_time", "end_time",
        "min_index", "qid", "sort", "query_type", "suffix", "query_record",
    ]);
    return callWjxApi(params, {
        credentials,
        fetchImpl,
        timeoutMs: LONG_TIMEOUT_MS,
        // A request without taskid starts an asynchronous export job; replaying
        // it after an ambiguous transport failure can create duplicate jobs.
        idempotency: input.taskid ? "safe" : "unknown",
        httpRetryable: Boolean(input.taskid),
    });
}
export async function getReport(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    const params = {
        action: Action.GET_REPORT,
        vid: input.vid,
    };
    assignDefined(params, input, [
        "valid", "min_index", "jid", "sojumpparm", "begin_time", "end_time",
        "distinct_user", "distinct_sojumpparm", "conds",
    ]);
    return callWjxApi(params, {
        credentials,
        fetchImpl,
        timeoutMs: LONG_TIMEOUT_MS,
        // Report generation may perform server-side aggregation; fail closed on
        // ambiguous transport outcomes and do not replay 429/5xx responses.
        idempotency: "unknown",
        httpRetryable: false,
    });
}
export async function submitResponse(input, credentials = getWjxCredentials(), fetchImpl = fetch, requestOptions) {
    const params = {
        action: Action.SUBMIT_RESPONSE,
        vid: input.vid,
        inputcosttime: input.inputcosttime,
        submitdata: input.submitdata,
    };
    assignDefined(params, input, ["submit_channel", "udsid", "sojumpparm", "submittime", "jpmversion"]);
    return callWjxApi(params, {
        ...requestOptions,
        credentials,
        fetchImpl,
        retryBudget: 0,
        maxRetries: 0,
        idempotency: "unsafe",
        httpRetryable: false,
    });
}
export async function getFileLinks(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    const params = {
        action: Action.GET_FILE_LINKS,
        vid: input.vid,
        file_keys: input.file_keys,
    };
    assignDefined(params, input, ["file_view_expires"]);
    return callWjxApi(params, {
        credentials,
        fetchImpl,
        idempotency: "safe",
        httpRetryable: true,
    });
}
export async function getWinners(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    const params = {
        action: Action.GET_WINNERS,
        vid: input.vid,
    };
    assignDefined(params, input, ["atype", "awardstatus", "page_index", "page_size"]);
    return callWjxApi(params, {
        credentials,
        fetchImpl,
        idempotency: "safe",
        httpRetryable: true,
    });
}
/** Compare submitted and read-back scores without converting decimal strings to floats. */
export function normalizeResponseScore(key, score) {
    if ((typeof score !== "string" && typeof score !== "number") || !/^\d+(?:\.\d+)?$/.test(String(score).trim())) {
        throw new Error("题号 " + key + " 的分数必须为非负数字");
    }
    return String(score).trim().replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}
/** Action 1001007 only accepts a JSON object keyed by internal question index. */
export function parseScorePatch(answers) {
    const invalid = '分数必须为非空 JSON 对象（如 {"10000":"8"}）或旧版题号$分数';
    if (typeof answers !== "string" || !answers.trim())
        throw new Error(invalid);
    const patch = {};
    const add = (key, score, legacy = false) => {
        if (!/^[1-9]\d*$/.test(key) || Number(key) > 2147483647)
            throw new Error("题号必须是正整数");
        if (legacy && Number(key) < 10000)
            key = String(Number(key) * 10000);
        if (Number(key) < 10000)
            throw new Error("JSON 键应使用内部题号（题序 × 10000，矩阵题再加行号）");
        if (Object.hasOwn(patch, key))
            throw new Error("题号重复：" + key);
        patch[key] = normalizeResponseScore(key, score);
    };
    if (answers.trimStart().startsWith("{")) {
        let parsed;
        try {
            parsed = JSON.parse(answers);
        }
        catch {
            throw new Error(invalid);
        }
        for (const [key, score] of Object.entries(parsed))
            add(key, score);
    }
    else {
        for (const segment of answers.split("}")) {
            const parts = segment.split("$");
            if (parts.length !== 2)
                throw new Error(invalid);
            add(parts[0].trim(), parts[1], true);
        }
    }
    if (!Object.keys(patch).length)
        throw new Error(invalid);
    if (Object.keys(patch).length > 100)
        throw new Error("一次最多修改 100 道题");
    return patch;
}
export async function modifyResponse(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    return callWjxApi({
        action: Action.MODIFY_RESPONSE,
        vid: input.vid,
        // WJX response IDs can exceed the server's numeric parsing path. The
        // API accepts the identifier as a decimal string and preserves it.
        jid: String(input.jid),
        type: input.type,
        answers: JSON.stringify(parseScorePatch(input.answers)),
    }, { credentials, fetchImpl, maxRetries: 0, idempotency: "unsafe", httpRetryable: false });
}
export async function get360Report(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    const params = {
        action: Action.GET_360_REPORT,
        vid: input.vid,
    };
    assignDefined(params, input, ["taskid"]);
    return callWjxApi(params, {
        credentials,
        fetchImpl,
        timeoutMs: LONG_TIMEOUT_MS,
        // A taskid is an existing asynchronous report job and can be polled
        // safely; without one the request may create a new job.
        idempotency: input.taskid ? "safe" : "unknown",
        httpRetryable: Boolean(input.taskid),
    });
}
export async function clearResponses(input, credentials = getWjxCredentials(), fetchImpl = fetch) {
    return callWjxApi({
        action: Action.CLEAR_RESPONSES,
        username: input.username,
        vid: input.vid,
        reset_to_zero: input.reset_to_zero,
    }, { credentials, fetchImpl, maxRetries: 0, idempotency: "unsafe", httpRetryable: false });
}
//# sourceMappingURL=client.js.map