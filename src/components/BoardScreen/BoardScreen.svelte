<script lang="ts">
    import {
        cardFilters,
        dueDatesOverviewPopupIsVisible, listsSortOrder,
        selectedBoardId, selectedCardId
    } from "../../scripts/Stores.svelte.js";
    import type {Card, List as ListInterface} from "../../scripts/Board";
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {open} from "@tauri-apps/plugin-dialog";
    import {
        imageExtensions,
        removeFileFromSaveDirectory,
        saveAbsoluteFilePathToSaveDirectory
    } from "../../scripts/TakmaDataFolderIO";
    import CreateNewList from "./CreateNewList.svelte";
    import List from "./List.svelte";
    import {dndzone} from "svelte-dnd-action";
    import {flip} from "svelte/animate";
    import {onDestroy, onMount, untrack} from "svelte";
    import CardDetails from "./CardDetails.svelte";
    import {I18n} from "../../scripts/I18n/I18n";
    import {convertFileSrc} from "@tauri-apps/api/core";
    import {listen} from "@tauri-apps/api/event";
    import {join} from "@tauri-apps/api/path";
    import {readDir, remove} from "@tauri-apps/plugin-fs";
    import {toast} from "svelte-sonner";
    import {info} from "@tauri-apps/plugin-log";
    import {evictBoardBackground} from "../../scripts/BoardBackgroundPreloader";

    let createNewCardElements;
    let createNewListElement;
    onMount(() =>
    {
        info("Opening board: " + selectedBoardId.value);
        createNewCardElements = Array.from(document.querySelectorAll('.newCard'));
        createNewListElement = document.getElementById('createNewListDiv');

        window.addEventListener("keydown", listenToKeyDown);
    });

    function listenToKeyDown(e: KeyboardEvent)
    {
        if ((e.key === "Escape" || (e.key.toLowerCase() === "w" && e.ctrlKey)) && createNewCardElements.every(newCardElement => !newCardElement.classList.contains("newCardCreating")) && !createNewListElement.classList.contains("newListCreating") && SaveLoadManager.getData().onboardingCompleted && !dueDatesOverviewPopupIsVisible.value)
        {// key(s) to close pressed && create new card div styleclass isn't applied i.e. we aren't "creating"/entering a new card title && create new list div styleclass isn't applied i.e. we aren't "creating"/entering a new list title. This means we can close the board window, otherwise we would close the board window, while we might have intended to close the create new card/create new list element.
            selectedBoardId.value = "";
            cardFilters.labelIds = [];
            cardFilters.dueDates = [];
        }
        else if ((e.key === "Escape" || (e.key.toLowerCase() === "w" && e.ctrlKey)) && !SaveLoadManager.getData().onboardingCompleted)
        {
            toast(I18n.t("shortcutNotAvailableDuringOnboarding"));
        }
    }

    function removeKeyDownListeners()
    {
        window.removeEventListener("keydown", listenToKeyDown);
    }

    onDestroy(() => {
        removeKeyDownListeners();
    });

    /**
     * If the user right clicks on the container div, i.e. the background image, this function gets called to replace the background image.
     */
    async function handleContainerRightClick()
    {
        const selectedFile = await open({
            multiple: false,
            filters: [{
                name: I18n.t("image"),
                extensions: imageExtensions
            }]
        });
        if (selectedFile !== null && typeof(selectedFile) === "string")
        {
            let savedFilePath = await saveAbsoluteFilePathToSaveDirectory(selectedFile, selectedBoardId.value); //We save the selected image by the user to Takma's data folder, this way we can still access it even if the original file is deleted/moved
            await setBoardBackgroundImage(savedFilePath);
        }
    }

    let unlisten;
    (async () => {unlisten = await listen('tauri://drag-drop', async event => {
        if (selectedCardId.value == "") //We only want to react to this filedrop event if there isn't a card selected. Otherwise it would mean the drop event was meant to drop attachements onto a card. Rather than to change the background image of the board.
        {
            await handleContainerFileDrop(event.payload.paths[0]);
        }
    })})();
    onDestroy(() => {
        unlisten();
    });

    /**
     * If the user drops a file on the container div, i.e. the background image, this function gets called to replace the background image.
     */
    async function handleContainerFileDrop(droppedFile: String)
    {

        if (imageExtensions.includes(droppedFile.getFileExtension().toLowerCase()))
        {
            let savedPath = await saveAbsoluteFilePathToSaveDirectory(droppedFile, selectedBoardId.value);
            await setBoardBackgroundImage(savedPath);
        }
    }

    async function setBoardBackgroundImage(pathToImage: string)
    {
        if (pathToImage != undefined)
        {
            let backgroundImagePath: string = SaveLoadManager.getData().getBoard(selectedBoardId.value).backgroundImagePath;

            await removeFileFromSaveDirectory(backgroundImagePath);
            evictBoardBackground(backgroundImagePath);

            SaveLoadManager.getData().setBoardBackgroundImage(selectedBoardId.value, pathToImage);

            const imgUrl: string = convertFileSrc(await join(SaveLoadManager.getSaveDirectoryPath(), pathToImage));
            document.body.style.backgroundImage = `url('${imgUrl.replace(/'/g, "\\'")}')`; //Tauri can't display the absolute path to the image, so the convertFileSrc() function returns an url that we can then use here to display the image.
        }
    }

    let lists: ListInterface[] = $state([]); // The actual data is loaded via the $effect below.
    // This $effect ensures that the 'lists' variable is automatically updated whenever the 'selectedBoardId' changes.
    // This is crucial for scenarios where the board screen is already open, but the user navigates to a different board (e.g., by clicking a Takma link).
    // In such cases, the $effect will re-run, fetching the correct lists for the newly selected board and triggering a re-render of the component.
    $effect(() => {
        listsSortOrder.value = (a, b) => 0; // Clear sort order of lists when opening a new board
        lists = SaveLoadManager.getData().getBoard(selectedBoardId.value).lists;
    });

    // Refresh lists/cards live when an item is restored into this board (e.g. Undo toast or Recycle bin)
    $effect(() => {
        const handleWorkspaceChanged = (event: Event) => {
            const detail = (event as CustomEvent<{type: string; boardId?: string}>).detail;
            if (!selectedBoardId.value) return;
            if ((detail?.type === "lists" || detail?.type === "cards") && (!detail.boardId || detail.boardId === selectedBoardId.value))
            {
                const currentBoard = SaveLoadManager.getData().getBoard(selectedBoardId.value);
                if (!currentBoard) return;
                lists = currentBoard.lists.map(list => ({...list, cards: [...list.cards]}));
            }
        };
        window.addEventListener("takma-workspace-changed", handleWorkspaceChanged);
        return () => window.removeEventListener("takma-workspace-changed", handleWorkspaceChanged);
    });

    // Gets called when the value of `listsSortOrder` changes.
    $effect(() => {
        lists = untrack(() => lists).sort(listsSortOrder.value);
        SaveLoadManager.getData().setLists(selectedBoardId.value, untrack(() => $state.snapshot(lists)));
    })

    let dragDisabled = $state(false);
    let setDragDisabled = (bool) => {
        dragDisabled = bool;
    };

    /**
     * This function gets called when we change the order of a list/card by dragging them around. Once the dragging is finalized, this function gets called
     */
    function onFinalDragUpdate(newListsData: ListInterface[])
    {
        lists = newListsData;
        SaveLoadManager.getData().setLists(selectedBoardId.value, $state.snapshot(newListsData));
    }

    function handleDndConsiderLists(e)
    {
        lists = e.detail.items;
    }

    function handleDndFinalizeLists(e)
    {
        onFinalDragUpdate(e.detail.items);
    }

    /**
     * Reconciles the post-drag visible cards (`visibleCardsAfterDrag`) back into the list's full unfiltered card array.
     * When filters are active, overwriting `lists[listIndex].cards` directly with `visibleCardsAfterDrag` would permanently
     * delete all filtered-out cards. Using `visibleCardIdsBeforeDrag`, hidden cards stay in place, only dragged-out
     * visible cards are removed, reordered visible cards update in place, and incoming cards are anchored next to
     * their visible neighbors.
     */
    function handleCardsFinalize(listIndex: number, visibleCardsAfterDrag: Card[], visibleCardIdsBeforeDrag: Set<string>)
    {
        const allCards = lists[listIndex].cards; // Full unfiltered list before this drop
        const allCardIds = new Set(allCards.map(card => card.id));
        const visibleCardIdsAfterDrag = new Set(visibleCardsAfterDrag.map(card => card.id));
        // Cards that already belonged to this list and are still in it, in their new post-drag order
        const stayedVisibleCards = visibleCardsAfterDrag.filter(card => allCardIds.has(card.id));

        // Pass 1: Rebuild the list from `allCards`, handling hidden, stayed, and dragged-out cards
        let stayedIndex = 0;
        const merged: Card[] = [];
        for (const card of allCards)
        {
            if (!visibleCardIdsBeforeDrag.has(card.id) && !visibleCardIdsAfterDrag.has(card.id))
            {
                // This card was filtered out (hidden) during the drag, so keep it untouched in its original slot
                merged.push(card);
            }
            else if (visibleCardIdsAfterDrag.has(card.id) && stayedIndex < stayedVisibleCards.length)
            {
                // This slot held a visible card that stayed in the list; fill it with the next stayed card in its new order
                merged.push(stayedVisibleCards[stayedIndex++]);
            }
            // Otherwise, the card was visible before the drag (`visibleCardIdsBeforeDrag`) and is no longer in
            // `visibleCardsAfterDrag` - meaning the user dragged it out into another list, so we omit it.
        }

        // Pass 2: Insert any cards newly dragged in from another list right next to their visible neighbors
        for (let i = 0; i < visibleCardsAfterDrag.length; i++)
        {
            const card = visibleCardsAfterDrag[i];
            if (allCardIds.has(card.id)) continue; // Already placed during Pass 1

            // Pick a visible neighbor already in `merged` to anchor this new card next to:
            // - If dropped after another visible card (`i > 0`), anchor to the card right before it.
            // - If dropped at the very top (`i === 0`), anchor to the first existing visible card after it.
            const anchor = i > 0
                ? visibleCardsAfterDrag[i - 1]
                : visibleCardsAfterDrag.slice(1).find(otherCard => allCardIds.has(otherCard.id));
            const anchorIndex = anchor ? merged.findIndex(mergedCard => mergedCard.id === anchor.id) : -1;

            if (anchorIndex !== -1)
            {
                // Insert right after the preceding card (`anchorIndex + 1`), or right before the following card (`anchorIndex`)
                merged.splice(i > 0 ? anchorIndex + 1 : anchorIndex, 0, card);
            }
            else
            {
                // No visible anchor exists (e.g. the list only contained hidden cards), so append at the end
                merged.push(card);
            }
        }

        lists[listIndex].cards = merged;
        onFinalDragUpdate([...lists]);
    }

    function filterCards(cardsToFilter: Card[]): Card[]
    {
        cardsToFilter = cardsToFilter
            .filter(card => card.dueDate === null && cardFilters.dueDate === Number.MAX_SAFE_INTEGER || card.dueDate !== null && card.dueDate - Date.now() < cardFilters.dueDate)
            .filter(card => !cardFilters.complete && !cardFilters.incomplete || cardFilters.complete && card.complete || cardFilters.incomplete && !card.complete);

        for (let labelId of cardFilters.labelIds)
        {
            cardsToFilter = cardsToFilter.filter(card => card.labelIds.includes(labelId));
        }

        return cardsToFilter;
    }

    /**
     * Sometimes attachments/the cover image of cards or the background image of the board don't get removed when they are no longer needed.
     * This function loops through all of the files in the directory of the board, and removes all the files which aren't referenced by either the attachments/the cover image of cards in this board, or the background image of this board.
     */
    async function removeDanglingAttachments()
    {
        const filesOnDisk = await readDir(await join(SaveLoadManager.getSaveDirectoryPath(), SaveLoadManager.getBoardFilesDirectory(), selectedBoardId.value), {recursive: false}) //All of the files in the directory associated with this board
        const boardFiles = await SaveLoadManager.getData().getAllFilesRelatedToBoard(selectedBoardId.value);

        for (const fileOnDisk of filesOnDisk.map(file => file.name))
        {
            if (fileOnDisk && !boardFiles.includes(fileOnDisk))
            {
                await remove(await join(SaveLoadManager.getSaveDirectoryPath(), SaveLoadManager.getBoardFilesDirectory(), selectedBoardId.value, fileOnDisk));
            }
        }
    }
    // Defer dangling-attachment disk cleanup slightly so filesystem scanning doesn't compete with the board opening animation.
    setTimeout(() => {
        if (selectedBoardId.value) void removeDanglingAttachments();
    }, 500);

    let initialAmountOfLists = 0;
    $effect(() => {
        initialAmountOfLists = initialAmountOfLists === 0 ? lists.length : initialAmountOfLists;
    });

    let showLabelsText = $state(false); // Defines whether or not the labels on cards on the board screen should show their text. When `false`, only the color will be shown.
    onMount(() => {
        showLabelsText = SaveLoadManager.getData().showLabelsText;
    });
