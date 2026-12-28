export type LanguageCode =
    | "ar"
    | "az"
    | "bg"
    | "bn"
    | "bs"
    | "cs"
    | "da"
    | "de"
    | "el"
    | "en"
    | "es"
    | "et"
    | "fa"
    | "fi"
    | "fr"
    | "hi"
    | "hr"
    | "id"
    | "is"
    | "it"
    | "ja"
    | "jv"
    | "ka"
    | "kk"
    | "ko"
    | "lt"
    | "lv"
    | "mn"
    | "mr"
    | "ms"
    | "nb"
    | "nl"
    | "pa"
    | "pl"
    | "pt"
    | "ro"
    | "ru"
    | "sk"
    | "sl"
    | "sr"
    | "sv"
    | "ta"
    | "te"
    | "th"
    | "tk"
    | "tl"
    | "tr"
    | "uk"
    | "ur"
    | "vi"
    | "yue"
    | "zh-CN"
    | "zh-TW";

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
    { code: "az", nativeName: "Azərbaycan dili", englishName: "Azerbaijani" },
    { code: "bg", nativeName: "Български", englishName: "Bulgarian" },
    { code: "bn", nativeName: "বাংলা", englishName: "Bengali" },
    { code: "bs", nativeName: "Bosanski", englishName: "Bosnian" },
    { code: "cs", nativeName: "Čeština", englishName: "Czech" },
    { code: "da", nativeName: "Dansk", englishName: "Danish" },
    { code: "de", nativeName: "Deutsch", englishName: "German" },
    { code: "el", nativeName: "Ελληνικά", englishName: "Greek" },
    { code: "en", nativeName: "English", englishName: "English" },
    { code: "es", nativeName: "Español", englishName: "Spanish" },
    { code: "et", nativeName: "Eesti", englishName: "Estonian" },
    { code: "fa", nativeName: "فارسی", englishName: "Persian" },
    { code: "fi", nativeName: "Suomi", englishName: "Finnish" },
    { code: "fr", nativeName: "Français", englishName: "French" },
    { code: "hi", nativeName: "हिन्दी", englishName: "Hindi" },
    { code: "hr", nativeName: "Hrvatski", englishName: "Croatian" },
    { code: "id", nativeName: "Bahasa Indonesia", englishName: "Indonesian" },
    { code: "is", nativeName: "Íslenska", englishName: "Icelandic" },
    { code: "it", nativeName: "Italiano", englishName: "Italian" },
    { code: "ja", nativeName: "日本語", englishName: "Japanese" },
    { code: "jv", nativeName: "Basa Jawa", englishName: "Javanese" },
    { code: "ka", nativeName: "ქართული", englishName: "Georgian" },
    { code: "kk", nativeName: "Қазақша", englishName: "Kazakh" },
    { code: "ko", nativeName: "한국어", englishName: "Korean" },
    { code: "lt", nativeName: "Lietuvių", englishName: "Lithuanian" },
    { code: "lv", nativeName: "Latviešu", englishName: "Latvian" },
    { code: "mn", nativeName: "Монгол", englishName: "Mongolian" },
    { code: "mr", nativeName: "मराठी", englishName: "Marathi" },
    { code: "ms", nativeName: "Bahasa Melayu", englishName: "Malay" },
    { code: "nb", nativeName: "Norsk bokmål", englishName: "Norwegian" },
    { code: "nl", nativeName: "Nederlands", englishName: "Dutch" },
    { code: "pa", nativeName: "ਪੰਜਾਬੀ", englishName: "Punjabi" },
    { code: "pl", nativeName: "Polski", englishName: "Polish" },
    { code: "pt", nativeName: "Português", englishName: "Portuguese" },
    { code: "ro", nativeName: "Română", englishName: "Romanian" },
    { code: "ru", nativeName: "Русский", englishName: "Russian" },
    { code: "sk", nativeName: "Slovenčina", englishName: "Slovak" },
    { code: "sl", nativeName: "Slovenščina", englishName: "Slovenian" },
    { code: "sr", nativeName: "Српски", englishName: "Serbian" },
    { code: "sv", nativeName: "Svenska", englishName: "Swedish" },
    { code: "ta", nativeName: "தமிழ்", englishName: "Tamil" },
    { code: "te", nativeName: "తెలుగు", englishName: "Telugu" },
    { code: "th", nativeName: "ไทย", englishName: "Thai" },
    { code: "tk", nativeName: "Türkmençe", englishName: "Turkmen" },
    { code: "tl", nativeName: "Tagalog", englishName: "Tagalog" },
    { code: "tr", nativeName: "Türkçe", englishName: "Turkish" },
    { code: "uk", nativeName: "Українська", englishName: "Ukrainian" },
    { code: "ur", nativeName: "اردو", englishName: "Urdu" },
    { code: "vi", nativeName: "Tiếng Việt", englishName: "Vietnamese" },
    { code: "yue", nativeName: "粵語", englishName: "Cantonese" },
    { code: "zh-CN", nativeName: "简体中文", englishName: "Chinese (Simplified)" },
    { code: "zh-TW", nativeName: "繁體中文", englishName: "Chinese (Traditional)" },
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
 * Normalizes a saved display language or browser BCP-47 locale (e.g. `"en-US"`, `"zh_TW"`)
 * into a supported `LanguageCode`, falling back to `"en"` when unsupported.
 */
export function resolveLanguageCode(rawLocale: string | null | undefined): LanguageCode
{
    if (!rawLocale) return "en";

    const normalized = rawLocale.trim().replace(/_/g, "-").toLowerCase();
    const exact = SUPPORTED_BY_LOWERCASE.get(normalized);
    if (exact) return exact;

    // Try progressively shorter BCP-47 prefixes (e.g. `en-US` -> `en`, `zh-CN-x-foo` -> `zh-CN`).
    const parts = normalized.split("-");
    for (let len = parts.length - 1; len >= 1; len--)
    {
        const prefix = parts.slice(0, len).join("-");
        const matched = SUPPORTED_BY_LOWERCASE.get(prefix);
        if (matched) return matched;
    }

    return "en";
}
