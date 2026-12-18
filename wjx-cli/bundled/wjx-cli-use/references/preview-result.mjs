#!/usr/bin/env node
// Create a separate, static result-page preview. Never resolve a file path from
// untrusted HTML: only the caller's explicit JSON map may name local images.
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MiB = 1024 * 1024;
const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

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
  const header = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">';
  const page = header + html.replace(/^\s*<!doctype[^>]*>/i, "");
  writeFileSync(path, page, { flag: "wx", mode: 0o600 });
  return { page, result: { path, embedded, missing: [...missing],
    ...(missing.size ? { warning: "存在未映射的资源。403 链接无法自动修复，请提供本地原图后生成新副本。" } : {}) } };
}

// Serve only the generated snapshot, never the directory or a file selected by a URL.
async function serve(page) {
  const route = "/" + randomUUID();
  const server = createServer((req, res) => {
    if (req.headers.host !== "127.0.0.1:" + req.socket.localPort || req.url !== route ||
        (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8", "Content-Disposition": "inline",
      "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": policy + "; sandbox; frame-ancestors 'none'",
    });
    res.end(req.method === "HEAD" ? undefined : page);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const ttl = 15 * 60 * 1000;
  setTimeout(() => { server.close(); server.closeAllConnections(); }, ttl).unref();
  return { preview_url: "http://127.0.0.1:" + server.address().port + route, expires_at: new Date(Date.now() + ttl).toISOString() };
}

// Return the URL to the calling agent as soon as the listener is ready.
function startPreview(args) {
  return new Promise((resolve, reject) => {
    // Don't hold the author's working directory open on Windows.
    const paths = args.map(arg => localPath(process.cwd(), arg));
    const child = fork(new URL(import.meta.url), [...paths, "--serve-child"], {
      cwd: tmpdir(), detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    child.once("error", reject);
    child.once("exit", () => reject(new Error("本地预览未启动。")));
    child.once("message", message => {
      child.disconnect();
      child.unref();
      if (message.error) reject(new Error(message.error));
      else resolve(message);
    });
  });
}

const args = process.argv.slice(2);
const worker = args[3] === "--serve-child" && !!process.send;
try {
  if (args.length === 4 && args[3] === "--serve") {
    console.log(JSON.stringify(await startPreview(args.slice(0, 3))));
  } else if (args.length === 3 || worker) {
    const { page, result } = preview(...args);
    if (worker) {
      const link = await serve(page).catch(() => ({
        preview_url: pathToFileURL(result.path).href, notice: "本地服务不可用，请将文件网址复制到浏览器地址栏打开。",
      }));
      process.send({ ...result, ...link });
    } else console.log(JSON.stringify(result));
  } else throw new Error("用法：node preview-result.mjs report.html images.json preview.html [--serve]");
} catch (error) {
  const message = error.code === "EEXIST" ? "预览文件已存在，请另选文件名。" : error.message;
  if (worker) process.send({ error: message });
  else console.error(message);
  process.exitCode = 1;
}
