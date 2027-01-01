<script lang="ts">
    import {blur, slide} from "svelte/transition";
    import {cubicOut} from "svelte/easing";
    import boardPreview from "../../images/BoardPreview.svg"
    import {onMount} from "svelte";
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {selectedBoardId} from "../../scripts/Stores.svelte.js";
    import {open} from "@tauri-apps/plugin-dialog";
    import {imageExtensions} from "../../scripts/TakmaDataFolderIO";
    import {I18n} from "../../scripts/I18n/I18n";
    import {getThumbnail} from "../../scripts/ThumbnailGenerator";
    import {info} from "@tauri-apps/plugin-log";
    import paintDrops from "../../images/PaintDropsScuNET2x_Brightness19Saturation10CleanedEffort6Quality90.webp";
    import {DEMO_BOARD_BACKGROUNDS} from "../../scripts/DemoData";

    // Bundled browser-loadable wallpapers for the web preview & live demo (no desktop resources directory).
    const includedImagesInTakma: string[] = [
        ...DEMO_BOARD_BACKGROUNDS,
        paintDrops,
    ];

    let showPopup = $state(true);
    let selectedImg: string = $state(includedImagesInTakma[0]);

    let boardTitle = $state("");

    let selectedPreviewSrc = $state(includedImagesInTakma[0]);
    let previousPreviewSrc = $state("");
    let previewLoadToken = 0;

    async function selectBackgroundImage(imgPath: string)
    {
        selectedImg = imgPath;
        const token = ++previewLoadToken;
        const nextSrc = await getThumbnail(imgPath, 720, true);
        if (nextSrc === selectedPreviewSrc) return;

        // Pre-decode the next preview image before swapping so the radial reveal never flashes an undecoded frame
        await new Promise<void>(resolve => {
            const img = new Image();
            img.src = nextSrc;
            if (img.complete) { resolve(); return; }
            img.decode().then(resolve, resolve);
        });

        if (token === previewLoadToken && nextSrc !== selectedPreviewSrc)
        {
            previousPreviewSrc = selectedPreviewSrc;
            selectedPreviewSrc = nextSrc;
        }
    }

    function radialBleed(node: Element, { duration = 300 }: { duration?: number } = {})
    {
        const el = node as HTMLElement;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        {
            return {
                duration: 150,
                css: (t: number) => `opacity: ${t};`
            };
        }

        const feather = 26;
        return {
            duration,
            easing: cubicOut,
            tick: (t: number) => {
                if (t >= 1)
                {
                    el.style.maskImage = "";
                    el.style.webkitMaskImage = "";
                    return;
                }
                const outer = t * (100 + feather);
                const inner = outer - feather;
                const mask = `radial-gradient(circle at 50% 50%, black ${inner}%, transparent ${outer}%)`;
                el.style.maskImage = mask;
                el.style.webkitMaskImage = mask;
            }
        };
    }

    onMount(() =>
    {
        info("Opening new board popup");
        window.addEventListener("keydown", listenToKeyDown);
    });

    function listenToKeyDown(e)
    {
        if (e.key === "Escape" || (e.key.toLowerCase() === "w" && e.ctrlKey))
        {
            closePopup();
        }
        else if (e.key === "Enter")
        {
            createNewBoard();
            e.stopPropagation();
            e.preventDefault();
        }
    }

    function closePopup()
    {
        showPopup = false;
        removeKeyDownListeners();
    }

    function removeKeyDownListeners()
    {
        window.removeEventListener("keydown", listenToKeyDown);
    }

    interface Props {
        lazyLoaded?: boolean;
    }

    let { lazyLoaded = $bindable(true) }: Props = $props();

    async function createNewBoard()
    {
        const idCreatedBoard = await SaveLoadManager.getData().createNewBoard(boardTitle, selectedImg);
        selectedBoardId.value = idCreatedBoard;
        closePopup();
    }

    async function handleFileSelection()
    {
        info("Opening file picker to select custom board background image");
        const selected = await open({
            multiple: false,
            filters: [{
                name: I18n.t("image"),
                extensions: imageExtensions
            }]
        });
        if (selected !== null && typeof(selected) === "string")
        {
            await selectBackgroundImage(selected);
            (document.activeElement as HTMLElement | null)?.blur?.(); //When the user clicks on one of the available pictures before selecting one from disk, that picture element would still appear to be "selected" AKA focused. That's why we remove the focus of the active element when picking a new image
        }
    }
