<script lang="ts">
    import {blur, slide} from "svelte/transition";
    import {mount, onMount, tick} from "svelte";
    import {I18n} from "../scripts/I18n/I18n";
    import {SaveLoadManager} from "../scripts/SaveLoad/SaveLoadManager";
    import {TakmaData} from "../scripts/SaveLoad/TakmaData";
    import {performSearchInText} from "../scripts/SearchText";
    import type {Board, Card, List, RestoreTrashedItemResult, TrashedItem} from "../scripts/Board";
    import PopupWindow from "./PopupWindow.svelte";
    import OptionsMenu from "./OptionsMenu.svelte";
    import RecycleBinPreview from "./RecycleBinPreview.svelte";
    import {toast} from "svelte-sonner";

    let showPopup = $state(true);
    let overlayElement: HTMLElement | null = $state(null);

    const data = SaveLoadManager.getData();

    let trashItems = $state<TrashedItem[]>([...data.trash]);
    let activeBoards = $state<Board[]>([...data.boards]);
    let totalTrashBytes = $state<number | null>(null);
    let perItemBytes = $state<Map<string, number>>(new Map());
    let filterType = $state<"all" | TrashedItem["type"]>("all");
    let searchQuery = $state("");

    const CREATE_NEW_BOARD_OPTION = "__create_new_board__";
    const CREATE_NEW_LIST_OPTION = "__create_new_list__";
    const CREATE_NEW_CARD_OPTION = "__create_new_card__";
    const CREATE_NEW_CHECKLIST_OPTION = "__create_new_checklist__";

    // Inline destination picker state when restoring an item whose original board/list/card/checklist was deleted
    let pendingRestore = $state<{
        trashId: string;
        kind: "missingBoard" | "missingList" | "missingCard" | "missingChecklist";
        originalBoardInTrash: boolean;
        originalListInTrash: boolean;
        originalCardInTrash: boolean;
        originalChecklistInTrash: boolean;
        selectedBoardId: string;
        selectedListId: string;
        selectedCardId: string;
        selectedChecklistId: string;
    } | null>(null);
    let openPickerDropdown = $state<"board" | "list" | "card" | "checklist" | null>(null);
    let lastClosedPicker: {kind: "board" | "list" | "card" | "checklist"; at: number} = {kind: "board", at: 0};

    function openPickerMenu(
        e: MouseEvent,
        kind: "board" | "list" | "card" | "checklist",
        menuItems: {name: string; displayText?: string; selected?: boolean; onClick?: () => void}[]
    )
    {
        e.stopPropagation();
        if (openPickerDropdown === kind || (lastClosedPicker.kind === kind && performance.now() - lastClosedPicker.at < 50))
        {
            return;
        }

        openPickerDropdown = kind;
        const triggerRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const anchoredClickEvent = {clientX: triggerRect.left, clientY: triggerRect.bottom + 5} as MouseEvent;
        let menuInstance: OptionsMenu;
        const wrappedItems = menuItems.map(item =>
            item.name === "hr"
                ? item
                : {
                    ...item,
                    onClick: () => {
                        item.onClick?.();
                        menuInstance.closeContextMenu();
                    },
                }
        );

        menuInstance = mount(OptionsMenu, {
            props: {
                clickEvent: anchoredClickEvent,
                logMessage: `Opened recycle bin ${kind} picker`,
                menuItems: wrappedItems,
                onClose: () => {
                    if (openPickerDropdown === kind) openPickerDropdown = null;
                    lastClosedPicker = {kind, at: performance.now()};
                    overlayElement?.focus();
                },
            },
            target: document.body,
            intro: true,
        });
    }

    const displayLanguage = data.displayLanguage;
    const retentionDays = data.trashRetentionDays;

    async function refreshTrashSizes()
    {
        const sizes = await data.getTrashSizeBytes();
        totalTrashBytes = sizes.totalBytes;
        perItemBytes = sizes.perItemBytes;
    }

    function refocusOverlayIfNeeded()
    {
        void tick().then(() => {
            if (showPopup && overlayElement && (document.activeElement === document.body || !document.activeElement))
            {
                overlayElement.focus();
            }
        });
    }

    function syncFromData()
    {
        trashItems = [...data.trash];
        activeBoards = [...data.boards];
        void refreshTrashSizes();
        refocusOverlayIfNeeded();
    }

    onMount(() => {
        overlayElement?.focus();
        void refreshTrashSizes();
    });

    $effect(() => {
        const handleWorkspaceChanged = () => {
            pendingRestore = null;
            openPickerDropdown = null;
            syncFromData();
        };
        window.addEventListener("takma-workspace-changed", handleWorkspaceChanged);
        return () => window.removeEventListener("takma-workspace-changed", handleWorkspaceChanged);
    });

    function closePopup()
    {
        showPopup = false;
    }

    function handleKeyDown(e: KeyboardEvent)
    {
        if (e.key === "Escape")
        {
            if (openPickerDropdown)
            {
                openPickerDropdown = null;
                e.stopPropagation();
                return;
            }
            if (pendingRestore)
            {
                pendingRestore = null;
                e.stopPropagation();
                return;
            }
            closePopup();
            e.stopPropagation();
        }
        else if (e.key.toLowerCase() === "w" && e.ctrlKey)
        {
            closePopup();
            e.stopPropagation();
        }
    }

    const counts = $derived.by(() => {
        const tally = {all: trashItems.length, board: 0, list: 0, card: 0, checklist: 0, todo: 0, attachment: 0};
        for (const item of trashItems) tally[item.type]++;
        return tally;
    });

    $effect(() => {
        if (filterType !== "all" && counts[filterType] === 0)
        {
            filterType = "all";
        }
    });

    function getItemTitle(item: TrashedItem): string
    {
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

    function getItemTypeLabel(item: TrashedItem): string
    {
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

    function getItemSubtitle(item: TrashedItem): string
    {
        if (item.type === "board")
        {
            const listCount = item.board.lists.length;
            const cardCount = item.board.lists.reduce((sum, l) => sum + l.cards.length, 0);
            const parts: string[] = [];
            if (listCount > 0) parts.push(`${listCount.toLocaleString(displayLanguage)} ${I18n.t("lists").toLowerCase()}`);
            if (cardCount > 0) parts.push(`${cardCount.toLocaleString(displayLanguage)} ${I18n.t("cards").toLowerCase()}`);
            return parts.join(" · ");
        }
        if (item.type === "list")
        {
            const boardName = item.originalBoardTitle?.trim() || I18n.t("untitled");
            const cardCount = item.list.cards.length;
            return cardCount > 0
                ? `${boardName} · ${cardCount.toLocaleString(displayLanguage)} ${I18n.t("cards").toLowerCase()}`
                : boardName;
        }
        if (item.type === "card")
        {
            const boardName = item.originalBoardTitle?.trim() || I18n.t("untitled");
            const listName = item.originalListTitle?.trim();
            return listName ? `${boardName} › ${listName}` : boardName;
        }
        if (item.type === "checklist")
        {
            const boardName = item.originalBoardTitle?.trim() || I18n.t("untitled");
            const cardName = item.originalCardTitle?.trim() || I18n.t("untitled");
            const todoCount = item.checklist.todos?.length ?? 0;
            return todoCount > 0
                ? `${boardName} › ${cardName} · ${todoCount.toLocaleString(displayLanguage)} ${I18n.t("todos").toLowerCase()}`
                : `${boardName} › ${cardName}`;
        }
        if (item.type === "todo")
        {
            const boardName = item.originalBoardTitle?.trim() || I18n.t("untitled");
            const cardName = item.originalCardTitle?.trim() || I18n.t("untitled");
            const checklistName = item.originalChecklistTitle?.trim() || I18n.t("checklist");
            return `${boardName} › ${cardName} › ${checklistName}`;
        }
        const boardName = item.originalBoardTitle?.trim() || I18n.t("untitled");
        const cardName = item.originalCardTitle?.trim() || I18n.t("untitled");
        return `${boardName} › ${cardName}`;
    }

    function formatDeletedDate(ts: number): string
    {
        return new Date(ts).toLocaleDateString(displayLanguage, {
            year: "numeric",
            month: "short",
            day: "numeric",
        });
    }

    function getDaysRemaining(deletedAt: number): number | null
    {
        if (retentionDays <= 0) return null;
        const expiresAt = deletedAt + retentionDays * 24 * 60 * 60 * 1000;
        const remainingMs = Math.max(0, expiresAt - Date.now());
        return Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
    }

    function getSearchableText(item: TrashedItem): string
    {
        const parts: string[] = [getItemTitle(item), getItemSubtitle(item)];
        if (item.type === "card")
        {
            parts.push(item.card.description ?? "");
            for (const cl of item.card.checklists ?? [])
            {
                parts.push(cl.title ?? "");
                for (const todo of cl.todos ?? []) parts.push(todo.content ?? "");
            }
            for (const att of item.card.attachments ?? []) parts.push(att.getFilename());
        }
        else if (item.type === "list")
        {
            for (const card of item.list.cards ?? [])
            {
                parts.push(card.title ?? "", card.description ?? "");
            }
        }
        else if (item.type === "board")
        {
            for (const list of item.board.lists ?? [])
            {
                parts.push(list.title ?? "");
                for (const card of list.cards ?? []) parts.push(card.title ?? "");
            }
        }
        else if (item.type === "checklist")
        {
            for (const todo of item.checklist.todos ?? []) parts.push(todo.content ?? "");
        }
        return parts.join(" ").toLowerCase();
    }

    const filteredItems = $derived.by(() => {
        return trashItems.filter(item => {
            if (filterType !== "all" && item.type !== filterType) return false;
            return performSearchInText(searchQuery, getSearchableText(item));
        });
    });

    const selectedPickerBoard = $derived<Board | null>(
        pendingRestore ? activeBoards.find(b => b.id === pendingRestore?.selectedBoardId) ?? null : null
    );

    const selectedPickerList = $derived<List | null>(
        pendingRestore && selectedPickerBoard
            ? selectedPickerBoard.lists.find(l => l.id === pendingRestore?.selectedListId) ?? null
            : null
    );

    const selectedPickerCard = $derived<Card | null>(
        pendingRestore && selectedPickerList
            ? selectedPickerList.cards.find(c => c.id === pendingRestore?.selectedCardId) ?? null
            : null
    );

    function applyRestoreResult(item: TrashedItem, result: RestoreTrashedItemResult)
    {
        if (result.status === "restored")
        {
            pendingRestore = null;
            toast(I18n.t("restoredFromRecycleBin", getItemTitle(item) || getItemTypeLabel(item)));
            void tick().then(() => overlayElement?.focus());
            return;
        }

        if (result.status === "missingBoard")
        {
            const firstBoard = activeBoards[0];
            const firstList = firstBoard?.lists[0];
            const firstCard = firstList?.cards[0];
            const firstChecklist = firstCard?.checklists[0];
            const needsCard = item.type === "checklist" || item.type === "todo" || item.type === "attachment";
            pendingRestore = {
                trashId: item.id,
                kind: "missingBoard",
                originalBoardInTrash: result.originalBoardInTrash,
                originalListInTrash: false,
                originalCardInTrash: false,
                originalChecklistInTrash: false,
                selectedBoardId: firstBoard?.id ?? CREATE_NEW_BOARD_OPTION,
                selectedListId: firstList?.id ?? (item.type !== "list" ? CREATE_NEW_LIST_OPTION : ""),
                selectedCardId: firstCard?.id ?? (needsCard ? CREATE_NEW_CARD_OPTION : ""),
                selectedChecklistId: firstChecklist?.id ?? (item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : ""),
            };
        }
        else if (result.status === "missingList")
        {
            const board = activeBoards.find(b => b.id === result.boardId);
            const firstList = board?.lists[0];
            const firstCard = firstList?.cards[0];
            const firstChecklist = firstCard?.checklists[0];
            const needsCard = item.type === "checklist" || item.type === "todo" || item.type === "attachment";
            pendingRestore = {
                trashId: item.id,
                kind: "missingList",
                originalBoardInTrash: false,
                originalListInTrash: result.originalListInTrash,
                originalCardInTrash: false,
                originalChecklistInTrash: false,
                selectedBoardId: result.boardId,
                selectedListId: firstList?.id ?? CREATE_NEW_LIST_OPTION,
                selectedCardId: firstCard?.id ?? (needsCard ? CREATE_NEW_CARD_OPTION : ""),
                selectedChecklistId: firstChecklist?.id ?? (item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : ""),
            };
        }
        else if (result.status === "missingCard")
        {
            const board = activeBoards.find(b => b.id === result.boardId);
            const list = board?.lists.find(l => l.id === result.listId) ?? board?.lists[0];
            const firstCard = list?.cards[0];
            const firstChecklist = firstCard?.checklists[0];
            pendingRestore = {
                trashId: item.id,
                kind: "missingCard",
                originalBoardInTrash: false,
                originalListInTrash: false,
                originalCardInTrash: result.originalCardInTrash,
                originalChecklistInTrash: false,
                selectedBoardId: result.boardId,
                selectedListId: list?.id ?? CREATE_NEW_LIST_OPTION,
                selectedCardId: firstCard?.id ?? CREATE_NEW_CARD_OPTION,
                selectedChecklistId: firstChecklist?.id ?? (item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : ""),
            };
        }
        else if (result.status === "missingChecklist")
        {
            const board = activeBoards.find(b => b.id === result.boardId);
            const list = board?.lists.find(l => l.id === result.listId);
            const card = list?.cards.find(c => c.id === result.cardId);
            const firstChecklist = card?.checklists[0];
            pendingRestore = {
                trashId: item.id,
                kind: "missingChecklist",
                originalBoardInTrash: false,
                originalListInTrash: false,
                originalCardInTrash: false,
                originalChecklistInTrash: result.originalChecklistInTrash,
                selectedBoardId: result.boardId,
                selectedListId: result.listId,
                selectedCardId: result.cardId,
                selectedChecklistId: firstChecklist?.id ?? CREATE_NEW_CHECKLIST_OPTION,
            };
        }
    }

    async function handleRestore(item: TrashedItem, allowToggleClose = true)
    {
        openPickerDropdown = null;
        if (allowToggleClose && pendingRestore?.trashId === item.id)
        {
            pendingRestore = null;
            return;
        }
        pendingRestore = null;
        const result = await data.restoreTrashedItem(item.id);
        syncFromData();
        applyRestoreResult(item, result);
    }

    async function handleRestoreWithOptions(
        item: TrashedItem,
        options: {
            targetBoardId?: string;
            targetListId?: string;
            targetCardId?: string;
            targetChecklistId?: string;
            createNewBoard?: boolean;
            createNewList?: boolean;
            createNewCard?: boolean;
            createNewChecklist?: boolean;
            restoreOriginalBoardFirst?: boolean;
            restoreOriginalListFirst?: boolean;
            restoreOriginalCardFirst?: boolean;
            restoreOriginalChecklistFirst?: boolean;
            restoreOriginalAncestors?: boolean;
        }
    )
    {
        openPickerDropdown = null;
        const result = await data.restoreTrashedItem(item.id, options);
        syncFromData();
        applyRestoreResult(item, result);
    }

    function openPreview(item: TrashedItem)
    {
        mount(RecycleBinPreview, {
            props: {
                item,
                onRestore: async (targetItem) => {
                    await handleRestore(targetItem, false);
                },
                onDeletePermanently: async (targetItem) => {
                    await handlePermanentDelete(targetItem);
                },
                onClose: () => {
                    overlayElement?.focus();
                },
            },
            target: document.body,
            intro: true,
        });
    }

    async function handlePermanentDelete(item: TrashedItem)
    {
        const popup = mount(PopupWindow, {
            props: {
                description: I18n.t("confirmPermanentDelete", getItemTitle(item) || getItemTypeLabel(item)),
                buttonType: "yesno",
            },
            target: document.body,
            intro: true,
        });

        if (await popup.getAnswer() === true)
        {
            await data.permanentlyDeleteTrashedItem(item.id);
            if (pendingRestore?.trashId === item.id) pendingRestore = null;
            syncFromData();
        }
        overlayElement?.focus();
    }

    async function handleEmptyBin()
    {
        if (trashItems.length === 0) return;

        const popup = mount(PopupWindow, {
            props: {
                title: I18n.t("emptyRecycleBin"),
                description: I18n.t("confirmEmptyRecycleBin"),
                buttonType: "yesno",
            },
            target: document.body,
            intro: true,
        });

        if (await popup.getAnswer() === true)
        {
            await data.emptyTrash();
            pendingRestore = null;
            syncFromData();
        }
        overlayElement?.focus();
    }

    function getTrashedOriginalAncestors(
        item: TrashedItem,
        kind: "missingBoard" | "missingList" | "missingCard" | "missingChecklist"
    ): string[]
    {
        if (item.type === "board") return [];
        const names: string[] = [];

        let simulatedBoard: Board | undefined;
        let simulatedList: List | undefined;
        let simulatedCard: Card | undefined;

        if (kind === "missingBoard")
        {
            const trashedBoard = trashItems.find(t => t.type === "board" && t.board.id === item.originalBoardId);
            if (!trashedBoard || trashedBoard.type !== "board") return [];
            names.push(trashedBoard.board.title?.trim() || I18n.t("untitled"));
            simulatedBoard = trashedBoard.board;
        }
        else
        {
            simulatedBoard = activeBoards.find(b => b.id === item.originalBoardId);
        }

        if (item.type === "list") return names;

        simulatedList = simulatedBoard?.lists.find(l => l.id === item.originalListId);
        if (!simulatedList && item.type !== "card")
        {
            simulatedList = simulatedBoard?.lists.find(l => l.cards.some(c => c.id === item.originalCardId));
        }
        if (!simulatedList)
        {
            const trashedList = trashItems.find(t => t.type === "list" && t.list.id === item.originalListId);
            if (!trashedList || trashedList.type !== "list") return names;
            names.push(trashedList.list.title?.trim() || I18n.t("list"));
            simulatedList = trashedList.list;
        }

        if (item.type === "card") return names;

        simulatedCard = simulatedList?.cards.find(c => c.id === item.originalCardId)
            ?? simulatedBoard?.lists.flatMap(l => l.cards).find(c => c.id === item.originalCardId);
        if (!simulatedCard)
        {
            const trashedCard = trashItems.find(t => t.type === "card" && t.card.id === item.originalCardId);
            if (!trashedCard || trashedCard.type !== "card") return names;
            names.push(trashedCard.card.title?.trim() || I18n.t("untitled"));
            simulatedCard = trashedCard.card;
        }

        if (item.type !== "todo") return names;

        const hasChecklist = simulatedCard?.checklists.some(cl => cl.id === item.originalChecklistId);
        if (!hasChecklist)
        {
            const trashedChecklist = trashItems.find(t => t.type === "checklist" && t.checklist.id === item.originalChecklistId);
            if (trashedChecklist && trashedChecklist.type === "checklist")
            {
                names.push(trashedChecklist.checklist.title?.trim() || I18n.t("checklist"));
            }
        }

        return names;
    }

    function getOriginalParentName(item: TrashedItem, kind: "missingBoard" | "missingList" | "missingCard" | "missingChecklist"): string
    {
        if (item.type === "board") return "";
        if (kind === "missingBoard") return item.originalBoardTitle?.trim() || I18n.t("untitled");
        if (kind === "missingList" && item.type !== "list") return item.originalListTitle?.trim() || I18n.t("untitled");
        if (kind === "missingCard" && (item.type === "checklist" || item.type === "todo" || item.type === "attachment"))
        {
            return item.originalCardTitle?.trim() || I18n.t("untitled");
        }
        if (kind === "missingChecklist" && item.type === "todo")
        {
            return item.originalChecklistTitle?.trim() || I18n.t("checklist");
        }
        return I18n.t("untitled");
    }

    function getOrphanMessage(item: TrashedItem, kind: "missingBoard" | "missingList" | "missingCard" | "missingChecklist"): string
    {
        const parentName = getOriginalParentName(item, kind);
        switch (kind)
        {
            case "missingBoard": return I18n.t("originalBoardWasDeleted", parentName);
            case "missingList": return I18n.t("originalListWasDeleted", parentName);
            case "missingCard": return I18n.t("originalCardWasDeleted", parentName);
            case "missingChecklist": return I18n.t("originalChecklistWasDeleted", parentName);
        }
    }

    function canConfirmPickerRestore(item: TrashedItem): boolean
    {
        if (!pendingRestore) return false;
        const creatingBoard = pendingRestore.selectedBoardId === CREATE_NEW_BOARD_OPTION;
        if (!selectedPickerBoard && !creatingBoard) return false;
        if (item.type === "list") return true;

        const creatingList = creatingBoard || pendingRestore.selectedListId === CREATE_NEW_LIST_OPTION;
        if (item.type === "card")
        {
            return creatingList || Boolean(selectedPickerList);
        }

        const creatingCard = creatingList || pendingRestore.selectedCardId === CREATE_NEW_CARD_OPTION;
        if (item.type === "checklist" || item.type === "attachment" || item.type === "todo")
        {
            return creatingCard || Boolean(selectedPickerCard);
        }
        return false;
    }

    function confirmPickerRestore(item: TrashedItem)
    {
        if (!pendingRestore) return;
        const shouldCreateNewBoard = pendingRestore.selectedBoardId === CREATE_NEW_BOARD_OPTION;
        if (!selectedPickerBoard && !shouldCreateNewBoard) return;

        if (item.type === "list")
        {
            void handleRestoreWithOptions(item, {
                targetBoardId: shouldCreateNewBoard ? undefined : selectedPickerBoard?.id,
                createNewBoard: shouldCreateNewBoard,
            });
            return;
        }

        const shouldCreateNewList = shouldCreateNewBoard || pendingRestore.selectedListId === CREATE_NEW_LIST_OPTION || !selectedPickerList;
        if (item.type === "card")
        {
            void handleRestoreWithOptions(item, {
                targetBoardId: shouldCreateNewBoard ? undefined : selectedPickerBoard?.id,
                targetListId: shouldCreateNewList ? undefined : selectedPickerList?.id,
                createNewBoard: shouldCreateNewBoard,
                createNewList: shouldCreateNewList,
            });
            return;
        }

        const shouldCreateNewCard = shouldCreateNewList || pendingRestore.selectedCardId === CREATE_NEW_CARD_OPTION || !selectedPickerCard;
        if (item.type === "checklist" || item.type === "attachment")
        {
            void handleRestoreWithOptions(item, {
                targetBoardId: shouldCreateNewBoard ? undefined : selectedPickerBoard?.id,
                targetListId: shouldCreateNewList ? undefined : selectedPickerList?.id,
                targetCardId: shouldCreateNewCard ? undefined : selectedPickerCard?.id,
                createNewBoard: shouldCreateNewBoard,
                createNewList: shouldCreateNewList,
                createNewCard: shouldCreateNewCard,
            });
            return;
        }

        if (item.type === "todo")
        {
            const shouldCreateNewChecklist = shouldCreateNewCard
                || pendingRestore.selectedChecklistId === CREATE_NEW_CHECKLIST_OPTION
                || !selectedPickerCard?.checklists.some(cl => cl.id === pendingRestore?.selectedChecklistId);
            void handleRestoreWithOptions(item, {
                targetBoardId: shouldCreateNewBoard ? undefined : selectedPickerBoard?.id,
                targetListId: shouldCreateNewList ? undefined : selectedPickerList?.id,
                targetCardId: shouldCreateNewCard ? undefined : selectedPickerCard?.id,
                targetChecklistId: shouldCreateNewChecklist ? undefined : pendingRestore.selectedChecklistId,
                createNewBoard: shouldCreateNewBoard,
                createNewList: shouldCreateNewList,
                createNewCard: shouldCreateNewCard,
                createNewChecklist: shouldCreateNewChecklist,
            });
        }
    }
</script>

{#if showPopup}
    <div transition:blur|global
         class="overlay"
         onclick={() => {
             if (window.getSelection()?.toString().length === 0)
             {
                 closePopup();
             }
         }}
         bind:this={overlayElement}
         onkeydown={handleKeyDown}
         tabindex="1"
    >
        <div transition:slide|global class="popup" onclick={(e) => e.stopPropagation()}>
            <div class="titleDiv">
                <div class="titleLeft">
                    <h1>{I18n.t("recycleBin")}</h1>
                    {#if counts.all > 0}
                        <span class="countBadge">
                            {counts.all.toLocaleString(displayLanguage)}{totalTrashBytes !== null ? ` · ${TakmaData.formatByteSize(totalTrashBytes)}` : ""}
                        </span>
                    {/if}
                </div>
                <div class="titleRight">
                    {#if counts.all > 0}
                        <button class="dangerActionButton" onclick={handleEmptyBin}>
                            {I18n.t("emptyRecycleBin")}
                        </button>
                    {/if}
                    <svg class="closeIcon" onclick={closePopup} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke-width="1.5">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                </div>
            </div>
            <hr class="headerDivider"/>

            <div class="toolbar">
                <div class="filterPills">
                    <button class="filterPill" class:active={filterType === "all"} onclick={() => filterType = "all"}>
                        {I18n.t("all")} ({counts.all})
                    </button>
                    {#if counts.board > 0}
                        <button class="filterPill" class:active={filterType === "board"} onclick={() => filterType = "board"}>
                            {I18n.t("boards")} ({counts.board})
                        </button>
                    {/if}
                    {#if counts.list > 0}
                        <button class="filterPill" class:active={filterType === "list"} onclick={() => filterType = "list"}>
                            {I18n.t("lists")} ({counts.list})
                        </button>
                    {/if}
                    {#if counts.card > 0}
                        <button class="filterPill" class:active={filterType === "card"} onclick={() => filterType = "card"}>
                            {I18n.t("cards")} ({counts.card})
                        </button>
                    {/if}
                    {#if counts.checklist > 0}
                        <button class="filterPill" class:active={filterType === "checklist"} onclick={() => filterType = "checklist"}>
                            {I18n.t("checklists")} ({counts.checklist})
                        </button>
                    {/if}
                    {#if counts.todo > 0}
                        <button class="filterPill" class:active={filterType === "todo"} onclick={() => filterType = "todo"}>
                            {I18n.t("todos")} ({counts.todo})
                        </button>
                    {/if}
                    {#if counts.attachment > 0}
                        <button class="filterPill" class:active={filterType === "attachment"} onclick={() => filterType = "attachment"}>
                            {I18n.t("attachments")} ({counts.attachment})
                        </button>
                    {/if}
                </div>

                {#if counts.all > 0}
                    <input class="searchInput"
                           type="text"
                           placeholder={I18n.t("searchPlaceholder")}
                           bind:value={searchQuery}
                           onkeydown={(e) => {
                               if (e.key === "Escape" && searchQuery)
                               {
                                   searchQuery = "";
                                   e.stopPropagation();
                               }
                           }}
                    />
                {/if}
            </div>

            <div class="retentionNotice">
                {#if retentionDays > 0}
                    {I18n.t("recycleBinAutoDeleteNotice", String(retentionDays))}
                {:else}
                    {I18n.t("recycleBinNeverAutoDeleteNotice")}
                {/if}
            </div>

            <div class="itemsContainer">
                {#if counts.all === 0}
                    <div class="emptyState">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                            <path fill-rule="evenodd" d="M16.5 4.478v.227a48.816 48.816 0 013.878.512.75.75 0 11-.256 1.478l-.209-.035-1.005 13.07a3 3 0 01-2.991 2.77H8.084a3 3 0 01-2.991-2.77L4.087 6.66l-.209.035a.75.75 0 01-.256-1.478A48.567 48.567 0 017.5 4.705v-.227c0-1.564 1.213-2.9 2.816-2.951a52.662 52.662 0 013.369 0c1.603.051 2.815 1.387 2.815 2.951zm-6.136-1.452a51.196 51.196 0 013.273 0C14.39 3.05 15 3.684 15 4.478v.113a49.488 49.488 0 00-6 0v-.113c0-.794.609-1.428 1.364-1.452zm-.355 5.945a.75.75 0 10-1.5.058l.347 9a.75.75 0 101.499-.058l-.346-9zm5.48.058a.75.75 0 10-1.498-.058l-.347 9a.75.75 0 001.5.058l.345-9z" clip-rule="evenodd"/>
                        </svg>
                        <span>{I18n.t("recycleBinEmpty")}</span>
                    </div>
                {:else if filteredItems.length === 0}
                    <div class="emptyState">
                        <span>{I18n.t("noResultsFound")}</span>
                    </div>
                {:else}
                    {#each filteredItems as item (item.id)}
                        {@const subtitle = getItemSubtitle(item)}
                        {@const daysLeft = getDaysRemaining(item.deletedAt)}
                        {@const itemBytes = perItemBytes.get(item.id)}
                        <div class="trashRowWrapper">
                            <div class="trashRow" onclick={() => openPreview(item)}>
                                <div class="itemInfo" title={I18n.t("preview")}>
                                    <div class="itemTopLine">
                                        <span class="typeBadge type-{item.type}">{getItemTypeLabel(item)}</span>
                                        <span class="itemTitle" title={getItemTitle(item)}>{getItemTitle(item)}</span>
                                    </div>
                                    <div class="itemMeta">
                                        {#if subtitle}
                                            <span class="itemOrigin" title={subtitle}>{subtitle}</span>
                                            <span class="metaDot">·</span>
                                        {/if}
                                        <span>{formatDeletedDate(item.deletedAt)}</span>
                                        {#if daysLeft !== null}
                                            <span class="metaDot">·</span>
                                            <span class="expiresMeta">{I18n.t("daysLeft", String(daysLeft))}</span>
                                        {/if}
                                        {#if itemBytes !== undefined}
                                            <span class="metaDot">·</span>
                                            <span>{TakmaData.formatByteSize(itemBytes)}</span>
                                        {/if}
                                    </div>
                                </div>

                                <div class="itemActions" onclick={(e) => e.stopPropagation()}>
                                    <button class="iconActionButton"
                                            title={I18n.t("preview")}
                                            onclick={() => openPreview(item)}
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor">
                                            <path stroke-linecap="round" stroke-linejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"/>
                                            <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
                                        </svg>
                                    </button>
                                    <button class="restoreButton" onclick={() => handleRestore(item)}>
                                        <span class="buttonLabelSlot" class:visible={pendingRestore?.trashId !== item.id}>
                                            <span>{I18n.t("restore")}</span>
                                        </span>
                                        <span class="buttonLabelSlot" class:visible={pendingRestore?.trashId === item.id}>
                                            <span>{I18n.t("cancel")}</span>
                                        </span>
                                    </button>
                                    <button class="deletePermButton"
                                            title={I18n.t("deletePermanently")}
                                            onclick={() => handlePermanentDelete(item)}
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                                            <path fill-rule="evenodd" d="M16.5 4.478v.227a48.816 48.816 0 013.878.512.75.75 0 11-.256 1.478l-.209-.035-1.005 13.07a3 3 0 01-2.991 2.77H8.084a3 3 0 01-2.991-2.77L4.087 6.66l-.209.035a.75.75 0 01-.256-1.478A48.567 48.567 0 017.5 4.705v-.227c0-1.564 1.213-2.9 2.816-2.951a52.662 52.662 0 013.369 0c1.603.051 2.815 1.387 2.815 2.951zm-6.136-1.452a51.196 51.196 0 013.273 0C14.39 3.05 15 3.684 15 4.478v.113a49.488 49.488 0 00-6 0v-.113c0-.794.609-1.428 1.364-1.452zm-.355 5.945a.75.75 0 10-1.5.058l.347 9a.75.75 0 101.499-.058l-.346-9zm5.48.058a.75.75 0 10-1.498-.058l-.347 9a.75.75 0 001.5.058l.345-9z" clip-rule="evenodd"/>
                                        </svg>
                                    </button>
                                </div>
                            </div>

                            {#if pendingRestore && pendingRestore.trashId === item.id}
                                {@const trashedAncestors = getTrashedOriginalAncestors(item, pendingRestore.kind)}
                                {@const hasOriginalParentInTrash = trashedAncestors.length > 0}
                                {@const showBoardPicker = pendingRestore.kind === "missingBoard"}
                                {@const showListPicker = item.type !== "list" && pendingRestore.kind !== "missingChecklist" && pendingRestore.selectedBoardId !== CREATE_NEW_BOARD_OPTION && Boolean(selectedPickerBoard)}
                                {@const showCardPicker = (item.type === "checklist" || item.type === "todo" || item.type === "attachment") && pendingRestore.kind !== "missingChecklist" && pendingRestore.selectedBoardId !== CREATE_NEW_BOARD_OPTION && pendingRestore.selectedListId !== CREATE_NEW_LIST_OPTION && Boolean(selectedPickerList)}
                                {@const showChecklistPicker = item.type === "todo" && pendingRestore.selectedBoardId !== CREATE_NEW_BOARD_OPTION && pendingRestore.selectedListId !== CREATE_NEW_LIST_OPTION && pendingRestore.selectedCardId !== CREATE_NEW_CARD_OPTION && Boolean(selectedPickerCard)}
                                {@const hasDestinationOption = showBoardPicker || showListPicker || showCardPicker || showChecklistPicker}
                                <div class="orphanPicker" transition:slide={{duration: 250}}>
                                    <span class="orphanMessage">{getOrphanMessage(item, pendingRestore.kind)}</span>

                                    {#if hasOriginalParentInTrash}
                                        <div class="orphanPrimaryRow">
                                            <span class="orphanOptionLabel">
                                                {I18n.t("restoreParentAndPlaceInside", trashedAncestors.join(" › "))}
                                            </span>
                                            <button class="primaryActionButton"
                                                    onclick={() => handleRestoreWithOptions(item, {restoreOriginalAncestors: true})}
                                            >
                                                {trashedAncestors.length > 1 ? I18n.t("restoreAll") : I18n.t("restoreBoth")}
                                            </button>
                                        </div>
                                    {/if}

                                    {#if hasOriginalParentInTrash && hasDestinationOption}
                                        <hr class="orphanSeparator"/>
                                    {/if}

                                    {#if hasDestinationOption}
                                        <div class="orphanDestinationRow">
                                            <div class="orphanPickers">
                                                <span class="orphanOptionLabel">
                                                    {hasOriginalParentInTrash ? I18n.t("orRestoreInto") : I18n.t("restoreInto")}
                                                </span>
                                                <!-- Board picker -->
                                                {#if showBoardPicker}
                                                    <button class="dropdownTrigger"
                                                            class:open={openPickerDropdown === "board"}
                                                            onclick={(e) => {
                                                                const needsCard = item.type === "checklist" || item.type === "todo" || item.type === "attachment";
                                                                const options: {name: string; displayText?: string; selected?: boolean; onClick?: () => void}[] = activeBoards.map(board => ({
                                                                    name: board.id,
                                                                    displayText: board.title || I18n.t("untitled"),
                                                                    selected: board.id === pendingRestore?.selectedBoardId,
                                                                    onClick: () => {
                                                                        if (!pendingRestore) return;
                                                                        pendingRestore.selectedBoardId = board.id;
                                                                        const firstList = board.lists[0];
                                                                        const firstCard = firstList?.cards[0];
                                                                        pendingRestore.selectedListId = firstList?.id ?? (item.type !== "list" ? CREATE_NEW_LIST_OPTION : "");
                                                                        pendingRestore.selectedCardId = firstCard?.id ?? (needsCard ? CREATE_NEW_CARD_OPTION : "");
                                                                        pendingRestore.selectedChecklistId = firstCard?.checklists[0]?.id ?? (item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : "");
                                                                    },
                                                                }));
                                                                if (options.length > 0) options.push({name: "hr"});
                                                                options.push({
                                                                    name: CREATE_NEW_BOARD_OPTION,
                                                                    displayText: `+ ${I18n.t("createNewBoard")}`,
                                                                    selected: pendingRestore?.selectedBoardId === CREATE_NEW_BOARD_OPTION,
                                                                    onClick: () => {
                                                                        if (!pendingRestore) return;
                                                                        pendingRestore.selectedBoardId = CREATE_NEW_BOARD_OPTION;
                                                                        pendingRestore.selectedListId = item.type !== "list" ? CREATE_NEW_LIST_OPTION : "";
                                                                        pendingRestore.selectedCardId = needsCard ? CREATE_NEW_CARD_OPTION : "";
                                                                        pendingRestore.selectedChecklistId = item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : "";
                                                                    },
                                                                });
                                                                openPickerMenu(e, "board", options);
                                                            }}
                                                    >
                                                        <span class="dropdownTriggerText">
                                                            {pendingRestore.selectedBoardId === CREATE_NEW_BOARD_OPTION
                                                                ? `+ ${I18n.t("createNewBoard")}`
                                                                : (selectedPickerBoard?.title || I18n.t("untitled"))}
                                                        </span>
                                                        <svg class="dropdownChevron" class:rotated={openPickerDropdown === "board"} stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"></path></svg>
                                                    </button>
                                                {/if}

                                                <!-- List picker -->
                                                {#if showListPicker && selectedPickerBoard}
                                                    {#if showBoardPicker}
                                                        <span class="pickerPathChevron">›</span>
                                                    {/if}
                                                    <button class="dropdownTrigger"
                                                            class:open={openPickerDropdown === "list"}
                                                            onclick={(e) => {
                                                                const needsCard = item.type === "checklist" || item.type === "todo" || item.type === "attachment";
                                                                const options: {name: string; displayText?: string; selected?: boolean; onClick?: () => void}[] = selectedPickerBoard.lists.map(list => ({
                                                                    name: list.id,
                                                                    displayText: list.title || I18n.t("untitled"),
                                                                    selected: list.id === pendingRestore?.selectedListId,
                                                                    onClick: () => {
                                                                        if (!pendingRestore) return;
                                                                        pendingRestore.selectedListId = list.id;
                                                                        const firstCard = list.cards[0];
                                                                        pendingRestore.selectedCardId = firstCard?.id ?? (needsCard ? CREATE_NEW_CARD_OPTION : "");
                                                                        pendingRestore.selectedChecklistId = firstCard?.checklists[0]?.id ?? (item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : "");
                                                                    },
                                                                }));
                                                                if (options.length > 0) options.push({name: "hr"});
                                                                options.push({
                                                                    name: CREATE_NEW_LIST_OPTION,
                                                                    displayText: `+ ${I18n.t("createNewList")}`,
                                                                    selected: pendingRestore?.selectedListId === CREATE_NEW_LIST_OPTION,
                                                                    onClick: () => {
                                                                        if (!pendingRestore) return;
                                                                        pendingRestore.selectedListId = CREATE_NEW_LIST_OPTION;
                                                                        pendingRestore.selectedCardId = needsCard ? CREATE_NEW_CARD_OPTION : "";
                                                                        pendingRestore.selectedChecklistId = item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : "";
                                                                    },
                                                                });
                                                                openPickerMenu(e, "list", options);
                                                            }}
                                                    >
                                                        <span class="dropdownTriggerText">
                                                            {pendingRestore.selectedListId === CREATE_NEW_LIST_OPTION
                                                                ? `+ ${I18n.t("createNewList")}`
                                                                : (selectedPickerList?.title || I18n.t("untitled"))}
                                                        </span>
                                                        <svg class="dropdownChevron" class:rotated={openPickerDropdown === "list"} stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"></path></svg>
                                                    </button>
                                                {/if}

                                                <!-- Card picker -->
                                                {#if showCardPicker && selectedPickerList}
                                                    {#if showBoardPicker || showListPicker}
                                                        <span class="pickerPathChevron">›</span>
                                                    {/if}
                                                    <button class="dropdownTrigger"
                                                            class:open={openPickerDropdown === "card"}
                                                            onclick={(e) => {
                                                                const options: {name: string; displayText?: string; selected?: boolean; onClick?: () => void}[] = selectedPickerList.cards.map(card => ({
                                                                    name: card.id,
                                                                    displayText: card.title || I18n.t("untitled"),
                                                                    selected: card.id === pendingRestore?.selectedCardId,
                                                                    onClick: () => {
                                                                        if (!pendingRestore) return;
                                                                        pendingRestore.selectedCardId = card.id;
                                                                        pendingRestore.selectedChecklistId = card.checklists[0]?.id ?? (item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : "");
                                                                    },
                                                                }));
                                                                if (options.length > 0) options.push({name: "hr"});
                                                                options.push({
                                                                    name: CREATE_NEW_CARD_OPTION,
                                                                    displayText: `+ ${I18n.t("createNewCard")}`,
                                                                    selected: pendingRestore?.selectedCardId === CREATE_NEW_CARD_OPTION,
                                                                    onClick: () => {
                                                                        if (!pendingRestore) return;
                                                                        pendingRestore.selectedCardId = CREATE_NEW_CARD_OPTION;
                                                                        pendingRestore.selectedChecklistId = item.type === "todo" ? CREATE_NEW_CHECKLIST_OPTION : "";
                                                                    },
                                                                });
                                                                openPickerMenu(e, "card", options);
                                                            }}
                                                    >
                                                        <span class="dropdownTriggerText">
                                                            {pendingRestore.selectedCardId === CREATE_NEW_CARD_OPTION
                                                                ? `+ ${I18n.t("createNewCard")}`
                                                                : (selectedPickerCard?.title || I18n.t("untitled"))}
                                                        </span>
                                                        <svg class="dropdownChevron" class:rotated={openPickerDropdown === "card"} stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"></path></svg>
                                                    </button>
                                                {/if}

                                                <!-- Checklist picker -->
                                                {#if showChecklistPicker && selectedPickerCard}
                                                    {#if showBoardPicker || showListPicker || showCardPicker}
                                                        <span class="pickerPathChevron">›</span>
                                                    {/if}
                                                    <button class="dropdownTrigger"
                                                            class:open={openPickerDropdown === "checklist"}
                                                            onclick={(e) => {
                                                                const options: {name: string; displayText?: string; selected?: boolean; onClick?: () => void}[] = selectedPickerCard.checklists.map(cl => ({
                                                                    name: cl.id,
                                                                    displayText: cl.title || I18n.t("checklist"),
                                                                    selected: cl.id === pendingRestore?.selectedChecklistId,
                                                                    onClick: () => {
                                                                        if (pendingRestore) pendingRestore.selectedChecklistId = cl.id;
                                                                    },
                                                                }));
                                                                if (options.length > 0) options.push({name: "hr"});
                                                                options.push({
                                                                    name: CREATE_NEW_CHECKLIST_OPTION,
                                                                    displayText: `+ ${I18n.t("createNewChecklist")}`,
                                                                    selected: pendingRestore?.selectedChecklistId === CREATE_NEW_CHECKLIST_OPTION,
                                                                    onClick: () => {
                                                                        if (pendingRestore) pendingRestore.selectedChecklistId = CREATE_NEW_CHECKLIST_OPTION;
                                                                    },
                                                                });
                                                                openPickerMenu(e, "checklist", options);
                                                            }}
                                                    >
                                                        <span class="dropdownTriggerText">
                                                            {pendingRestore.selectedChecklistId === CREATE_NEW_CHECKLIST_OPTION
                                                                ? `+ ${I18n.t("createNewChecklist")}`
                                                                : (selectedPickerCard.checklists.find(cl => cl.id === pendingRestore?.selectedChecklistId)?.title || I18n.t("checklist"))}
                                                        </span>
                                                        <svg class="dropdownChevron" class:rotated={openPickerDropdown === "checklist"} stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"></path></svg>
                                                    </button>
                                                {/if}
                                            </div>

                                            {#if canConfirmPickerRestore(item)}
                                                <button class="restoreButton" onclick={() => confirmPickerRestore(item)}>
                                                    {I18n.t("restore")}
                                                </button>
                                            {/if}
                                        </div>
                                    {/if}
                                </div>
                            {/if}
                        </div>
                    {/each}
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
        z-index: 1;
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

        width: min(48em, 90vw);
        height: min(36em, 80vh);
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .titleDiv {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 1em;
        flex-shrink: 0;
    }

    .titleLeft {
        display: flex;
        align-items: center;
        gap: 0.55em;
    }

    .titleLeft h1 {
        margin: 0;
        font-size: 1.5em;
    }

    .countBadge {
        font-size: 0.8em;
        font-weight: 600;
        padding: 0.15em 0.55em;
        border-radius: 999px;
        background-color: rgba(var(--main-text-rgb-values), 0.08);
        color: var(--unselected-button);
    }

    .titleRight {
        display: flex;
        align-items: center;
        gap: 0.75em;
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

    .headerDivider {
        border: 1px solid var(--border);
        margin: 0.75em 0 0.65em 0;
        flex-shrink: 0;
    }

    .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.6em;
        flex-shrink: 0;
    }

    .filterPills {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35em;
    }

    .filterPill {
        background-color: rgba(var(--main-text-rgb-values), 0.05);
        color: var(--unselected-button);
        border: none;
        border-radius: 5px;
        padding: 0.32em 0.7em;
        font-size: 0.85em;
        font-family: inherit;
        cursor: pointer;
        transition: 0.15s;
    }

    .filterPill:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.1);
        color: var(--main-text);
    }

    .filterPill.active {
        background-color: var(--accent);
        color: white;
        font-weight: 600;
    }

    .searchInput {
        background-color: var(--background-color);
        color: var(--main-text);
        border: 2px solid var(--border);
        border-radius: 5px;
        padding: 0.32em 0.65em;
        font-size: 0.88em;
        font-family: inherit;
        field-sizing: content;
        min-width: 13em;
        max-width: 100%;
        box-sizing: border-box;
        outline: none;
        transition: border-color 0.2s;
    }

    .searchInput:hover {
        border-color: var(--unselected-button);
    }

    .searchInput:focus, .searchInput:focus-visible {
        border-color: var(--accent);
        box-shadow: none;
    }

    .retentionNotice {
        font-size: 0.8em;
        color: var(--unselected-button);
        margin: 0.55em 0 0.65em 0;
        flex-shrink: 0;
    }

    .itemsContainer {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 0.45em;
        padding-right: 0.2em;
    }

    .emptyState {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.65em;
        color: var(--unselected-button);
        font-size: 0.95em;
        padding: 2em 0;
    }

    .emptyState svg {
        width: 2.5em;
        height: 2.5em;
        opacity: 0.45;
    }

    .trashRowWrapper {
        background-color: rgba(var(--main-text-rgb-values), 0.035);
        border-radius: 6px;
        display: flex;
        flex-direction: column;
        transition: background-color 0.15s;
    }

    .trashRowWrapper:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.075);
    }

    .trashRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75em;
        padding: 0.65em 0.8em;
        cursor: pointer;
    }

    .itemInfo {
        display: flex;
        flex-direction: column;
        gap: 0.22em;
        min-width: 0;
        flex: 1;
    }

    .itemTopLine {
        display: flex;
        align-items: center;
        gap: 0.5em;
        min-width: 0;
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

    .itemTitle {
        font-weight: 600;
        font-size: 0.95em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        transition: color 0.15s;
    }

    .itemMeta {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.35em;
        font-size: 0.8em;
        color: var(--unselected-button);
    }

    .itemOrigin {
        max-width: 24em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .metaDot {
        opacity: 0.6;
    }

    .expiresMeta {
        opacity: 0.9;
    }

    .itemActions {
        display: flex;
        align-items: center;
        gap: 0.4em;
        flex-shrink: 0;
    }

    .iconActionButton {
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

    .iconActionButton svg {
        width: 1.25em;
        height: 1.25em;
    }

    .iconActionButton:hover {
        color: var(--main-text);
        background-color: rgba(var(--main-text-rgb-values), 0.08);
    }

    .restoreButton {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background-color: var(--border);
        color: var(--main-text);
        border: none;
        border-radius: 5px;
        padding: 0.38em 0.8em;
        font-size: 0.85em;
        font-family: inherit;
        cursor: pointer;
        transition: background-color 0.2s;
    }

    .restoreButton:hover {
        background-color: var(--unselected-button);
    }

    .buttonLabelSlot {
        display: inline-grid;
        grid-template-columns: 0fr;
        opacity: 0;
        transition: grid-template-columns 0.25s ease, opacity 0.12s ease;
    }

    .buttonLabelSlot.visible {
        grid-template-columns: 1fr;
        opacity: 1;
        transition: grid-template-columns 0.25s ease, opacity 0.18s ease 0.08s;
    }

    .buttonLabelSlot > span {
        overflow: hidden;
        white-space: nowrap;
    }

    .primaryActionButton {
        background-color: var(--accent);
        color: white;
        border: none;
        border-radius: 5px;
        padding: 0.38em 0.8em;
        font-size: 0.85em;
        font-family: inherit;
        cursor: pointer;
        transition: 0.2s;
    }

    .primaryActionButton:hover {
        background-color: var(--accent-button-hover);
    }

    .dangerActionButton {
        background-color: rgba(231, 49, 54, 0.12);
        color: #e73136;
        border: none;
        border-radius: 5px;
        padding: 0.38em 0.8em;
        font-size: 0.85em;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
        transition: 0.2s;
    }

    .dangerActionButton:hover {
        background-color: #e73136;
        color: white;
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

    .orphanPicker {
        border-top: 1px solid var(--border);
        margin: 0 0.8em;
        padding: 0.6em 0 0.7em 0;
        display: flex;
        flex-direction: column;
        gap: 0.55em;
    }

    .orphanMessage {
        font-size: 0.82em;
        color: var(--unselected-button);
    }

    .orphanPrimaryRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.5em;
    }

    .orphanOptionLabel {
        font-size: 0.85em;
        color: var(--main-text);
    }

    .orphanSeparator {
        border: none;
        border-top: 1px dashed var(--border);
        margin: 0.1em 0;
    }

    .orphanDestinationRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.5em;
    }

    .orphanPickers {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.35em;
    }

    .pickerPathChevron {
        color: var(--unselected-button);
        font-size: 0.95em;
        user-select: none;
    }

    .dropdownTrigger {
        display: inline-flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75em;
        min-width: 9em;
        max-width: 14em;
        background: none;
        color: var(--main-text);
        border: 2px solid var(--border);
        border-radius: 4px;
        padding: 0.35em 0.65em;
        font-size: 0.88em;
        font-family: inherit;
        cursor: pointer;
        transition: border-color 0.3s, background-color 0.3s;
    }

    .dropdownTrigger:hover {
        border-color: var(--unselected-button);
    }

    .dropdownTrigger.open {
        border-color: var(--accent);
    }

    .dropdownTriggerText {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .dropdownChevron {
        width: 0.8em;
        height: 0.8em;
        flex-shrink: 0;
        color: var(--unselected-button);
        transition: transform 0.25s ease-in-out, color 0.2s;
    }

    .dropdownTrigger:hover .dropdownChevron,
    .dropdownTrigger.open .dropdownChevron {
        color: var(--main-text);
    }

    .dropdownChevron.rotated {
        transform: rotate(-180deg);
    }

    @media only screen and (max-width: 768px) {
        .popup {
            width: calc(100vw - 1.5rem);
            height: min(40em, 88dvh);
            padding: 0.85rem;
            box-sizing: border-box;
        }

        .searchInput {
            width: 100%;
            min-width: 0;
        }

        .trashRow {
            flex-wrap: wrap;
        }

        .itemOrigin {
            max-width: 100%;
        }
    }
</style>
