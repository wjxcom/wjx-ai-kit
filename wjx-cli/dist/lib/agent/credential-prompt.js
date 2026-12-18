import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { personalAccessTokenProblem } from "./credentials.js";
/** Readline still handles editing, CRLF and bracketed paste. Never forward secret input to the terminal. */
export function createCredentialPrompt(input = process.stdin, display = process.stderr) {
    let visible = false;
    const output = new Writable({
        write(chunk, encoding, done) {
            if (visible)
                display.write(chunk, encoding, done);
            else
                done();
        },
    });
    const rl = createInterface({ input, output, terminal: true, historySize: 0 });
    async function secret(label) {
        display.write(label);
        let masked = false;
        const feedback = (_text, key) => {
            if (key?.name === "return" || key?.name === "enter")
                return;
            const filled = rl.line.length > 0;
            if (filled !== masked)
                display.write(filled ? "****" : "\b\b\b\b    \b\b\b\b");
            masked = filled;
        };
        input.on("keypress", feedback);
        try {
            return (await rl.question("")).trim();
        }
        finally {
            input.off("keypress", feedback);
            display.write("\n");
        }
    }
    async function personalToken(allowSkip = false) {
        display.write("请只粘贴个人访问令牌原文，出现 **** 后按回车。Windows 终端可以用 Ctrl+Shift+V 粘贴。\n");
        for (;;) {
            const token = await secret(allowSkip ? "个人访问令牌（回车跳过）> " : "个人访问令牌 > ");
            if (!token && allowSkip)
                return "";
            const problem = token ? personalAccessTokenProblem(token) : "没有收到输入";
            if (!problem)
                return token;
            display.write(`${problem}，请重新粘贴完整令牌，或按 Ctrl+C 退出。\n`);
        }
    }
    return {
        personalToken, secret,
        async question(label) {
            visible = true;
            try {
                return await rl.question(label);
            }
            finally {
                visible = false;
            }
        },
        close: () => rl.close(),
    };
}
//# sourceMappingURL=credential-prompt.js.map