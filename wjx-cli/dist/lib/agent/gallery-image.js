/** Image type by file header (Wjx.Bll AgentAssetService.Detect), or undefined. */
export function detectImageType(head) {
    const ascii = (start, text) => [...text].every((ch, i) => head[start + i] === ch.charCodeAt(0));
    if (head.length >= 8 && head[0] === 0x89 && ascii(1, "PNG") && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a)
        return "image/png";
    if (head.length >= 6 && ascii(0, "GIF8") && (head[4] === 0x37 || head[4] === 0x39) && head[5] === 0x61)
        return "image/gif";
    if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
        return "image/jpeg";
    if (head.length >= 12 && ascii(0, "RIFF") && ascii(8, "WEBP"))
        return "image/webp";
    return undefined;
}
// Only the built-in WJX gallery CDNs. Never follow a redirect or send Agent headers.
const GALLERY_URL = /^https:\/\/pubnew(?:fr)?\.paperol\.cn\/gallery\/[\w.@-]+\/[\w.-]+\.(png|jpe?g|gif|webp)$/i;
async function checkUrl(url, fetchImpl, timeoutMs) {
    if (typeof url !== "string" || !GALLERY_URL.test(url))
        return { url_status: "unverified" };
    try {
        const response = await fetchImpl(url, {
            method: "GET", credentials: "omit", redirect: "manual", signal: AbortSignal.timeout(Math.min(timeoutMs, 4000)),
        });
        const reader = response.body?.getReader();
        try {
            const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
            if (reader && response.status === 200 && mime?.startsWith("image/")) {
                const head = new Uint8Array(12);
                let size = 0;
                while (size < head.length) {
                    const { done, value } = await reader.read();
                    if (done)
                        break;
                    const bytes = value.subarray(0, head.length - size);
                    head.set(bytes, size);
                    size += bytes.length;
                }
                if (detectImageType(head.subarray(0, size)) === mime)
                    return { url_status: "verified", url_http_status: 200 };
            }
            return { url_status: "unavailable", url_http_status: response.status };
        }
        finally {
            await reader?.cancel();
        }
    }
    catch {
        return { url_status: "unverified" };
    }
}
/** Registration and anonymous access are independent. Preserve the API result even if the CDN is down. */
export async function checkGalleryImage(operation, envelope, fetchImpl, timeoutMs) {
    const data = envelope.data;
    if (!envelope.ok || !data)
        return envelope;
    if (operation === "gallery_image_list" && Array.isArray(data.assets) && data.assets.length) {
        return { ...envelope, message: "图库列表中的图片链接未逐张验证。请用 asset get 或 asset_get 按 asset_id 核验后再提供链接。" };
    }
    const asset = data.asset;
    if (!asset || !(asset.kind === "image" || String(asset.asset_id).startsWith("img_")))
        return envelope;
    const check = await checkUrl(asset.url, fetchImpl, timeoutMs);
    const result = { ...envelope, data: { ...data, asset: { ...asset, ...check } } };
    if (check.url_status === "verified")
        return result;
    // An upload/import succeeds when the image is registered. Keep the CDN
    // status on the asset; only an explicit asset_get needs a link diagnostic.
    if (operation === "asset_upload" || operation === "asset_upload_complete" || operation === "asset_import_url") {
        if (asset.status != null && asset.status !== "ready")
            return result;
        if (typeof asset.asset_id !== "string" || !asset.asset_id)
            return result;
        return { ...result, message: `图片已保存到图库，素材编号：${asset.asset_id}。可在网页的“图库选择”中查看。` };
    }
    const reason = check.url_status === "unavailable" ? `图片链接无法直接打开（HTTP ${check.url_http_status}）` : "图片链接未验证";
    const message = `${reason}，请勿将其作为可用链接交付。图片已在图库中，可按 asset_id 引用，无需重新上传。`;
    // A generic server message can claim that a registered image is public even
    // when the anonymous check just returned 403.
    const original = typeof envelope.message === "string" && !/直接打开|直接访问/.test(envelope.message) ? envelope.message : undefined;
    return { ...result, message: [original, message].filter(Boolean).join(" "),
        warnings: [...(Array.isArray(envelope.warnings) ? envelope.warnings : []), { code: "GALLERY_URL_" + check.url_status.toUpperCase(), message }] };
}
//# sourceMappingURL=gallery-image.js.map