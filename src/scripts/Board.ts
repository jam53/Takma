import {
    saveAbsoluteFilePathToSaveDirectory,
    saveAbsoluteFilePathToTempFile,
    saveFilePathToSaveDirectory,
    saveFilePathToTempFile
} from "./TakmaDataFolderIO";
import {SaveLoadManager} from "./SaveLoad/SaveLoadManager";
import {exists} from "@tauri-apps/plugin-fs";
import {join} from "@tauri-apps/api/path";
import {debug, info, warn} from "@tauri-apps/plugin-log";
import {extractMatchSnippet, matchSearchInText, parseSearchQuery, stripMarkdownForSearch} from "./SearchText";
import {WebviewWindow} from "@tauri-apps/api/webviewWindow";
import {emitTo} from "@tauri-apps/api/event";
import {selectedBoardId} from "./Stores.svelte";
import {toast} from "svelte-sonner";
import {I18n} from "./I18n/I18n";

export interface Board
{
    id: string, // Unique identifier (UUID) - https://developer.mozilla.org/en-US/docs/Glossary/UUID
    creationDate: number, // Unix timestamp in milliseconds
    lastOpened: number, // Unix timestamp in milliseconds
    title: string,
    backgroundImagePath: string, // Path to the background image
    lists: List[],
    labels: Label[], // The labels in this board, which can be assigned to/are visible on cards
    favourite: boolean,
    archived: boolean,
}

export interface List
{
    id: string, // Unique identifier (UUID) - https://developer.mozilla.org/en-US/docs/Glossary/UUID
    creationDate: number, // Unix timestamp in milliseconds
    title: string,
    cards: Card[]
}

export interface Card
{
    id: string, // Unique identifier (UUID) - https://developer.mozilla.org/en-US/docs/Glossary/UUID
    creationDate: number, // Unix timestamp in milliseconds
    title: string,
    description: string,
    attachments: string[],
    coverImage: string, //The path to the cover image of this card. An empty string means this card has no cover image
    checklists: Checklist[],
    labelIds: string[], //The label ids in this array refer to ids of the labels in the board to which this card belongs to
    dueDate: string | null, //The due date of this card in unix milliseconds, null if there is no due date
    dueDateIsAllDayEvent: boolean, // When true, the due date's time isn't taken into consideration. The due date is assumed to be an all-day event that spans the entire day. When false, the time of the due date is also taken into account alongside the day.
    complete: boolean,
}

export interface Label
{
    id: string,
    color: string, //Represents a color value which can be used in css, could be a hexidecimal color value including #, "red", rgba(100, 1, 1, 1), etc.
    title: string,
    titleColor: string //This color is calculated and set through code based on the color of this label. The user themselves can't set this value
}

export interface Checklist
{
    id: string,
    creationDate: number, // Unix timestamp in milliseconds
    title: string,
    todos: TodoItem[]
}

export interface TodoItem
{
    id: string,
    completed: boolean,
    content: string
}

export type SortBoardsFunctionName = "sortByCreationDateAscending" | "sortByCreationDateDescending" | "sortByMostRecentlyOpened" | "sortByLeastRecentlyOpened" | "sortAlphabeticallyAscending" | "sortAlphabeticallyDescending" | "dontSort";

export type DueDatesCalendarMode = "timeGridDay" | "timeGridWeek" | "dayGridMonth";

export interface WindowState
{
    width: number,
    height: number,
    fullscreen: boolean,
    x: number, //The X-coordinate of the left upper corner of the Takma window
    y: number, //The Y-coordinate of the left upper corner of the Takma window
}

export interface ShowConfirmationPreferences
{
    deleteCustomBoardBackground: boolean;
    deleteBoard: boolean;
    deleteList: boolean;
    deleteCard: boolean;
    deleteLabel: boolean;
    deleteChecklist: boolean;
    deleteAttachment: boolean;
    deleteCoverImage: boolean;
}

