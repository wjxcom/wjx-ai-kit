import { link, lstat, mkdir, open, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { DEFAULT_AGENT_TIMEOUT_MS } from "./client.js";
class DownloadError extends Error {
}
// GenerateData.GetObjKey and the default public download host. Preserve the
// original query bytes for OSS; never derive another host from the API URL.
function signedZip(value) {
    const url = typeof value === "string" && URL.canParse(value) ? new URL(value) : undefined;
    if (!url || url.origin !== "https://downdoc.wjx.cn" || url.username || url.password || url.hash ||
        !/^\/exceldown\/[A-Za-z0-9_-]+csv\d*\/[A-Za-z0-9_-]+\.csv\.zip$/i.test(url.pathname) ||
        !["OSSAccessKeyId", "Signature", "Expires"].every(key => url.searchParams.getAll(key).length === 1 && url.searchParams.get(key)?.trim())) {
        throw new DownloadError("不是受支持的问卷星签名压缩包地址，未自动下载。");
    }
    const expires = Number(url.searchParams.get("Expires"));
    if (!Number.isSafeInteger(expires) || expires <= Date.now() / 1000) {
        throw new DownloadError("下载链接已失效，请重新获取分析数据。");
    }
    return value;
}
// Check the ZIP local header, final directory and end record without unpacking
// answers or loading the whole response into memory.
async function download(url, temp, options) {
    const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_AGENT_TIMEOUT_MS);
    const response = await (options.fetchImpl ?? fetch)(url, { method: "GET", credentials: "omit", redirect: "error", signal });
    const maxBytes = 512 * 1024 * 1024;
    const length = Number(response.headers.get("content-length"));
    if (response.status !== 200 || response.redirected || !response.body || length > maxBytes) {
        await response.body?.cancel();
        throw new DownloadError(length > maxBytes ? "单个压缩包超过 512 MB。" : "下载未成功，HTTP " + response.status + "。");
    }
    const reader = response.body.getReader();
    const file = await open(temp, "wx+", 0o600);
    try {
        let bytes = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            bytes += value.byteLength;
            if (bytes > maxBytes)
                throw new DownloadError("单个压缩包超过 512 MB。");
            await file.writeFile(value, { signal });
        }
        const head = Buffer.alloc(4);
        const tail = Buffer.alloc(Math.min(65535 + 22, bytes));
        await file.read(head, 0, head.length, 0);
        await file.read(tail, 0, tail.length, bytes - tail.length);
        const end = tail.lastIndexOf("PK\x05\x06");
        if (head.readUInt32LE() === 0x04034b50 && end >= 0 && end + 22 <= tail.length &&
            end + 22 + tail.readUInt16LE(end + 20) === tail.length && tail.readUInt16LE(end + 10) > 0) {
            const offset = tail.readUInt32LE(end + 16);
            const size = tail.readUInt32LE(end + 12);
            await file.read(head, 0, 4, offset);
            if (head.readUInt32LE() === 0x02014b50 && size >= 46 && offset + size === bytes - tail.length + end)
                return;
        }
        throw new DownloadError("返回内容不是完整的 ZIP 压缩包。");
    }
    finally {
        await file.close();
        await reader.cancel().catch(() => { });
    }
}
export async function analysisFilesDisplay(envelope, values, _manifest, options) {
    if (!envelope.ok)
        return envelope;
    if (Array.isArray(envelope.previews) && envelope.previews.some(item => item?.kind === "deep_research")) {
        envelope = { ...envelope,
            previews: envelope.previews.map(item => item?.kind === "deep_research" ? { ...item, url_status: "unverified" } : item),
            warnings: [...(envelope.warnings ?? []), { code: "DEEP_RESEARCH_UNVERIFIED",
                    message: "深度研究是单独的网页入口，链接可用性未核实。请优先使用本次分析数据；网页返回 502 时无需重新生成答卷文件。" }],
        };
    }
    const data = envelope.data;
    const id = String(data?.survey_id ?? "");
    const files = data?.files;
    const paths = [];
    const report = (status, message) => ({
        ...envelope,
        ...(status === "failed" ? { ok: false, code: "DOWNLOAD_FAILED", remote_code: envelope.code } : {}),
        message: [envelope.message, message].filter(Boolean).join(" "),
        analysis_files: { status, paths, message },
    });
    if (values.downloadDir === undefined) {
        if (!files?.answers_text_url && !files?.answers_code_url)
            return envelope;
        const survey = /^[1-9]\d*$/.test(id) ? id : "<问卷ID>";
        return report("remote", "仅返回远程 CSV 压缩包链接，未保存到本机。下载请运行 wjx agent survey analysis get " + survey + " --download-dir <目录>。");
    }
    if (data?.status !== "ready")
        return report("failed", "分析数据尚不可用，未下载。请按返回状态与 next_actions 处理。");
    if (!files?.answers_text_url || files.format !== "csv_zip") {
        return report("failed", "未获取 CSV 压缩包，未下载。请检查是否包含 files 及令牌的 response:export 权限。");
    }
    if (!/^[1-9]\d*$/.test(id) || (values.survey_id != null && String(values.survey_id) !== id) ||
        typeof values.downloadDir !== "string" || !values.downloadDir.trim()) {
        return report("failed", "请核对问卷 ID 和 --download-dir 目录。");
    }
    const directory = resolve(values.downloadDir);
    const staged = [];
    try {
        const entries = ["text", "code"].filter(kind => files["answers_" + kind + "_url"] != null).map(kind => ({
            url: signedZip(files["answers_" + kind + "_url"]),
            target: join(directory, id + "_answers_" + kind + ".csv.zip"),
        }));
        await mkdir(directory, { recursive: true, mode: 0o700 });
        for (const { target } of entries) {
            if (await lstat(target).catch(error => { if (error.code !== "ENOENT")
                throw error; })) {
                throw new DownloadError("文件已存在，未覆盖：" + target);
            }
        }
        for (const { url, target } of entries) {
            const temp = join(directory, "." + randomUUID() + ".part");
            staged.push({ temp, target });
            await download(url, temp, options);
        }
        // link publishes complete files atomically and, unlike rename, never replaces an existing destination.
        for (const { temp, target } of staged) {
            await link(temp, target);
            paths.push(target);
        }
        return report("saved", "已保存 CSV 压缩包：" + paths.join("、"));
    }
    catch (error) {
        const reason = error instanceof DownloadError ? error.message : "请检查下载链接有效期、网络和目录写入权限。";
        return report("failed", (paths.length ? "仅已保存：" + paths.join("、") + "。" : "未保存本地文件。") + reason);
    }
    finally {
        for (const { temp } of staged)
            await unlink(temp).catch(() => { });
    }
}
//# sourceMappingURL=analysis-files.js.map