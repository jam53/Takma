<script lang="ts">
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {selectedBoardId} from "../../scripts/Stores.svelte.js";
    import {clickOutside} from "../../scripts/ClickOutside";
    import {slide} from "svelte/transition";
    import {tick} from "svelte";
    import {I18n} from "../../scripts/I18n/I18n";
    import type {List} from "../../scripts/Board";

    interface Props {
        lists: List[],
    }

    let { lists = $bindable() }: Props = $props();

    let isCreating = $state(false);
    let createNewListDiv: HTMLElement = $state();
    let newListTitleInput: HTMLInputElement = $state();
    let newListTitleValue = $state("");

    function handleKeyDown(e: KeyboardEvent)
    {
        e.stopPropagation();
        if (e.key === "Enter" && !isCreating)
        {
            void openCreateNewList();
        }

        if ((e.key === "Escape" || (e.key.toLowerCase() === "w" && e.ctrlKey)) && isCreating)
        {// key(s) to close pressed && we are "creating"/entering a new list title
            closeCreateNewList();
        }
    }

    function createNewList(e?: Event)
    {
        e?.stopPropagation();
        let createdListId = SaveLoadManager.getData().createNewList(selectedBoardId.value, newListTitleValue);
        lists.push(SaveLoadManager.getData().getList(selectedBoardId.value, createdListId));

        newListTitleValue = ""; //When we just created a list, the createNewList "screen" will still be open in case the user wants to create another list. But we don't want the title of the list we just created to still be present in the input component, hence why we set the value of the input component to ""
    }

    /**
     * Upon clicking on the "Add another list" div, we apply the "newListCreating" styleclass. This collapses the "+ Add another list" text and expands the input field + add/close buttons
     */
    async function openCreateNewList()
    {
        if (isCreating) return;
        isCreating = true;
        await tick();
        newListTitleInput?.focus();
    }

    /**
     * This does the opposite of openCreateNewList() and collapses the input field + add/close buttons and reveals the "+ Add another list" text again
     */
    function closeCreateNewList(e?: MouseEvent)
    {
        e?.stopPropagation();
        if (!isCreating) return;
        isCreating = false;
    }
</script>

<div id="createNewListDiv"
     class="newList"
     class:newListCreating={isCreating}
     bind:this={createNewListDiv}
     onclick={() => !isCreating && openCreateNewList()}
     use:clickOutside
     onclick_outside={closeCreateNewList}
     in:slide|global={{delay: 100 + ((SaveLoadManager.getData().getBoard(selectedBoardId.value)).lists.length * 100)}}
     tabindex="0"
     onkeydown={handleKeyDown}
>
    <div class="triggerSlot" class:collapsed={isCreating}>
        <div class="triggerInner">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-6 h-6">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            <span>
                {I18n.t("addAnotherList")}
            </span>
        </div>
    </div>

    <div class="formSlot" class:expanded={isCreating}>
        <div class="formInner">
            <input bind:this={newListTitleInput}
                   bind:value={newListTitleValue}
                   spellcheck="false"
                   tabindex={isCreating ? 0 : -1}
                   onkeydown={e => e.key === "Enter" && createNewList()}
                   placeholder={I18n.t("enterListTitle")}
            />
            <div class="formActions">
                <button tabindex={isCreating ? 0 : -1} onclick={createNewList}>
                    {I18n.t("addList")}
                </button>
                <svg onclick={closeCreateNewList} xmlns="http://www.w3.org/2000/svg" viewBox="2 2 20 20" stroke-width="1.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
            </div>
        </div>
    </div>
</div>

<style>
    .newList {
        background-color: rgba(var(--background-color-rgb-values), 0.3);
        backdrop-filter: blur(10px);
        border-radius: 4px;
        padding: 0.75em 0.5em;
        transition: background-color 200ms ease, box-shadow 200ms ease, padding 200ms cubic-bezier(0.22, 1, 0.36, 1);
        color: var(--main-text);
        width: calc(var(--list-width, 17.25rem) - 1.25rem);
        border: 1px solid rgba(var(--background-color-rgb-values), 0.4);
        display: flex;
        flex-direction: column;
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
    }

    .newList:hover {
        cursor: pointer;
        background-color: rgba(var(--background-color-rgb-values), 0.6);
        box-shadow: 0 0 1em rgba(var(--main-text-rgb-values), 0.5);
    }

    .newList.newListCreating {
        background-color: var(--background-color);
        text-decoration: none;
        padding: 0.5em;
        cursor: auto;
    }

    .newList.newListCreating:hover {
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