import type Translation from "./Translation";
import en from "./locales/en";
import {
    getLanguageMetadata,
    resolveLanguageCode,
    SUPPORTED_LANGUAGES,
    type LanguageCode,
} from "./Languages";
import {SaveLoadManager} from "../SaveLoad/SaveLoadManager";
import {warn} from "@tauri-apps/plugin-log";

export interface LanguageOption
{
    code: LanguageCode;
    label: string;
    searchTerms: string;
}

// Keep English statically imported as the guaranteed synchronous fallback (e.g. while the save file
// is still loading on startup or if a locale chunk fails to load), and lazy-load all other locales
// into separate Vite chunks so scaling to dozens of languages doesn't bloat the initial bundle.
const LOCALE_LOADERS: Record<LanguageCode, () => Promise<{ default: Translation }>> = {
    ar: () => import("./locales/ar"),
    az: () => import("./locales/az"),
    bg: () => import("./locales/bg"),
    bn: () => import("./locales/bn"),
    bs: () => import("./locales/bs"),
    cs: () => import("./locales/cs"),
    da: () => import("./locales/da"),
    de: () => import("./locales/de"),
    el: () => import("./locales/el"),
    en: async () => ({ default: en }),
    es: () => import("./locales/es"),
    et: () => import("./locales/et"),
    fa: () => import("./locales/fa"),
    fi: () => import("./locales/fi"),
    fr: () => import("./locales/fr"),
    hi: () => import("./locales/hi"),
    hr: () => import("./locales/hr"),
    id: () => import("./locales/id"),
    is: () => import("./locales/is"),
    it: () => import("./locales/it"),
    ja: () => import("./locales/ja"),
    jv: () => import("./locales/jv"),
    ka: () => import("./locales/ka"),
    kk: () => import("./locales/kk"),
    ko: () => import("./locales/ko"),
    lt: () => import("./locales/lt"),
    lv: () => import("./locales/lv"),
    mn: () => import("./locales/mn"),
    mr: () => import("./locales/mr"),
    ms: () => import("./locales/ms"),
    nb: () => import("./locales/nb"),
    nl: () => import("./locales/nl"),
    pa: () => import("./locales/pa"),
    pl: () => import("./locales/pl"),
    pt: () => import("./locales/pt"),
    ro: () => import("./locales/ro"),
    ru: () => import("./locales/ru"),
    sk: () => import("./locales/sk"),
    sl: () => import("./locales/sl"),
    sr: () => import("./locales/sr"),
    sv: () => import("./locales/sv"),
    ta: () => import("./locales/ta"),
    te: () => import("./locales/te"),
    th: () => import("./locales/th"),
    tk: () => import("./locales/tk"),
    tl: () => import("./locales/tl"),
    tr: () => import("./locales/tr"),
    uk: () => import("./locales/uk"),
    ur: () => import("./locales/ur"),
    vi: () => import("./locales/vi"),
    yue: () => import("./locales/yue"),
    "zh-CN": () => import("./locales/zh-CN"),
    "zh-TW": () => import("./locales/zh-TW"),
};

/**
 * This class handles anything and everything related to i18n
 */
export class I18n
{
    private static loadedTranslations: Map<LanguageCode, Translation> = new Map<LanguageCode, Translation>([
        ["en", en],
    ]);
    private static inFlightLoads: Map<LanguageCode, Promise<void>> = new Map();

    /**
     * Resolves and dynamically loads the translation chunk for `rawLocale` (defaulting to the
     * current display language from `SaveLoadManager`). Safe to call repeatedly; concurrent calls
     * for the same locale share a single in-flight import.
     */
    public static async loadLanguage(rawLocale?: string): Promise<LanguageCode>
    {
        const code = resolveLanguageCode(rawLocale ?? SaveLoadManager.getData().displayLanguage);
        if (this.loadedTranslations.has(code)) return code;

        let pending = this.inFlightLoads.get(code);
        if (!pending)
        {
            pending = LOCALE_LOADERS[code]()
                .then(module => {
                    this.loadedTranslations.set(code, module.default);
                })
                .catch(err => {
                    warn(`Failed to load translation chunk for "${code}", falling back to English: ${err}`);
                })
                .finally(() => {
                    this.inFlightLoads.delete(code);
                });
            this.inFlightLoads.set(code, pending);
        }

        await pending;
        return code;
    }

