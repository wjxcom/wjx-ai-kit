import { findCatalogEntry } from "./catalog.js";
import { getCommandMetadata } from "../lib/command-metadata.js";
export function schemaFor(query) {
    const entry = findCatalogEntry(query);
    if (!entry)
        throw new Error(`Unknown catalog action: ${query}`);
    const { replacedBy } = getCommandMetadata(entry.command ?? entry.id);
    return { id: entry.id, command: entry.command, service: entry.service, action: entry.action, input: entry.input, response: entry.response ?? {}, risk: entry.risk, identities: entry.identities, pagination: entry.pagination ?? null, ...(replacedBy ? { replacedBy } : {}) };
}
//# sourceMappingURL=schema.js.map