export type TrashedItem =
    | {
        id: string;
        type: "board";
        deletedAt: number;
        board: Board;
        originalIndex: number;
    }
    | {
        id: string;
        type: "list";
        deletedAt: number;
        list: List;
        originalBoardId: string;
        originalBoardTitle: string;
        originalIndex: number;
        referencedLabels: Label[];
    }
    | {
        id: string;
        type: "card";
        deletedAt: number;
        card: Card;
        originalBoardId: string;
        originalBoardTitle: string;
        originalListId: string;
        originalListTitle: string;
        originalIndex: number;
        referencedLabels: Label[];
    }
    | {
        id: string;
        type: "checklist";
        deletedAt: number;
        checklist: Checklist;
        originalBoardId: string;
        originalBoardTitle: string;
        originalListId: string;
        originalListTitle: string;
        originalCardId: string;
        originalCardTitle: string;
        originalIndex: number;
    }
    | {
        id: string;
        type: "todo";
        deletedAt: number;
        todo: TodoItem;
        originalBoardId: string;
        originalBoardTitle: string;
        originalListId: string;
        originalListTitle: string;
        originalCardId: string;
        originalCardTitle: string;
        originalChecklistId: string;
        originalChecklistTitle: string;
        originalIndex: number;
    }
    | {
        id: string;
        type: "attachment";
        deletedAt: number;
        filePath: string;
        fileName: string;
        originalBoardId: string;
        originalBoardTitle: string;
        originalListId: string;
        originalListTitle: string;
        originalCardId: string;
        originalCardTitle: string;
        originalIndex: number;
    };

export type RestoreTrashedItemResult =
    | {status: "restored"; boardId: string; listId?: string; cardId?: string}
    | {status: "notFound"}
    | {status: "missingBoard"; originalBoardInTrash: boolean}
    | {status: "missingList"; boardId: string; originalListInTrash: boolean}
    | {status: "missingCard"; boardId: string; listId: string; originalCardInTrash: boolean}
    | {status: "missingChecklist"; boardId: string; listId: string; cardId: string; originalChecklistInTrash: boolean};

/**
 * Duplicates a card object
 * @param card The card object that should be duplicated
 * @param boardId The ID of the board where the duplicated card will be placed in. This is used to save the files referenced by this card to that board's directory in Takma's data folder.
 * @param filePathsAbsolute If true, the function expects that the paths to external files referenced in the card are absolute paths. If false, it assumes the paths are relative.
 * @param saveFilesToTemp If true, referenced files (attachments, cover image and local Markdown images in the card's description) will be saved in the system's temporary folder. If false, they will be saved in the board's directory. Defaults to false.
 * @returns The duplicated card
 */
