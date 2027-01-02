<script lang="ts">
    import {imageExtensions, videoExtensions} from "../../scripts/TakmaDataFolderIO";
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {selectedBoardId, selectedCardId} from "../../scripts/Stores.svelte.js";
    import {exists} from "@tauri-apps/plugin-fs";
    import {readText, writeText} from "@tauri-apps/plugin-clipboard-manager";
    import {toast} from "svelte-sonner";
    import {I18n} from "../../scripts/I18n/I18n";
    import {getCachedThumbnail, getThumbnail, getVideoThumbnail} from "../../scripts/ThumbnailGenerator";
    import {join} from "@tauri-apps/api/path";
    import {mount} from "svelte";
    import PopupWindow from "../PopupWindow.svelte";
    import {openPath, revealItemInDir} from "@tauri-apps/plugin-opener";

    interface Props {
        attachments: string[];
        addAttachmentFunction?: Function;
        focusOnCardDetailsFunction?: Function;
        readOnly?: boolean;
        attachmentsTitle?: string;
    }

    let {
        attachments = $bindable(),
        addAttachmentFunction = () => {},
        focusOnCardDetailsFunction = () => {},
        readOnly = false,
        attachmentsTitle = undefined,
    }: Props = $props();

    /**
     * Given a path to a file, this function returns the filename. I.e. it removes the uuid in front of the filename (36 characters) and the path to the file
     * @param pathToFile
     */
    function getFilename(pathToFile: string)
    {
        const filename = pathToFile.getFilename();
        const uuidRemoved = filename.substring(36);

        return uuidRemoved;
    }

    async function openWithDefaultApp(pathToFile: string)
    {
        await openPath(await join(SaveLoadManager.getSaveDirectoryPath(), pathToFile));
    }

    async function showInFolder(pathToFile: string)
    {
        const path = await join(SaveLoadManager.getSaveDirectoryPath(), pathToFile);

        await revealItemInDir(path);
    }

    async function copyFilePathToClipboard(pathToFile: string)
    {
        const path = await join(SaveLoadManager.getSaveDirectoryPath(), pathToFile);

        await writeText(path); //Copy to clipboard

        let textInClipboard = await readText();
        if (textInClipboard === path)
        {
            toast(I18n.t("copiedFilePathToClipboard"))
        }
        else
        {
            toast.error(I18n.t("clipboardCopyErrorFilePath") + path);
        }
    }

    async function deleteAttachment(pathToFile: string)
    {
        const deleteAttachmentFunction = () => {
            const originalIndex = attachments.indexOf(pathToFile);
            attachments = attachments.filter(attachment => attachment !== pathToFile);
            SaveLoadManager.getData().trashAttachment(selectedBoardId.value, selectedCardId.value, pathToFile, originalIndex === -1 ? 0 : originalIndex);

            focusOnCardDetailsFunction(); // If we don't focus on the `CardDetails` component after the user interacted with this `Attachments` component. The `CardDetails` component won't register any keyboard shortcuts like "Esc", since it wouldn't be focussed.
        }

        if (!SaveLoadManager.getData().showConfirmationPreferences.deleteAttachment)
        {
            deleteAttachmentFunction();
        }
        else
        {
            const popup = mount(PopupWindow, {props: {description: I18n.t("confirmAttachmentRemoval"), buttonType: "yesno", showConfirmation: true}, target: document.body, intro: true});

            if (await popup.getAnswer() === true)
            {
                await SaveLoadManager.getData().updateConfirmationPreference("deleteAttachment", popup.getShowConfirmationAgain());
                deleteAttachmentFunction();
            }
        }
    }

    async function getExistingAttachments(): Promise<string[]>
    {
        let existingAttachments: string[] = [];

        for (let attachment of attachments)
        {
            if (attachment !== "" && await exists(await join(SaveLoadManager.getSaveDirectoryPath(), attachment)))
            {
                existingAttachments.push(attachment);
            }
        }

        return existingAttachments;
    }
</script>

