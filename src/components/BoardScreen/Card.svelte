<script module lang="ts">
    // Module-level caches shared across all `<Card>` instances, keyed by save directory + asset path(s) (not `card.id`).
    // Why: during drag-and-drop, svelte-dnd-action mounts a brand-new `<Card>` for the shadow placeholder (with a temporary
    // shadow ID) and mounts another new `<Card>` on drop. Without these synchronous caches, async disk checks and image
    // decoding cause the freshly mounted card to start with a collapsed height (missing `.icons` row / collapsed cover image),
    // making the list jump and the dragged card jitter.
    const coverImageDimensionsCache = new Map<string, { width: number; height: number }>();
    const existingAttachmentsCountCache = new Map<string, number>();

    // Single shared Shift-key listener across all `<Card>` instances instead of registering two
    // `window` listeners per card (which attaches/fires hundreds of listeners on large boards).
    const shiftKeyState = $state({ pressed: false });
    if (typeof window !== "undefined")
    {
        window.addEventListener("keydown", e => { if (e.key === "Shift") shiftKeyState.pressed = true; });
        window.addEventListener("keyup", e => { if (e.key === "Shift") shiftKeyState.pressed = false; });
        window.addEventListener("blur", () => { shiftKeyState.pressed = false; });
    }

    // Reuse `Intl.DateTimeFormat` instances instead of constructing two fresh formatters per card
    // via `Date.prototype.toLocaleString(...)` when mounting a board.
    const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();
    function formatDueDate(timestampMs: number, locale: string, options: Intl.DateTimeFormatOptions): string
    {
        const key = `${locale}|${JSON.stringify(options)}`;
        let formatter = dateFormatterCache.get(key);
        if (!formatter)
        {
            formatter = new Intl.DateTimeFormat(locale, options);
            dateFormatterCache.set(key, formatter);
        }
        return formatter.format(timestampMs);
    }
</script>