</script>

<div class="container" title={I18n.t("changeBackgroundImage")} oncontextmenu={handleContainerRightClick}>
    <!-- `flipDurationMs: 300` matches `animate:flip` below; `morphDisabled: true` avoids resizing/shifting the dragged list to match its shadow placeholder. -->
    <div title="" class="listsHolder" use:dndzone={{items: lists, type:"list", flipDurationMs: 300, morphDisabled: true, dropTargetStyle: {}, dragDisabled: dragDisabled}} onconsider={handleDndConsiderLists} onfinalize={handleDndFinalizeLists}>
        {#each lists as list, listIndex (list.id)}
            <div animate:flip={{duration: 300}} style="height: 1em">
            <!-- Setting any non-zero height (e.g. `height: 1em`) prevents a quirky visual bug where lists "jump" downwards when dragged. This happens due to incorrect y-position calculations in svelte-dnd-action when the height is dynamic. Any height value other than 0 will fix the issue. -->
                {#key cardFilters}
                    <List
                        cards={filterCards(list.cards)}
                        onDrop={(visibleCardsAfterDrag, visibleCardIdsBeforeDrag) => handleCardsFinalize(listIndex, visibleCardsAfterDrag, visibleCardIdsBeforeDrag)}
                        dragDisabled={dragDisabled}
                        setDragDisabled={setDragDisabled}
                        inTransitionDelay={listIndex < initialAmountOfLists ? listIndex : 0}
                        bind:list={() => lists[listIndex], newList => lists[listIndex] = newList}
                        bind:lists
                        bind:showLabelsText
                    />
                {/key}
            </div>
        {/each}
        <div onmouseenter={() => setDragDisabled(true)}>
            <CreateNewList bind:lists/>
        </div>
    </div>
</div>
<CardDetails
        refreshList={(newList) => {
            const listIndex = lists.findIndex(list => list.id === newList.id);
            lists[listIndex] = newList;
        }}
        refreshCard={(cardToRefresh) => {
            for (let list of lists)
            {
                for (let [cardIndex, card] of list.cards.entries())
                {
                    if (card.id === cardToRefresh?.id)
                    {
                        list.cards[cardIndex] = cardToRefresh ?? list.cards[cardIndex];
                        return;
                    }
                }
            }
        }}
        reloadLists={() => lists = SaveLoadManager.getData().getBoard(selectedBoardId.value).lists}
/>

<style>
    .container {
        position: relative;
        z-index: 0;
        height: calc(100vh - 4px - 30px - 2em - (2 * 8px) + 0.5em); /* 100vh - the borderwidth in the `.bodyNotMaximized` styleclass in `index.html` - height title bar in the `.titlebar` styleclass in `index.html` - navbar height in the `.containingDiv` styleclass in `NavBar.svelte` - (2 * height of the scrollbar at the bottom) + extra padding */
        display: flex;
        overflow-x: scroll;
        overflow-y: hidden;
        /* Adjust spacing so the drop shadow doesn't get cut off: Adding padding-top creates space inside the element, while a negative margin-top pulls the element up visually without clipping the shadow. */
        padding-top: 0.75em;
        margin-top: -0.75em;
    }

    /* Handle */
    ::-webkit-scrollbar-thumb {
        background-color: rgba(var(--background-color-rgb-values), 0.5);
        border-radius: 8px;
    }

    /* Handle on hover */
    ::-webkit-scrollbar-thumb:hover {
        background: var(--unselected-button);
    }

    .listsHolder {
        display: flex;
        padding: 0.5em;
        align-items: flex-start;
        gap: 0.75em;
    }
</style>