{#await getExistingAttachments() then attachments}
{#if attachments.length > 0}
    <hr>
    <div class="titleBar">
        <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="none" stroke-width="2" d="M22,12 C22,12 19.0000009,15.0000004 13.0000004,21.0000004 C6.99999996,27.0000004 -2.00000007,18.0000004 3.99999994,12.0000004 C9.99999996,6.00000037 9,7.00000011 13,3.00000008 C17,-0.999999955 23,4.99999994 19,9.00000005 C15,13.0000002 12.0000004,16.0000007 9.99999995,18.0000004 C7.99999952,20 5,17 6.99999995,15.0000004 C8.99999991,13.0000007 16,6 16,6"></path></svg>
        <span>{attachmentsTitle ?? I18n.t("attachments")}</span>
    </div>
    <div class="attachmentsHolder">
        {#each attachments as attachment}
            <div class="attachment">
                <div class="preview"
                     onclick={() => openWithDefaultApp(attachment)}
                >
                    {#if imageExtensions.includes(attachment.getFileExtension().toLowerCase())}
                        {#await (async () => await getThumbnail(attachment, 224))()}
                            <button class="boardButtons">
                                <span class="loader"></span>
                            </button>
                        {:then imgSrc}
                            <img src={imgSrc} />
                        {/await}
                    {:else if videoExtensions.includes(attachment.getFileExtension().toLowerCase())}
                        {@const cachedVideoThumb = getCachedThumbnail(attachment, 224)}
                        {#if cachedVideoThumb}
                            <img src={cachedVideoThumb} />
                            <span class="videoPlayBadge" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
                            </span>
                        {:else}
                            {#await getVideoThumbnail(attachment, 224)}
                                <span class="loader"></span>
                            {:then videoThumbSrc}
                                {#if videoThumbSrc}
                                    <img src={videoThumbSrc} />
                                    <span class="videoPlayBadge" aria-hidden="true">
                                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
                                    </span>
                                {:else}
                                    {attachment.getFileExtension()}
                                {/if}
                            {/await}
                        {/if}
                    {:else}
                        {attachment.getFileExtension()}
                    {/if}
                </div>
                <div class="titleAndActionsHolder">
                    <p
                            title={getFilename(attachment)}
                            onclick={() => openWithDefaultApp(attachment)}
                    >
                        {getFilename(attachment)}
                    </p>
                    <div class="actionsHolder">
                        <button title={I18n.t("openWithDefaultApplication")}
                                onclick={() => openWithDefaultApp(attachment)}
                        >
                            <svg fill="currentColor" viewBox="-2 -1 18 18"><path fill-rule="evenodd" d="M8.636 3.5a.5.5 0 0 0-.5-.5H1.5A1.5 1.5 0 0 0 0 4.5v10A1.5 1.5 0 0 0 1.5 16h10a1.5 1.5 0 0 0 1.5-1.5V7.864a.5.5 0 0 0-1 0V14.5a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5h6.636a.5.5 0 0 0 .5-.5z"></path><path fill-rule="evenodd" d="M16 .5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0 0 1h3.793L6.146 9.146a.5.5 0 1 0 .708.708L15 1.707V5.5a.5.5 0 0 0 1 0v-5z"></path></svg>
                        </button>
                        <button title={I18n.t("showInFolder")}
                                onclick={async () => await showInFolder(attachment)}
                        >
                            <svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg"><path stroke="none" d="M0 0h24v24H0z" fill="none"></path><path d="M13 19h-8a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v4"></path><path d="M16 22l5 -5"></path><path d="M21 21.5v-4.5h-4.5"></path></svg>
                        </button>
                        <button title={I18n.t("copyFilepath")}
                                onclick={async () => copyFilePathToClipboard(attachment)}
                        >
                            <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M19.564 4.42a.75.75 0 0 0-1.378-.59l-6.75 15.75a.75.75 0 0 0 1.378.59l6.75-15.75ZM7 18.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z"></path></svg>
                        </button>
                        {#if !readOnly}
                            <button title={I18n.t("deleteAttachment")} id="deleteButton"
                                    onclick={async () => deleteAttachment(attachment)}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -1 24 24" fill="currentColor">
                                    <path fill-rule="evenodd" d="M16.5 4.478v.227a48.816 48.816 0 013.878.512.75.75 0 11-.256 1.478l-.209-.035-1.005 13.07a3 3 0 01-2.991 2.77H8.084a3 3 0 01-2.991-2.77L4.087 6.66l-.209.035a.75.75 0 01-.256-1.478A48.567 48.567 0 017.5 4.705v-.227c0-1.564 1.213-2.9 2.816-2.951a52.662 52.662 0 013.369 0c1.603.051 2.815 1.387 2.815 2.951zm-6.136-1.452a51.196 51.196 0 013.273 0C14.39 3.05 15 3.684 15 4.478v.113a49.488 49.488 0 00-6 0v-.113c0-.794.609-1.428 1.364-1.452zm-.355 5.945a.75.75 0 10-1.5.058l.347 9a.75.75 0 101.499-.058l-.346-9zm5.48.058a.75.75 0 10-1.498-.058l-.347 9a.75.75 0 001.5.058l.345-9z" clip-rule="evenodd" />
                                </svg>
                            </button>
                        {/if}
                    </div>
                </div>
            </div>
        {/each}
    </div>
    {#if !readOnly}
        <button class="addAttachmentButton"
                onclick={addAttachmentFunction}
        >
            {I18n.t("addAnAttachment")}
        </button>
    {/if}
{/if}
{/await}

<style>
    hr {
        border: 1px solid var(--border);
    }

    .titleBar {
        transition: 0.3s;
        display: flex;
        align-items: center;
        gap: 0.5em;
        margin-left: 0.25em;
    }

    .titleBar span {
        font-weight: bold;
        font-size: large;
        padding: 0.25em 0.25em;
        background: none;
        word-break: break-all;
        box-shadow: none;
    }

    .titleBar svg {
        min-width: 1.3em;
        max-width: 1.3em;
    }

    .attachmentsHolder {
        display: flex;
        flex-flow: column;
        gap: 1em;
        padding-top: 0.5em;
        /* `width: 0; min-width: 100%` (same pattern as `.labels` in CardDetails) keeps long
           single-line filenames from contributing to the shrink-to-fit `.popup`'s max-content
           width, while still stretching the attachment rows to fill whatever width the card gets. */
        width: 0;
        min-width: 100%;
    }

    .attachment {
        display: flex;
        width: 100%;
        height: 5em;
        gap: 1em;
        transition: 0.3s;
        border-radius: 0.25em;
    }

    .preview {
        position: relative;
        overflow: hidden;
        height: 100%;
        width: 7em;
        flex-shrink: 0;
        border-radius: inherit;
        /* Only paint the solid/hover background on non-image previews (extension badges & loaders).
           Painting `--unselected-button` behind an `<img>` bleeds a 1px light fringe through the
           anti-aliased rounded corners on hover in dark theme (especially once `filter: brightness`
           promotes the image to its own compositor layer). */
        background-color: transparent;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: bold;
        text-transform: uppercase;
        transition: inherit;
        cursor: pointer;
    }

    .preview:not(:has(img)) {
        background-color: var(--border);
    }

    .preview:not(:has(img)):hover {
        background-color: var(--unselected-button);
    }

    .preview img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
        transition: inherit;
    }

    .preview:hover img {
        filter: brightness(80%);
    }

    .videoPlayBadge {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 2.1em;
        height: 2.1em;
        border-radius: 50%;
        background-color: rgba(0, 0, 0, 0.58);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
        transition: background-color 0.2s ease, transform 0.2s ease;
    }

    .videoPlayBadge svg {
        width: 1.15em;
        height: 1.15em;
        /* Shift 1px right so the triangle looks optically centered inside the circle. */
        margin-left: 1px;
    }

    .preview:hover .videoPlayBadge {
        background-color: rgba(0, 0, 0, 0.78);
        transform: translate(-50%, -50%) scale(1.06);
    }

    .titleAndActionsHolder {
        height: 100%;
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
    }

    .titleAndActionsHolder p {
        text-overflow: ellipsis;
        width: 100%;
        overflow: hidden;
        margin: 0;
        font-weight: bold;
        white-space: nowrap;
        cursor: pointer;
        transition: 0.2s;
    }

    .titleAndActionsHolder p:hover {
        color: var(--unselected-button)
    }

    .actionsHolder {
        display: flex;
        gap: 0.5em;
    }

    .actionsHolder button {
        cursor: pointer;
        border: none;
        background-color: var(--border);
        transition: 0.3s;
        width: 3.5em;
        height: 3.5em;
        border-radius: 4px;
        padding: 0;
    }

    .actionsHolder button:hover {
        background-color: var(--unselected-button);
    }

    .actionsHolder button svg {
        width: 2em;
        height: 2em;
    }

    #deleteButton:hover {
        background-color: var(--danger);
        color: white;
    }

    .addAttachmentButton {
        margin-top: 1em;
        border: none;
        background: var(--border);
        padding: 0.5em;
        font-size: medium;
        border-radius: 4px;
        transition: 0.3s;
        width: 100%;
        cursor: pointer;
    }

    .addAttachmentButton:hover {
        background: var(--unselected-button);
    }
</style>