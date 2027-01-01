<script lang="ts">
    import {slide} from "svelte/transition";
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {type Card as CardInterface, cardContainsString, type List} from "../../scripts/Board";
    import {cardFilters, searchBarValue, selectedBoardId} from "../../scripts/Stores.svelte.js";
    import {dndzone} from "svelte-dnd-action";
    import {flip} from "svelte/animate";
    import Card from "./Card.svelte";
    import ListOptionsMenu from "./ListOptionsMenu.svelte";
    import CreateNewCard from "./CreateNewCard.svelte";
    import {mount} from "svelte";
    import {I18n} from "../../scripts/I18n/I18n";
    import {info} from "@tauri-apps/plugin-log";

    interface Props {
        cards: CardInterface[];
        onDrop: (visibleCardsAfterDrag: CardInterface[], visibleCardIdsBeforeDrag: Set<string>) => void;
        dragDisabled: boolean;
        setDragDisabled: Function;
        inTransitionDelay: number;
        list: List;
        lists: List[];
        showLabelsText: boolean;
    }

    let {
        cards,
        onDrop,
        dragDisabled,
        setDragDisabled,
        inTransitionDelay,
        list = $bindable(),
        lists = $bindable(),
        showLabelsText = $bindable(),
    }: Props = $props();

    // Keep a local copy for svelte-dnd-action drag previews (`onconsider`) instead of mutating the `cards` prop.
    // When board filters are active, `cards` only contains the filtered subset, so `onfinalize` needs the untouched
    // pre-drag `cards` prop to tell which cards were filtered out vs. dragged out - otherwise filtered-out cards
    // would be overwritten and permanently deleted from the list when dropping a card.
    let displayedCards: CardInterface[] = $derived(cards);
    // Shared between `use:dndzone` and `animate:flip` so svelte-dnd-action's drop timing matches the flip animation.
    const cardFlipDurationMs = 200;


    $effect(() =>
    {
        // svelte-dnd-action automatically adds `tabindex=0` to the `.card` wrapper divs; scope the
        // query to this list's own container instead of scanning the entire document per list.
        if (!cardsHolderElement) return;
        void displayedCards.length;
        cardsHolderElement.querySelectorAll<HTMLElement>('.card').forEach(card => {
            card.tabIndex = -1;
        });
    });

    /**
     * After we created a new list, this function will be called to scroll to the `createNewList` component, so that it is visible on screen again since it will be pushed to the side by the new list that was just created.
     * If there aren't that many lists, and the `createNewList` component is still visible on the screen. The function will still be called however we won't see anything change visually, since .scrollIntoView() won't do anything because the `createNewList` component is still visible.
     *
     * We call this function when the intro animation of each list starts. If we would call the scrollIntoView() function to early, we wouldn't scroll since the UI wouldn't have refreshed yet to show the new list and the `createNewList` component would still be on screen. It might not be ideal but I figured out that `onintrostart` gets fired once this component is visible on screen. So we we can use `onintrostart` to execute this scrollIntoView() function.
     * However, if we don't check whether or not the `createNewList` component contains the `newListCreating` styleclass. We would also scroll to the `createNewList` when we just open a board. We don't want that, we only want to scroll to the `createNewList` component if we are adding new lists. This is the case when the `newListCreating` styleclass is applied to the `createNewList` component, hence the if that checks whether or not this styleclass is applied.
     */
    function scrollToCreateNewListDiv()
    {
        let createNewListDiv: HTMLElement | null = document.getElementById("createNewListDiv");

        if (createNewListDiv?.classList.contains("newListCreating"))
        {
            createNewListDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    function handleDndConsiderCards(e)
    {
        displayedCards = e.detail.items;
    }

    function handleDndFinalizeCards(e)
    {
        info("Dragged card from/to list:" + list.id);
        displayedCards = e.detail.items;
        onDrop(e.detail.items, new Set(cards.map(card => card.id)));
    }

    function handleDraggedElement(draggedElement, data, index) {
    }

    let editingTitle: boolean = $state(false); //We use a span to display the list title when we are not editing it, and an input element when we are. We do this since we can't drag the list by the input element.
    let titleTextAreaElement: HTMLElement = $state();

    function autoHeightTextArea()
    {
        titleTextAreaElement = document.getElementById("titleTextAreaElement")!;
        titleTextAreaElement.style.height = (titleTextAreaElement.scrollHeight) + "px";
    }

    let outerWrapperElement: HTMLElement = $state();
    let cardsHolderElement: HTMLElement = $state();

    function applyOverFlowedStyleClasses()
    {
        if (!outerWrapperElement) return;
        if (outerWrapperElement.scrollHeight > outerWrapperElement.clientHeight)
        {
            outerWrapperElement.classList.add('overflowed');
        }
        else
        {
            outerWrapperElement.classList.remove('overflowed');
        }
    }

    // Re-check whether the list overflows whenever either the scroll container or card stack changes size
    // (e.g. after initial layout, cover images loading, window resize, or adding/removing cards), so the
    // right-side scrollbar margin is applied immediately instead of waiting for the first scroll event.
    // Deferring the class toggle to rAF avoids `ResizeObserver loop completed with undelivered notifications.`
    // errors caused by mutating `margin-right` synchronously inside a ResizeObserver callback.
    $effect(() =>
    {
        if (!outerWrapperElement || !cardsHolderElement) return;
        let rafId: number | undefined;
        const scheduleOverflowCheck = () => {
            if (rafId !== undefined) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                rafId = undefined;
                applyOverFlowedStyleClasses();
            });
        };
        const observer = new ResizeObserver(scheduleOverflowCheck);
        observer.observe(outerWrapperElement);
        observer.observe(cardsHolderElement);
        applyOverFlowedStyleClasses();
        return () => {
            if (rafId !== undefined) cancelAnimationFrame(rafId);
            observer.disconnect();
        };
    });

    function shouldCardBeHidden(card: CardInterface)
    {
        return !(cardContainsString(card, searchBarValue.value));
    }