<script lang="ts">
    import type {Card, Label, List} from "../../scripts/Board";
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {
        invalidateLabels,
        selectedBoardId,
        selectedCardId,
    } from "../../scripts/Stores.svelte.js";
    import {exists} from "@tauri-apps/plugin-fs";
    import CardOptionsMenu from "./CardOptionsMenu.svelte";
    import {getCachedThumbnail, getThumbnail} from "../../scripts/ThumbnailGenerator";
    import {join} from "@tauri-apps/api/path";
    import {mount, onDestroy} from "svelte";
    import {cubicOut} from "svelte/easing";
    import PopupWindow from "../PopupWindow.svelte";
    import {I18n} from "../../scripts/I18n/I18n";

    interface Props {
        card: Card;
        list?: List;
        showLabelsText: boolean;
        readOnly?: boolean;
        availableLabels?: Label[];
        onSelectCard?: () => void;
    }

    let {
        card,
        list = $bindable(),
        showLabelsText = $bindable(),
        readOnly = false,
        availableLabels = undefined,
        onSelectCard = undefined,
    }: Props = $props();

    function resolveLabels(): Label[]
    {
        if (availableLabels)
        {
            const byId = new Map(availableLabels.map(label => [label.id, label]));
            return card.labelIds.map(id => byId.get(id)).filter((label): label is Label => Boolean(label));
        }
        return card.labelIds
            .map(labelId => SaveLoadManager.getData().getLabel(selectedBoardId.value, labelId))
            .filter((label): label is Label => Boolean(label));
    }

    function displayCardDetails()
    {
        if (onSelectCard)
        {
            onSelectCard();
            return;
        }
        selectedCardId.value = card.id;
    }

    let todoCounts = $derived.by(() => {
        let total = 0;
        let completed = 0;
        for (const checklist of card.checklists ?? [])
        {
            for (const todo of checklist.todos)
            {
                total++;
                if (todo.completed) completed++;
            }
        }
        return { total, completed };
    });

    /**
     * Given a list of attachments, returns the amount of attachments that actually exist on the disk
     */
    async function amountOfExistingAttachments(attachments: string[])
    {
        let amount = 0;

        for (let attachment of attachments)
        {
            if (attachment !== "" && await exists(await join(SaveLoadManager.getSaveDirectoryPath(), attachment)))
            {
                amount++;
            }
        }

        return amount;
    }

    // Instead of using `{#await amountOfExistingAttachments(...)}` directly in the template (which hides the entire `.icons`
    // row on frame 0 even when a card has 0 attachments, shrinking drag placeholders by ~24px), we resolve the count into
    // `existingAttachmentsCount` synchronously from cache on frame 0 and then verify on disk asynchronously in `$effect`.
    let resolvedAttachments = $state<{ key: string; count: number } | null>(null);
    let attachmentsKey = $derived(
        (card.attachments?.length ?? 0) === 0
            ? ""
            : `${SaveLoadManager.getSaveDirectoryPath()}|${card.attachments!.join("|")}`
    );
    let existingAttachmentsCount = $derived(
        attachmentsKey === ""
            ? 0
            : resolvedAttachments?.key === attachmentsKey
                ? resolvedAttachments.count
                : (existingAttachmentsCountCache.get(attachmentsKey) ?? (card.attachments?.length ?? 0))
    );
    $effect(() => {
        const attachments = card.attachments ?? [];
        const cacheKey = attachmentsKey;
        if (attachments.length === 0)
        {
            // Avoid writing a new object on mount for cards with 0 attachments, which would
            // trigger an unnecessary second reactive pass across every card on the board.
            if (resolvedAttachments !== null) resolvedAttachments = null;
            return;
        }
        let cancelled = false;
        void amountOfExistingAttachments(attachments).then(count => {
            existingAttachmentsCountCache.set(cacheKey, count);
            if (!cancelled) resolvedAttachments = { key: cacheKey, count };
        });
        return () => { cancelled = true; };
    });

    let hovering = $state(false); //Is this component being hovered over

    let justCompleted = $state(false);
    let previousComplete: boolean | undefined = undefined;
    let previousCardId: string | undefined = undefined;
    let completePulseTimer: ReturnType<typeof setTimeout> | undefined;

    $effect(() => {
        const currentCardId = card.id;
        const isNowComplete = card.complete;
        if (previousCardId === currentCardId && previousComplete === false && isNowComplete)
        {
            justCompleted = true;
            clearTimeout(completePulseTimer);
            completePulseTimer = setTimeout(() => justCompleted = false, 480);
        }
        else if (!isNowComplete || previousCardId !== currentCardId)
        {
            justCompleted = false;
            clearTimeout(completePulseTimer);
        }
        previousCardId = currentCardId;
        previousComplete = isNowComplete;
    });

    onDestroy(() => clearTimeout(completePulseTimer));

    function checkIconReveal(_node: Element)
    {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        {
            return { duration: 0 };
        }
        return {
            duration: 280,
            easing: cubicOut,
            css: (t: number) => `width: ${t}em; margin-right: ${t * 0.4}em; opacity: ${Math.min(t * 1.4, 1)}; transform: scale(${0.4 + t * 0.6});`
        };
    }

    // Keep cover image `src` and `aspect-ratio` available synchronously on frame 0 for newly mounted `<Card>` instances
    // (especially svelte-dnd-action shadow placeholders and freshly dropped cards):
    // - `getCachedThumbnail(...)` supplies the already-resolved thumbnail URL immediately so the image doesn't blink blank
    //   while `getThumbnail(...)` waits on async Tauri filesystem IPC calls.
    // - `coverImageDimensionsCache` supplies the image's natural aspect ratio immediately so `style:aspect-ratio` reserves
    //   the exact rendered height even while the browser is still decoding the image, preventing list/card height jumps.
    // - `getThumbnail(...)` still runs in `$effect` to verify on disk or pick up a newly generated worker thumbnail.
    let loadedCoverSrc = $state<{ key: string; src: string } | undefined>(undefined);
    let loadedCoverDims = $state<{ key: string; width: number; height: number } | undefined>(undefined);
    let coverCacheKey = $derived(
        card.coverImage === ""
            ? ""
            : `${SaveLoadManager.getSaveDirectoryPath()}|${card.coverImage}`
    );
    let coverImgSrc = $derived(
        coverCacheKey === ""
            ? ""
            : loadedCoverSrc?.key === coverCacheKey
                ? loadedCoverSrc.src
                : (getCachedThumbnail(card.coverImage, 600) ?? "")
    );
    let coverImageDims = $derived(
        coverCacheKey === ""
            ? undefined
            : loadedCoverDims?.key === coverCacheKey
                ? loadedCoverDims
                : coverImageDimensionsCache.get(coverCacheKey)
    );
    $effect(() => {
        const coverPath = card.coverImage;
        const cacheKey = coverCacheKey;
        if (coverPath === "")
        {
            loadedCoverSrc = undefined;
            loadedCoverDims = undefined;
            return;
        }
        const cachedSrc = getCachedThumbnail(coverPath, 600);
        if (cachedSrc)
        {
            loadedCoverSrc = { key: cacheKey, src: cachedSrc };
        }
        let cancelled = false;
        void getThumbnail(coverPath, 600).then(src => {
            if (!cancelled) loadedCoverSrc = { key: cacheKey, src };
        });
        return () => { cancelled = true; };
    });
