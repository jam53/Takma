export type LanguageCode =
    | "ar"
    | "de"
    | "en"
    | "es"
    | "et"
    | "fr"
    | "hi"
    | "id"
    | "ja"
    | "ko"
    | "nl"
    | "pt"
    | "ru"
    | "tr"
    | "zh";

export interface LanguageMetadata
{
    code: LanguageCode;
    // The language's name written in the language itself. Stored once here instead of being
    // duplicated across every locale file as `xxInXx` keys.
    nativeName: string;
    // Included as a fallback search term so users can always find their language in the search bar
    // by typing its English name regardless of which UI language is currently active.
    englishName: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageMetadata[] = [
    { code: "ar", nativeName: "العربية", englishName: "Arabic" },
    { code: "de", nativeName: "Deutsch", englishName: "German" },
    { code: "en", nativeName: "English", englishName: "English" },
    { code: "es", nativeName: "Español", englishName: "Spanish" },
    { code: "et", nativeName: "Eesti", englishName: "Estonian" },
    { code: "fr", nativeName: "Français", englishName: "French" },
    { code: "hi", nativeName: "हिन्दी", englishName: "Hindi" },
    { code: "id", nativeName: "Bahasa Indonesia", englishName: "Indonesian" },
    { code: "ja", nativeName: "日本語", englishName: "Japanese" },
    { code: "ko", nativeName: "한국어", englishName: "Korean" },
    { code: "nl", nativeName: "Nederlands", englishName: "Dutch" },
    { code: "pt", nativeName: "Português", englishName: "Portuguese" },
    { code: "ru", nativeName: "Русский", englishName: "Russian" },
    { code: "tr", nativeName: "Türkçe", englishName: "Turkish" },
    { code: "zh", nativeName: "简体中文", englishName: "Chinese" },
];

const SUPPORTED_BY_LOWERCASE = new Map<string, LanguageCode>(
    SUPPORTED_LANGUAGES.map(lang => [lang.code.toLowerCase(), lang.code])
);

const METADATA_BY_CODE = new Map<LanguageCode, LanguageMetadata>(
    SUPPORTED_LANGUAGES.map(lang => [lang.code, lang])
);

export function getLanguageMetadata(code: LanguageCode): LanguageMetadata
{
    return METADATA_BY_CODE.get(code)!;
}

/**
 * Normalizes a saved display language or browser BCP-47 locale (e.g. `"en-US"`, `"nl_NL"`)
 * into a supported `LanguageCode`, falling back to `"en"` when unsupported.
 */
export function resolveLanguageCode(rawLocale: string | null | undefined): LanguageCode
{
    if (!rawLocale) return "en";

    const normalized = rawLocale.trim().replace(/_/g, "-").toLowerCase();
    const exact = SUPPORTED_BY_LOWERCASE.get(normalized);
    if (exact) return exact;

    // Try progressively shorter BCP-47 prefixes (e.g. `zh-Hans-CN` -> `zh-Hans` -> `zh`, `en-US` -> `en`).
    const parts = normalized.split("-");
    for (let len = parts.length - 1; len >= 1; len--)
    {
        const prefix = parts.slice(0, len).join("-");
        const matched = SUPPORTED_BY_LOWERCASE.get(prefix);
        if (matched) return matched;
    }

    return "en";
}