</script>

<div class="list" in:slide|global={{delay: inTransitionDelay * 100}} onintrostart={scrollToCreateNewListDiv} onmouseenter={() => setDragDisabled(false)} oncontextmenu={e => e.stopPropagation()}>
    <div class="titleHolder">
        {#if !editingTitle}
            <span class="listTitle" onclick={() => editingTitle = true} style="height: 100%; min-height: 1em">
                {list.title}
            </span>
        {:else}
            <textarea class="listTitle" bind:this={titleTextAreaElement} id="titleTextAreaElement"
                onfocusout={_ => editingTitle = false}
                bind:value={list.title}
                onmouseover={() => titleTextAreaElement.focus()}
                oninput={() => {
                    autoHeightTextArea();
                    SaveLoadManager.getData().setListTitle(list.title, selectedBoardId.value, list.id);
                }}
                use:autoHeightTextArea
                onkeydown={e => (e.key === "Enter") && (editingTitle = false)}
                spellcheck="false"
            >{list.title}</textarea>
        {/if}
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" class="listOptionsMenu"
             onclick={e => mount(ListOptionsMenu, {props: {clickEvent: e, list, setList: newList => list = newList, setLists: newLists => lists = newLists}, target: document.body, intro: true})}
        >
            <path stroke-linecap="round" stroke-linejoin="round" d="M6.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0zM12.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0zM18.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
        </svg>
    </div>
    {#key searchBarValue.value}
        {#if searchBarValue.value !== "" || cardFilters.labelIds.length > 0 || cardFilters.dueDate !== Number.MAX_SAFE_INTEGER || cardFilters.complete || cardFilters.incomplete}
            <span class="amountOfCardsMatchedFilter">
                {displayedCards.filter(card => !shouldCardBeHidden(card)).length + " " + (displayedCards.filter(card => !shouldCardBeHidden(card)).length === 1 ? I18n.t("cardMatchedFilters") : I18n.t("cardsMatchedFilters"))}
            </span>
        {/if}
    {/key}
    <div class="outerWrapper" bind:this={outerWrapperElement} onscroll={applyOverFlowedStyleClasses}>
<!--`outerWrapper` has `overflow-y: auto`, so `cardsHolder` uses `0.75em` vertical padding (matching the scrollbar track's `0.75em` vertical margin) to give the first and last cards' `0.6em` hover drop-shadow enough room to fade out cleanly without clipping.
    `morphDisabled: true` prevents svelte-dnd-action from resizing/repositioning the floating dragged card to match its shadow placeholder (which caused cards grabbed near the bottom to jump).
    `useCursorForDetection: true` detects drop slots under the pointer instead of the dragged card's geometric center, which feels much more natural on tall cards with cover images.-->
        <div class="cardsHolder" bind:this={cardsHolderElement} use:dndzone={{items: displayedCards, type:"card", flipDurationMs: cardFlipDurationMs, morphDisabled: true, useCursorForDetection: true, dropTargetStyle: {}, dragDisabled: dragDisabled, zoneTabIndex: -1, zoneItemTabIndex: -1, transformDraggedElement: handleDraggedElement}} onconsider={handleDndConsiderCards} onfinalize={handleDndFinalizeCards} onscroll={() => setDragDisabled(true)}>
            {#each displayedCards as card (card.id)}
                <div class="card" animate:flip={{duration: cardFlipDurationMs}}>
                    {#if !shouldCardBeHidden(card)}
                        <Card {card} bind:list bind:showLabelsText/>
                    {/if}
                </div>
            {/each}
            {#if displayedCards.length === 0}
                <div class="emptyCard" onmouseenter={() => setDragDisabled(true)}>
                    {I18n.t("dropCardHere")}
                </div>
            {/if}
        </div>
    </div>
    <div class="createNewCardWrapper" onmouseenter={() => setDragDisabled(true)} onmouseleave={() => setDragDisabled(false)}>
        <CreateNewCard bind:list {outerWrapperElement}/>
    </div>
</div>

<style>
    .list {
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        /*
            Cap list height at 0.5rem above BoardScreen's bottom horizontal scrollbar.
            Using a flex column on `.list` (instead of a hardcoded JS `maxHeight` on `.outerWrapper`) lets
            `.outerWrapper` automatically adapt to multi-line list titles, the filter-match banner, different
            `--list-font-size` values, and expanding/collapsing `CreateNewCard`.

            100dvh  - dynamic viewport height (tracks mobile browser address/nav bars)
            3.15rem - navbar total height in `NavBar.svelte` (`2em` height + `0.65em` top + `0.5em` bottom padding; no desktop 30px titlebar on web)
            1rem    - `.listsHolder` top padding (`0.5rem`) + desired bottom gap above the scrollbar (`0.5rem`)
            10px    - bottom horizontal scrollbar height (`::-webkit-scrollbar` in `index.html`)
        */
        max-height: calc(100vh - 3.15rem - 1rem - 10px);
        max-height: calc(100dvh - 3.15rem - 1rem - 10px);
        background-color: rgba(var(--background-color-rgb-values), 0.3);
        backdrop-filter: blur(10px);
        border-radius: 4px;
        padding: 0;
        transition: 0.4s;
        color: var(--main-text);
        width: var(--list-width, 17.25rem);
        font-size: var(--list-font-size, 100%);
        border: 1px solid rgba(var(--background-color-rgb-values), 0.4);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
        cursor: pointer;
    }

    .createNewCardWrapper {
        flex-shrink: 0;
    }

    .cardsHolder {
        padding: 0.75em 0.5em 0.75em 0.5em;
        display: flex;
        flex-direction: column;
        gap: 0.5em;
        overflow: visible;
    }

    .card:empty {
        display: none;
    }

    .outerWrapper {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
    }

    /*Gets applied when there are too many cards so a scrollbar gets displayed. In that case we add a right margin so that the scrollbar isn't glued to side of the container but that there is some space in between.*/
    :global(.outerWrapper.overflowed) {
        margin-right: 0.25em;
    }

    .emptyCard {
        height: 3em;
        border: 2px dashed rgba(var(--main-text-rgb-values), 0.5);
        border-radius: 4px;
        display: flex;
        justify-content: center;
        flex-direction: column;
        text-align: center;
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
        cursor: auto;
    }

    ::-webkit-scrollbar-track {
        margin: 0.75em 0;
    }

    /* Handle */
    ::-webkit-scrollbar-thumb {
        background-color: rgba(var(--main-text-rgb-values), 0.1);
        cursor: default;
    }

    /* Handle on hover */
    ::-webkit-scrollbar-thumb:hover {
        background: var(--unselected-button);
    }

    .listTitle {
        background-color: transparent;
        border: none;
        border-radius: 2px;
        font-size: 1em;
        font-weight: bold;
        padding: 0 0.5em 0 0.5em;
        max-width: 100%;
        width: 100%;
        height: 1.5em;
        resize: none;
        word-break: break-word;
        display: inline-block;
    }

    .titleHolder {
        display: flex;
        flex-shrink: 0;
        align-items: center;
        margin: 0.75em 0.5em 0 0.25em;
    }

    .titleHolder svg {
        width: 1.5em;
        stroke: var(--main-text);
        transition: 0.3s;
        border-radius: 4px;
    }

    .titleHolder svg:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.3);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
    }

    .amountOfCardsMatchedFilter {
        flex-shrink: 0;
        margin: 0.25em 1em 0 0.75em;
        font-weight: 200;
        color: rgba(var(--main-text-rgb-values), 0.75);
        display: block;
    }
</style>