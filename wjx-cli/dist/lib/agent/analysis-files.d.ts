import { type AgentExecuteOptions } from "./client.js";
import type { AgentEnvelope } from "./envelope.js";
import type { AgentManifest } from "./manifest.js";
export declare function analysisFilesDisplay(envelope: AgentEnvelope, values: Record<string, unknown>, _manifest: AgentManifest, options: AgentExecuteOptions): Promise<AgentEnvelope>;
