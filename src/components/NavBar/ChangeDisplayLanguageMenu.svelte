<script lang="ts">
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {I18n} from "../../scripts/I18n/I18n";
    import OptionsMenu from "../OptionsMenu.svelte";

    interface Props {
        clickEvent: MouseEvent,
    }

    let { clickEvent }: Props = $props();

    /**
     * Once the user picks a display language, we need to refresh the UI in order to reflect the changes
     */
    function refreshWelcomeScreen()
    {
        location.reload();
    }

    /**
     * Sets the display language in which Takma should be displayed.
     */
    async function setDisplayLanguage(language: string)
    {
        // If the save location for the save file hasn't been set yet. I.e. when the user opened Takma for the first time and is presented the ChooseSaveLocation screen. The user still has the ability to pick a display language.
        // Which is why this function will store the language preference temporarily in the browser's local storage if that is the case. Once a save location has been set, the language preference is saved to Takma's save file.
        if (localStorage.getItem("saveDirectoryPath") === null)
        {
            localStorage.setItem("displayLanguage", language);
        }
        else
        {
            await SaveLoadManager.getData().setDisplayLanguage(language);
            await SaveLoadManager.saveToDiskImmediately();
        }
    }

    const activeLanguage = I18n.getActiveLanguageCode();
    let menuItems = I18n.getLanguageOptions().map(lang => ({
        // Prefix with `lang-` so Croatian (`hr`) doesn't collide with OptionsMenu's `"hr"` divider sentinel.
        name: `lang-${lang.code}`,
        onClick: async () => { await setDisplayLanguage(lang.code); refreshWelcomeScreen(); },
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
