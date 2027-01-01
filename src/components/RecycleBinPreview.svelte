<script lang="ts">
    import {blur, fade, slide} from "svelte/transition";
    import {onMount, tick} from "svelte";
    import {I18n} from "../scripts/I18n/I18n";
    import {SaveLoadManager} from "../scripts/SaveLoad/SaveLoadManager";
    import type {Card, Label, TrashedItem} from "../scripts/Board";
    import {imageExtensions, videoExtensions} from "../scripts/TakmaDataFolderIO";
    import {getThumbnail, getVideoThumbnail} from "../scripts/ThumbnailGenerator";
    import {convertFileSrc} from "@tauri-apps/api/core";
    import {join} from "@tauri-apps/api/path";
    import {exists} from "@tauri-apps/plugin-fs";
    import {openPath, revealItemInDir} from "@tauri-apps/plugin-opener";
    import CheckLists from "./BoardScreen/CheckLists.svelte";
    import CardDetailsReadOnly from "./BoardScreen/CardDetailsReadOnly.svelte";
    import CardComponent from "./BoardScreen/Card.svelte";

    interface Props {
        item: TrashedItem;
        onRestore: (item: TrashedItem) => void | Promise<void>;
        onDeletePermanently: (item: TrashedItem) => void | Promise<void>;
        onClose?: () => void;
    }

    let {item, onRestore, onDeletePermanently, onClose}: Props = $props();

    let showPopup = $state(true);
    let overlayElement: HTMLElement | null = $state(null);
    let bodyElement: HTMLElement | null = $state(null);
    let heightTransitionTimer: ReturnType<typeof setTimeout> | undefined;

    // Optional drilled-in card when inspecting a card inside a trashed board or list
    let drilledCard = $state<{card: Card; listTitle: string; labels: Label[]} | null>(null);
    let boardBgSrc = $state<string | null>(null);
    let activeCoverSrc = $state<string | null>(null);

    const data = SaveLoadManager.getData();
    const displayLanguage = data.displayLanguage;
    let showLabelsText = $state(data.showLabelsText);

    onMount(() => {
        overlayElement?.focus();
        if (item.type === "board" && item.board.backgroundImagePath)
        {
            void loadCoverImageSrc(item.board.backgroundImagePath).then(src => {
                boardBgSrc = src;
            });
        }
        else if (item.type === "card" && item.card.coverImage)
        {
            void loadCoverImageSrc(item.card.coverImage).then(src => {
                activeCoverSrc = src;
            });
        }
    });

    async function setDrilledCard(next: typeof drilledCard)
    {
        const nextCoverSrc = next?.card.coverImage
            ? await loadCoverImageSrc(next.card.coverImage)
            : null;

        if (!bodyElement)
        {
            activeCoverSrc = nextCoverSrc;
            drilledCard = next;
            return;
        }

        clearTimeout(heightTransitionTimer);
        const startHeight = bodyElement.getBoundingClientRect().height;
        bodyElement.style.transition = "";
        bodyElement.style.height = `${startHeight}px`;
        bodyElement.style.overflow = "hidden";

        activeCoverSrc = nextCoverSrc;
        drilledCard = next;
        await tick();

        bodyElement.style.height = "auto";
        const targetHeight = bodyElement.getBoundingClientRect().height;

        bodyElement.style.height = `${startHeight}px`;
        bodyElement.getBoundingClientRect();
        bodyElement.style.transition = "height 0.3s ease";
        bodyElement.style.height = `${targetHeight}px`;

        heightTransitionTimer = setTimeout(() => {
            if (bodyElement)
            {
                bodyElement.style.height = "";
                bodyElement.style.transition = "";
                bodyElement.style.overflow = "";
            }
        }, 310);
    }

    // Clicking a card focuses that card element and then unmounts the board/list view, dropping focus
    // onto document.body; re-focus the overlay after the DOM updates so Escape/Ctrl+W keep working.
    $effect(() => {
        drilledCard;
        void tick().then(() => overlayElement?.focus());
    });

    function closePopup()
    {
        clearTimeout(heightTransitionTimer);
        showPopup = false;
        onClose?.();
    }

    function dismissTopLayer()
    {
        if (drilledCard)
        {
            void setDrilledCard(null);
            return;
        }
        closePopup();
    }

    function handleKeyDown(e: KeyboardEvent)
    {
        if (e.key === "Escape")
        {
            dismissTopLayer();
            e.stopPropagation();
        }
        else if (e.key.toLowerCase() === "w" && e.ctrlKey)
        {
            dismissTopLayer();
            e.stopPropagation();
        }
    }

    function getTitle(): string
    {
        if (drilledCard) return drilledCard.card.title?.trim() || I18n.t("untitled");
        switch (item.type)
        {
            case "board": return item.board.title?.trim() || I18n.t("untitled");
            case "list": return item.list.title?.trim() ?? "";
            case "card": return item.card.title?.trim() || I18n.t("untitled");
            case "checklist": return item.checklist.title?.trim() || I18n.t("checklist");
            case "todo": return item.todo.content?.trim() || I18n.t("untitled");
            case "attachment": return item.fileName || I18n.t("untitled");
        }
    }

    function getTypeLabel(): string
    {
        if (drilledCard) return I18n.t("card");
        switch (item.type)
        {
            case "board": return I18n.t("board");
            case "list": return I18n.t("list");
            case "card": return I18n.t("card");
            case "checklist": return I18n.t("checklist");
            case "todo": return I18n.t("todo");
            case "attachment": return I18n.t("attachment");
        }
    }

    function getOriginPath(): string
    {
        if (drilledCard)
        {
            const parentTitle = item.type === "board"
                ? (item.board.title?.trim() || I18n.t("untitled"))
                : (item.originalBoardTitle?.trim() || I18n.t("untitled"));
            return drilledCard.listTitle?.trim() ? `${parentTitle} › ${drilledCard.listTitle.trim()}` : parentTitle;
        }
        switch (item.type)
        {
            case "board": return "";
            case "list": return item.originalBoardTitle?.trim() || I18n.t("untitled");
            case "card":
            {
                const boardName = item.originalBoardTitle?.trim() || I18n.t("untitled");
                const listName = item.originalListTitle?.trim();
                return listName ? `${boardName} › ${listName}` : boardName;
            }
            case "checklist":
            case "attachment":
            {
                const boardName = item.originalBoardTitle?.trim() || I18n.t("untitled");
                const listName = item.originalListTitle?.trim();
                const cardName = item.originalCardTitle?.trim() || I18n.t("untitled");
                return listName ? `${boardName} › ${listName} › ${cardName}` : `${boardName} › ${cardName}`;
            }
            case "todo":
                return `${item.originalBoardTitle?.trim() || I18n.t("untitled")} › ${item.originalCardTitle?.trim() || I18n.t("untitled")} › ${item.originalChecklistTitle?.trim() || I18n.t("checklist")}`;
        }
    }

    function resolveCardLabels(card: Card, labelPool: Label[]): Label[]
    {
        const map = new Map(labelPool.map(l => [l.id, l]));
        return (card.labelIds ?? [])
            .map(id => map.get(id))
            .filter((l): l is Label => Boolean(l));
    }

    function getAvailableLabelsForItem(): Label[]
    {
        if (item.type === "board") return item.board.labels ?? [];
        if (item.type === "list" || item.type === "card")
        {
            const board = data.boards.find(b => b.id === item.originalBoardId);
            const combined = [...(item.referencedLabels ?? []), ...(board?.labels ?? [])];
            const byId = new Map<string, Label>();
            for (const label of combined) byId.set(label.id, label);
            return Array.from(byId.values());
        }
        return [];
    }

    const activePreviewCard = $derived.by(() => {
        if (drilledCard) return drilledCard;
        if (item.type === "card")
        {
            return {
                card: item.card,
                listTitle: item.originalListTitle,
                labels: resolveCardLabels(item.card, getAvailableLabelsForItem()),
            };
        }
        return null;
    });

    async function loadCoverImageSrc(relativePath: string): Promise<string | null>
    {
        if (!relativePath) return null;
        try
        {
            const fullPath = await join(SaveLoadManager.getSaveDirectoryPath(), relativePath);
            if (!(await exists(fullPath))) return null;
            return await getThumbnail(relativePath, 600);
        }
        catch
        {
            return null;
        }
    }

    async function loadAttachmentPreview(relativePath: string): Promise<{existsOnDisk: boolean; isImage: boolean; isVideo: boolean; src: string}>
    {
        if (!relativePath) return {existsOnDisk: false, isImage: false, isVideo: false, src: ""};
        try
        {
            const fullPath = await join(SaveLoadManager.getSaveDirectoryPath(), relativePath);
            const fileExists = await exists(fullPath);
            const ext = relativePath.getFileExtension().toLowerCase();
            const isImage = imageExtensions.includes(ext);
            const isVideo = !isImage && videoExtensions.includes(ext);
            let src = "";
            if (fileExists && isImage)
            {
                src = convertFileSrc(fullPath);
            }
            else if (fileExists && isVideo)
            {
                src = (await getVideoThumbnail(relativePath, 600)) ?? "";
            }
            return {
                existsOnDisk: fileExists,
                isImage,
                isVideo,
                src,
            };
        }
        catch
        {
            return {existsOnDisk: false, isImage: false, isVideo: false, src: ""};
        }
    }

    async function openAttachmentFile(relativePath: string)
    {
        await openPath(await join(SaveLoadManager.getSaveDirectoryPath(), relativePath));
    }

    async function revealAttachmentFile(relativePath: string)
    {
        await revealItemInDir(await join(SaveLoadManager.getSaveDirectoryPath(), relativePath));
    }

    async function handleRestoreClick()
    {
        closePopup();
        await onRestore(item);
    }

    async function handleDeleteClick()
    {
        closePopup();
        await onDeletePermanently(item);
    }
