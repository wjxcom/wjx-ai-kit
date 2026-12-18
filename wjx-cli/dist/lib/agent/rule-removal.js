import { CliError } from "../errors.js";
// 只接受完整且能通过内容编辑接口精确清除的规则。不会把 delete 发送给 DSL 接口。
function removal(statement) {
    // Agent logic reads normalize an option jump into an "if ... then jump"
    // row. Accept that exact round-tripped form and clear only the same option.
    const condition = /^if "([1-9]\d*)::([1-9]\d*)" then /.exec(statement);
    const action = condition ? statement.slice(condition[0].length) : statement;
    const jump = /^(?:jump|branch) from "([1-9]\d*)"(?: (?:option|item) "(?:\1::(?:item:)?)?([1-9]\d*)")? to "(?:[1-9]\d*|END)"(?: raw "-1")?;$/.exec(action);
    if (jump && (!condition || (condition[1] === jump[1] && condition[2] === jump[2]))) {
        const index = Number(jump[1]);
        return jump[2] ? { op: "update_option", index, option: Number(jump[2]), set: { jump: null } }
            : { op: "update", index, set: { jump: null } };
    }
    const ref = /^reference options from "[1-9]\d*" to "([1-9]\d*)";$/.exec(statement);
    if (ref)
        return { op: "update", index: Number(ref[1]), set: { options_from: null } };
    const random = /^random (options|rows) on "([1-9]\d*)"(?: raw "(?:true|[1-9]\d*)")?;$/.exec(statement);
    if (random)
        return { op: "update", index: Number(random[2]), set: { random: { [random[1]]: null } } };
    throw new CliError("INPUT_ERROR", "delete 只支持题目或单选项跳转、选项引用、选项随机和矩阵行随机。其他规则请在网页编辑器处理。");
}
export function parseRuleRemovals(logic) {
    if (typeof logic !== "string" || !/^\s*logic\s*\{\s*delete\b/.test(logic))
        return undefined;
    const match = /^\s*logic\s*\{([^{}]+)\}\s*;\s*$/.exec(logic);
    if (!match || logic.length > 20000 || !match[1].trimEnd().endsWith(";")) {
        throw new CliError("INPUT_ERROR", "删除时请使用完整的 logic { delete ...; }; 模块");
    }
    const statements = match[1].trim().slice(0, -1).split(";").map(line => {
        const entry = /^delete\s+(.+)$/s.exec(line.trim());
        if (!entry)
            throw new CliError("INPUT_ERROR", "删除规则不能和新增、修改规则同时提交");
        const statement = entry[1].trim().replace(/\s+/g, " ") + ";";
        removal(statement);
        return statement;
    });
    if (statements.length > 50 || new Set(statements).size !== statements.length) {
        throw new CliError("INPUT_ERROR", "一次最多删除 50 条规则，不能重复指定同一规则");
    }
    return statements;
}
// 查询结果每条规则占一行。按整行比较，防止删除已被其他人改动的规则。
function savedRules(data) {
    const body = typeof data.logic === "string" && /^\s*logic\s*\{([\s\S]*)\}\s*;\s*$/.exec(data.logic);
    if (!body || data.projection_complete !== true)
        throw new CliError("API_ERROR", "无法完整读回问卷逻辑");
    return body[1].split(/\r?\n/).map(line => line.trim()).filter(Boolean).sort();
}
export function removalPlan(statements, before) {
    const remaining = before ? savedRules(before) : [];
    if (before) {
        for (const statement of statements) {
            const index = remaining.indexOf(statement);
            if (index < 0 || index !== remaining.lastIndexOf(statement)) {
                throw new CliError("INPUT_ERROR", "待删除的规则已变化、不存在或不唯一。请从 wjx agent survey logic get 重新复制完整语句。");
            }
            remaining.splice(index, 1);
        }
    }
    return {
        operations: statements.map(removal),
        matches(after) {
            const saved = savedRules(after);
            return remaining.length === saved.length && remaining.every((rule, i) => saved[i] === rule);
        },
    };
}
//# sourceMappingURL=rule-removal.js.map