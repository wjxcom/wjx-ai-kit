#!/usr/bin/env node
// Create a separate, static result-page preview. Never resolve a file path from
// untrusted HTML: only the caller's explicit JSON map may name local images.
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MiB = 1024 * 1024;

function localPath(base, path) {
  if (typeof path !== "string" || !path.trim() || /^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:\/\/)/i.test(path))
    throw new Error("请指定本地文件，不能使用网络路径或网址。");
  return resolve(base, path);
}

function read(path, limit) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > limit) throw new Error("文件类型或大小不符合要求：" + path);
  return readFileSync(path);
}

function inlineImage(path) {
  const bytes = read(path, 10 * MiB);
  const head = bytes.toString("hex", 0, 12);
  const type = head.startsWith("89504e470d0a1a0a") ? "png" : head.startsWith("ffd8ff") ? "jpeg"
    : /^47494638(37|39)61/.test(head) ? "gif" : /^52494646.{8}57454250/.test(head) ? "webp" : null;
  if (!type) throw new Error("需要 PNG、JPEG、GIF 或 WebP 图片：" + path);
  return "data:image/" + type + ";base64," + bytes.toString("base64");
}

function preview(input, mapping, output) {
  const path = localPath(process.cwd(), output);
  if (!/\.html?$/i.test(path)) throw new Error("请指定新的 .html 文件作为预览副本。");
  const source = read(localPath(process.cwd(), input), 5 * MiB).toString("utf8").replace(/^\uFEFF/, "");
  const mapPath = localPath(process.cwd(), mapping);
  const files = JSON.parse(read(mapPath, MiB).toString("utf8").replace(/^\uFEFF/, ""));
  if (!files || typeof files !== "object" || Array.isArray(files)) throw new Error("图片映射应为 JSON 对象。");
  const missing = new Set();
  const cache = new Map();
  let embedded = 0, size = 0;
  function replaceImage(raw) {
    const key = raw.trim().replace(/&amp;/gi, "&");
    if (!key || /^(?:data:|#)/i.test(key)) return raw;
    if (!Object.hasOwn(files, key)) {
      missing.add(key.split(/[?#]/, 1)[0]);
      return "data:,";
    }
    const image = localPath(dirname(mapPath), files[key]);
    if (!cache.has(image)) cache.set(image, inlineImage(image));
    const uri = cache.get(image);
    size += uri.length;
    if (size > 50 * MiB) throw new Error("嵌入的图片合计超过 50 MB，请压缩后再试。");
    embedded++;
    return uri;
  }
  const css = value => value.replace(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^()'"]*))\s*\)/gi,
    (match, double, single, bare) => {
      const raw = double ?? single ?? bare;
      const uri = replaceImage(raw);
      return uri === raw ? match : "url(" + uri + ")";
    });

  // Static HTML only: handle img[src], inline styles and style blocks. A
  // restrictive CSP also disables event handlers and unresolved resources.
  const html = source.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<[a-z][\w:-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi, tag => {
    if (/^<(?:script|base|link|meta)\b/i.test(tag)) return "";
    if (tag.startsWith("<!--")) return tag;
    if (/^<style\b/i.test(tag)) return css(tag);
    const img = /^<img\b/i.test(tag);
    return tag.replace(/(\s+)([^\s<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g,
      (attr, space, name, double, single, bare) => {
        const key = name.toLowerCase();
        if (key === "srcset" || key.startsWith("on")) return "";
        if (key !== "style" && !(img && key === "src")) return attr;
        const value = double ?? single ?? bare;
        const translated = key === "style" ? css(value) : replaceImage(value);
        const quote = single !== undefined ? "'" : '"';
        return space + name + "=" + quote + translated + quote;
      });
  });
  const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  const header = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">';
  writeFileSync(path, header + html.replace(/^\s*<!doctype[^>]*>/i, ""), { flag: "wx", mode: 0o600 });
  return { path, embedded, missing: [...missing],
    ...(missing.size ? { warning: "存在未映射的资源。403 链接无法自动修复，请提供本地原图后生成新副本。" } : {}) };
}

try {
  if (process.argv.length !== 5) throw new Error("用法：node preview-result.mjs report.html images.json preview.html");
  console.log(JSON.stringify(preview(...process.argv.slice(2))));
} catch (error) {
  console.error(error.code === "EEXIST" ? "预览文件已存在，请另选文件名。" : error.message);
  process.exitCode = 1;
}
