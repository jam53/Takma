<script lang="ts">
    import {I18n} from "../../scripts/I18n/I18n";
    import PopupWindow from "../PopupWindow.svelte";
    import {SaveLoadManager, type LoadSaveFileOptions} from "../../scripts/SaveLoad/SaveLoadManager";
    import {getCachedSaveFile, type CachedSaveFile} from "../../scripts/SaveLoad/WebSaveCache";
    import {isSaveLocationSet, selectedBoardId, selectedCardId} from "../../scripts/Stores.svelte.js";
    import {mount, onMount} from "svelte";
    import {fade, fly} from "svelte/transition";

    interface BeforeInstallPromptEvent extends Event {
        prompt(): Promise<void>;
    }

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let cachedSave = $state<CachedSaveFile | null>(null);
    let installPWAPrompt = $state<BeforeInstallPromptEvent | undefined>(undefined);

    onMount(() => {
        void getCachedSaveFile().then(entry => {
            cachedSave = entry;
        });

        const handleInstallPrompt = (e: Event) => {
            e.preventDefault(); // Prevents the default mini-infobar so we can show our own install banner
            installPWAPrompt = e as BeforeInstallPromptEvent;
        };
        window.addEventListener("beforeinstallprompt", handleInstallPrompt);
        return () => window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
    });

    async function openLoadedWorkspace(fileContents: string, options?: LoadSaveFileOptions)
    {
        const loaded = await SaveLoadManager.loadSaveFile(fileContents, options);
        if (!loaded) return;

        selectedCardId.value = "";
        selectedBoardId.value = "";
        if (window.location.search || window.location.pathname !== "/")
        {
            window.history.replaceState(null, "", "/");
        }
        document.body.style.backgroundImage = "";
        document.body.style.backgroundColor = "var(--background-color)";
        isSaveLocationSet.value = true;
    }

    async function handleContinueFromCache()
    {
        if (!cachedSave) return;
        await openLoadedWorkspace(cachedSave.content);
    }

    async function handleTryLiveDemo()
    {
        await SaveLoadManager.loadDemo();
        selectedCardId.value = "";
        selectedBoardId.value = "";
        window.history.replaceState(null, "", "/?demo");
        document.body.style.backgroundImage = "";
        document.body.style.backgroundColor = "var(--background-color)";
        isSaveLocationSet.value = true;
    }

    async function handleURLSelection()
    {
        const popup = mount(PopupWindow, {
            props: {
                title: I18n.t("enterURL"),
                description: I18n.t("loadTakmaJsonFromOnlineSource"),
                inputValue: localStorage.getItem("savefileURL") ?? "",
                buttonType: "input",
            },
            target: document.body,
            intro: true,
        });

        if (await popup.getAnswer() === true)
        {
            const savefileURL = (await popup.getInputFieldAnswer()).trim();
            if (!savefileURL) return;

            try
            {
                const response = await fetch(savefileURL);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const text = await response.text();
                localStorage.setItem("savefileURL", savefileURL);
                const filename = savefileURL.split("?")[0].getFilename() || "Takma.json";
                await openLoadedWorkspace(text, {
                    cacheMeta: {source: "url", fileName: filename, sourceUrl: savefileURL},
                });
            }
            catch
            {
                const errorPopup = mount(PopupWindow, {
                    props: {description: I18n.t("failedToFetchSaveFileFromUrl"), buttonType: "ok"},
                    target: document.body,
                    intro: true,
                });
                await errorPopup.getAnswer();
            }
        }
    }

    async function handleFileSelection(e: Event)
    {
        const input = e.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;

        const text = await file.text();
        // Reset input value so selecting the same file again after fixing it still triggers `onchange`.
        input.value = "";
        await openLoadedWorkspace(text, {
            cacheMeta: {source: "file", fileName: file.name || "Takma.json"},
        });
    }

    function formatCachedTimestamp(timestamp: number): string
    {
        return new Date(timestamp).toLocaleString(I18n.getActiveLanguageCode(), {
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
    }

    async function openLicensePopup()
    {
        try
        {
            const response = await fetch("/LICENSE.txt");
            const text = await response.text();
            mount(PopupWindow, {
                props: {title: I18n.t("licenseAgreement").capitalizeFirstLetter(), description: text, buttonType: "ok"},
                target: document.body,
                intro: true,
            });
        }
        catch
        {
            // Ignore if license text cannot be fetched
        }
    }
</script>

<div class="container">
    <h1 class="title" in:fly|global={{y: reduceMotion ? 0 : 12, duration: reduceMotion ? 0 : 280}}>
        {I18n.t("welcomeToTakmaWebPreview")}
    </h1>
    <div class="bottom">
        <div class="description" in:fade|global={{duration: reduceMotion ? 0 : 240}}>
            <pre>{@html I18n.t("thisIsALimitedDemo", "<a href='https://jam54.com/download.html' target='_blank' rel='noopener noreferrer'>Jam54 Launcher</a>", "<a href='https://github.com/jam53/Takma/releases/latest' target='_blank' rel='noopener noreferrer'>GitHub</a>")}</pre>
        </div>
        {#if installPWAPrompt}
            <div class="description descriptionClickable" onclick={() => installPWAPrompt?.prompt()}>
                <pre>{I18n.t("takmaPWAExplanation")}</pre>
            </div>
        {/if}
        <div class="optionsHolder">
            {#if cachedSave}
                <div class="optionWrapper" in:fly|global={{y: reduceMotion ? 0 : 12, duration: reduceMotion ? 0 : 280, delay: reduceMotion ? 0 : 40}}>
                    <span class="defaultTag">
                        {I18n.t("default")}
                    </span>
                    <div class="option optionHighlighted" onclick={handleContinueFromCache}>
                        <h1>
                            {I18n.t("continueFromLastSaveFile")}
                        </h1>
                        <p>
                            {I18n.t("continueFromLastSaveFileDescription", cachedSave.fileName || "Takma.json")}
                        </p>
                        <p class="cachedMeta">
                            {I18n.t("lastLoadedOn", formatCachedTimestamp(cachedSave.savedAt))}
                        </p>
                    </div>
                </div>
            {/if}
            <div class="optionWrapper" in:fly|global={{y: reduceMotion ? 0 : 12, duration: reduceMotion ? 0 : 280, delay: reduceMotion ? 0 : 80}}>
                <span class="defaultTag" style={cachedSave ? "visibility: hidden" : ""}>
                    {I18n.t("default")}
                </span>
                <div class="option" onclick={handleTryLiveDemo}>
                    <h1>
                        {I18n.t("tryLiveDemo")}
                    </h1>
                    <p>
                        {I18n.t("tryLiveDemoDescription")}
                    </p>
                </div>
            </div>
            <div class="optionWrapper" in:fly|global={{y: reduceMotion ? 0 : 12, duration: reduceMotion ? 0 : 280, delay: reduceMotion ? 0 : 110}}>
                <span class="defaultTag" style="visibility: hidden">
                    {I18n.t("default")}
                </span>
                <label for="file-upload">
                    <input id="file-upload" type="file" accept=".json,application/json" onchange={handleFileSelection}/>
                    <div class="option">
                        <h1>
                            {I18n.t("selectFile")}
                        </h1>
                        <p>
                            {I18n.t("uploadLocalTakmaJson")}
                        </p>
                    </div>
                </label>
            </div>
            <div class="optionWrapper" in:fly|global={{y: reduceMotion ? 0 : 12, duration: reduceMotion ? 0 : 280, delay: reduceMotion ? 0 : 140}}>
                <span class="defaultTag" style="visibility: hidden">
                    {I18n.t("default")}
                </span>
                <div class="option" onclick={handleURLSelection}>
                    <h1>
                        {I18n.t("enterURL")}
                    </h1>
                    <p>
                        {I18n.t("loadTakmaJsonFromOnlineSource")}
                    </p>
                </div>
            </div>
        </div>
        <div class="licenseAgreement">
            <span>
                {I18n.t("acceptTermsAndConditions")}<a onclick={openLicensePopup}>{I18n.t("licenseAgreement")}</a>
            </span>
        </div>
    </div>
</div>

<style>
    .container {
        display: flex;
        flex-flow: column;
        gap: 1em;

        flex: 1;
        min-height: 0;
        margin-top: 0.5em;
        overflow-y: auto;
    }

    .title {
        text-align: center;
        font-size: clamp(2rem, 4vw, 3rem);
        color: white;
        margin: 0.25em 1em 0 1em;
    }

    .optionsHolder {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        column-gap: 2.25em;
        row-gap: 1.5em;
        align-items: stretch;
        margin: 0.5em 1.5em 1em 1.5em;
        color: white;
    }

    .optionWrapper {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
    }

    .defaultTag {
        display: inline-block;
        color: var(--accent);
        text-transform: uppercase;
        font-size: small;
        font-weight: 600;
        background-color: white;
        padding: 0.35em 0.6em;
        border-radius: 0.5em;
        position: relative;
        top: -0.5em;
        transition: 0.4s;
    }

    .option {
        border: 3px solid white;
        border-radius: 1em;
        width: 17.5em;
        max-width: calc(100vw - 3em);
        min-height: 13.5em;
        padding: 1.1em;
        box-sizing: border-box;
        overflow-y: auto;
        backdrop-filter: blur(10px);
        display: flex;
        flex-direction: column;

        /* needed for firefox to have a valid output */
        --transparency: 100%;
        /**/
        transition: --transparency 0.4s, border-color 0.4s, box-shadow 0.4s;
        background: linear-gradient(transparent var(--transparency), #404040);
    }

    .optionHighlighted {
        border-color: var(--accent);
    }

    @property --transparency {
        syntax: '<percentage>';
        inherits: false;
        initial-value: 100%;
    }

    .option:hover {
        cursor: pointer;
        border: 3px solid var(--accent);
        --transparency: 30%;
        box-shadow: 0 0 1em rgba(var(--main-text-rgb-values), 0.25);
    }

    ::-webkit-scrollbar-track {
        margin: 0.35em 0;
    }

    .option h1 {
        margin: 0 0 0.5em 0;
        font-size: 1.45rem;
        text-align: center;
    }

    .option p {
        margin: 0.35em 0;
        font-size: 1rem;
        line-height: 1.45;
    }

    .cachedMeta {
        margin-top: auto !important;
        padding-top: 0.6em;
        font-size: 0.85rem !important;
        opacity: 0.8;
    }

    .licenseAgreement {
        margin-top: auto;
        padding: 0.6em 1em;
        color: white;
        text-align: center;
        background-color: rgba(0, 0, 0, 0.2);
        backdrop-filter: blur(10px);
        width: 100%;
        box-sizing: border-box;
    }

    @media only screen and (max-width: 768px) {
        .licenseAgreement {
            padding-bottom: max(2em, env(safe-area-inset-bottom));
        }

        .description {
            margin: 0 1em;
        }

        .description pre {
            padding: 0.85em 1em;
        }
    }

    .licenseAgreement span {
        border-radius: 1em;
        color: #cccccc;
    }

    .licenseAgreement span a {
        color: #7aa7ff;
        text-decoration: underline;
        cursor: pointer;
        transition: 0.3s;
    }

    .licenseAgreement span a:hover {
        color: #a8c7ff;
    }

    .description {
        display: flex;
        align-items: center;
        flex-direction: column;
        margin: 0 1.5em;
        max-width: 54em;
    }

    .description pre {
        font-family: inherit;
        font-size: 1.05rem;
        line-height: 1.5;
        white-space: pre-line;
        text-align: center;
        margin: 0;
        padding: 1em 1.25em;
        color: white;

        background-color: rgba(0, 0, 0, 0.3);
        backdrop-filter: blur(6px);
        -webkit-box-shadow: 0 0 0.6em rgba(0, 0, 0, 0.75);
        border-radius: 1em;
        border: 3px solid rgba(255, 255, 255, 0.12);
    }

    .description pre :global(a) {
        color: #7aa7ff;
    }

    .descriptionClickable pre {
        cursor: pointer;

        /* needed for firefox to have a valid output */
        --transparency: 100%;
        /**/
        transition: --transparency 0.4s, border-color 0.4s, box-shadow 0.4s;
        background: linear-gradient(transparent var(--transparency), #404040);
    }

    .descriptionClickable:hover pre {
        cursor: pointer;
        border: 3px solid var(--accent);
        --transparency: 30%;
        -webkit-box-shadow: 0 0 1em rgba(var(--main-text-rgb-values), 0.25);
    }

    .bottom {
        display: flex;
        flex-flow: column nowrap;
        align-items: center;
        gap: 1.5em;
        flex-grow: 1;
    }

    input[type="file"] {
        display: none;
    }
</style>