export async function duplicateCard(card: Card, boardId: string, filePathsAbsolute: boolean = false, saveFilesToTemp: boolean = false): Promise<Card>
{
    debug(`Duplicating card:${card.id} in board:${boardId}`);
    card = structuredClone(card);

    card.id = crypto.randomUUID();
    card.creationDate = Date.now();

    //We need to duplicate the attachments, this way the attachments on this card wont be deleted if the user deletes attachments from the original card or vice versa
    card.attachments = await Promise.all(card.attachments.map(async attachment => {

        if (!filePathsAbsolute && attachment !== "" && await exists(await join(SaveLoadManager.getSaveDirectoryPath(), attachment)))
        {
            if (!saveFilesToTemp)
            {
                return await saveFilePathToSaveDirectory(attachment, boardId, attachment.getFilename().substring(36));
            }
            else
            {
                return await saveFilePathToTempFile(attachment, attachment.getFilename().substring(36));
            }
        }
        else if (filePathsAbsolute && attachment !== "" && await exists(attachment))
        {
            if (!saveFilesToTemp)
            {
                return await saveAbsoluteFilePathToSaveDirectory(attachment, boardId, attachment.getFilename().substring(36));
            }
            else
            {
                return await saveAbsoluteFilePathToTempFile(attachment, attachment.getFilename().substring(36));
            }
        }
        else
        {
            return "";
        }
    }));

    if (card.coverImage !== "" && !filePathsAbsolute)
    {
        card.coverImage = !saveFilesToTemp ?
            await saveFilePathToSaveDirectory(card.coverImage, boardId, card.coverImage.getFilename().substring(36)) :
            await saveFilePathToTempFile(card.coverImage, card.coverImage.getFilename().substring(36));
    }
    else if (card.coverImage !== "" && filePathsAbsolute)
    {
        card.coverImage = !saveFilesToTemp ?
            await saveAbsoluteFilePathToSaveDirectory(card.coverImage, boardId, card.coverImage.getFilename().substring(36)) :
            await saveAbsoluteFilePathToTempFile(card.coverImage, card.coverImage.getFilename().substring(36));
    }

    const imagesInCardDescription: string[] = await SaveLoadManager.getData().getAllLocalMarkdownImagesInCardDescription(card);

    let duplicatedImagesInCardDescription: string[] = [];
    for (const imgSrc of imagesInCardDescription)
    {
        if (!filePathsAbsolute && await exists(await join(SaveLoadManager.getSaveDirectoryPath(), imgSrc)))
        {
            duplicatedImagesInCardDescription.push(
                !saveFilesToTemp ?
                    await saveFilePathToSaveDirectory(imgSrc, boardId, imgSrc.getFilename().substring(36)) :
                    await saveFilePathToTempFile(imgSrc, imgSrc.getFilename().substring(36))
            );
        }
        else if (filePathsAbsolute && await exists(imgSrc))
        {
            duplicatedImagesInCardDescription.push(
                !saveFilesToTemp ?
                    await saveAbsoluteFilePathToSaveDirectory(imgSrc, boardId, imgSrc.getFilename().substring(36)) :
                    await saveAbsoluteFilePathToTempFile(imgSrc, imgSrc.getFilename().substring(36))
            );
        }
        else
        { //Normally either the `if` or `else if` statement above should be matched and insert something into the `duplicatedImagesInCardDescription` array. Should that however not be the case, we add the original `imgSrc` to the array, to ensure that we do not encounter an index out of bounds exception later, where we replace all of the images in the card's description with the duplicated ones.
            duplicatedImagesInCardDescription.push(imgSrc);
        }
    }

    imagesInCardDescription.forEach((imgSrc, i) => {
        card.description = card.description.replaceAll(imgSrc, duplicatedImagesInCardDescription[i].replace(/\\/g, '/')); //Ensure the file path uses forward slashes for Markdown image links, converting any backslashes from Windows file paths.
    })

    card.checklists = card.checklists.map(checklist => {
        checklist.id = crypto.randomUUID();

        checklist.todos = checklist.todos.map(todo => {
            todo.id = crypto.randomUUID();
            return todo;
        });

        return checklist;
    });

    return card;
}

/**
 * Duplicates a list object
 * @param list The list object that should be duplicated
 * @param boardId The board the duplicated list will be placed in
 * @param filePathsAbsolute If true, the function expects that the paths to external files referenced in the list are absolute paths. If false, it assumes the paths are relative.
 * @param saveFilesToTemp If true, files referenced by this list will be saved in the system's temporary folder. If false, they will be saved in the board's directory. Defaults to false.
 * @returns The duplicated list
 */
export async function duplicateList(list: List, boardId: string, filePathsAbsolute: boolean = false, saveFilesToTemp: boolean = false): Promise<List>
{
    debug(`Duplicating list:${list.id} in board:${boardId}`);
    list = structuredClone(list);

    list.id = crypto.randomUUID();
    list.creationDate = Date.now();

    list.cards = await Promise.all(list.cards.map(async card => await duplicateCard(card, boardId, filePathsAbsolute, saveFilesToTemp)));

    return list;
}

/**
 * Duplicates a board object
 * @param board The board object that should be duplicated
 * @param filePathsAbsolute If true, the function expects that the paths to external files referenced in the board are absolute paths. If false, it assumes the paths are relative.
 * @param saveFilesToTemp If true, files referenced by this board will be saved in the system's temporary folder. If false, they will be saved in the board's directory. Defaults to false.
 * @returns The duplicated board
 */
