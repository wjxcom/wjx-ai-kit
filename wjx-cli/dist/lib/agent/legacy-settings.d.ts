type Fields = Record<string, unknown>;
export declare const LEGACY_SETTINGS_SECTIONS = "time,after_submit,data_push,url_params,partner_limits";
/** Map the supplied fields only; daily_windows is an array replacement, so retain unmentioned periods/endpoints. */
export declare function mapLegacySettings(input: Fields, current?: Fields): Fields;
export {};
