/**
 * jpg、png 图片转成单页 PDF，给在线签署的签署文件用。
 *
 * 问卷星网页的在线签署上传页在浏览器里用 pdf-lib 把图片转成 PDF 再上传（setonlinesign.js convertImageToPdfInBrowser）：
 * 一页、页面尺寸等于图片像素（1 像素记 1 点）、图片铺满整页。问卷星接口不收图片，这里照同样的结果在本地转换，只用 Node 自带模块：
 * JPEG 原样嵌入（DCTDecode），PNG 没有透明度时原样嵌入压缩数据（FlateDecode 加 PNG 预测器），有透明度时解出像素、把透明度拆成 SMask。
 * 隔行扫描、16 位的 PNG 和 12 位 JPEG 不处理，报 ImagePdfError 让用户另存。与对话站点 wjx-agent 的 app/wjx/image_pdf.py 同一算法。
 */
import { deflateSync, inflateSync } from "node:zlib";
/** 图片转不成 PDF：消息直接给用户看。 */
export class ImagePdfError extends Error {
    constructor(message) {
        super(message);
        this.name = "ImagePdfError";
    }
}
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_CHANNELS = Object.freeze({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 });
const MAX_PNG_PIXELS = 8_388_608;
const MAX_PNG_DECODED_BYTES = 40 * 1024 * 1024;
/** 按文件头判断是不是 jpg 或 png。 */
export function isImage(head) {
    return (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
        || (head.length >= 8 && Buffer.from(head.subarray(0, 8)).equals(PNG_SIGNATURE));
}
/** jpg 或 png 的字节 → 单页 PDF 的字节。 */
export function imageToPdf(input) {
    const data = Buffer.from(input);
    if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
        return jpeg(data);
    if (data.length >= 8 && data.subarray(0, 8).equals(PNG_SIGNATURE))
        return png(data);
    throw new ImagePdfError("文件内容不是 jpg 或 png 图片");
}
function isSof(marker) {
    return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}
function jpeg(data) {
    let i = 2;
    while (i + 4 <= data.length) {
        if (data[i] !== 0xff)
            throw new ImagePdfError("JPEG 文件已损坏，请另存后再上传");
        const marker = data[i + 1];
        if (marker === 0xff) {
            i += 1;
            continue;
        }
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
            i += 2;
            continue;
        }
        const length = data.readUInt16BE(i + 2);
        if (isSof(marker)) {
            if (i + 10 > data.length)
                break;
            const bits = data[i + 4];
            const height = data.readUInt16BE(i + 5);
            const width = data.readUInt16BE(i + 7);
            const components = data[i + 9];
            if (bits !== 8)
                throw new ImagePdfError("这张 JPEG 是 12 位的，请另存为普通 JPEG、PNG 或 PDF 后再上传");
            const spaces = { 1: "/DeviceGray", 3: "/DeviceRGB", 4: "/DeviceCMYK" };
            if (!spaces[components] || width === 0 || height === 0)
                break;
            // 同 pdf-lib：Adobe 的 CMYK JPEG 是反相存的
            const extra = components === 4 ? " /Decode [1 0 1 0 1 0 1 0]" : "";
            const image = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${spaces[components]}`
                + ` /BitsPerComponent 8 /Filter /DCTDecode${extra}`;
            return documentOf(width, height, image, data, undefined);
        }
        i += 2 + length;
    }
    throw new ImagePdfError("读不出 JPEG 的尺寸，文件可能已损坏，请另存后再上传");
}
function png(data) {
    let pos = 8;
    let header;
    let palette = Buffer.alloc(0);
    let transparency;
    const idat = [];
    while (pos + 8 <= data.length) {
        const length = data.readUInt32BE(pos);
        const kind = data.toString("latin1", pos + 4, pos + 8);
        const body = data.subarray(pos + 8, pos + 8 + length);
        if (body.length !== length)
            throw new ImagePdfError("PNG 文件不完整，请另存后再上传");
        if (kind === "IHDR") {
            if (length !== 13 || header || body[10] !== 0 || body[11] !== 0)
                throw new ImagePdfError("PNG 文件头无效，请另存后再上传");
            header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
        }
        else if (kind === "PLTE")
            palette = body;
        else if (kind === "tRNS")
            transparency = body;
        else if (kind === "IDAT")
            idat.push(body);
        else if (kind === "IEND")
            break;
        pos += 12 + length;
    }
    if (!header || idat.length === 0)
        throw new ImagePdfError("PNG 文件不完整，请另存后再上传");
    const { width, height, depth, color, interlace } = header;
    if (PNG_CHANNELS[color] === undefined || width === 0 || height === 0 || (color === 3 && palette.length === 0)) {
        throw new ImagePdfError("读不出 PNG 的格式，文件可能已损坏，请另存后再上传");
    }
    if (interlace)
        throw new ImagePdfError("这张 PNG 是隔行扫描的，请另存为普通 PNG、JPEG 或 PDF 后再上传");
    if (depth === 16)
        throw new ImagePdfError("这张 PNG 是 16 位色深的，请另存为 8 位 PNG、JPEG 或 PDF 后再上传");
    const channels = PNG_CHANNELS[color];
    if (depth !== 8 && !(channels === 1 && [1, 2, 4].includes(depth)))
        throw new ImagePdfError("PNG 色深无效，请另存后再上传");
    if (width > MAX_PNG_PIXELS / height)
        throw new ImagePdfError("PNG 像素总数过大，请缩小图片后再上传");
    const stride = Math.ceil((width * channels * depth) / 8);
    const decodedLength = height * (stride + 1);
    if (!Number.isSafeInteger(decodedLength) || decodedLength > MAX_PNG_DECODED_BYTES)
        throw new ImagePdfError("PNG 解压后的图像数据过大，请缩小图片后再上传");
    const compressed = Buffer.concat(idat);
    if ((color === 0 || color === 2 || color === 3) && transparency === undefined) {
        // 没有透明度：压缩数据原样嵌入，PNG 的行过滤交给 PDF 的预测器（Predictor 15）
        const space = color === 3 ? paletteSpace(palette) : color === 0 ? "/DeviceGray" : "/DeviceRGB";
        const image = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${space}`
            + ` /BitsPerComponent ${depth} /Filter /FlateDecode`
            + ` /DecodeParms << /Predictor 15 /Colors ${channels} /BitsPerComponent ${depth} /Columns ${width} >>`;
        return documentOf(width, height, image, compressed, undefined);
    }
    let raw;
    try {
        raw = inflateSync(compressed, { maxOutputLength: decodedLength });
    }
    catch {
        throw new ImagePdfError("PNG 的图像数据已损坏，请另存后再上传");
    }
    if (raw.length !== decodedLength)
        throw new ImagePdfError("PNG 的图像数据不完整，请另存后再上传");
    const pixels = unfilter(raw, height, channels * depth, stride);
    const { rgb, alpha, gray } = splitAlpha(pixels, width, height, color, depth, palette, transparency, stride);
    const image = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${gray ? "/DeviceGray" : "/DeviceRGB"}`
        + " /BitsPerComponent 8 /Filter /FlateDecode";
    const mask = alpha.some((value) => value !== 255)
        ? {
            entries: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,
            data: deflateSync(alpha),
        }
        : undefined;
    return documentOf(width, height, image, deflateSync(rgb), mask);
}
function paletteSpace(palette) {
    const count = Math.floor(palette.length / 3);
    return `[/Indexed /DeviceRGB ${count - 1} <${palette.subarray(0, count * 3).toString("hex")}>]`;
}
/** PNG 的行过滤（None、Sub、Up、Average、Paeth）还原成各行的原始字节。 */
function unfilter(raw, height, bitsPerPixel, stride) {
    const unit = Math.max(1, Math.floor(bitsPerPixel / 8));
    // Removing each filter byte in place keeps the output behind the unread scanlines.
    const pixels = raw.subarray(0, height * stride);
    for (let y = 0; y < height; y++) {
        const sourceOffset = y * (stride + 1);
        const destinationOffset = y * stride;
        const kind = raw[sourceOffset];
        for (let i = 0; i < stride; i++) {
            const left = i >= unit ? pixels[destinationOffset + i - unit] : 0;
            const up = y > 0 ? pixels[destinationOffset - stride + i] : 0;
            const value = raw[sourceOffset + i + 1];
            if (kind === 1)
                pixels[destinationOffset + i] = (value + left) & 0xff;
            else if (kind === 2)
                pixels[destinationOffset + i] = (value + up) & 0xff;
            else if (kind === 3)
                pixels[destinationOffset + i] = (value + ((left + up) >> 1)) & 0xff;
            else if (kind === 4) {
                const corner = i >= unit && y > 0 ? pixels[destinationOffset - stride + i - unit] : 0;
                const estimate = left + up - corner;
                const pa = Math.abs(estimate - left);
                const pb = Math.abs(estimate - up);
                const pc = Math.abs(estimate - corner);
                pixels[destinationOffset + i] = (value + (pa <= pb && pa <= pc ? left : pb <= pc ? up : corner)) & 0xff;
            }
            else if (kind !== 0)
                throw new ImagePdfError("PNG 的图像数据已损坏，请另存后再上传");
            else
                pixels[destinationOffset + i] = value;
        }
    }
    return pixels;
}
/** Read one packed PNG sample at depths 1, 2, 4, or 8. */
function sample(row, index, depth) {
    if (depth === 8)
        return row[index];
    const perByte = 8 / depth;
    const mask = (1 << depth) - 1;
    return (row[Math.floor(index / perByte)] >> (8 - depth * ((index % perByte) + 1))) & mask;
}
/** Decoded packed pixels → preallocated color and alpha buffers. */
function splitAlpha(pixels, width, height, color, depth, palette, transparency, stride) {
    const gray = color === 0 || color === 4;
    const colorChannels = gray ? 1 : 3;
    const pixelCount = width * height;
    const rgb = Buffer.allocUnsafe(pixelCount * colorChannels);
    const alpha = Buffer.allocUnsafe(pixelCount);
    const channels = PNG_CHANNELS[color];
    const scale = Math.floor(255 / ((1 << depth) - 1));
    let key;
    if (transparency && color === 0 && transparency.length >= 2)
        key = [transparency.readUInt16BE(0)];
    else if (transparency && color === 2 && transparency.length >= 6) {
        key = [transparency.readUInt16BE(0), transparency.readUInt16BE(2), transparency.readUInt16BE(4)];
    }
    for (let y = 0; y < height; y++) {
        const row = pixels.subarray(y * stride, (y + 1) * stride);
        for (let x = 0; x < width; x++) {
            const pixelOffset = x * channels;
            const outputOffset = y * width + x;
            if (color === 3) {
                const index = sample(row, pixelOffset, depth);
                for (let c = 0; c < 3; c++)
                    rgb[outputOffset * 3 + c] = index * 3 + c < palette.length ? palette[index * 3 + c] : 0;
                alpha[outputOffset] = transparency && index < transparency.length ? transparency[index] : 255;
            }
            else if (color === 4 || color === 6) {
                rgb[outputOffset * colorChannels] = sample(row, pixelOffset, depth) * scale;
                if (color === 6) {
                    rgb[outputOffset * 3 + 1] = sample(row, pixelOffset + 1, depth) * scale;
                    rgb[outputOffset * 3 + 2] = sample(row, pixelOffset + 2, depth) * scale;
                }
                alpha[outputOffset] = sample(row, pixelOffset + channels - 1, depth);
            }
            else {
                let transparent = Boolean(key);
                for (let c = 0; c < channels; c++) {
                    const value = sample(row, pixelOffset + c, depth);
                    rgb[outputOffset * colorChannels + c] = value * scale;
                    if (key && value !== key[c])
                        transparent = false;
                }
                alpha[outputOffset] = transparent ? 0 : 255;
            }
        }
    }
    return { rgb, alpha, gray };
}
/** 一页的 PDF：页面 width × height 点，图片铺满（同 pdf-lib 的 addPage([w, h]) 加 drawImage）。 */
function documentOf(width, height, image, imageData, mask) {
    const content = Buffer.from(`q\n${width} 0 0 ${height} 0 0 cm\n/Im0 Do\nQ\n`, "latin1");
    const objects = [
        Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1"),
        Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "latin1"),
        Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`, "latin1"),
        stream(image + (mask ? " /SMask 6 0 R" : ""), imageData),
        stream("", content),
    ];
    if (mask)
        objects.push(stream(mask.entries, mask.data));
    const parts = [Buffer.from([...Buffer.from("%PDF-1.7\n%", "latin1"), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
    let length = parts[0].length;
    const offsets = [];
    objects.forEach((body, index) => {
        offsets.push(length);
        const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, "latin1"), body, Buffer.from("\nendobj\n", "latin1")]);
        parts.push(chunk);
        length += chunk.length;
    });
    const xref = length;
    let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets)
        tail += `${String(offset).padStart(10, "0")} 00000 n \n`;
    tail += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    parts.push(Buffer.from(tail, "latin1"));
    return Buffer.concat(parts);
}
function stream(entries, data) {
    const head = `<< ${entries}${entries ? " " : ""}/Length ${data.length} >>\nstream\n`;
    return Buffer.concat([Buffer.from(head, "latin1"), data, Buffer.from("\nendstream", "latin1")]);
}
//# sourceMappingURL=image-pdf.js.map