export async function duplicateBoard(board: Board, filePathsAbsolute: boolean = false, saveFilesToTemp: boolean = false): Promise<Board>
{
    debug(`Duplicating board:${board.id}`);
    board = structuredClone(board);

    board.id = crypto.randomUUID();
    board.creationDate = Date.now();
    board.lastOpened = Date.now();

    if (board.backgroundImagePath !== "" && !filePathsAbsolute)
    {
        board.backgroundImagePath = !saveFilesToTemp ?
            await saveFilePathToSaveDirectory(board.backgroundImagePath, board.id, board.backgroundImagePath.getFilename().substring(36)) :
            await saveFilePathToTempFile(board.backgroundImagePath, board.backgroundImagePath.getFilename().substring(36));
    }
    else if (board.backgroundImagePath !== "" && filePathsAbsolute)
    {
        board.backgroundImagePath = !saveFilesToTemp ?
            await saveAbsoluteFilePathToSaveDirectory(board.backgroundImagePath, board.id, board.backgroundImagePath.getFilename().substring(36)) :
            await saveAbsoluteFilePathToTempFile(board.backgroundImagePath, board.backgroundImagePath.getFilename().substring(36));
    }

    board.lists = await Promise.all(board.lists.map(async list => await duplicateList(list, board.id, filePathsAbsolute, saveFilesToTemp)));

    return board;
}

export type CardSearchMatchSource = "title" | "checklist" | "todo" | "description";

export interface CardSearchMatch {
    matched: boolean;
    /** Higher score = more relevant (exact title match > fuzzy title > checklist/todo > description). */
    score: number;
    /** Primary source of the match, useful when deciding whether to show a context snippet. */
    source: CardSearchMatchSource | null;
    /** Clean text snippet from the matching non-title field, or null when the title already covers the query. */
    contextSnippet: string | null;
}

/**
 * Evaluates a card against `searchQuery`, returning match status, a relevance score for ranking,
 * and a context snippet when the match (or part of a multi-word match) came from a checklist,
 * todo item, or the card description.
 */
export function matchCardSearch(card: Card, searchQuery: string): CardSearchMatch {
    const { phrases, words } = parseSearchQuery(searchQuery);
    if (phrases.length === 0 && words.length === 0) {
        return { matched: true, score: 0, source: "title", contextSnippet: null };
    }

    const cleanDescription = stripMarkdownForSearch(card.description);
    const checklistTitles = card.checklists.map(c => c.title).filter(Boolean);
    const todoItems = card.checklists.flatMap(c => c.todos).map(t => t.content).filter(Boolean);

    // First verify that ALL query terms appear somewhere across the card's searchable fields
    // (preserving multi-word searches spread across title, description, and checklists).
    const combinedText = [card.title, cleanDescription, ...checklistTitles, ...todoItems].join(' ');
    const overall = matchSearchInText(searchQuery, combinedText);
    if (!overall.matched) {
        return { matched: false, score: 0, source: null, contextSnippet: null };
    }

    const titleMatch = matchSearchInText(searchQuery, card.title);
    const normalizedQuery = searchQuery.toLowerCase().trim();

    if (titleMatch.matched) {
        let score = titleMatch.usedFuzzy ? 70 : 100;
        if (!titleMatch.usedFuzzy && card.title.toLowerCase().startsWith(normalizedQuery)) {
            score = 120;
        }
        return { matched: true, score, source: "title", contextSnippet: null };
    }

    // The title alone didn't satisfy the full query — locate the best non-title context snippet.
    for (const todoText of todoItems) {
        const m = matchSearchInText(searchQuery, todoText);
        if (m.matched) {
            return {
                matched: true,
                score: m.usedFuzzy ? 45 : 60,
                source: "todo",
                contextSnippet: extractMatchSnippet(todoText, searchQuery),
            };
        }
    }

    for (const clTitle of checklistTitles) {
        const m = matchSearchInText(searchQuery, clTitle);
        if (m.matched) {
            return {
                matched: true,
                score: m.usedFuzzy ? 45 : 60,
                source: "checklist",
                contextSnippet: extractMatchSnippet(clTitle, searchQuery),
            };
        }
    }

    const descMatch = matchSearchInText(searchQuery, cleanDescription);
    if (descMatch.matched) {
        return {
            matched: true,
            score: descMatch.usedFuzzy ? 30 : 45,
            source: "description",
            contextSnippet: extractMatchSnippet(cleanDescription, searchQuery),
        };
    }

    // Multi-word query split across fields (e.g. one word in title, another in description/todo):
    // snippet around the terms missing from the title so we highlight why a non-title field matched.
    const unmatchedPhrases = phrases.filter(p => !matchSearchInText(`"${p}"`, card.title).matched);
    const unmatchedWords = words.filter(w => !matchSearchInText(w, card.title).matched);
    const missingFromTitleQuery = [
        ...unmatchedPhrases.map(p => `"${p}"`),
        ...unmatchedWords,
    ].join(' ') || searchQuery;

    for (const todoText of todoItems) {
        const snippet = extractMatchSnippet(todoText, missingFromTitleQuery);
        if (snippet) {
            return { matched: true, score: overall.usedFuzzy ? 35 : 50, source: "todo", contextSnippet: snippet };
        }
    }

    for (const clTitle of checklistTitles) {
        const snippet = extractMatchSnippet(clTitle, missingFromTitleQuery);
        if (snippet) {
            return { matched: true, score: overall.usedFuzzy ? 35 : 50, source: "checklist", contextSnippet: snippet };
        }
    }

    const descSnippet = extractMatchSnippet(cleanDescription, missingFromTitleQuery);
    return {
        matched: true,
        score: overall.usedFuzzy ? 25 : 40,
        source: descSnippet ? "description" : "title",
        contextSnippet: descSnippet,
    };
}