</script>

{#if showPopup}
    <div transition:blur|global class="overlay" onclick={closePopup}>
        <div transition:slide|global class="popup" onclick={(e) => e.stopPropagation()}>
        <!-- When the user clicks outside the popup, the popup should close. However, when the user clicks on the popup itself, the click event should not be captured by the containing/overlay div. In order to prevent the click event from propagating up to the overlay and triggering the closure of the popup, e.stopPropagation() is called-->
            <div class="titleDiv">
                <h1>{I18n.t("createNewBoard")}</h1>
                <svg onclick={closePopup} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke-width="1.5" >
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
            </div>
            <hr/>
            <div class="selectedImgHolder">
                {#if previousPreviewSrc}
                    <img src={previousPreviewSrc} style="object-fit: cover"/>
                {/if}
                {#if selectedPreviewSrc}
                    {#key selectedPreviewSrc}
                        <img src={selectedPreviewSrc} in:radialBleed={{duration: 300}} style="object-fit: cover"/>
                    {/key}
                {/if}
                <img src={boardPreview} alt="Board preview"/>
            </div>
            <h2 style="margin-bottom: 0">{I18n.t("background")}</h2>
            <div class="imagesHolder">
                <svg onclick={handleFileSelection} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {#each includedImagesInTakma as imgPath}
                    <img onclick={() => selectBackgroundImage(imgPath)} src={imgPath} style="object-fit: cover" tabindex="0" />
                    <!--Basically we want to display the border on the last clicked image. We can do this with the :focus selector. However, :focus is only available on elements that receive keyboard input (i.e. form elements). We can get past this limitation by adding `tabindex="0"` to the img-->
                {/each}
            </div>
            <h2>{I18n.t("boardName")}</h2>
            <div class="inputHolderDiv">
                <input class="titleInput" bind:value={boardTitle}>
            </div>
            <br>
            <button onclick={createNewBoard} class="createButton">{I18n.t("createBoard")}</button>
        </div>
    </div>
{/if}

<style>
    .overlay {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background-color: rgba(0, 0, 0, 0.5);
        backdrop-filter: blur(5px);
    }

    .popup {
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background-color: var(--background-color);
        padding: 1rem;
        border-radius: 0.5rem;
        box-shadow: 0 0.25rem 0.5rem rgba(0, 0, 0, 0.3);

        max-height: 80vh;
        overflow: auto;
    }

    .popup h1 {
        margin: 0;
    }

    .titleDiv {
        display: flex;
        gap: 5em;
        justify-content: space-between;
        align-items: center;
    }

    .titleDiv svg {
        height: 2em;
        cursor: pointer;
        stroke: var(--unselected-button);
        transition: 0.2s;
    }

    .titleDiv svg:hover {
        stroke: var(--selected-button);
    }

    hr {
        border: 1px solid var(--border);
        margin-bottom: 1em;
    }

    .selectedImgHolder {
        position: relative;
        display: flex;
        height: 12em;
        justify-content: center;
        align-items: center;
    }

    .selectedImgHolder img {
        position: absolute;
        width: min(22.5em, 100%);
        height: inherit;
        border-radius: 1em;
    }

    .imagesHolder {
        display: flex;
        flex-flow: column wrap;
        gap: 1em;

        padding: 0.5em;
        max-height: calc(2 * (3em + 0.5em)); /* Amount of pictures above each other substracted by one * (height of one picture + border radius of pictures) */
        overflow: auto;
        white-space: nowrap;
    }

    .imagesHolder img, .imagesHolder svg {
        height: 3em;
        width: 6em;
        border-radius: 0.5em;
        transition: 0.2s;
        cursor: pointer;
    }

    .imagesHolder img:hover, .imagesHolder img:focus , .imagesHolder svg:hover {
        scale: 103%;
        box-shadow: 0 0 0 3px var(--accent);
        stroke: var(--accent);
    }

    .imagesHolder svg {
        box-shadow: 0 0 0 2px var(--border);
        stroke: var(--border);
    }

    h2 {
        margin-bottom: 0.5em;
    }

    .inputHolderDiv {
        display: flex;
    }

    .titleInput {
        padding: 1em;
        border-radius: 0.5em;
        border: 2px solid var(--border);
        background: none;
        transition: 0.3s;
        flex-grow: 1;
    }

    .titleInput:focus, .titleInput:hover {
        border: 2px solid var(--accent);
        box-shadow: 0 0 0 0;
    }

    .createButton {
        color: white;
        width: 100%;
        padding: 1em;
        background: var(--accent);
        border: none;
        border-radius: 0.5em;
        font-size: large;
        cursor: pointer;
        transition: 0.3s;
    }

    .createButton:hover {
        background: var(--accent-button-hover);
    }

    @media only screen and (max-width: 768px) {
        .popup {
            width: calc(100vw - 1.5rem);
            max-width: calc(100vw - 1.5rem);
            max-height: 85dvh;
            box-sizing: border-box;
        }

        .titleDiv {
            gap: 1em;
        }
    }

    [type=checkbox] {
        width: 1.5em;
        height: 1.5em;
        color: var(--accent);
        vertical-align: middle;
        -webkit-appearance: none;
        background: none;
        outline: 0;
        flex-grow: 0;
        border-radius: 0.25em;
        transition: background 300ms;
        cursor: pointer;
    }

    [type=checkbox]::before {
        content: "";
        color: transparent;
        display: block;
        width: inherit;
        height: inherit;
        border-radius: inherit;
        border: 0;
        background-color: transparent;
        background-size: contain;
        box-shadow: inset 0 0 0 2px var(--border);
        transition: 0.3s;
    }

    [type=checkbox]:hover::before {
        box-shadow: inset 0 0 0 2px var(--unselected-button);
    }

    [type=checkbox]:checked {
        background-color: currentcolor;
    }

    [type=checkbox]:checked::before {
        box-shadow: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='2 2 20 20'%3E %3Cpath d='M15.88 8.29L10 14.17l-1.88-1.88a.996.996 0 1 0-1.41 1.41l2.59 2.59c.39.39 1.02.39 1.41 0L17.3 9.7a.996.996 0 0 0 0-1.41c-.39-.39-1.03-.39-1.42 0z' fill='%23fff'/%3E %3C/svg%3E");
    }

    [type=checkbox]:disabled {
        background-color: #CCD3D8;
        opacity: 0.84;
        cursor: not-allowed;
    }

    .saveImageForFutureContainer {
        display: flex;
        align-items: center;
        gap: 0.25em;
        align-content: space-around;
        cursor: pointer;
        padding: 0.25em 0;
    }

    .saveImageForFutureContainer span {
        width: 100%;
        transition: 0.2s;
        border-radius: 0.25em;
        padding: 0.25em;
        word-break: break-word;
        user-select: none;
    }

    .verticalImagesSeparator {
        background: var(--border);
        border-radius: 1em;
        display: inline-block;
        height: 3em;
        width: 0.1em;
        margin: 0;
    }

    .deleteCustomBackgroundButton {
        color: transparent !important;
        position: relative;
        stroke: none !important;
        width: 1.25em !important;
        margin-left: -1.5em; /* About equal to the height of the element, we use this margin to offset the width of the element. Because we want to position this element relative to another above it, but we don't want this element to take up any space. */
        box-shadow: none !important;
        z-index: 1;
        left: 6em;
        top: -0.5em;
        -webkit-filter: drop-shadow(0 0 3px rgba(0, 0, 0, .25));
    }

    .customBackgroundImageAndDeleteButtonContainer:hover .deleteCustomBackgroundButton {
        color: white !important;
    }

    .customBackgroundImageAndDeleteButtonContainer:hover .deleteCustomBackgroundButton:hover {
        color: var(--danger) !important;
        -webkit-filter: drop-shadow(0 0 3px rgba(0, 0, 0, 0.5));
    }
</style>