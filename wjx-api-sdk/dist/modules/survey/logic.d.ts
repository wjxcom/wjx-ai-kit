import type { SurveyDslJson } from "./types.js";
/** Validate the shared, native-backed logic grammar before any transport. */
export declare function prepareSurveyDslJson(value: unknown, mode?: "update" | "jsonl" | "patch"): SurveyDslJson | undefined;
/** Request native page nodes only when the logic addresses page identifiers. */
export declare function surveyLogicReadOptions(logic?: string): {
    get_page_cut?: true;
};
/** Check only a patch to the existing survey. A JSONL replacement can introduce new children. */
export declare function validateSurveyLogicTargets(logic: string, questions: unknown): void;
/** The Agent API can report a missing matrix child as a generic option error. */
export declare function surveyLogicMatrixHint(logic: string): string | undefined;
/** Only reference consumers may replace the choices/rows copied by the service. */
export declare function surveyLogicPreservesQuestionContent(logic: string | undefined, before: readonly Record<string, unknown>[], after: readonly Record<string, unknown>[]): boolean;
/** Compare the requested native effects with the complete XML projection. */
export declare function surveyLogicMatches(expected: string, actual: unknown, questions?: readonly Record<string, unknown>[]): boolean;
/** Prepare a single survey_content_edit batch for a title and whole-question visibility rules. */
export declare function prepareTitledLogicEdit(logic: string, title: string): Record<string, unknown>[];