</script>

<div class="cardContainer" tabindex="0"
     onclick={async () => {
         if (!readOnly && hovering && shiftKeyState.pressed)
         {
             const deleteCardFunction = () => {
                SaveLoadManager.getData().deleteCard(selectedBoardId.value, card.id);
                if (list) list = SaveLoadManager.getData().getList(selectedBoardId.value, list.id);
             };

             if (!SaveLoadManager.getData().showConfirmationPreferences.deleteCard)
             {
                 deleteCardFunction();
             }
             else
             {
                 const popup = mount(PopupWindow, {props: {description: I18n.t("confirmCardRemoval"), buttonType: "yesno", showConfirmation: true}, target: document.body, intro: true});

                 if (await popup.getAnswer() === true)
                 {
                     await SaveLoadManager.getData().updateConfirmationPreference("deleteCard", popup.getShowConfirmationAgain());
                     deleteCardFunction();
                 }
             }
         }
         else
         {
             displayCardDetails();
         }
     }}
     oncontextmenu={e => {
         if (readOnly || !list) return;
         e.preventDefault();

         mount(CardOptionsMenu, {
             props: {
                 clickEvent: e,
                 card: card,
                 list: list,
                 setList: newList => list = newList,
             },
             target: document.body,
             intro: true
         });
     }}
     class:deleteCard={!readOnly && hovering && shiftKeyState.pressed}
     class:justCompleted={justCompleted}
     onkeydown={e => e.key === "Enter" && displayCardDetails()}
     onmouseenter={() => hovering = true}
     onmouseleave={() => hovering = false}