/**
 * Checks if a card contains a given string in its searchable content
 * using a flexible search strategy (exact, all-words, or fuzzy).
 *
 * @param card The Card object to search within.
 * @param searchQuery The string to search for.
 * @returns True if the string is found, false otherwise.
 */
export function cardContainsString(card: Card, searchQuery: string): boolean {
    return matchCardSearch(card, searchQuery).matched;
}

/**
 * Opens a new window to display a given card, this window doesn't allow any changes to be made to the card though. The separate window is considered a read-only view of the card.
 *
 * @param card - The card object to display in the read-only window
 */
export function openReadOnlyWindow(card: Card)
{
    const windowLabel = `card-details-read-only-${card.id}`;
    
    const readOnlyWindow = new WebviewWindow(windowLabel, {
        title: `${card.title} (${I18n.t("readOnly")})`,
        url: `card-details-read-only.html`,
        resizable: true,
        width: 900,
        height: 700
    });

    readOnlyWindow.once('tauri://created', () => {
        info("Opening read-only card window for card: " + card.id);

        // Delay to ensure the window's event listener is ready to receive the data
        setTimeout(() => {
            const theme = document.documentElement.getAttribute("data-theme") ?? "light";
            
            emitTo(windowLabel, "card-data", {
                card,
                labels: card.labelIds.map(labelId => SaveLoadManager.getData().getLabel(selectedBoardId.value, labelId)),
                theme,
                cardIsReadOnlyMessage: I18n.t("cardIsReadOnly"),
                dueDateMessage:
                    (new Date(parseInt(card.dueDate))).toLocaleString(
                        SaveLoadManager.getData().displayLanguage,
                        card.dueDateIsAllDayEvent
                            ? { dateStyle: "full" }
                            : { dateStyle: "full", timeStyle: "short", hourCycle: SaveLoadManager.getData().use24HourFormat ? "h23" : "h12" }
                    ),
                completedMessage: I18n.t("completed"),
                checklistMessage: I18n.t("checklist"),
                attachmentsMessage: I18n.t("attachments"),
            }).catch(e => console.error("Failed to emit card data event:", e));
        }, 1000);
    });
    
    readOnlyWindow.once('tauri://error', e => {
        warn("Failed to open read-only card window. " + e.payload);
        toast.warning(I18n.t("cardAlreadyOpenInSeparateWindow"));
    });
}