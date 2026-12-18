import { executeRuntimeAction } from "../lib/runtime/executor.js";
import { querySubAccounts, addSubAccount, modifySubAccount, deleteSubAccount, restoreSubAccount, } from "wjx-api-sdk";
import { strictInt, requireField, requireEnum, requirePositiveInt } from "../lib/command-helpers.js";
import { CliError } from "../lib/errors.js";
import { SUB_ACCOUNT_LOGIN_HINT } from "../lib/agent/credentials.js";
export function registerAccountCommands(program) {
    const account = program.command("account").description("子账号管理");
    // --- list ---
    account
        .command("list")
        .description("查询子账号。" + SUB_ACCOUNT_LOGIN_HINT)
        .option("--subuser <s>", "子账号用户名")
        .option("--name_like <s>", "名称模糊搜索")
        .option("--status <bool>", "true 查正常账号，false 查已删除账号；仅按角色或分组查询时默认 true")
        .option("--role <n>", "角色", strictInt)
        .option("--group <n>", "分组", strictInt)
        .option("--page_index <n>", "页码", strictInt)
        .option("--page_size <n>", "每页数量", strictInt)
        .option("--mobile <s>", "手机号")
        .action(async (_opts, cmd) => {
        await executeRuntimeAction(program, cmd, querySubAccounts, (m) => {
            if (m.status !== undefined && !["true", "false"].includes(String(m.status))) {
                throw new CliError("INPUT_ERROR", "--status 必须是 true 或 false");
            }
            if (m.page_index !== undefined)
                requirePositiveInt(m, "page_index");
            if (m.page_size !== undefined)
                requirePositiveInt(m, "page_size");
            if (m.role !== undefined)
                requireEnum(m, "role", [1, 2, 3, 4]);
            if (m.group !== undefined)
                requirePositiveInt(m, "group");
            return {
                subuser: m.subuser,
                name_like: m.name_like,
                status: m.status === undefined ? undefined : String(m.status) === "true",
                role: m.role,
                group: m.group,
                page_index: m.page_index,
                page_size: m.page_size,
                mobile: m.mobile,
            };
        });
    });
    // --- add ---
    account
        .command("add")
        .description("添加子账号")
        .option("--subuser <s>", "子账号用户名")
        .option("--password <s>", "密码")
        .option("--mobile <s>", "手机号")
        .option("--email <s>", "邮箱")
        .option("--role <n>", "角色", strictInt)
        .option("--group <n>", "分组", strictInt)
        .action(async (_opts, cmd) => {
        await executeRuntimeAction(program, cmd, addSubAccount, (m) => {
            requireField(m, "subuser");
            if (m.role !== undefined)
                requireEnum(m, "role", [1, 2, 3, 4]);
            if (m.group !== undefined)
                requirePositiveInt(m, "group");
            return {
                subuser: m.subuser,
                password: m.password,
                mobile: m.mobile,
                email: m.email,
                role: m.role,
                group: m.group,
            };
        });
    });
    // --- modify ---
    account
        .command("modify")
        .description("修改子账号（不支持修改密码，密码需通过问卷星后台修改）")
        .option("--subuser <s>", "子账号用户名")
        .option("--mobile <s>", "手机号")
        .option("--email <s>", "邮箱")
        .option("--role <n>", "角色", strictInt)
        .option("--group <n>", "分组", strictInt)
        .action(async (_opts, cmd) => {
        await executeRuntimeAction(program, cmd, modifySubAccount, (m) => {
            requireField(m, "subuser");
            if (m.role !== undefined)
                requireEnum(m, "role", [1, 2, 3, 4]);
            if (m.group !== undefined)
                requirePositiveInt(m, "group");
            return {
                subuser: m.subuser,
                mobile: m.mobile,
                email: m.email,
                role: m.role,
                group: m.group,
            };
        });
    });
    // --- delete ---
    account
        .command("delete")
        .description("删除子账号")
        .option("--subuser <s>", "子账号用户名")
        .action(async (_opts, cmd) => {
        await executeRuntimeAction(program, cmd, deleteSubAccount, (m) => {
            requireField(m, "subuser");
            return { subuser: m.subuser };
        });
    });
    // --- restore ---
    account
        .command("restore")
        .description("恢复子账号")
        .option("--subuser <s>", "子账号用户名")
        .option("--mobile <s>", "手机号")
        .option("--email <s>", "邮箱")
        .action(async (_opts, cmd) => {
        await executeRuntimeAction(program, cmd, restoreSubAccount, (m) => {
            requireField(m, "subuser");
            return {
                subuser: m.subuser,
                mobile: m.mobile,
                email: m.email,
            };
        });
    });
}
//# sourceMappingURL=account.js.map