>
    {#if card.coverImage !== ""}
        <img class="coverImage"
             src={coverImgSrc}
             loading="lazy"
             decoding="async"
             style:aspect-ratio={coverImageDims ? `${coverImageDims.width} / ${coverImageDims.height}` : undefined}
             onload={e => {
                 const img = e.currentTarget as HTMLImageElement;
                 if (img.naturalWidth > 0 && img.naturalHeight > 0 && card.coverImage)
                 {
                     const dims = { width: img.naturalWidth, height: img.naturalHeight };
                     coverImageDimensionsCache.set(coverCacheKey, dims);
                     loadedCoverDims = { key: coverCacheKey, ...dims };
                 }
             }}
        />
    {/if}
    <div class="nonCoverImageContainer">
        <div class="labels">
            {#each resolveLabels() as label}
                {#key invalidateLabels.value}
                    <span style="color: {label.titleColor ?? '#ffffff'}; background-color: {label.color}"
                          class="{showLabelsText ? 'labelsWithText' : 'labelsWithoutText'}"
                          onclick={e => {
                              e.stopPropagation();
                              if (readOnly)
                              {
                                  showLabelsText = !showLabelsText;
                              }
                              else
                              {
                                  SaveLoadManager.getData().showLabelsText = !SaveLoadManager.getData().showLabelsText;
                                  showLabelsText = SaveLoadManager.getData().showLabelsText;
                              }
                          }}
                    >
                        {#if showLabelsText}
                            {label.title ?? ""}
                        {/if}
                    </span>
                {/key}
            {/each}
        </div>
        <div class="title">
            <span class="cardTitle" class:complete={card.complete}>
            {#if card.complete}
                <svg class="completeCheckIcon" transition:checkIconReveal stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M504 256c0 136.967-111.033 248-248 248S8 392.967 8 256 119.033 8 256 8s248 111.033 248 248zM227.314 387.314l184-184c6.248-6.248 6.248-16.379 0-22.627l-22.627-22.627c-6.248-6.249-16.379-6.249-22.628 0L216 308.118l-70.059-70.059c-6.248-6.248-16.379-6.248-22.628 0l-22.627 22.627c-6.248 6.248-6.248 16.379 0 22.627l104 104c6.249 6.249 16.379 6.249 22.628.001z"></path></svg>
            {/if}<!--
                -->{card.title}
            </span>
        </div>
        {#if card.dueDate !== null || card.description !== "" || existingAttachmentsCount > 0 || todoCounts.total > 0}
            <div class="icons" class:complete={card.complete}>
                {#if card.dueDate !== null}
                    <div class="dueDate"
                         class:dueDateOrange={parseInt(card.dueDate) - Date.now() < 86400000 && Date.now() <= parseInt(card.dueDate) && !card.complete}
                         class:dueDateRed={Date.now() > parseInt(card.dueDate) && !card.complete}
                         title={formatDueDate(parseInt(card.dueDate), SaveLoadManager.getData().displayLanguage, card.dueDateIsAllDayEvent ? {dateStyle: "full"} : {dateStyle: "full", timeStyle: "short", hourCycle: SaveLoadManager.getData().use24HourFormat ? "h23" : "h12"})}
                    >
                        <svg style="height: 1em; margin-right: 0.1em" stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="64 64 896 896" xmlns="http://www.w3.org/2000/svg"><path d="M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm0 820c-205.4 0-372-166.6-372-372s166.6-372 372-372 372 166.6 372 372-166.6 372-372 372z"></path><path d="M686.7 638.6L544.1 535.5V288c0-4.4-3.6-8-8-8H488c-4.4 0-8 3.6-8 8v275.4c0 2.6 1.2 5 3.3 6.5l165.4 120.6c3.6 2.6 8.6 1.8 11.2-1.7l28.6-39c2.6-3.7 1.8-8.7-1.8-11.2z"></path></svg>
                        <div style="white-space: nowrap; overflow: hidden">
                            {formatDueDate(parseInt(card.dueDate), SaveLoadManager.getData().displayLanguage, card.dueDateIsAllDayEvent || !SaveLoadManager.getData().showDueDateTimeOnCards ? {day: "numeric", month: "long"} : {minute: "numeric", hour: "numeric", hourCycle: SaveLoadManager.getData().use24HourFormat ? "h23" : "h12", day: "numeric", month: "long"})}
                        </div>
                    </div>
                {/if}
                {#if card.description !== ""}
                    <svg style="height: 1.4em" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25H12" />
                    </svg>
                {/if}
                {#if existingAttachmentsCount > 0}
                    <div class="attachments">
                        <svg style="height: 1em" stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="none" stroke-width="2" d="M22,12 C22,12 19.0000009,15.0000004 13.0000004,21.0000004 C6.99999996,27.0000004 -2.00000007,18.0000004 3.99999994,12.0000004 C9.99999996,6.00000037 9,7.00000011 13,3.00000008 C17,-0.999999955 23,4.99999994 19,9.00000005 C15,13.0000002 12.0000004,16.0000007 9.99999995,18.0000004 C7.99999952,20 5,17 6.99999995,15.0000004 C8.99999991,13.0000007 16,6 16,6"></path></svg>
                        {existingAttachmentsCount}
                    </div>
                {/if}
                {#if todoCounts.total > 0}
                    <div class="todos">
                        <svg style="height: 1em" stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M168.531 215.469l-29.864 29.864 96 96L448 128l-29.864-29.864-183.469 182.395-66.136-65.062zm236.802 189.864H106.667V106.667H320V64H106.667C83.198 64 64 83.198 64 106.667v298.666C64 428.802 83.198 448 106.667 448h298.666C428.802 448 448 428.802 448 405.333V234.667h-42.667v170.666z"></path></svg>
                        {`${todoCounts.completed}/${todoCounts.total}`}
                    </div>
                {/if}
            </div>
        {/if}
    </div>
</div>

<style>
    .cardContainer {
        cursor: pointer;
        border-radius: 4px;
        border: 1px solid var(--border);
        background: rgba(var(--background-color-rgb-values), 0.5);
        background-position: center;
        transition: 0.3s;
        min-height: 1em;
        user-select: none;
    }

    .cardContainer:hover {
        background: var(--background-color);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.5);
    }

    .cardContainer.justCompleted {
        animation: cardCompletePulse 460ms ease-out;
    }

    @keyframes cardCompletePulse {
        0% {
            border-color: var(--success);
            box-shadow: 0 0 0 0 color-mix(in srgb, var(--success) 55%, transparent);
            background-color: color-mix(in srgb, var(--success) 16%, rgba(var(--background-color-rgb-values), 0.5));
        }
        45% {
            border-color: var(--success);
            box-shadow: 0 0 0 5px color-mix(in srgb, var(--success) 0%, transparent);
            background-color: color-mix(in srgb, var(--success) 10%, rgba(var(--background-color-rgb-values), 0.5));
        }
        100% {
            border-color: var(--border);
            box-shadow: 0 0 0 6px transparent;
        }
    }

    :global(.deleteCard):hover {
        background: var(--danger) !important;
        border: 1px solid var(--danger) !important;
        background-image: url("data:image/svg+xml;charset=utf-8, %3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='white'%3E%3Cpath fill-rule='evenodd' d='M16.5 4.478v.227a48.816 48.816 0 013.878.512.75.75 0 11-.256 1.478l-.209-.035-1.005 13.07a3 3 0 01-2.991 2.77H8.084a3 3 0 01-2.991-2.77L4.087 6.66l-.209.035a.75.75 0 01-.256-1.478A48.567 48.567 0 017.5 4.705v-.227c0-1.564 1.213-2.9 2.816-2.951a52.662 52.662 0 013.369 0c1.603.051 2.815 1.387 2.815 2.951zm-6.136-1.452a51.196 51.196 0 013.273 0C14.39 3.05 15 3.684 15 4.478v.113a49.488 49.488 0 00-6 0v-.113c0-.794.609-1.428 1.364-1.452zm-.355 5.945a.75.75 0 10-1.5.058l.347 9a.75.75 0 101.499-.058l-.346-9zm5.48.058a.75.75 0 10-1.498-.058l-.347 9a.75.75 0 001.5.058l.345-9z' clip-rule='evenodd' /%3E%3C/svg%3E") !important; /* https://stackoverflow.com/a/41407516 */
        background-repeat: no-repeat !important;
        background-position: center !important;
        min-height: 2em !important;
    }

    :global(.deleteCard img), :global(.deleteCard div) {
        visibility: hidden;
    }

    .nonCoverImageContainer {
        padding: 0.5em;
    }

    .labels {
        padding-bottom: 0.5em;
        display: flex;
        gap: 0.5em;
        flex-wrap: wrap;
    }

    .labels:empty {
        padding: 0;
    }

    .labels span:hover {
        filter: brightness(70%);
    }

    .labelsWithoutText {
        height: 0.5em;
        width: 2.4em;
        border-radius: 100px;
        /* Avoid `transition: all` because CSS transitions discrete `visibility: visible -> hidden` at the very end of the duration, causing labels to linger on top of `.deleteCard` for 200ms before snapping away. */
        transition: filter 0.2s, width 0.2s, height 0.2s, border-radius 0.2s, padding 0.2s;
    }

    .labelsWithText {
        min-width: 2.4em;
        height: 1.35em;
        text-overflow: ellipsis;
        overflow: hidden;
        border-radius: 0.25em;
        padding: 0 0.25em;
        white-space: nowrap;
        text-align: center;
        transition: filter 0.2s, width 0.2s, height 0.2s, border-radius 0.2s, padding 0.2s;
    }

    .icons {
        display: flex;
        flex-flow: row wrap;
        column-gap: 1em;
        row-gap: 0.25em;
        align-items: center;
        padding-top: 0.5em;
        transition: color 0.3s ease;
    }

    .icons.complete {
        color: var(--success);
    }

    .icons:empty {
        padding: 0;
    }

    .attachments, .todos, .dueDate {
        display: flex;
        gap: 0.2em;
        align-items: center;
        transition: color 0.3s ease;
    }

    .coverImage {
        width: 100%;
        max-height: 13em;
        min-height: 5em;
        object-fit: contain;
        border-radius: 4px 4px 0 0;
    }

    .cardTitle {
        word-break: break-word;
        /* Keep `text-decoration-line: none` on incomplete cards instead of hiding a permanent
           `line-through` with `transparent`: Chromium's Ctrl+F highlight repaints active text
           decorations to the highlight's text color, which would reveal a phantom strikethrough. */
        text-decoration-line: none;
        text-decoration-color: transparent;
        transition: color 0.3s ease, text-decoration-color 0.3s ease;
    }

    .cardTitle.complete {
        color: var(--success);
        text-decoration-line: line-through;
        text-decoration-color: var(--success);
    }

    .completeCheckIcon {
        width: 1em;
        height: 1em;
        stroke: var(--success);
        fill: var(--success);
        margin-right: 0.4em;
        vertical-align: -0.12em;
    }

    @media (prefers-reduced-motion: reduce) {
        .cardContainer.justCompleted {
            animation: none;
        }
        .cardTitle, .icons, .dueDate {
            transition: none;
        }
    }

    .dueDateRed {
        color: var(--danger);
    }

    .dueDateOrange {
        color: var(--warning);
    }

    .title {
        display: flex;
        column-gap: 0.3em;
        align-items: center;
    }
</style>