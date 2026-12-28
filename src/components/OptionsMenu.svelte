<!--
Github @dukenmarga, July 2022
Context Menu is small menu that displayed when user right-click the mouse on browser.
Think of it as a way to show Refresh option on Microsoft Windows when right-click on desktop.
Known bug:
    - If the browser loads the content for the first time, showMenu set to false.
    Hence, we cannot get menu.h and menu.y dimension, since context menu has not been available at DOM.
    The first right click will not shown properly when right-click occurs around the edge (bottom part
    and right part) of the browser.

Inspired from: Context Menu https://svelte.dev/repl/3a33725c3adb4f57b46b597f9dade0c1?version=3.25.0
-->

<!-- This is a reusable "context menu display" component. It's designed to be instantiated by a parent component when a context menu is needed (typically triggered by a right-click event captured by the parent). The parent provides the original MouseEvent (as `clickEvent` for positioning) and an array (`menuItems`) defining the menu's options, dividers, and associated click actions. This component then handles rendering the menu visually, calculating its position near the cursor while accounting for screen edges, and managing its dismissal (via click-outside or keyboard shortcuts like Escape). -->

<script lang="ts">
    import {clickOutside} from "../scripts/ClickOutside";
    import {slide} from "svelte/transition";
    import {info} from "@tauri-apps/plugin-log";
    import {I18n} from "../scripts/I18n/I18n";

    interface Props {
        clickEvent: MouseEvent;
        logMessage: string;
        menuItems: MenuItem[];
        onClose?: () => void;
        searchable?: boolean;
        searchPlaceholder?: string;
    }

    let {
        clickEvent,
        logMessage,
        menuItems,
        onClose,
        searchable = false,
        searchPlaceholder = I18n.t("searchPlaceholder"),
    }: Props = $props();

    interface MenuItem {
        name: string;
        onClick?: () => void;
        displayText?: string;
        // Optional function to control visibility.
        // Item is visible by default unless this function is provided and returns `false`.
        isVisibleFunction?: () => boolean;
        svg?: string;
        selected?: boolean;
        // Optional extra searchable string (e.g. native name + English name + locale code) used when `searchable` is true.
        searchTerms?: string;
    }

    let searchQuery = $state("");
    let searchInputElement: HTMLInputElement | null = $state(null);
    let highlightedIndex = $state(-1);

    let filteredMenuItems = $derived.by(() => {
        const query = searchQuery.trim().toLowerCase();
        if (!searchable || query === "") return menuItems;
        return menuItems.filter(item => {
            if (item.name === "hr") return false;
            const haystack = `${item.displayText ?? ""} ${item.searchTerms ?? ""}`.toLowerCase();
            return haystack.includes(query);
        });
    });

    // Indices of selectable (non-divider, visible) items in `filteredMenuItems` for Up/Down keyboard navigation.
    let selectableIndices = $derived(
        filteredMenuItems.reduce<number[]>((acc, item, idx) => {
            if (item.name !== "hr" && (item.isVisibleFunction === undefined || item.isVisibleFunction()))
            {
                acc.push(idx);
            }
            return acc;
        }, [])
    );

    $effect(() => {
        const query = searchQuery.trim();
        const available = selectableIndices;
        if (searchable && query !== "" && available.length > 0)
        {
            highlightedIndex = available[0];
        }
        else if (!available.includes(highlightedIndex))
        {
            highlightedIndex = -1;
        }
    });

    function scrollHighlightedIntoView()
    {
        requestAnimationFrame(() => {
            const btn = navElement?.querySelector<HTMLElement>(`button[data-menu-index="${highlightedIndex}"]`);
            btn?.scrollIntoView({ block: "nearest" });
        });
    }

    // pos is cursor position when right click occur
    let pos = $state({x: 0, y: 0});
    // menu is dimension (height and width) of context menu
    let menu = {h: 0, w: 0};
    // browser/window dimension (height and width)
    let browser = {w: 0, h: 0};
    // showMenu is state of context-menu visibility
    let showMenu = $state(true);

    function openContextMenu(e: MouseEvent)
    {
        info(logMessage);
        showMenu = true
        browser = {
            w: window.innerWidth,
            h: window.innerHeight
        };
        pos = {
            x: e.clientX,
            y: e.clientY
        };
        // If bottom part of context menu will be displayed
        // after right-click, then change the position of the
        // context menu. This position is controlled by `top` and `left`
        // at inline style.
        // Instead of context menu is displayed from top left of cursor position
        // when right-click occur, it will be displayed from bottom left.
        if (browser.h - pos.y < menu.h)
            pos.y = pos.y - menu.h;
        if (browser.w - pos.x < menu.w)
            pos.x = pos.x - menu.w;
    }

    export function closeContextMenu()
    {
        // To make context menu disappear when
        // mouse is clicked outside context menu
        if (!showMenu) return;
        showMenu = false;
        onClose?.();
    }

    /**
     * @param node This node will always be the hidden navElement, since this function gets called using `use:getContextMenuDimension` which basically means this function gets called as soon as the hidden navElement with `use:` has been loaded into the DOM.
     */
    function getContextMenuDimension(node: HTMLElement)
    {
        // This function will get context menu dimension
        // when navigation is shown => showMenu = true
        let height = node.offsetHeight;
        let width = node.offsetWidth;
        menu = {
            h: height,
            w: width
        };
        openContextMenu(clickEvent);
    }

    let navElement: HTMLElement | null = $state(null);
    $effect(() => {
        if (searchable && searchInputElement)
        {
            searchInputElement.focus();
        }
        else
        {
            navElement?.focus();
        }
    }); //If we don't focus on the navElement (or the search input when searchable), we won't be able to detect keydown events

    function handleKeyDown(e: KeyboardEvent)
    {
        e.stopPropagation();
        if (e.key === "ArrowDown" || e.key === "ArrowUp")
        {
            if (selectableIndices.length === 0) return;
            e.preventDefault();
            const currentPos = selectableIndices.indexOf(highlightedIndex);
            const nextPos = e.key === "ArrowDown"
                ? (currentPos === -1 ? 0 : (currentPos + 1) % selectableIndices.length)
                : (currentPos === -1 ? selectableIndices.length - 1 : (currentPos - 1 + selectableIndices.length) % selectableIndices.length);
            highlightedIndex = selectableIndices[nextPos];
            scrollHighlightedIntoView();
        }
        else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement))
        {
            const targetIndex = highlightedIndex !== -1 ? highlightedIndex : (searchable ? selectableIndices[0] : -1);
            const targetItem = targetIndex !== undefined && targetIndex !== -1 ? filteredMenuItems[targetIndex] : undefined;
            if (targetItem?.onClick)
            {
                e.preventDefault();
                targetItem.onClick();
            }
        }
        else if (e.key === "Escape")
        {
            if (searchable && searchQuery !== "")
            {
                searchQuery = "";
                searchInputElement?.focus();
                return;
            }
            closeContextMenu();
        }
        else if (e.key.toLowerCase() === "w" && e.ctrlKey)
        {
            closeContextMenu();
        }
    }