</script>

{#if showPopup}
    <div transition:blur|global
         class="overlay"
         onclick={() => {
             if (window.getSelection()?.toString().length === 0)
             {
                 dismissTopLayer();
             }
         }}
         bind:this={overlayElement}
         onkeydown={handleKeyDown}
         tabindex="1"
    >
        <div transition:slide|global class="popup" onclick={(e) => e.stopPropagation()}>
            <div class="header">
                <div class="headerLeft">
                    <span class="typeBadge type-{drilledCard ? 'card' : item.type}">{getTypeLabel()}</span>
                    <h1 title={getTitle()} class:completedTitle={activePreviewCard?.card.complete}>
                        {getTitle()}
                    </h1>
                    <span class="readOnlyTag">{I18n.t("readOnly")}</span>
                </div>
                <div class="headerRight">
                    {#if !drilledCard}
                        <div class="headerActions" transition:slide={{axis: "x", duration: 200}}>
                            <button class="restoreButton" onclick={handleRestoreClick}>
                                {I18n.t("restore")}
                            </button>
                            <button class="deletePermButton" title={I18n.t("deletePermanently")} onclick={handleDeleteClick}>
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                                    <path fill-rule="evenodd" d="M16.5 4.478v.227a48.816 48.816 0 013.878.512.75.75 0 11-.256 1.478l-.209-.035-1.005 13.07a3 3 0 01-2.991 2.77H8.084a3 3 0 01-2.991-2.77L4.087 6.66l-.209.035a.75.75 0 01-.256-1.478A48.567 48.567 0 017.5 4.705v-.227c0-1.564 1.213-2.9 2.816-2.951a52.662 52.662 0 013.369 0c1.603.051 2.815 1.387 2.815 2.951zm-6.136-1.452a51.196 51.196 0 013.273 0C14.39 3.05 15 3.684 15 4.478v.113a49.488 49.488 0 00-6 0v-.113c0-.794.609-1.428 1.364-1.452zm-.355 5.945a.75.75 0 10-1.5.058l.347 9a.75.75 0 101.499-.058l-.346-9zm5.48.058a.75.75 0 10-1.498-.058l-.347 9a.75.75 0 001.5.058l.345-9z" clip-rule="evenodd"/>
                                </svg>
                            </button>
                        </div>
                    {/if}
                    <svg class="closeIcon" onclick={dismissTopLayer} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke-width="1.5">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                </div>
            </div>

            <div class="metaBar">
                {#if getOriginPath()}
                    <span>{getOriginPath()}</span>
                    <span class="metaDot">·</span>
                {/if}
                <span>
                    {new Date(item.deletedAt).toLocaleString(displayLanguage, {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        hourCycle: data.use24HourFormat ? "h23" : "h12",
                    })}
                </span>
            </div>

            <hr class="headerDivider"/>

            <div class="previewBody" bind:this={bodyElement}>
                {#if activePreviewCard}
                    {@const card = activePreviewCard.card}
                    <div class="previewView" in:fade={{duration: 250}}>
                        {#if activeCoverSrc}
                            <div class="coverPreview">
                                <img src={activeCoverSrc} alt="" />
                            </div>
                        {/if}

                        <CardDetailsReadOnly
                            {card}
                            labels={activePreviewCard.labels}
                            embedded={true}
                        />
                    </div>

                {:else if item.type === "board"}
                    <div class="previewView" in:fade={{duration: 250}}>
                        <div class="boardPreviewCanvas"
                             style={boardBgSrc ? `background-image: url('${boardBgSrc.replace(/'/g, "\\'")}')` : ""}
                        >
                            {#if item.board.lists.length > 0}
                                <div class="boardColumnsPreview">
                                    {#each item.board.lists as list}
                                        <div class="previewColumn">
                                            <div class="previewColumnHeader">
                                                <span class="previewColumnTitle">{list.title}</span>
                                            </div>
                                            <div class="previewColumnCards">
                                                {#each list.cards as card}
                                                    {@const cardLabels = resolveCardLabels(card, item.board.labels ?? [])}
                                                    <CardComponent
                                                        {card}
                                                        bind:showLabelsText
                                                        readOnly={true}
                                                        availableLabels={item.board.labels ?? []}
                                                        onSelectCard={() => void setDrilledCard({card, listTitle: list.title, labels: cardLabels})}
                                                    />
                                                {/each}
                                            </div>
                                        </div>
                                    {/each}
                                </div>
                            {/if}
                        </div>
                    </div>

                {:else if item.type === "list"}
                    {@const labelPool = getAvailableLabelsForItem()}
                    {#if item.list.cards.length > 0}
                        <div class="previewView" in:fade={{duration: 250}}>
                            <div class="singleListWrapper">
                                <div class="previewColumn">
                                    <div class="previewColumnCards">
                                        {#each item.list.cards as card}
                                            {@const cardLabels = resolveCardLabels(card, labelPool)}
                                            <CardComponent
                                                {card}
                                                bind:showLabelsText
                                                readOnly={true}
                                                availableLabels={labelPool}
                                                onSelectCard={() => void setDrilledCard({card, listTitle: item.list.title, labels: cardLabels})}
                                            />
                                        {/each}
                                    </div>
                                </div>
                            </div>
                        </div>
                    {/if}

                {:else if item.type === "checklist"}
                    <CheckLists checklists={[item.checklist]} readOnly={true} />

                {:else if item.type === "todo"}
                    <div class="todoPreviewBox">
                        <input type="checkbox" checked={item.todo.completed} tabindex="-1" />
                        <span class="todoPreviewText" class:completedTitle={item.todo.completed}>
                            {item.todo.content || I18n.t("untitled")}
                        </span>
                    </div>

                {:else if item.type === "attachment"}
                    {#await loadAttachmentPreview(item.filePath) then att}
                        <div class="attachmentPreviewBox">
                            {#if att.existsOnDisk && (att.isImage || att.isVideo) && att.src}
                                <div
                                    class="attachmentMediaWrapper clickable"
                                    title={I18n.t("openWithDefaultApplication")}
                                    onclick={() => openAttachmentFile(item.filePath)}
                                >
                                    <img class="attachmentImagePreview" src={att.src} alt={item.fileName} />
                                    {#if att.isVideo}
                                        <span class="videoPlayBadge" aria-hidden="true">
                                            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
                                        </span>
                                    {/if}
                                </div>
                            {:else}
                                <div
                                    class="attachmentFileBadge"
                                    class:clickable={att.existsOnDisk}
                                    title={att.existsOnDisk ? I18n.t("openWithDefaultApplication") : undefined}
                                    onclick={() => att.existsOnDisk && openAttachmentFile(item.filePath)}
                                >
                                    {item.filePath.getFileExtension().toUpperCase() || "FILE"}
                                </div>
                            {/if}
                            <div class="attachmentFileInfo">
                                <span class="attachmentFileName">{item.fileName}</span>
                                {#if att.existsOnDisk}
                                    <div class="attachmentActions">
                                        <button class="restoreButton" onclick={() => openAttachmentFile(item.filePath)}>
                                            {I18n.t("openWithDefaultApplication")}
                                        </button>
                                        <button class="restoreButton" onclick={() => revealAttachmentFile(item.filePath)}>
                                            {I18n.t("showInFolder")}
                                        </button>
                                    </div>
                                {:else}
                                    <span class="missingFileNotice">{I18n.t("fileNoLongerExists")}</span>
                                {/if}
                            </div>
                        </div>
                    {/await}
                {/if}
            </div>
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
        z-index: 5;
        outline: none;
    }

    .popup {
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background-color: var(--background-color);
        color: var(--main-text);
        padding: 1rem 1.25rem;
        border-radius: 0.5rem;
        box-shadow: 0 0.25rem 0.5rem rgba(0, 0, 0, 0.3);

        width: min(50em, 88vw);
        max-height: 82vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75em;
        flex-shrink: 0;
    }

    .headerLeft {
        display: flex;
        align-items: center;
        gap: 0.5em;
        min-width: 0;
        flex: 1;
    }

    .headerLeft h1 {
        margin: 0;
        font-size: 1.3em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .completedTitle {
        text-decoration: line-through;
        opacity: 0.7;
    }

    .typeBadge {
        font-size: 0.72em;
        font-weight: 600;
        padding: 0.14em 0.5em;
        border-radius: 4px;
        flex-shrink: 0;
        background-color: rgba(var(--main-text-rgb-values), 0.09);
        color: var(--main-text);
    }

    .typeBadge.type-board {
        background-color: color-mix(in srgb, var(--accent) 18%, transparent);
        color: var(--accent);
    }

    .typeBadge.type-list {
        background-color: rgba(31, 132, 90, 0.16);
        color: #1f845a;
    }

    .typeBadge.type-checklist {
        background-color: rgba(139, 92, 246, 0.16);
        color: #8b5cf6;
    }

    .typeBadge.type-todo {
        background-color: rgba(14, 165, 233, 0.16);
        color: #0ea5e9;
    }

    .typeBadge.type-attachment {
        background-color: rgba(245, 119, 30, 0.16);
        color: #f5771e;
    }

    .readOnlyTag {
        font-size: 0.72em;
        padding: 0.12em 0.45em;
        border-radius: 4px;
        background-color: rgba(var(--main-text-rgb-values), 0.06);
        color: var(--unselected-button);
        flex-shrink: 0;
    }

    .headerRight {
        display: flex;
        align-items: center;
        gap: 0.5em;
        flex-shrink: 0;
    }

    .headerActions {
        display: flex;
        align-items: center;
        gap: 0.5em;
        overflow: hidden;
        white-space: nowrap;
    }

    .restoreButton {
        background-color: var(--border);
        color: var(--main-text);
        border: none;
        border-radius: 5px;
        padding: 0.38em 0.8em;
        font-size: 0.85em;
        font-family: inherit;
        cursor: pointer;
        transition: 0.2s;
    }

    .restoreButton:hover {
        background-color: var(--unselected-button);
    }

    .deletePermButton {
        background-color: transparent;
        border: none;
        border-radius: 5px;
        padding: 0.35em;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--unselected-button);
        cursor: pointer;
        transition: 0.2s;
    }

    .deletePermButton svg {
        width: 1.25em;
        height: 1.25em;
    }

    .deletePermButton:hover {
        color: #e73136;
        background-color: rgba(231, 49, 54, 0.1);
    }

    .closeIcon {
        height: 1.8em;
        cursor: pointer;
        stroke: var(--unselected-button);
        transition: 0.2s;
    }

    .closeIcon:hover {
        stroke: var(--selected-button);
    }

    .metaBar {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.35em;
        font-size: 0.82em;
        color: var(--unselected-button);
        margin-top: 0.35em;
        flex-shrink: 0;
    }

    .metaDot {
        opacity: 0.6;
    }

    .headerDivider {
        border: 1px solid var(--border);
        margin: 0.65em 0 0.75em 0;
        flex-shrink: 0;
    }

    .previewBody {
        flex: 0 1 auto;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        padding-right: 0.25em;
    }

    .previewView {
        display: flex;
        flex-direction: column;
        gap: 0.75em;
        flex-shrink: 0;
    }

    .coverPreview {
        width: 100%;
        max-height: 13em;
        border-radius: 6px;
        overflow: hidden;
        background-color: rgba(var(--main-text-rgb-values), 0.04);
        display: flex;
        justify-content: center;
    }

    .coverPreview img {
        width: 100%;
        max-height: 13em;
        object-fit: cover;
    }

    .boardPreviewCanvas {
        background-size: cover;
        background-position: center;
        border-radius: 4px;
        padding: 0.75em;
        min-height: 14em;
    }

    .boardColumnsPreview {
        display: flex;
        gap: 0.75em;
        overflow-x: auto;
        padding-bottom: 0.5em;
        align-items: flex-start;
    }

    .previewColumn {
        width: 17.25rem;
        flex-shrink: 0;
        background-color: rgba(var(--background-color-rgb-values), 0.3);
        backdrop-filter: blur(10px);
        border: 1px solid rgba(var(--background-color-rgb-values), 0.4);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
        border-radius: 4px;
        padding: 0;
        display: flex;
        flex-direction: column;
    }

    .previewColumnHeader {
        display: flex;
        align-items: center;
        margin: 0.75em 0.5em 0.25em 0.25em;
    }

    .previewColumnTitle {
        font-size: 1em;
        font-weight: bold;
        padding: 0 0.5em;
        width: 100%;
        min-height: 1.5em;
        word-break: break-word;
        display: inline-block;
    }

    .previewColumnCards {
        padding: 0.5em;
        display: flex;
        flex-direction: column;
        gap: 0.5em;
    }

    .singleListWrapper {
        display: flex;
        justify-content: center;
        padding: 0.25em 0;
    }

    .todoPreviewBox {
        display: flex;
        align-items: flex-start;
        gap: 0.65em;
        background-color: rgba(var(--main-text-rgb-values), 0.035);
        border-radius: 6px;
        padding: 0.9em 1em;
    }

    .todoPreviewBox input[type="checkbox"] {
        width: 1.5em;
        height: 1.5em;
        margin: 0.125rem 0 0 0;
        color: var(--accent);
        vertical-align: middle;
        -webkit-appearance: none;
        appearance: none;
        background: none;
        outline: 0;
        flex-shrink: 0;
        border-radius: 0.25em;
        pointer-events: none;
    }

    .todoPreviewBox input[type="checkbox"]::before {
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
    }

    .todoPreviewBox input[type="checkbox"]:checked {
        background-color: currentcolor;
    }

    .todoPreviewBox input[type="checkbox"]:checked::before {
        box-shadow: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='2 2 20 20'%3E %3Cpath d='M15.88 8.29L10 14.17l-1.88-1.88a.996.996 0 1 0-1.41 1.41l2.59 2.59c.39.39 1.02.39 1.41 0L17.3 9.7a.996.996 0 0 0 0-1.41c-.39-.39-1.03-.39-1.42 0z' fill='%23fff'/%3E %3C/svg%3E");
    }

    .todoPreviewText {
        white-space: pre-wrap;
        word-break: break-word;
        line-height: 1.5;
    }

    .attachmentPreviewBox {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.9em;
        padding: 0.75em;
        background-color: rgba(var(--main-text-rgb-values), 0.03);
        border-radius: 6px;
    }

    .attachmentMediaWrapper {
        position: relative;
        display: inline-flex;
        max-width: 100%;
    }

    .attachmentMediaWrapper.clickable {
        cursor: pointer;
    }

    .attachmentImagePreview {
        max-width: 100%;
        max-height: 22em;
        border-radius: 6px;
        object-fit: contain;
        transition: filter 0.2s ease;
    }

    .attachmentMediaWrapper.clickable:hover .attachmentImagePreview {
        filter: brightness(85%);
    }

    .videoPlayBadge {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 3em;
        height: 3em;
        border-radius: 50%;
        background-color: rgba(0, 0, 0, 0.58);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
        transition: background-color 0.2s ease, transform 0.2s ease;
    }

    .attachmentMediaWrapper.clickable:hover .videoPlayBadge {
        background-color: rgba(0, 0, 0, 0.78);
        transform: translate(-50%, -50%) scale(1.06);
    }

    .videoPlayBadge svg {
        width: 1.5em;
        height: 1.5em;
        margin-left: 2px;
    }

    .attachmentFileBadge {
        width: 5em;
        height: 5em;
        border-radius: 8px;
        background-color: rgba(var(--main-text-rgb-values), 0.08);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 700;
        font-size: 0.95em;
        color: var(--unselected-button);
        transition: background-color 0.2s ease;
    }

    .attachmentFileBadge.clickable {
        cursor: pointer;
    }

    .attachmentFileBadge.clickable:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.16);
    }

    .attachmentFileInfo {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.6em;
    }

    .attachmentFileName {
        font-weight: 600;
        word-break: break-all;
        text-align: center;
    }

    .attachmentActions {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 0.5em;
    }

    .missingFileNotice {
        color: var(--unselected-button);
        font-size: 0.9em;
        text-align: center;
        padding: 1.5em 0;
    }
</style>
