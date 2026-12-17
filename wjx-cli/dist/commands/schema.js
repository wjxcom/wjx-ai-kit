import { schemaFor } from "../catalog/schema.js";
import { findAgentCommandBinding } from "../lib/agent/bindings.js";
import { expandSchemaRefs, findAgentOperation, loadBundledAgentManifest, operationInputSchema } from "../lib/agent/manifest.js";
import { CliError } from "../lib/errors.js";
import { executeRuntimeLocal } from "../lib/runtime/executor.js";
export function registerSchemaCommands(program) {
    program.command("schema").description("查看 OpenAPI 或智能体 API 的请求与响应结构").argument("[action]", "命令路径或 OpenAPI action id，例如 agent.survey.create").action(async (_action, _opts, command) => {
        await executeRuntimeLocal(program, command, async (_input, actionCommand) => {
            const action = actionCommand.args[0];
            if (action?.startsWith("agent.")) {
                const binding = findAgentCommandBinding(action);
                const manifest = loadBundledAgentManifest();
                const operation = binding && findAgentOperation(manifest, binding.operation);
                if (!operation)
                    throw new CliError("INPUT_ERROR", `没有对应智能体 API 操作的命令：${action}`);
                return {
                    ...operation,
                    command: action,
                    input_schema: operationInputSchema(operation, manifest),
                    output_schema: expandSchemaRefs(operation.output_schema, manifest.schemas),
                    data_schema: expandSchemaRefs(operation.data_schema, manifest.schemas),
                };
            }
            try {
                return action ? schemaFor(action) : { actions: (await import("../catalog/catalog.js")).CATALOG };
            }
            catch (error) {
                if (error instanceof Error && error.message.startsWith("Unknown catalog action:")) {
                    throw new CliError("INPUT_ERROR", error.message);
                }
                throw error;
            }
        });
    });
}
//# sourceMappingURL=schema.js.map