    /**
     * Returns the resolved canonical language code currently active in Takma.
     */
    public static getActiveLanguageCode(): LanguageCode
    {
        return resolveLanguageCode(SaveLoadManager.getData().displayLanguage);
    }

    private static getActiveTranslation(): { code: LanguageCode; translation: Translation }
    {
        const code = this.getActiveLanguageCode();
        const loaded = this.loadedTranslations.get(code);
        return loaded ? { code, translation: loaded } : { code: "en", translation: en };
    }

    /**
     * Returns the localized display name of `targetCode` in the currently active UI language
     * (falling back to English if missing).
     */
    public static getLanguageName(targetCode: LanguageCode): string
    {
        const { translation } = this.getActiveTranslation();
        return translation.languageNames?.[targetCode] ?? en.languageNames[targetCode] ?? targetCode;
    }

    /**
     * Returns all supported languages sorted alphabetically in the active UI language, formatted as
     * `LocalizedName (NativeName)` (or just `NativeName` when both are identical), along with
     * search terms covering the localized name, native name, English name, and code.
     */
    public static getLanguageOptions(): LanguageOption[]
    {
        const { code: activeCode } = this.getActiveTranslation();

        return SUPPORTED_LANGUAGES
            .map(lang => {
                const localizedName = this.getLanguageName(lang.code);
                const label = localizedName.toLowerCase() === lang.nativeName.toLowerCase()
                    ? lang.nativeName
                    : `${localizedName} (${lang.nativeName})`;
                const searchTerms = `${localizedName} ${lang.nativeName} ${lang.englishName} ${lang.code}`;
                return {
                    code: lang.code,
                    label,
                    searchTerms,
                };
            })
            .sort((a, b) => a.label.localeCompare(b.label, activeCode));
    }

    /**
     * Returns the formatted label (`LocalizedName (NativeName)`) for a single language code.
     */
    public static getLanguageLabel(code: LanguageCode): string
    {
        const meta = getLanguageMetadata(code);
        const localizedName = this.getLanguageName(code);
        return localizedName.toLowerCase() === meta.nativeName.toLowerCase()
            ? meta.nativeName
            : `${localizedName} (${meta.nativeName})`;
    }

    /**
     * This function returns the translation for a given key.
     * This function can also insert strings into a translation, if the translation is a string. The substrings of the form `$|xx|$` with x a number in the translation string get replaced with the string(s) to be inserted into the translation. An example: exampleKey:"hello $|00|$" -> t("exampleKey", "name") -> "hello name"
     * @param key gets the translation for this key
     * @param wordsToInsert the strings passed to this variable will be inserted into the translation in the order that they were passed to the function.
     * @return Can return any type, most often a string but an object is also possible for example. To see all the types that can be returned check the interface defined in Translation.ts
     */
    public static t(key: keyof Translation, ...wordsToInsert: string[]): any
    {
        const { code: displayLanguage, translation: activeBundle } = this.getActiveTranslation();

        let translation = activeBundle[key] ?? en[key] ?? `Translation not found for ${key}`;

        if (!activeBundle[key])
        {
            warn(`Translation for "${displayLanguage}:${key}" couldn't be found`);
        }

        for (let i = 0; i < wordsToInsert.length; i++)
        {
            if (typeof translation === "string")
            {
                translation = translation.replace("$|" + (i + "").padStart(2, "0") + "|$", wordsToInsert[i]);
            }
        }

        return translation;
    }
}