</script>

{#if showMenu}
    <nav style="position: absolute; top:{pos.y}px; left:{pos.x}px; z-index: 1; box-shadow: none"
         use:getContextMenuDimension
         use:clickOutside
         onclick_outside={closeContextMenu}
         bind:this={navElement}
         onkeydown={handleKeyDown} tabindex="1"
    >
        <div class="navbar" class:searchable id="navbar" transition:slide|global>
            {#if searchable}
                <div class="searchHeader">
                    <input class="searchInput"
                           type="text"
                           bind:this={searchInputElement}
                           bind:value={searchQuery}
                           placeholder={searchPlaceholder}
                    />
                </div>
            {/if}
            <ul>
                {#each filteredMenuItems as item, index}
                    {#if item.name === "hr"}
                        <hr>
                    {:else if item.isVisibleFunction === undefined || (item.isVisibleFunction && item.isVisibleFunction())}
                        <li>
                            <button data-menu-index={index}
                                    class:selected={item.selected}
                                    class:highlighted={highlightedIndex === index}
                                    onmouseenter={() => highlightedIndex = index}
                                    onclick={item.onClick}
                            >
                                {#if item.svg}{@html item.svg}{/if}
                                <span class="menuItemText">{item.displayText}</span>
                                {#if item.selected}
                                    <svg class="menuItemCheck" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clip-rule="evenodd"/></svg>
                                {/if}
                            </button>
                        </li>
                    {/if}
                {:else}
                    <li class="noResults">{I18n.t("noResultsFound")}</li>
                {/each}
            </ul>
        </div>
    </nav>
{/if}

<style>
    * {
        padding: 0;
        margin: 0;
    }

    .navbar {
        display: inline-flex;
        background-color: rgba(var(--background-color-rgb-values), 0.5);
        backdrop-filter: blur(10px);
        border-radius: 5px;
        max-height: max(40vh, 15em);
        overflow: auto;
        flex-direction: column;
        border: 1px solid rgba(var(--background-color-rgb-values), 0.4);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
    }

    .navbar.searchable {
        overflow: hidden;
        min-width: 15em;
    }

    .navbar.searchable ul {
        overflow-y: auto;
        flex: 1;
        min-height: 0;
        /* Keep spacing as padding inside the scrollable `ul` (rather than outer margin) so item
           hover shadows and `3px` keyboard focus rings aren't clipped at the scroll edges. */
        margin: 0;
        padding: 4px 6px 6px 6px;
    }

    .searchHeader {
        padding: 6px 6px 2px 6px;
        flex-shrink: 0;
    }

    .searchInput {
        width: 100%;
        box-sizing: border-box;
        padding: 0.4em 0.55em;
        border-radius: 5px;
        border: 2px solid var(--border);
        background-color: rgba(var(--background-color-rgb-values), 0.75);
        color: var(--main-text);
        font-size: 0.9rem;
        outline: none;
        transition: border-color 0.2s;
    }

    .searchInput:hover {
        border-color: var(--unselected-button);
    }

    .searchInput:focus, .searchInput:focus-visible {
        border-color: var(--accent);
        /* Suppress the global 3px `*:focus-visible` ring in styles.css so focus matches Takma's standard 2px input border. */
        box-shadow: none;
    }

    .noResults {
        padding: 0.6em 0.5em;
        font-size: 0.9rem;
        color: var(--unselected-button);
        text-align: center;
    }

    .navbar ul {
        margin: 6px;
    }

    ul li {
        display: block;
        list-style-type: none;
        width: 1fr;
    }

    ul li button {
        font-size: 1rem;
        color: var(--main-text);
        width: 100%;
        text-align: left;
        border: 0;
        background-color: transparent;
        cursor: pointer;
        display: flex;
        gap: 0.5em;
        align-items: center;
        padding: 0.5em;
        transition: 0.3s;
    }

    ul li button:hover, ul li button.highlighted {
        text-align: left;
        border-radius: 5px;
        background-color: rgba(var(--background-color-rgb-values), 0.8);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
    }

    ul li button.selected {
        color: var(--accent);
        font-weight: 600;
    }

    .menuItemText {
        flex: 1;
    }

    .menuItemCheck {
        width: 1em;
        height: 1em;
        flex-shrink: 0;
        margin-left: 0.5em;
        color: var(--accent);
    }

    hr {
        border: none;
        border-bottom: 1px solid var(--main-text);
        margin: 5px 0;
    }

    :global(.listOptionsMenuIcons) {
        height: 1.3em;
    }
</style>
