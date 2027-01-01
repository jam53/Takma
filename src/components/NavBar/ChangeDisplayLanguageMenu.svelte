<script lang="ts">
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {I18n} from "../../scripts/I18n/I18n";
    import {i18nVersion} from "../../scripts/Stores.svelte.js";
    import OptionsMenu from "../OptionsMenu.svelte";

    interface Props {
        clickEvent: MouseEvent,
    }

    let { clickEvent }: Props = $props();

    /**
     * Sets the display language in memory and persists it in localStorage so the UI updates
     * immediately without reloading the page (which would discard any in-memory edits).
     */
    async function setDisplayLanguage(language: string)
    {
        localStorage.setItem("displayLanguage", language);
        await SaveLoadManager.getData().setDisplayLanguage(language);
        await I18n.loadLanguage(language);
        i18nVersion.value++;
    }

    const activeLanguage = I18n.getActiveLanguageCode();
    let menuItems = I18n.getLanguageOptions().map(lang => ({
        // Prefix with `lang-` so Croatian (`hr`) doesn't collide with OptionsMenu's `"hr"` divider sentinel.
        name: `lang-${lang.code}`,
        onClick: async () => { await setDisplayLanguage(lang.code); },
        displayText: lang.label,
        searchTerms: lang.searchTerms,
        selected: lang.code === activeLanguage,
        svg: "",
    }));
</script>

<OptionsMenu
        {clickEvent}
        logMessage={"Opening change display language menu"}
        {menuItems}
        searchable={true}
/>
