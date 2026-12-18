import { executeAgentOperation } from "./client.js";
import { findAgentOperation } from "./manifest.js";
function record(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
}
function text(value) {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
// The editor's label is authoritative. Restoring an old version updates its
// publication time, so neither the opaque version_id nor updated_at is a label.
function label(version) {
    const name = text(version.label);
    if (name)
        return name;
    const date = text(version.published_at);
    if (!date || !/(Z|[+-]\d\d:\d\d)$/.test(date) || !Number.isFinite(Date.parse(date)))
        return undefined;
    return new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0, 19).replaceAll("-", ".").replace("T", " ");
}
function currentVersion(data) {
    if (data.current_is_draft === true || (data.current_version_id === null && data.status === "draft"))
        return "草稿（未发布）";
    const id = text(data.current_version_id);
    const versions = Array.isArray(data.versions) ? data.versions : [data.version];
    const current = versions.filter(record).filter(v => v.is_current === true && (!id || v.version_id === id));
    return current.length === 1 ? label(current[0]) : undefined;
}
export async function homepageDisplay(envelope, values, manifest, options) {
    const data = envelope.data;
    if (!envelope.ok || !record(data) || "homepage_display" in envelope)
        return envelope;
    const selected = record(data.version) ? label(data.version) : undefined;
    let current = text(data.current_version_label) ?? currentVersion(data);
    const versions = findAgentOperation(manifest, "ai_homepage_versions");
    if (!current && text(data.current_version_id) && text(data.survey_id) && values.survey_id === data.survey_id && versions?.method === "GET") {
        // A normal homepage read often includes only current_version_id. One
        // bounded read of the index can supply the matching display label.
        try {
            const { envelope: index } = await executeAgentOperation(versions, { survey_id: values.survey_id }, {
                ...options, maxRetries: 0, timeoutMs: Math.min(options.timeoutMs ?? 4000, 4000),
            });
            if (index.ok && record(index.data) && index.data.survey_id === data.survey_id &&
                index.data.current_version_id === data.current_version_id && index.data.current_is_draft !== true) {
                current = currentVersion(index.data);
            }
        }
        catch { /* A failed label lookup must not discard the requested page. */ }
    }
    return { ...envelope, homepage_display: {
            当前版本: current ?? "未核实（请查看主页版本列表）",
            ...(selected ? { 本次读取版本: selected } : {}),
        } };
}
export async function homepageVersionsDisplay(envelope) {
    const data = envelope.data;
    if (!envelope.ok || !record(data) || !Array.isArray(data.versions) || "homepage_display" in envelope)
        return envelope;
    return { ...envelope, homepage_display: {
            当前版本: currentVersion(data) ?? "未核实",
            rows: data.versions.filter(record).map(version => ({
                版本: label(version) ?? "未返回",
                ...(version.published_at != null ? { 发布时间: version.published_at } : {}),
                状态: version.is_current === true ? (data.status === "collecting" ? "当前线上版本" : "当前登记版本")
                    : version.is_current === false ? "历史版本" : "未核实",
                ...(version.html_length != null ? { 页面大小: version.html_length } : {}),
            })),
        } };
}
export async function surveyListDisplay(envelope) {
    const data = envelope.data;
    if (!envelope.ok || !record(data) || !Array.isArray(data.items) || "survey_display" in envelope)
        return envelope;
    return { ...envelope, survey_display: {
            rows: data.items.filter(record).map(item => ({
                问卷ID: item.survey_id ?? "未返回",
                ...(item.title != null ? { 标题: item.title } : {}),
                ...(item.status != null ? { 状态: item.status } : {}),
                ...(item.response_count != null ? { 答卷数: item.response_count } : {}),
            })),
        } };
}
export async function themesDisplay(envelope) {
    const data = envelope.data;
    if (!envelope.ok || !record(data) || !Array.isArray(data.themes) || "themes_display" in envelope)
        return envelope;
    return { ...envelope, themes_display: {
            rows: data.themes.filter(record).map(theme => ({
                ...(theme.theme_id != null ? { 主题ID: theme.theme_id } : {}),
                ...(theme.name != null ? { 名称: theme.name } : {}),
                所属问卷ID: theme.survey_id || "未关联",
                ...(theme.created_at != null ? { 创建时间: theme.created_at } : {}),
            })),
        } };
}
const appearanceImages = {
    mobile_header_logo: "手机页眉 Logo", pc_header_logo: "电脑页眉 Logo",
    cover_image: "手机封面", background_image: "背景图",
};
const reviewNames = new Map([
    ["pending", "待审核"], ["approved", "已通过"], ["rejected", "未通过"], ["none", "无审核记录"],
]);
export async function appearanceDisplay(envelope) {
    const data = envelope.data;
    if (!envelope.ok || !record(data) || "appearance_display" in envelope)
        return envelope;
    const ai = record(data.ai_theme) ? data.ai_theme : undefined;
    const name = ai && record(ai.theme) ? text(ai.theme.name) : undefined;
    const theme = ai?.current_appearance === "official" ? "官方主题"
        : ai?.current_appearance === "ai_theme" ? (name ? `AI 主题「${name}」` : "AI 主题") : undefined;
    if (!record(data.appearance) && !theme)
        return envelope;
    const appearance = record(data.appearance) ? data.appearance : {};
    const review = record(appearance.review) ? appearance.review : {};
    const fields = { ...appearanceImages };
    // The v1 image block can retain head images even when the introduction is
    // disabled. Only an explicit switch can establish which devices use it.
    const mode = appearance.cover_switch;
    if (mode === 1 || mode === 2)
        fields.cover_head_image_mobile = "说明页手机头图";
    if (mode === 1 || mode === 3)
        fields.cover_head_image_pc = "说明页电脑头图";
    const rows = [];
    for (const [field, label] of Object.entries(fields)) {
        if (appearance.show_header_logo === false && field.endsWith("_header_logo"))
            continue;
        const image = text(appearance[field]);
        const fromTheme = field === "cover_image" && appearance.cover_source === "theme";
        if (!image && !fromTheme)
            continue;
        if (field === "cover_image" && appearance.cover_source === "none")
            continue;
        rows.push({
            项目: label,
            设置: fromTheme ? "使用主题封面" : "已配置图片",
            ...(!fromTheme ? { 审核状态: reviewNames.get(String(review[field])) ?? "未返回" } : {}),
        });
    }
    const note = text(appearance.note);
    return { ...envelope, appearance_display: {
            ...(theme ? { 当前主题: theme } : {}),
            ...(typeof appearance.show_header_logo === "boolean" ? { 显示页眉Logo: appearance.show_header_logo ? "开启" : "关闭" } : {}),
            rows,
            ...(note ? { 说明: note } : {}),
            展示提示: "只概述已确认的主题和配置，省略未列出的图片项。空值不能说明页面无图，实际效果以答题预览为准。",
        } };
}
//# sourceMappingURL=survey-display.js.map