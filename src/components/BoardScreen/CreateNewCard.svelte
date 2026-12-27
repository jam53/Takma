<script lang="ts">
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {selectedBoardId} from "../../scripts/Stores.svelte.js";
    import {onMount, tick} from "svelte";
    import {clickOutside} from "../../scripts/ClickOutside";
    import {I18n} from "../../scripts/I18n/I18n";
    import type {List} from "../../scripts/Board";

    interface Props {
        list: List,
        outerWrapperElement: HTMLElement;
    }

    let { list = $bindable(), outerWrapperElement = $bindable() }: Props = $props();

    let isCreating = $state(false);
    let createNewCardDiv: HTMLElement = $state();
    let formInnerElement: HTMLElement = $state();
    let newCardTitleInput: HTMLInputElement = $state();
    let newCardTitleValue = $state("");

    function handleKeyDown(e: KeyboardEvent)
    {
        e.stopPropagation();
        if (e.key === "Enter" && !isCreating)
        {
            void openCreateNewCard();
        }

        if ((e.key === "Escape" || (e.key.toLowerCase() === "w" && e.ctrlKey)) && isCreating)
        {// key(s) to close pressed && we are "creating"/entering a new card title
            closeCreateNewCard();
        }
    }

    function createNewCard(e?: Event)
    {
        e?.stopPropagation();
        SaveLoadManager.getData().createNewCard(newCardTitleValue, selectedBoardId.value, list.id);
        list = SaveLoadManager.getData().getList(selectedBoardId.value, list.id);

        newCardTitleValue = ""; //When we just created a card, the createNewCard "screen" will still be open in case the user wants to create another card. But we don't want the title of the card we just created to still be present in the input component, hence why we set the value of the input component to ""

        resizeCardsHolderIfNeeded();
        executeCallbackOnElementSizeChange(outerWrapperElement.children[0], scrollToBottomOfCardsList); //The first child of this `outerWrapperElement` is supposed to be the container that holds all of the cards. I.e. the container that will change in height once a new card has been added
    }

    /**
     * Upon clicking on the "Add a card" div, we apply the "newCardCreating" styleclass. This collapses the "+ Add a card" text and expands the input field + add/close buttons
     */
    async function openCreateNewCard()
    {
        if (isCreating) return;
        isCreating = true;
        await tick();
        newCardTitleInput?.focus();
        resizeCardsHolderIfNeeded();
    }

    const scrollToBottomOfCardsList = () => outerWrapperElement && (outerWrapperElement.scrollTop = 9999999999999999999999999999999);

    /**
     * This function will reduce the height of the div that holds the cards. We call this function after we add a new card/show the create new card thingy. Because in both cases the list that holds the cards will become longer, which might cause it to be clipped by going off screen.
     */
    function resizeCardsHolderIfNeeded()
    {
        if (!isCreating) return;
        // Measure the form's full expanded height upfront because the CSS grid expand animation hasn't finished yet on frame 0
        const expandedHeight = Math.max(createNewCardDiv.clientHeight, (formInnerElement?.scrollHeight ?? 0) + 16);
        if (outerWrapperElement.scrollHeight + expandedHeight - createNewDivInitialHeight > parseInt(getComputedStyle(outerWrapperElement).maxHeight)) //If there is a scrollbar already or if the extra height added by clicking on the createNewCard button makes it so the createNewCard thingy goes off-screen, make the outerWrapperElements that contains the cards less high, that way the createNewCard thingy won't go off the screen
            //or in other words: if (we are creating a new card && height of the div that holds the cards + the expanded height of our createNewCardDiv - height of the default collapsed createNewCardDiv > maximum height of the div that holds the cards)
        {
            outerWrapperElement.style.height = `calc(${parseInt(getComputedStyle(outerWrapperElement).maxHeight)}px - 3.5em)`;
        }
    }

    let createNewDivInitialHeight: number;
    onMount(() =>
    {
        createNewDivInitialHeight = createNewCardDiv.clientHeight;
    });

    /**
     * This function executes the callback everytime a card has been fully loaded by checking the size of the elementToObserve. Which in this case will always be the container element that holds all of the cards. So this container element's size will change once a card has been fully loaded, since a fully loaded card with a cover image/amount of attachments is larger than a card that is still loading
     */
    function executeCallbackOnElementSizeChange(elementToObserve: HTMLElement, callback: Function)
    {
        let resizeObserver = new ResizeObserver(() => {//Gets called when the element(s) we observed with `resizeObserver.observe()` change(s) in size. Since we are observing the element that holds all of the card elements, its size will change (the height will increase) everytime a card is loaded. When we say "a card loaded" we mean its cover image/amount of attachments loaded
            if (isCreating && newCardTitleValue === "")
            {//The second check makes sure we don't scroll down at every keystroke while the user is typing the new cards title.
                callback();
                setTimeout(() => resizeObserver.disconnect(), 10000); //Since we add a new "listener" everytime this function is called (read: everytime we create a card) we do want to "unlisten" at some point. However, we can't unlisten immediately after calling the callback since there could be more cards that haven't loaded in yet that would require us to scroll down again. After 10 seconds however all the cards should have loaded in, therefore we can unlisten
            }
        });

        resizeObserver.observe(elementToObserve);
    }

    /**
     * This does the opposite of openCreateNewCard() and collapses the input field + add/close buttons and reveals the "+ Add a card" text again
     */
    function closeCreateNewCard(e?: MouseEvent)
    {
        e?.stopPropagation();
        if (!isCreating) return;
        isCreating = false;
        outerWrapperElement.style.height = "auto";
    }
