import { type AgentExecuteOptions } from "./client.js";
import type { AgentEnvelope } from "./envelope.js";
import { type AgentManifest } from "./manifest.js";
type Fields = Record<string, unknown>;
export declare function homepageDisplay(envelope: AgentEnvelope, values: Fields, manifest: AgentManifest, options: AgentExecuteOptions): Promise<AgentEnvelope>;
export declare function homepageVersionsDisplay(envelope: AgentEnvelope): Promise<AgentEnvelope>;
export declare function themesDisplay(envelope: AgentEnvelope): Promise<AgentEnvelope>;
export declare function appearanceDisplay(envelope: AgentEnvelope): Promise<AgentEnvelope>;
export {};