</script>

<div id="createNewCardDiv"
     class="newCard"
     class:newCardCreating={isCreating}
     bind:this={createNewCardDiv}
     onclick={() => !isCreating && openCreateNewCard()}
     use:clickOutside
     onclick_outside={closeCreateNewCard}
     tabindex="0"
     onkeydown={handleKeyDown}
>
    <div class="triggerSlot" class:collapsed={isCreating}>
        <div class="triggerInner">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-6 h-6">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            <span>
                {I18n.t("addACard")}
            </span>
        </div>
    </div>

    <div class="formSlot" class:expanded={isCreating}>
        <div class="formInner" bind:this={formInnerElement}>
            <input bind:this={newCardTitleInput}
                   bind:value={newCardTitleValue}
                   spellcheck="false"
                   tabindex={isCreating ? 0 : -1}
                   onkeydown={e => e.key === "Enter" && createNewCard()}
                   placeholder={I18n.t("enterCardTitle")}
            />
            <div class="formActions">
                <button tabindex={isCreating ? 0 : -1} onclick={createNewCard}>
                    {I18n.t("addCard")}
                </button>
                <svg onclick={closeCreateNewCard} xmlns="http://www.w3.org/2000/svg" viewBox="2 2 20 20" stroke-width="1.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
            </div>
        </div>
    </div>
</div>

<style>
    .newCard {
        margin: 0 0.25em 0.25em 0.25em;
        padding: 0.75em 0.5em;
        transition: background-color 200ms ease, box-shadow 200ms ease, padding 200ms cubic-bezier(0.22, 1, 0.36, 1);
        color: var(--main-text);
        display: flex;
        flex-direction: column;
        border-radius: 4px;
    }

    .newCard:hover {
        cursor: pointer;
        background-color: rgba(var(--background-color-rgb-values), 0.6);
        box-shadow: 0 0 1em rgba(var(--main-text-rgb-values), 0.5);
    }

    .newCard.newCardCreating {
        background-color: var(--background-color);
        box-shadow: 0 0 1em rgba(var(--main-text-rgb-values), 0.5);
        text-decoration: none;
        padding: 0.5em;
        cursor: auto;
    }

    .newCard.newCardCreating:hover {
        cursor: auto;
        background-color: var(--background-color);
    }

    .triggerSlot {
        display: grid;
        grid-template-rows: 1fr;
        opacity: 1;
        transition: grid-template-rows 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 130ms ease;
    }

    .triggerSlot.collapsed {
        grid-template-rows: 0fr;
        opacity: 0;
        pointer-events: none;
    }

    .triggerInner {
        overflow: hidden;
        display: flex;
        align-items: center;
    }

    .triggerInner svg {
        width: 1em;
        padding-right: 0.5em;
        flex-shrink: 0;
    }

    .formSlot {
        display: grid;
        grid-template-rows: 0fr;
        opacity: 0;
        pointer-events: none;
        transition: grid-template-rows 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 130ms ease;
    }

    .formSlot.expanded {
        grid-template-rows: 1fr;
        opacity: 1;
        pointer-events: auto;
        transition: grid-template-rows 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease 40ms;
    }

    .formInner {
        overflow: hidden;
        display: flex;
        flex-direction: column;
        gap: 1em;
    }

    .formInner input {
        border: 2px solid var(--accent);
        border-radius: 3px;
        box-shadow: none;
        padding: 0.5em;
    }

    .formActions {
        display: flex;
        justify-content: space-between;
        align-items: center;
        align-content: center;
    }

    .formActions button {
        height: 2.5em;
        background-color: var(--accent);
        border: none;
        border-radius: 3px;
        font-size: 14px;
        padding: 0.5em;
        color: white;
        transition: 0.2s;
    }

    .formActions button:hover {
        background-color: var(--accent-button-hover);
        cursor: pointer;
    }

    .formActions svg {
        stroke: var(--unselected-button);
        height: 1.75em;
        width: 1.75em;
        transition: 0.2s;
        padding: 0;
    }

    .formActions svg:hover {
        stroke: var(--selected-button);
        cursor: pointer;
    }
</style>