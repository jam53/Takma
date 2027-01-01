import {SaveLoadManager} from "./SaveLoadManager";
import type {Board, Card, Checklist, DueDatesCalendarMode, Label, List, RestoreTrashedItemResult, ShowConfirmationPreferences, SortBoardsFunctionName, TodoItem, TrashedItem, WindowState} from "../Board";
import {exists, readDir, remove, stat} from "@tauri-apps/plugin-fs";
import {saveAbsoluteFilePathToSaveDirectory, saveFilePathToSaveDirectory} from "../TakmaDataFolderIO";
import {join, resolve, resolveResource, resourceDir} from "@tauri-apps/api/path";
import {debug} from "@tauri-apps/plugin-log";
import {toast} from "svelte-sonner";
import {I18n} from "../I18n/I18n";
import {resolveLanguageCode} from "../I18n/Languages";

/**
 * This is a "data class" that holds all the data/variables that need to be persistent between different sessions
 * + it sets the default value for these variables
 */
export class TakmaData
{
    //region data/variables
    private _darkTheme: boolean = window.matchMedia("(prefers-color-scheme: dark)").matches; //This sets the value based on the user's preferred system color theme. If the os' color theme is set to dark, this will return true. Else it will returns false
    private _cardsFullscreen: boolean = false; //Whether or not the cards should be displayed in fullscreen
    private _totalBoardsCreated: number = 0; //The total amount of boards the user has created
    private _totalListsCreated: number = 0; //The total amount of lists the user has created
    private _totalCardsCreated: number = 0; //The total amount of cards the user has created
    private _sortBoardsFunctionName: SortBoardsFunctionName = "sortByMostRecentlyOpened"; //Name of the function to be used to sort boards
    private _displayLanguage: string = resolveLanguageCode(localStorage.getItem("displayLanguage") ?? navigator.language); //The language Takma should be displayed in
    private _onboardingCompleted: boolean = false; //Whether or not the user has completed the onboarding process (i.e. the onboarding of the welcome screen, board screen and card details screen)
    private _easterEggBoardAdded: boolean = false; //Whether or not the easteregg board has been added to the user's savefile yet
    private _showLabelsText: boolean = true; //Whether or not the labels of cards on the boardscreen should display their text. When false only the color will be shown
    private _windowState: WindowState = {
        width: 1200,
        height: 700,
        fullscreen: true,
        x: 200,
        y: 200,
    }; //Used to save and restore the state of the Takma window. E.g. whether or not it was full screen, the window size and so on
    private _showConfirmationPreferences: ShowConfirmationPreferences = {
        deleteCustomBoardBackground: true,
        deleteBoard: true,
        deleteList: true,
        deleteCard: true,
        deleteLabel: true,
        deleteChecklist: true,
        deleteAttachment: true,
        deleteCoverImage: true,
    }; // Tracks user preference to show or hide specific confirmation popups. `true` (default) means show the popup. `false` means the user has opted out e.g. when the user checked "Don't show this again"
    private _accentColor: string = ""; // Custom accent color hex string; empty string uses the default theme accent color
    private _firstDayOfWeek: number = 1; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    private _use24HourFormat: boolean = true; // true = 24-hour clock (23:XX), false = 12-hour clock (AM/PM)
    private _showDueDateTimeOnCards: boolean = true; // Whether card previews on the board screen display the time alongside the due date
    private _dueDatesOverviewCalendarView: boolean = false; // Whether the due dates overview popup opens in calendar view (true) or list view (false)
    private _dueDatesOverviewCalendarMode: DueDatesCalendarMode = "timeGridWeek"; // Last active calendar granularity (day, week, or month) in the due dates overview popup
    private _listWidth: number = 17.25; // Width of lists on the board screen in rem
    private _listFontSize: number = 100; // Font size scaling of lists on the board screen in percent
    private _deletedActivityTimestamps: number[] = []; // Creation timestamps of deleted boards, lists, cards, and checklists so historical activity charts remain accurate after deletions
    private _deletedChecklistsCount: number = 0; // Total checklists removed via checklist, card, list, or board deletion
    private _deletedTodosCount: number = 0; // Total checklist todo items removed via deletion
    private _deletedWordsWritten: number = 0; // Words written in boards, lists, cards, checklists, and todos that were later deleted
    private _trash: TrashedItem[] = []; // Soft-deleted boards, lists, and cards kept in the recycle bin until restored or permanently deleted
    private _trashRetentionDays: number = 30; // Number of days to keep items in the recycle bin before auto-deleting on startup (0 = never auto-delete)
    private _boards: Board[] = []; //The boards the user has, empty or no boards by default
    //endregion

    //region getters and setters
    /**
     * This function returns `true` if the color theme of the app is set to dark, `false` if white theme is selected
     */
    get darkTheme(): boolean
    {
        return this._darkTheme;
    }

    /**
     * This function sets whether or not the app's selected color theme is dark
     */
    set darkTheme(value: boolean)
    {
        debug("Toggle dark theme preference to: " + value);
        this._darkTheme = value;
        SaveLoadManager.saveToDisk();
    }

    /**
     * This function returns `true` if cards should be displayed in fullscreen, `false` if not
     */
    get cardsFullscreen(): boolean
    {
        return this._cardsFullscreen;
    }

    /**
     * This function sets whether or not the cards should be displayed in fullscreen
     */
    set cardsFullscreen(value: boolean)
    {
        debug("Toggle card fullscreen preference to: " + value);
        this._cardsFullscreen = value;
        SaveLoadManager.saveToDisk();
    }

    /**
     * This function increments the value of the `_totalBoardsCreated` variable by one
     */
    public incrementTotalBoardsCreated(): void
    {
        this._totalBoardsCreated++;
    }

    /**
     * This function increments the value of the `_totalListsCreated` variable by one
     */
    public incrementTotalListsCreated(): void
    {
        this._totalListsCreated++;
    }

    /**
     * This function increments the value of the `_totalCardsCreated` variable by one
     */
    public incrementTotalCardsCreated(): void
    {
        this._totalCardsCreated++;
    }

    /**
     * Returns the total amount of boards created by the user in Takma
     */
    get totalBoardsCreated(): number
    {
        return this._totalBoardsCreated;
    }

    /**
     * Returns the total amount of lists created by the user in Takma
     */
    get totalListsCreated(): number
    {
        return this._totalListsCreated;
    }

    /**
     * Returns the total amount of cards created by the user in Takma
     */
    get totalCardsCreated(): number
    {
        return this._totalCardsCreated;
    }

    get accentColor(): string
    {
        return this._accentColor;
    }

    set accentColor(value: string)
    {
        debug("Set accent color to: " + value);
        this._accentColor = value;
        this.applyAppearanceSettings();
        SaveLoadManager.saveToDisk();
    }

    get firstDayOfWeek(): number
    {
        return this._firstDayOfWeek;
    }

    set firstDayOfWeek(value: number)
    {
        debug("Set first day of week to: " + value);
        this._firstDayOfWeek = value;
        SaveLoadManager.saveToDisk();
    }

    get use24HourFormat(): boolean
    {
        return this._use24HourFormat;
    }

    set use24HourFormat(value: boolean)
    {
        debug("Set 24-hour format preference to: " + value);
        this._use24HourFormat = value;
        SaveLoadManager.saveToDisk();
    }

    get showDueDateTimeOnCards(): boolean
    {
        return this._showDueDateTimeOnCards;
    }

    set showDueDateTimeOnCards(value: boolean)
    {
        debug("Set show due date time on cards preference to: " + value);
        this._showDueDateTimeOnCards = value;
        SaveLoadManager.saveToDisk();
    }

    get dueDatesOverviewCalendarView(): boolean
    {
        return this._dueDatesOverviewCalendarView;
    }

    set dueDatesOverviewCalendarView(value: boolean)
    {
        debug("Set due dates overview calendar view preference to: " + value);
        this._dueDatesOverviewCalendarView = value;
        SaveLoadManager.saveToDisk();
    }

    get dueDatesOverviewCalendarMode(): DueDatesCalendarMode
    {
        return this._dueDatesOverviewCalendarMode;
    }

    set dueDatesOverviewCalendarMode(value: DueDatesCalendarMode)
    {
        debug("Set due dates overview calendar mode to: " + value);
        this._dueDatesOverviewCalendarMode = value;
        SaveLoadManager.saveToDisk();
    }

    get listWidth(): number
    {
        return this._listWidth;
    }

    set listWidth(value: number)
    {
        debug("Set list width to: " + value);
        this._listWidth = value;
        this.applyAppearanceSettings();
        SaveLoadManager.saveToDisk();
    }

    get listFontSize(): number
    {
        return this._listFontSize;
    }

    set listFontSize(value: number)
    {
        debug("Set list font size to: " + value);
        this._listFontSize = value;
        this.applyAppearanceSettings();
        SaveLoadManager.saveToDisk();
    }

    /**
     * Applies user appearance preferences (custom accent color, list width, and list font size) as CSS custom properties.
     */
    public applyAppearanceSettings(): void
    {
        const rootStyle = document.documentElement.style;

        if (this._accentColor)
        {
            rootStyle.setProperty("--accent", this._accentColor);
            rootStyle.setProperty("--accent-button-hover", `color-mix(in srgb, ${this._accentColor} 80%, black)`);
        }
        else
        {
            rootStyle.removeProperty("--accent");
            rootStyle.removeProperty("--accent-button-hover");
        }

        rootStyle.setProperty("--list-width", `${this._listWidth}rem`);
        rootStyle.setProperty("--list-font-size", `${this._listFontSize}%`);
    }

    get deletedActivityTimestamps(): number[]
    {
        return this._deletedActivityTimestamps;
    }

    get deletedChecklistsCount(): number
    {
        return this._deletedChecklistsCount;
    }

    get deletedTodosCount(): number
    {
        return this._deletedTodosCount;
    }

    get deletedWordsWritten(): number
    {
        return this._deletedWordsWritten;
    }

    get trash(): TrashedItem[]
    {
        return this._trash;
    }

    get trashRetentionDays(): number
    {
        return this._trashRetentionDays;
    }

    set trashRetentionDays(days: number)
    {
        const sanitized = Number.isFinite(days) ? Math.max(0, Math.round(days)) : 30;
        debug("Set recycle bin retention days to: " + sanitized);
        this._trashRetentionDays = sanitized;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Counts human-readable words in a markdown string, stripping markdown/HTML formatting syntax.
     */
    public static countWords(markdown: string): number
    {
        if (!markdown) return 0;
        const plain = markdown
            .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
            .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
            .replace(/<[^>]+>/g, " ")
            .replace(/[#*_`~>-]/g, " ")
            .trim();
        if (!plain) return 0;
        return plain.split(/\s+/).filter(Boolean).length;
    }

    private pushDeletedTimestamp(ts: unknown): void
    {
        if (typeof ts === "number" && Number.isFinite(ts) && ts >= 946684800000)
        {
            this._deletedActivityTimestamps.push(ts);
        }
    }

    private accumulateDeletedChecklistStats(checklist: Checklist): void
    {
        this.pushDeletedTimestamp(checklist.creationDate);
        this._deletedChecklistsCount++;
        this._deletedWordsWritten += TakmaData.countWords(checklist.title);
        for (const todo of checklist.todos ?? [])
        {
            this._deletedTodosCount++;
            this._deletedWordsWritten += TakmaData.countWords(todo.content);
        }
    }

    private accumulateDeletedCardStats(card: Card): void
    {
        this.pushDeletedTimestamp(card.creationDate);
        this._deletedWordsWritten += TakmaData.countWords(card.title) + TakmaData.countWords(card.description);
        for (const checklist of card.checklists ?? [])
        {
            this.accumulateDeletedChecklistStats(checklist);
        }
    }

    private accumulateDeletedListStats(list: List): void
    {
        this.pushDeletedTimestamp(list.creationDate);
        this._deletedWordsWritten += TakmaData.countWords(list.title);
        for (const card of list.cards ?? [])
        {
            this.accumulateDeletedCardStats(card);
        }
    }

    private accumulateDeletedBoardStats(board: Board): void
    {
        this.pushDeletedTimestamp(board.creationDate);
        this._deletedWordsWritten += TakmaData.countWords(board.title);
        for (const list of board.lists ?? [])
        {
            this.accumulateDeletedListStats(list);
        }
    }

    /**
     * Records stats for a single deleted todo item before it is removed from a checklist.
     */
    public recordDeletedTodo(todo: TodoItem): void
    {
        this._deletedTodosCount++;
        this._deletedWordsWritten += TakmaData.countWords(todo.content);
        SaveLoadManager.saveToDisk();
    }

    /**
     * Records stats for a deleted checklist (and its todos) before it is removed from a card.
     */
    public recordDeletedChecklist(checklist: Checklist): void
    {
        this.accumulateDeletedChecklistStats(checklist);
        SaveLoadManager.saveToDisk();
    }

    /**
     * Returns the name of the function that is used to sort the boards
     */
    get sortBoardsFunctionName(): SortBoardsFunctionName
    {
        return this._sortBoardsFunctionName;
    }

    /**
     * Sets the name of the function that is used to sort the boards
     */
    set sortBoardsFunctionName(sortBoardsFunctionName: SortBoardsFunctionName)
    {
        debug("Change boards sort order to: " + sortBoardsFunctionName);
        this._sortBoardsFunctionName = sortBoardsFunctionName;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Returns the display language in which Takma should be displayed
     */
    get displayLanguage(): string
    {
        return this._displayLanguage;
    }

    /**
     * Sets the display language in which Takma should be displayed
     */
    public async setDisplayLanguage(value: string)
    {
        await debug("Set display language to: " + value);
        this._displayLanguage = value;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Returns true if the user has completed the onboarding process at least once, else returns false
     */
    get onboardingCompleted(): boolean
    {
        return this._onboardingCompleted;
    }

    /**
     * Sets whether or not the user has completed the onboarding process at least once
     */
    set onboardingCompleted(value: boolean)
    {
        this._onboardingCompleted = value;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Returns whether or not the easter egg board has been added to the user's savefile
     */
    get easterEggBoardAdded(): boolean
    {
        return this._easterEggBoardAdded;
    }

    /**
     * Sets whether or not the easter egg board has been added to the user's savefile
     */
    set easterEggBoardAdded(value: boolean)
    {
        this._easterEggBoardAdded = value;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Returns whether or not the labels on the boardscreen should display their title if they have one, or only the color
     */
    get showLabelsText(): boolean
    {
        return this._showLabelsText;
    }

    /**
     * Sets whether or not the labels on the boardscreen should display their title if they have one, or only the color
     */
    set showLabelsText(value: boolean)
    {
        debug("Toggle show labels text preference to: " + value);
        this._showLabelsText = value;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Returns the last saved window state
     */
    get windowState(): WindowState
    {
        return this._windowState ;
    }

    /**
     * This returns all the user's boards
     */
    get boards(): Board[]
    {
        return this._boards;
    }

    /**
     * This sets all the user's boards
     */
    set boards(boards: Board[])
    {
        debug("Replacing all existing boards");
        this._boards = boards;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Given an id, this will return a board
     */
    public getBoard(id: string): Board
    {
        return this._boards.find(board => board.id === id);
    }

    /**
     * Creates a new Board
     * @param title title of the board
     * @param backgroundImagePath path to the background image of the board. This should be the path the user picked, not the path obtained after saving the file to Takma's "Files" data folder. We save to the "Files" data folder in this function
     * @param saveBackgroundImageToDisk optional argument, whether or not the path to the background image should be saved to disk or not, true by default
     * @param id optional argument, creates a new board with the specified id, if not passed a random id is created
     * @param labels optional argument, if not passed a board with an empty label array will be created
     * @param lists optional argument, if not passed a board with an empty list array will be created
     * @param favourite optiona argument, whether or not this board should be marked as a favourite board, false by default
     * @param indexToInsert optional argument, will create a board at a certain index, if not passed the board will be added to the end of the array of boards
     * @returns id of the created board
     */
    public async createNewBoard(title: string, backgroundImagePath: string, saveBackgroundImageToDisk?: boolean, id?: string, labels?: Label[], lists?: List[], favourite?: boolean, indexToInsert?: number): Promise<string>
    {
        let boardId = id ?? crypto.randomUUID();

        let board: Board = {
            id: boardId,
            creationDate: Date.now(),
            lastOpened: Date.now(),
            backgroundImagePath: saveBackgroundImageToDisk === undefined || saveBackgroundImageToDisk ? await saveAbsoluteFilePathToSaveDirectory(backgroundImagePath, boardId) : backgroundImagePath,
            title: title,
            labels: labels ?? [],
            lists: lists ?? [],
            favourite: favourite ?? false,
            archived: false,
        };

        if (indexToInsert != undefined)
        {
            this._boards.splice(indexToInsert, 0, board);
        }
        else
        {
            this._boards.push(board);
        }

        this.incrementTotalBoardsCreated();
        SaveLoadManager.saveToDisk();

        await debug("Created new board: " + board.id);
        return boardId;
    }

    /**
     * Sets a board's title
     */
    public setBoardTitle(id: string, title: string): void
    {
        debug(`Set title of board:${id} to "${title}"`);
        const indexOfBoard = this._boards.findIndex(board => board.id === id);

        this._boards[indexOfBoard].title = title;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Sets whether a board is favourited
     */
    public setBoardFavourite(id: string, favourite: boolean): void
    {
        const board = this._boards.find(board => board.id === id);
        if (!board) return;
        board.favourite = favourite;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Sets whether a board is archived
     */
    public setBoardArchived(id: string, archived: boolean): void
    {
        const board = this._boards.find(board => board.id === id);
        if (!board) return;
        board.archived = archived;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Deletes a board. By default moves the board into the recycle bin; pass `permanent = true`
     * to immediately remove it and its files from disk (used for temporary onboarding boards).
     */
    public async deleteBoard(id: string, permanent: boolean = false): Promise<void>
    {
        debug(`Delete board:${id} (permanent=${permanent})`);
        const boardIndex = this._boards.findIndex(board => board.id === id);
        if (boardIndex === -1)
        {
            // Clean up any leftover files directory (e.g. cancelled board duplicate/paste)
            await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), SaveLoadManager.getBoardFilesDirectory(), id), true);
            return;
        }

        const boardToDelete = this._boards.splice(boardIndex, 1)[0];

        if (permanent)
        {
            this.accumulateDeletedBoardStats(boardToDelete);
            SaveLoadManager.saveToDisk();
            await this.deleteBoardFilesSafely(boardToDelete);
            return;
        }

        const trashEntry: TrashedItem = {
            id: crypto.randomUUID(),
            type: "board",
            deletedAt: Date.now(),
            board: JSON.parse(JSON.stringify(boardToDelete)),
            originalIndex: boardIndex,
        };
        this._trash.unshift(trashEntry);
        SaveLoadManager.saveToDisk();
        this.notifyWorkspaceChanged({type: "trash"});
        this.showMovedToTrashToast(trashEntry);
    }

    /**
     * Sets the background image of a board
     * @param id id of the board whose background image will be changed
     * @param pathToImage
     */
    public setBoardBackgroundImage(id: string, pathToImage: string): void
    {
        debug(`Set background image of board:${id} to "${pathToImage}"`);
        const indexOfBoard = this._boards.findIndex(board => board.id === id);

        this._boards[indexOfBoard].backgroundImagePath = pathToImage;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Creates a new List within a board
     * @param boardId id of the board to which the list should be added
     * @param listTitle title of the list to be added
     * @param cards optional argument, if not passed a list with an empty card array will be created
     * @param indexToInsert optional argument, will create a list at a certain index, if not passed the list will be added to the end of the array of lists
     */
    public createNewList(boardId: string, listTitle: string, cards?: Card[], indexToInsert?: number): string
    {
        let list: List = {
            id: crypto.randomUUID(),
            creationDate: Date.now(),
            title: listTitle,
            cards: cards ?? []
        };

        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);

        if (indexToInsert != undefined)
        {
            this._boards[indexOfBoard].lists.splice(indexToInsert, 0, list);
        }
        else
        {
            this._boards[indexOfBoard].lists.push(list);
        }

        this.incrementTotalListsCreated();
        SaveLoadManager.saveToDisk();
        debug(`Created new list: ${list.id} with ${list.cards.length} cards`);
        return list.id;
    }

    /**
     * Given an id of a board and an id of a list within that board, this function will return a List
     */
    public getList(boardId: string, listId: string): List
    {
        let board: Board = this._boards.find(board => board.id === boardId);
        let list: List = board.lists.find(list => list.id === listId);

        let emptyList: List = {
            id: "empty list",
            creationDate: 0,
            title: "",
            cards: []
        };

        return list ? list : emptyList;
    }

    /**
     * Returns a list given an id of a card that is in the list and the id of the board that contains the list.
     */
    public getListContainingCard(boardId: string, cardId: string): List
    {
        let emptyList: List = {
            id: "empty list",
            creationDate: 0,
            title: "",
            cards: []
        };

        return this.getBoard(boardId).lists.find(list => list.cards.some(card => card.id === cardId)) ?? emptyList;
    }

    /**
     * Given an id of a board and a list of `List`'s this function sets a board's lists
     */
    public setLists(boardId: string, lists: List[]): void
    {
        debug("Replacing all lists for board: " + boardId);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        this._boards[indexOfBoard].lists = lists;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Creates a new Card within a list, in a board
     * @param cardTitle title of the card to be added
     * @param boardId id of the board that contains the list
     * @param listId id of the list to which the card should be added
     */
    public createNewCard(cardTitle: string, boardId: string, listId: string): string
    {
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        const indexOfList = this._boards[indexOfBoard].lists.findIndex(list => list.id === listId);

        let card: Card = {
            id: crypto.randomUUID(),
            creationDate: Date.now(),
            title: cardTitle,
            description: "",
            attachments: [],
            coverImage: "",
            checklists: [],
            labelIds: [],
            dueDate: null,
            dueDateIsAllDayEvent: false,
            complete: false,
        };

        this._boards[indexOfBoard].lists[indexOfList].cards.push(card);
        this.incrementTotalCardsCreated();
        SaveLoadManager.saveToDisk();

        debug("Created new card: " + card.id);
        return card.id;
    }

    /**
     * Sets a list's title
     */
    public setListTitle(title: string, boardId: string, listId: string): void
    {
        debug(`Setting list title "${title}" for list:${listId} in board:${boardId}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        if (indexOfBoard === -1) return;
        const indexOfList = this._boards[indexOfBoard].lists.findIndex(list => list.id === listId);
        if (indexOfList === -1) return;

        this._boards[indexOfBoard].lists[indexOfList].title = title;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Moves a list into the recycle bin without removing its files from disk yet.
     */
    public deleteList(boardId: string, listId: string): void
    {
        debug(`Deleting list:${listId} in board:${boardId}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        if (indexOfBoard === -1) return;

        const board = this._boards[indexOfBoard];
        const listIndexToDelete = board.lists.findIndex(list => list.id === listId);
        if (listIndexToDelete === -1) return;

        const deletedList = board.lists.splice(listIndexToDelete, 1)[0];
        const uniqueLabelIds = [...new Set(deletedList.cards.flatMap(card => card.labelIds))];
        const referencedLabels: Label[] = uniqueLabelIds
            .map(labelId => board.labels.find(label => label.id === labelId))
            .filter((label): label is Label => Boolean(label))
            .map(label => JSON.parse(JSON.stringify(label)));

        const trashEntry: TrashedItem = {
            id: crypto.randomUUID(),
            type: "list",
            deletedAt: Date.now(),
            list: JSON.parse(JSON.stringify(deletedList)),
            originalBoardId: board.id,
            originalBoardTitle: board.title,
            originalIndex: listIndexToDelete,
            referencedLabels,
        };
        this._trash.unshift(trashEntry);
        SaveLoadManager.saveToDisk();
        this.notifyWorkspaceChanged({type: "trash", boardId});
        this.showMovedToTrashToast(trashEntry);
    }

    /**
     * Deletes all the files on disk associated with this card
     */
    private async deleteAllFilesTiedToCard(card: Card): Promise<void>
    {
        debug(`Deleting all files tied to card: ${card.id}`);
        for (const attachment of card.attachments.filter(a => a !== "" && a !== null))
        {
            await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), attachment));
        }

        if (card.coverImage !== "")
        {
            await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), card.coverImage));
        }

        for (const imgSrc of await this.getAllLocalMarkdownImagesInCardDescription(card))
        {
            await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), imgSrc));
        }
    }

    /**
     * Moves a card into the recycle bin without removing its files from disk yet.
     */
    public deleteCard(boardId: string, cardId: string): void
    {
        debug(`Deleting card:${cardId} in board:${boardId}`);
        const indexOfBoard: number = this._boards.findIndex(board => board.id === boardId);
        if (indexOfBoard === -1) return;

        const board = this._boards[indexOfBoard];
        let indexOfList = -1;
        let indexOfCardToDelete = -1;

        for (let i = 0; i < board.lists.length; i++)
        {
            const foundCardIndex = board.lists[i].cards.findIndex(c => c.id === cardId);
            if (foundCardIndex !== -1)
            {
                indexOfList = i;
                indexOfCardToDelete = foundCardIndex;
                break;
            }
        }

        if (indexOfList === -1 || indexOfCardToDelete === -1) return;

        const list = board.lists[indexOfList];
        const deletedCard: Card = list.cards.splice(indexOfCardToDelete, 1)[0];
        const referencedLabels: Label[] = deletedCard.labelIds
            .map(labelId => board.labels.find(label => label.id === labelId))
            .filter((label): label is Label => Boolean(label))
            .map(label => JSON.parse(JSON.stringify(label)));

        const trashEntry: TrashedItem = {
            id: crypto.randomUUID(),
            type: "card",
            deletedAt: Date.now(),
            card: JSON.parse(JSON.stringify(deletedCard)),
            originalBoardId: board.id,
            originalBoardTitle: board.title,
            originalListId: list.id,
            originalListTitle: list.title,
            originalIndex: indexOfCardToDelete,
            referencedLabels,
        };
        this._trash.unshift(trashEntry);
        SaveLoadManager.saveToDisk();
        this.notifyWorkspaceChanged({type: "trash", boardId});
        this.showMovedToTrashToast(trashEntry);
    }

    /**
     * Moves an individual checklist into the recycle bin and removes it from its card in TakmaData immediately.
     */
    public trashChecklist(boardId: string, cardId: string, checklist: Checklist, originalIndex: number): void
    {
        const board = this._boards.find(b => b.id === boardId);
        if (!board) return;

        let foundList: List | undefined;
        let foundCard: Card | undefined;
        for (const list of board.lists)
        {
            const c = list.cards.find(card => card.id === cardId);
            if (c)
            {
                foundList = list;
                foundCard = c;
                break;
            }
        }
        if (!foundList || !foundCard) return;

        // Keep TakmaData's card in sync immediately in case Undo is clicked before CardDetails' debounced save runs
        foundCard.checklists = foundCard.checklists.filter(cl => cl.id !== checklist.id);

        const trashEntry: TrashedItem = {
            id: crypto.randomUUID(),
            type: "checklist",
            deletedAt: Date.now(),
            checklist: JSON.parse(JSON.stringify(checklist)),
            originalBoardId: board.id,
            originalBoardTitle: board.title,
            originalListId: foundList.id,
            originalListTitle: foundList.title,
            originalCardId: foundCard.id,
            originalCardTitle: foundCard.title,
            originalIndex,
        };
        this._trash.unshift(trashEntry);
        SaveLoadManager.saveToDisk();
        this.notifyWorkspaceChanged({type: "trash", boardId});
        this.showMovedToTrashToast(trashEntry);
    }

    /**
     * Moves an individual todo item into the recycle bin and removes it from its checklist in TakmaData immediately.
     */
    public trashTodo(boardId: string, cardId: string, checklistId: string, checklistTitle: string, todo: TodoItem, originalIndex: number): void
    {
        const board = this._boards.find(b => b.id === boardId);
        if (!board) return;

        let foundList: List | undefined;
        let foundCard: Card | undefined;
        for (const list of board.lists)
        {
            const c = list.cards.find(card => card.id === cardId);
            if (c)
            {
                foundList = list;
                foundCard = c;
                break;
            }
        }
        if (!foundList || !foundCard) return;

        const targetChecklist = foundCard.checklists.find(cl => cl.id === checklistId);
        if (targetChecklist)
        {
            targetChecklist.todos = targetChecklist.todos.filter(t => t.id !== todo.id);
        }

        const trashEntry: TrashedItem = {
            id: crypto.randomUUID(),
            type: "todo",
            deletedAt: Date.now(),
            todo: JSON.parse(JSON.stringify(todo)),
            originalBoardId: board.id,
            originalBoardTitle: board.title,
            originalListId: foundList.id,
            originalListTitle: foundList.title,
            originalCardId: foundCard.id,
            originalCardTitle: foundCard.title,
            originalChecklistId: checklistId,
            originalChecklistTitle: checklistTitle,
            originalIndex,
        };
        this._trash.unshift(trashEntry);
        SaveLoadManager.saveToDisk();
        this.notifyWorkspaceChanged({type: "trash", boardId});
        this.showMovedToTrashToast(trashEntry);
    }

    /**
     * Moves an individual attachment into the recycle bin without removing the file from disk yet.
     */
    public trashAttachment(boardId: string, cardId: string, filePath: string, originalIndex: number): void
    {
        const board = this._boards.find(b => b.id === boardId);
        if (!board) return;

        let foundList: List | undefined;
        let foundCard: Card | undefined;
        for (const list of board.lists)
        {
            const c = list.cards.find(card => card.id === cardId);
            if (c)
            {
                foundList = list;
                foundCard = c;
                break;
            }
        }
        if (!foundList || !foundCard) return;

        foundCard.attachments = foundCard.attachments.filter(a => a !== filePath);

        const rawName = filePath.getFilename();
        const fileName = rawName.length > 36 ? rawName.substring(36) : rawName;

        const trashEntry: TrashedItem = {
            id: crypto.randomUUID(),
            type: "attachment",
            deletedAt: Date.now(),
            filePath,
            fileName,
            originalBoardId: board.id,
            originalBoardTitle: board.title,
            originalListId: foundList.id,
            originalListTitle: foundList.title,
            originalCardId: foundCard.id,
            originalCardTitle: foundCard.title,
            originalIndex,
        };
        this._trash.unshift(trashEntry);
        SaveLoadManager.saveToDisk();
        this.notifyWorkspaceChanged({type: "trash", boardId});
        this.showMovedToTrashToast(trashEntry);
    }

    private notifyWorkspaceChanged(detail: {type: "boards" | "lists" | "cards" | "trash"; boardId?: string; cardId?: string}): void
    {
        window.dispatchEvent(new CustomEvent("takma-workspace-changed", {detail}));
    }

    private showMovedToTrashToast(entry: TrashedItem): void
    {
        let rawTitle = "";
        switch (entry.type)
        {
            case "board": rawTitle = entry.board.title; break;
            case "list": rawTitle = entry.list.title; break;
            case "card": rawTitle = entry.card.title; break;
            case "checklist": rawTitle = entry.checklist.title || I18n.t("checklist"); break;
            case "todo": rawTitle = entry.todo.content; break;
            case "attachment": rawTitle = entry.fileName; break;
        }
        const displayTitle = rawTitle?.trim() || I18n.t("untitled");

        toast(I18n.t("movedToRecycleBin", displayTitle), {
            duration: 6000,
            action: {
                label: I18n.t("undo"),
                onClick: () => {
                    void this.restoreTrashedItem(entry.id);
                },
            },
        });
    }

    private async safeRemovePath(fullPath: string, recursive: boolean = false): Promise<void>
    {
        try
        {
            if (await exists(fullPath))
            {
                await remove(fullPath, {recursive});
            }
        }
        catch (err)
        {
            debug(`Skipping file removal for "${fullPath}": ${err}`);
        }
    }

    private hasOtherTrashReferencesToBoard(boardId: string, excludeTrashId?: string): boolean
    {
        return this._trash.some(item => {
            if (item.id === excludeTrashId) return false;
            if (item.type === "board") return item.board.id === boardId;
            return item.originalBoardId === boardId;
        });
    }

    /**
     * Removes disk files belonging to a permanently deleted board. If other separately trashed
     * lists/cards from the same board still live in the recycle bin, only removes files owned by
     * this board snapshot so those other trashed items keep their attachments intact.
     */
    private async deleteBoardFilesSafely(board: Board, excludeTrashId?: string): Promise<void>
    {
        if (this.hasOtherTrashReferencesToBoard(board.id, excludeTrashId))
        {
            if (board.backgroundImagePath)
            {
                await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), board.backgroundImagePath));
            }
            for (const list of board.lists)
            {
                for (const card of list.cards)
                {
                    await this.deleteAllFilesTiedToCard(card);
                }
            }
        }
        else
        {
            await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), SaveLoadManager.getBoardFilesDirectory(), board.id), true);
        }
    }

    /**
     * Removes an orphaned board files directory once the board no longer exists in `_boards`
     * and no remaining recycle bin items reference it.
     */
    private async cleanupBoardDirIfOrphaned(boardId: string): Promise<void>
    {
        const boardStillActive = this._boards.some(b => b.id === boardId);
        if (!boardStillActive && !this.hasOtherTrashReferencesToBoard(boardId))
        {
            await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), SaveLoadManager.getBoardFilesDirectory(), boardId), true);
        }
    }

    /**
     * Copies a card's attachments, cover image, and inline local markdown images into `targetBoardId`'s
     * files folder when restoring across boards, then removes the old copies from the original board folder.
     */
    private async migrateCardFilesToBoard(card: Card, targetBoardId: string): Promise<void>
    {
        const saveDir = SaveLoadManager.getSaveDirectoryPath();
        const oldFilesToRemove: string[] = [];

        card.attachments = await Promise.all(card.attachments.map(async attachment => {
            if (attachment && await exists(await join(saveDir, attachment)))
            {
                const originalName = attachment.getFilename().length > 36
                    ? attachment.getFilename().substring(36)
                    : attachment.getFilename();
                const migratedPath = await saveFilePathToSaveDirectory(attachment, targetBoardId, originalName);
                oldFilesToRemove.push(attachment);
                return migratedPath;
            }
            return attachment;
        }));

        if (card.coverImage && await exists(await join(saveDir, card.coverImage)))
        {
            const originalName = card.coverImage.getFilename().length > 36
                ? card.coverImage.getFilename().substring(36)
                : card.coverImage.getFilename();
            oldFilesToRemove.push(card.coverImage);
            card.coverImage = await saveFilePathToSaveDirectory(card.coverImage, targetBoardId, originalName);
        }

        const localImages = await this.getAllLocalMarkdownImagesInCardDescription(card);
        for (const imgSrc of localImages)
        {
            if (await exists(await join(saveDir, imgSrc)))
            {
                const originalName = imgSrc.getFilename().length > 36
                    ? imgSrc.getFilename().substring(36)
                    : imgSrc.getFilename();
                const migratedPath = (await saveFilePathToSaveDirectory(imgSrc, targetBoardId, originalName)).replace(/\\/g, "/");
                card.description = card.description.replaceAll(imgSrc, migratedPath);
                oldFilesToRemove.push(imgSrc);
            }
        }

        for (const oldPath of oldFilesToRemove)
        {
            await this.safeRemovePath(await join(saveDir, oldPath));
        }
    }

    private reconcileLabelsForCards(boardId: string, cards: Card[], referencedLabels: Label[]): void
    {
        if (!referencedLabels || referencedLabels.length === 0) return;
        const labelIdUpdates = this.createMissingLabelsInBoard(boardId, JSON.parse(JSON.stringify(referencedLabels)));
        if (labelIdUpdates.size > 0)
        {
            for (const card of cards)
            {
                card.labelIds = card.labelIds.map(labelId => labelIdUpdates.get(labelId) ?? labelId);
            }
        }
    }

    private async getDefaultBackgroundResourcePath(): Promise<string>
    {
        try
        {
            const entries = await readDir(await resolveResource("resources/backgrounds/"));
            const firstFile = entries.find(entry => entry.isFile && entry.name);
            if (firstFile?.name)
            {
                return await resolve(await resourceDir(), "resources", "backgrounds", firstFile.name);
            }
        }
        catch (err)
        {
            debug(`Failed to load default board background resource: ${err}`);
        }
        return "";
    }

    /**
     * Restores a trashed board, list, or card back into the workspace.
     * When restoring a list or card whose original parent board/list was also deleted, returns a
     * status describing what is missing so the caller can let the user pick a destination or recreate it.
     */
    public async restoreTrashedItem(
        trashId: string,
        options?: {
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
            _suppressEvents?: boolean;
        }
    ): Promise<RestoreTrashedItemResult>
    {
        const trashIndex = this._trash.findIndex(item => item.id === trashId);
        if (trashIndex === -1) return {status: "notFound"};

        const entry = this._trash[trashIndex];
        const suppressEvents = Boolean(options?._suppressEvents);
        let boardChanged = false;
        let listChanged = false;

        const emitAncestorChangesIfNeeded = (boardId?: string) => {
            if (suppressEvents) return;
            if (boardChanged) this.notifyWorkspaceChanged({type: "boards", boardId});
            else if (listChanged) this.notifyWorkspaceChanged({type: "lists", boardId});
        };

        if (entry.type === "board")
        {
            const boardToRestore: Board = JSON.parse(JSON.stringify(entry.board));
            const insertAt = Math.max(0, Math.min(entry.originalIndex, this._boards.length));
            this._boards.splice(insertAt, 0, boardToRestore);
            this._trash.splice(trashIndex, 1);

            if (!suppressEvents)
            {
                SaveLoadManager.saveToDisk();
                this.notifyWorkspaceChanged({type: "boards", boardId: boardToRestore.id});
            }
            return {status: "restored", boardId: boardToRestore.id};
        }

        // Resolve target board for list/card/checklist/todo/attachment restore
        let targetBoardId = options?.targetBoardId ?? entry.originalBoardId;
        let targetBoard = options?.createNewBoard ? undefined : this._boards.find(b => b.id === targetBoardId);

        if (!targetBoard && (options?.restoreOriginalBoardFirst || options?.restoreOriginalAncestors))
        {
            const trashedOriginalBoard = this._trash.find(
                item => item.type === "board" && item.board.id === entry.originalBoardId
            );
            if (trashedOriginalBoard)
            {
                await this.restoreTrashedItem(trashedOriginalBoard.id, {_suppressEvents: true});
                targetBoardId = entry.originalBoardId;
                targetBoard = this._boards.find(b => b.id === targetBoardId);
                boardChanged = true;
            }
        }

        if (!targetBoard && options?.createNewBoard)
        {
            const defaultBg = await this.getDefaultBackgroundResourcePath();
            const newBoardId = await this.createNewBoard(
                entry.originalBoardTitle?.trim() || I18n.t("untitled"),
                defaultBg,
                Boolean(defaultBg)
            );
            targetBoardId = newBoardId;
            targetBoard = this._boards.find(b => b.id === newBoardId);
            boardChanged = true;
        }

        if (!targetBoard)
        {
            const originalBoardInTrash = this._trash.some(
                item => item.type === "board" && item.board.id === entry.originalBoardId
            );
            return {status: "missingBoard", originalBoardInTrash};
        }

        const isMovingAcrossBoards = targetBoard.id !== entry.originalBoardId;

        if (entry.type === "list")
        {
            const listToRestore: List = JSON.parse(JSON.stringify(entry.list));
            if (isMovingAcrossBoards)
            {
                for (const card of listToRestore.cards)
                {
                    await this.migrateCardFilesToBoard(card, targetBoard.id);
                }
            }

            this.reconcileLabelsForCards(targetBoard.id, listToRestore.cards, entry.referencedLabels);

            const insertAt = isMovingAcrossBoards
                ? targetBoard.lists.length
                : Math.max(0, Math.min(entry.originalIndex, targetBoard.lists.length));
            targetBoard.lists.splice(insertAt, 0, listToRestore);

            const currentIndex = this._trash.findIndex(item => item.id === trashId);
            if (currentIndex !== -1) this._trash.splice(currentIndex, 1);

            if (isMovingAcrossBoards)
            {
                await this.cleanupBoardDirIfOrphaned(entry.originalBoardId);
            }

            if (!suppressEvents)
            {
                SaveLoadManager.saveToDisk();
                if (boardChanged) this.notifyWorkspaceChanged({type: "boards", boardId: targetBoard.id});
                this.notifyWorkspaceChanged({type: "lists", boardId: targetBoard.id});
            }
            return {status: "restored", boardId: targetBoard.id, listId: listToRestore.id};
        }

        // Resolve target list for card/checklist/todo/attachment restore
        let targetListId = options?.targetListId ?? entry.originalListId;
        let targetList = options?.createNewList ? undefined : targetBoard.lists.find(l => l.id === targetListId);

        if (!targetList && !isMovingAcrossBoards && (options?.restoreOriginalListFirst || options?.restoreOriginalAncestors))
        {
            const trashedOriginalList = this._trash.find(
                item => item.type === "list" && item.list.id === entry.originalListId
            );
            if (trashedOriginalList)
            {
                await this.restoreTrashedItem(trashedOriginalList.id, {targetBoardId: targetBoard.id, _suppressEvents: true});
                targetList = targetBoard.lists.find(l => l.id === entry.originalListId);
                listChanged = true;
            }
        }

        if (!targetList && options?.createNewList)
        {
            const newList: List = {
                id: crypto.randomUUID(),
                creationDate: Date.now(),
                title: entry.originalListTitle ?? "",
                cards: [],
            };
            targetBoard.lists.push(newList);
            this.incrementTotalListsCreated();
            targetList = newList;
            listChanged = true;
        }

        if (!targetList)
        {
            // For checklist/todo/attachment, the card might have been moved to a different list on the same board
            if (entry.type !== "card" && !options?.targetListId)
            {
                const listContainingCard = targetBoard.lists.find(l => l.cards.some(c => c.id === entry.originalCardId));
                if (listContainingCard)
                {
                    targetList = listContainingCard;
                }
            }
        }

        if (!targetList)
        {
            if (boardChanged) SaveLoadManager.saveToDisk();
            emitAncestorChangesIfNeeded(targetBoard.id);
            const originalListInTrash = !isMovingAcrossBoards && this._trash.some(
                item => item.type === "list" && item.list.id === entry.originalListId
            );
            return {status: "missingList", boardId: targetBoard.id, originalListInTrash};
        }

        if (entry.type === "card")
        {
            const cardToRestore: Card = JSON.parse(JSON.stringify(entry.card));
            if (isMovingAcrossBoards)
            {
                await this.migrateCardFilesToBoard(cardToRestore, targetBoard.id);
            }

            this.reconcileLabelsForCards(targetBoard.id, [cardToRestore], entry.referencedLabels);

            const isSameOriginalList = !isMovingAcrossBoards && targetList.id === entry.originalListId;
            const insertAt = isSameOriginalList
                ? Math.max(0, Math.min(entry.originalIndex, targetList.cards.length))
                : targetList.cards.length;
            targetList.cards.splice(insertAt, 0, cardToRestore);

            const currentIndex = this._trash.findIndex(item => item.id === trashId);
            if (currentIndex !== -1) this._trash.splice(currentIndex, 1);

            if (isMovingAcrossBoards)
            {
                await this.cleanupBoardDirIfOrphaned(entry.originalBoardId);
            }

            if (!suppressEvents)
            {
                SaveLoadManager.saveToDisk();
                if (boardChanged) this.notifyWorkspaceChanged({type: "boards", boardId: targetBoard.id});
                this.notifyWorkspaceChanged({type: "cards", boardId: targetBoard.id});
            }
            return {status: "restored", boardId: targetBoard.id, listId: targetList.id, cardId: cardToRestore.id};
        }

        // Resolve target card for checklist/todo/attachment restore
        let targetCardId = options?.targetCardId ?? entry.originalCardId;
        let targetCard = options?.createNewCard ? undefined : targetList.cards.find(c => c.id === targetCardId);

        if (!targetCard && !options?.targetCardId && !options?.createNewCard && !isMovingAcrossBoards)
        {
            // Card may have been moved to another list on the same board
            for (const list of targetBoard.lists)
            {
                const found = list.cards.find(c => c.id === entry.originalCardId);
                if (found)
                {
                    targetList = list;
                    targetCard = found;
                    break;
                }
            }
        }

        if (!targetCard && !isMovingAcrossBoards && (options?.restoreOriginalCardFirst || options?.restoreOriginalAncestors))
        {
            const trashedOriginalCard = this._trash.find(
                item => item.type === "card" && item.card.id === entry.originalCardId
            );
            if (trashedOriginalCard)
            {
                await this.restoreTrashedItem(trashedOriginalCard.id, {
                    targetBoardId: targetBoard.id,
                    targetListId: targetList.id,
                    _suppressEvents: true,
                });
                targetCard = targetList.cards.find(c => c.id === entry.originalCardId);
                listChanged = true;
            }
        }

        if (!targetCard && options?.createNewCard)
        {
            const newCardId = this.createNewCard(
                entry.originalCardTitle?.trim() || I18n.t("untitled"),
                targetBoard.id,
                targetList.id
            );
            targetCard = targetList.cards.find(c => c.id === newCardId);
            listChanged = true;
        }

        if (!targetCard)
        {
            if (boardChanged || listChanged) SaveLoadManager.saveToDisk();
            emitAncestorChangesIfNeeded(targetBoard.id);
            const originalCardInTrash = !isMovingAcrossBoards && this._trash.some(
                item => item.type === "card" && item.card.id === entry.originalCardId
            );
            return {status: "missingCard", boardId: targetBoard.id, listId: targetList.id, originalCardInTrash};
        }

        const isSameOriginalCard = !isMovingAcrossBoards && targetCard.id === entry.originalCardId;

        if (entry.type === "checklist")
        {
            const checklistToRestore: Checklist = JSON.parse(JSON.stringify(entry.checklist));
            const insertAt = isSameOriginalCard
                ? Math.max(0, Math.min(entry.originalIndex, targetCard.checklists.length))
                : targetCard.checklists.length;
            targetCard.checklists.splice(insertAt, 0, checklistToRestore);

            const currentIndex = this._trash.findIndex(item => item.id === trashId);
            if (currentIndex !== -1) this._trash.splice(currentIndex, 1);

            if (!suppressEvents)
            {
                SaveLoadManager.saveToDisk();
                if (boardChanged) this.notifyWorkspaceChanged({type: "boards", boardId: targetBoard.id});
                this.notifyWorkspaceChanged({type: "cards", boardId: targetBoard.id, cardId: targetCard.id});
            }
            return {status: "restored", boardId: targetBoard.id, listId: targetList.id, cardId: targetCard.id};
        }

        if (entry.type === "attachment")
        {
            let restoredPath = entry.filePath;
            const saveDir = SaveLoadManager.getSaveDirectoryPath();
            if (isMovingAcrossBoards && restoredPath && await exists(await join(saveDir, restoredPath)))
            {
                restoredPath = await saveFilePathToSaveDirectory(entry.filePath, targetBoard.id, entry.fileName);
                await this.safeRemovePath(await join(saveDir, entry.filePath));
            }

            if (!targetCard.attachments.includes(restoredPath))
            {
                const insertAt = isSameOriginalCard
                    ? Math.max(0, Math.min(entry.originalIndex, targetCard.attachments.length))
                    : targetCard.attachments.length;
                targetCard.attachments.splice(insertAt, 0, restoredPath);
            }

            const currentIndex = this._trash.findIndex(item => item.id === trashId);
            if (currentIndex !== -1) this._trash.splice(currentIndex, 1);

            if (isMovingAcrossBoards)
            {
                await this.cleanupBoardDirIfOrphaned(entry.originalBoardId);
            }

            if (!suppressEvents)
            {
                SaveLoadManager.saveToDisk();
                if (boardChanged) this.notifyWorkspaceChanged({type: "boards", boardId: targetBoard.id});
                this.notifyWorkspaceChanged({type: "cards", boardId: targetBoard.id, cardId: targetCard.id});
            }
            return {status: "restored", boardId: targetBoard.id, listId: targetList.id, cardId: targetCard.id};
        }

        // Todo restore: resolve target checklist on targetCard
        let targetChecklistId = options?.targetChecklistId ?? entry.originalChecklistId;
        let targetChecklist = options?.createNewChecklist ? undefined : targetCard.checklists.find(cl => cl.id === targetChecklistId);

        if (!targetChecklist && isSameOriginalCard && (options?.restoreOriginalChecklistFirst || options?.restoreOriginalAncestors))
        {
            const trashedOriginalChecklist = this._trash.find(
                item => item.type === "checklist" && item.checklist.id === entry.originalChecklistId
            );
            if (trashedOriginalChecklist)
            {
                await this.restoreTrashedItem(trashedOriginalChecklist.id, {
                    targetBoardId: targetBoard.id,
                    targetListId: targetList.id,
                    targetCardId: targetCard.id,
                    _suppressEvents: true,
                });
                targetChecklist = targetCard.checklists.find(cl => cl.id === entry.originalChecklistId);
                listChanged = true;
            }
        }

        if (!targetChecklist && options?.createNewChecklist)
        {
            const newChecklist: Checklist = {
                id: crypto.randomUUID(),
                creationDate: Date.now(),
                title: entry.originalChecklistTitle || "",
                todos: [],
            };
            targetCard.checklists.push(newChecklist);
            targetChecklist = newChecklist;
        }

        if (!targetChecklist)
        {
            if (boardChanged || listChanged) SaveLoadManager.saveToDisk();
            emitAncestorChangesIfNeeded(targetBoard.id);
            const originalChecklistInTrash = isSameOriginalCard && this._trash.some(
                item => item.type === "checklist" && item.checklist.id === entry.originalChecklistId
            );
            return {
                status: "missingChecklist",
                boardId: targetBoard.id,
                listId: targetList.id,
                cardId: targetCard.id,
                originalChecklistInTrash,
            };
        }

        const todoToRestore: TodoItem = JSON.parse(JSON.stringify(entry.todo));
        const isSameOriginalChecklist = isSameOriginalCard && targetChecklist.id === entry.originalChecklistId;
        const insertAt = isSameOriginalChecklist
            ? Math.max(0, Math.min(entry.originalIndex, targetChecklist.todos.length))
            : targetChecklist.todos.length;
        targetChecklist.todos.splice(insertAt, 0, todoToRestore);

        const currentIndex = this._trash.findIndex(item => item.id === trashId);
        if (currentIndex !== -1) this._trash.splice(currentIndex, 1);

        if (!suppressEvents)
        {
            SaveLoadManager.saveToDisk();
            if (boardChanged) this.notifyWorkspaceChanged({type: "boards", boardId: targetBoard.id});
            this.notifyWorkspaceChanged({type: "cards", boardId: targetBoard.id, cardId: targetCard.id});
        }
        return {status: "restored", boardId: targetBoard.id, listId: targetList.id, cardId: targetCard.id};
    }

    /**
     * Permanently deletes a single item from the recycle bin, recording its historical statistics
     * and removing its associated files from disk.
     */
    public async permanentlyDeleteTrashedItem(trashId: string): Promise<void>
    {
        const index = this._trash.findIndex(item => item.id === trashId);
        if (index === -1) return;

        const entry = this._trash.splice(index, 1)[0];

        if (entry.type === "board")
        {
            this.accumulateDeletedBoardStats(entry.board);
            SaveLoadManager.saveToDisk();
            await this.deleteBoardFilesSafely(entry.board);
        }
        else if (entry.type === "list")
        {
            this.accumulateDeletedListStats(entry.list);
            SaveLoadManager.saveToDisk();
            for (const card of entry.list.cards)
            {
                await this.deleteAllFilesTiedToCard(card);
            }
            await this.cleanupBoardDirIfOrphaned(entry.originalBoardId);
        }
        else if (entry.type === "card")
        {
            this.accumulateDeletedCardStats(entry.card);
            SaveLoadManager.saveToDisk();
            await this.deleteAllFilesTiedToCard(entry.card);
            await this.cleanupBoardDirIfOrphaned(entry.originalBoardId);
        }
        else if (entry.type === "checklist")
        {
            this.accumulateDeletedChecklistStats(entry.checklist);
            SaveLoadManager.saveToDisk();
        }
        else if (entry.type === "todo")
        {
            this._deletedTodosCount++;
            this._deletedWordsWritten += TakmaData.countWords(entry.todo.content);
            SaveLoadManager.saveToDisk();
        }
        else if (entry.type === "attachment")
        {
            SaveLoadManager.saveToDisk();
            if (entry.filePath)
            {
                await this.safeRemovePath(await join(SaveLoadManager.getSaveDirectoryPath(), entry.filePath));
            }
            await this.cleanupBoardDirIfOrphaned(entry.originalBoardId);
        }

        this.notifyWorkspaceChanged({type: "trash"});
    }

    /**
     * Permanently deletes every item currently in the recycle bin.
     */
    public async emptyTrash(): Promise<void>
    {
        const ids = this._trash.map(item => item.id);
        for (const id of ids)
        {
            await this.permanentlyDeleteTrashedItem(id);
        }
    }

    /**
     * Formats a byte count into a compact human-readable string (B, KB, MB, GB).
     */
    public static formatByteSize(bytes: number): string
    {
        if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
        const units = ["B", "KB", "MB", "GB", "TB"];
        let unitIndex = 0;
        let value = bytes;
        while (value >= 1024 && unitIndex < units.length - 1)
        {
            value /= 1024;
            unitIndex++;
        }
        return unitIndex === 0
            ? `${Math.round(value)} ${units[unitIndex]}`
            : `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unitIndex]}`;
    }

    /**
     * Collects all relative file paths referenced by a single card (attachments, cover image, local markdown images).
     */
    private async collectCardRelativeFiles(card: Card): Promise<string[]>
    {
        const paths: string[] = [];
        for (const attachment of card.attachments ?? [])
        {
            if (attachment) paths.push(attachment);
        }
        if (card.coverImage) paths.push(card.coverImage);
        for (const imgSrc of await this.getAllLocalMarkdownImagesInCardDescription(card))
        {
            if (imgSrc) paths.push(imgSrc);
        }
        return paths;
    }

    /**
     * Calculates the total and per-item byte size of the recycle bin, including both the JSON
     * metadata stored in Takma.json and all associated files on disk (attachments, covers, images).
     */
    public async getTrashSizeBytes(): Promise<{totalBytes: number; perItemBytes: Map<string, number>}>
    {
        const perItemBytes = new Map<string, number>();
        if (this._trash.length === 0) return {totalBytes: 0, perItemBytes};

        const encoder = new TextEncoder();
        const saveDir = SaveLoadManager.getSaveDirectoryPath();
        const fileSizeCache = new Map<string, number>();

        const getFileSize = async (relativePath: string): Promise<number> => {
            if (!relativePath) return 0;
            const cached = fileSizeCache.get(relativePath);
            if (cached !== undefined) return cached;
            try
            {
                const info = await stat(await join(saveDir, relativePath));
                const size = Number.isFinite(info.size) ? info.size : 0;
                fileSizeCache.set(relativePath, size);
                return size;
            }
            catch
            {
                fileSizeCache.set(relativePath, 0);
                return 0;
            }
        };

        let totalJsonBytes = 0;
        const uniqueDiskPaths = new Set<string>();

        for (const entry of this._trash)
        {
            const jsonBytes = encoder.encode(JSON.stringify(entry)).length;
            totalJsonBytes += jsonBytes;

            const itemPaths = new Set<string>();
            if (entry.type === "board")
            {
                if (entry.board.backgroundImagePath) itemPaths.add(entry.board.backgroundImagePath);
                for (const list of entry.board.lists)
                {
                    for (const card of list.cards)
                    {
                        for (const path of await this.collectCardRelativeFiles(card)) itemPaths.add(path);
                    }
                }
            }
            else if (entry.type === "list")
            {
                for (const card of entry.list.cards)
                {
                    for (const path of await this.collectCardRelativeFiles(card)) itemPaths.add(path);
                }
            }
            else if (entry.type === "card")
            {
                for (const path of await this.collectCardRelativeFiles(entry.card)) itemPaths.add(path);
            }
            else if (entry.type === "attachment")
            {
                if (entry.filePath) itemPaths.add(entry.filePath);
            }

            let itemDiskBytes = 0;
            for (const path of itemPaths)
            {
                itemDiskBytes += await getFileSize(path);
                uniqueDiskPaths.add(path);
            }
            perItemBytes.set(entry.id, jsonBytes + itemDiskBytes);
        }

        let totalDiskBytes = 0;
        for (const path of uniqueDiskPaths)
        {
            totalDiskBytes += fileSizeCache.get(path) ?? 0;
        }

        return {totalBytes: totalJsonBytes + totalDiskBytes, perItemBytes};
    }

    /**
     * Permanently removes recycle bin items older than `_trashRetentionDays`.
     * Called on startup; does nothing when retention is set to 0 (never auto-delete).
     */
    public async purgeExpiredTrash(): Promise<number>
    {
        if (this._trashRetentionDays <= 0 || this._trash.length === 0) return 0;

        const cutoffMs = Date.now() - this._trashRetentionDays * 24 * 60 * 60 * 1000;
        const expiredIds = this._trash
            .filter(item => item.deletedAt < cutoffMs)
            .map(item => item.id);

        for (const id of expiredIds)
        {
            await this.permanentlyDeleteTrashedItem(id);
        }

        if (expiredIds.length > 0)
        {
            debug(`Auto-purged ${expiredIds.length} expired item(s) from recycle bin`);
        }
        return expiredIds.length;
    }

    /**
     * Updates the content of a specific list
     */
    public updateList(boardId: string, listId: string, newListContent: List)
    {
        debug(`Replacing list: ${listId} in board: ${boardId} with list: ${newListContent.id}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        if (indexOfBoard === -1) return;
        const listIndexToReplace = this._boards[indexOfBoard].lists.findIndex(list => list.id === listId);
        if (listIndexToReplace === -1) return;

        this._boards[indexOfBoard].lists[listIndexToReplace] = newListContent;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Given an id of a board, an id of a list within that board, and an id of card in that list, this function will return a card
     */
    public getCard(boardId: string, cardId: string): Card|null
    {
        debug(`Retrieving card:${cardId} in board:${boardId}`);
        let board: Board = this._boards.find(board => board.id === boardId);

        for (const list of board.lists)
        {
            for (const card of list.cards)
            {
                if (card.id === cardId)
                {
                    return card;
                }
            }
        }

        return null;
    }

    /**
     * Updates the content of a specific card
     */
    public updateCard(card: Card, boardId: string, cardId: string): void
    {
        if (boardId === "" || cardId === "" || card.id !== cardId)
        {
            return;
        }

        debug(`Replacing card: ${cardId} in board: ${boardId} with: ${card.id}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        if (indexOfBoard === -1) return;
        let currentList: List;

        for (let indexOfList = 0; indexOfList < this._boards[indexOfBoard].lists.length; indexOfList++)
        {
            currentList = this._boards[indexOfBoard].lists[indexOfList];

            for (let indexOfCard = 0; indexOfCard < currentList.cards.length; indexOfCard++)
            {
                if (currentList.cards[indexOfCard].id === cardId)
                {
                    this._boards[indexOfBoard].lists[indexOfList].cards[indexOfCard] = card;

                    SaveLoadManager.saveToDisk();
                    return;
                }
            }
        }
    }

    /**
     * Given a labelId, returns the label with that labelId
     */
    public getLabel(boardId: string, labelId: string): Label | undefined
    {
        debug(`Getting label:${labelId} in board:${boardId}`);
        let board = this._boards.find(board => board.id === boardId);

        return board?.labels.find(label => label.id === labelId);
    }

    /**
     * Adds a label to a board
     */
    public addLabelToBoard(boardId: string, label: Label)
    {
        debug(`Adding label: ${label.id} to board: ${boardId}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);

        this._boards[indexOfBoard].labels.push(label)

        SaveLoadManager.saveToDisk();
    }

    /**
     * Sets the title of a label in a board
     */
    public setLabelTitle(boardId: string, labelId: string, title: string)
    {
        debug(`Setting title of label: ${labelId} in board: ${boardId} to "${title}"`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        const indexOfLabel = this._boards[indexOfBoard].labels.findIndex(label => label.id === labelId);

        this._boards[indexOfBoard].labels[indexOfLabel].title = title;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Changes the color of a label and the color of the label's title in a board
     */
    public editLabelColor(boardId: string, labelId: string, labelColor: string, labelTitleColor: string)
    {
        debug(`Editing label:${labelId} in board:${boardId}, replacing label color "${labelColor}" and label title color "${labelTitleColor}"`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        const indexOfLabel = this._boards[indexOfBoard].labels.findIndex(label => label.id === labelId);

        this._boards[indexOfBoard].labels[indexOfLabel].color = labelColor;
        this._boards[indexOfBoard].labels[indexOfLabel].titleColor = labelTitleColor;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Removes a label from a board and from all the cards in that board
     */
    public removeLabel(boardId: string, labelId: string)
    {
        debug(`Removing label:${labelId} from board:${boardId}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        const indexOfLabelInBoard = this._boards[indexOfBoard].labels.findIndex(label => label.id === labelId);

        this._boards[indexOfBoard].labels.splice(indexOfLabelInBoard, 1);


        let currentList: List;
        let currentCard: Card;
        for (let indexOfList = 0; indexOfList < this._boards[indexOfBoard].lists.length; indexOfList++)
        {
            currentList = this._boards[indexOfBoard].lists[indexOfList];

            for (let indexOfCard = 0; indexOfCard < currentList.cards.length; indexOfCard++)
            {
                currentCard = currentList.cards[indexOfCard];

                for (let indexOfLabelId = 0; indexOfLabelId < currentCard.labelIds.length; indexOfLabelId++)
                {
                    if (currentCard.labelIds[indexOfLabelId] === labelId)
                    {
                        this._boards[indexOfBoard].lists[indexOfList].cards[indexOfCard].labelIds.splice(indexOfLabelId, 1);
                    }
                }
            }
        }


        SaveLoadManager.saveToDisk();
    }

    /**
     * Updates the lastOpened field of the board with the current time or the time passed as an argument
     */
    public setBoardLastOpenedTime(boardId: string, lastOpenedTime: number = Date.now())
    {
        debug(`Setting last opened timed of board:${boardId} to "${lastOpenedTime}"`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);

        this._boards[indexOfBoard].lastOpened = lastOpenedTime;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Toggles whether or not this board is favourited
     */
    public toggleBoardFavourity(boardId: string)
    {
        debug(`Toggling the favourite preference for board:${boardId}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        this._boards[indexOfBoard].favourite = !this._boards[indexOfBoard].favourite;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Adds a card to a list
     * @param card the card object that will be added
     * @param boardId id of the board that contains the list to which the card should be added
     * @param listId id of the list to which the card should be added
     * @param indexToInsert optional argument, will add the card at a certain index in the list, if not passed the card will be added to the end of the array of cards
     */
    public addCardToList(card: Card, boardId: string, listId: string, indexToInsert: number = -1): void
    {
        debug(`Inserting card: ${card.id} into list: ${listId} in board: ${boardId} at position ${indexToInsert}`);
        const indexOfBoard = this._boards.findIndex(board => board.id === boardId);
        const indexOfList = this._boards[indexOfBoard].lists.findIndex(list => list.id === listId);

        this._boards[indexOfBoard].lists[indexOfList].cards.splice(indexToInsert, 0, card);

        this.incrementTotalCardsCreated();
        SaveLoadManager.saveToDisk();
    }

    /**
     * Sets the x and y coordinates of the window state
     */
    public setWindowStatePosition(x: number, y:number)
    {
        this._windowState.x = x;
        this._windowState.y = y;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Sets the size and fullscreen variables of the window state
     */
    public setWindowStateSize(width: number, height:number, fullscreen: boolean)
    {
        this._windowState.width = width;
        this._windowState.height = height;
        this._windowState.fullscreen = fullscreen;

        SaveLoadManager.saveToDisk();
    }

    /**
     * Returns a list of filenames of all the files related to this board. These could be attachments of cards, cover images of cards or the board's background image
     */
    public async getAllFilesRelatedToBoard(boardId: string): Promise<string[]>
    {
        debug(`Retrieving all files tied to board:${boardId}`);
        let files: string[] = [];

        const board = this.getBoard(boardId);
        files.push(board.backgroundImagePath.getFilename());

        for (let list of board.lists)
        {
            for (let card of list.cards)
            {
                files.push(...card.attachments.map(attachment => attachment.getFilename()));
                files.push(card.coverImage.getFilename());
                files.push(...(await this.getAllLocalMarkdownImagesInCardDescription(card)).map(img => img.getFilename()));
                files.push(...this.getAllLocalMarkdownLinksInCardDescription(card).map(link => link.getFilename()));
            }
        }

        // Preserve files belonging to trashed lists/cards from this board so removeDanglingAttachments()
        // doesn't delete attachments or inline images while items are still recoverable in the recycle bin.
        for (const trashedItem of this._trash)
        {
            if (trashedItem.type === "list" && trashedItem.originalBoardId === boardId)
            {
                for (const card of trashedItem.list.cards)
                {
                    files.push(...card.attachments.map(attachment => attachment.getFilename()));
                    files.push(card.coverImage.getFilename());
                    files.push(...(await this.getAllLocalMarkdownImagesInCardDescription(card)).map(img => img.getFilename()));
                    files.push(...this.getAllLocalMarkdownLinksInCardDescription(card).map(link => link.getFilename()));
                }
            }
            else if (trashedItem.type === "card" && trashedItem.originalBoardId === boardId)
            {
                files.push(...trashedItem.card.attachments.map(attachment => attachment.getFilename()));
                files.push(trashedItem.card.coverImage.getFilename());
                files.push(...(await this.getAllLocalMarkdownImagesInCardDescription(trashedItem.card)).map(img => img.getFilename()));
                files.push(...this.getAllLocalMarkdownLinksInCardDescription(trashedItem.card).map(link => link.getFilename()));
            }
            else if (trashedItem.type === "attachment" && trashedItem.originalBoardId === boardId)
            {
                files.push(trashedItem.filePath.getFilename());
            }
        }

        return files;
    }

    /**
     * Matches Markdown image links and extracts both the source path and the optional hover title.
     * E.g. Matches: `![alt text](path/to/image.png "Optional Title")`
     * - Extracts the image URL or file path into the `imgSrc` group.
     * - Extracts the optional hover-text title (including quotes) if present at the end of the tag into the `optionalpart` group.
     * - Handles optional `< >` wrappers (e.g. `![alt](<image path.png>)`), matching only the path within `< >`.
     * - Supports unencoded spaces in the file path.
     * - Supports one level of nested parentheses in the file path (e.g. `image (1).png`).
     *
     * ---
     *
     * Note:
     * This regex uses the global flag (/g), making it stateful via its internal 'lastIndex' property.
     * Do NOT refactor this into a plain class field property (e.g. `public regex = /.../g;`).
     * If stored as a field property, the same instance is shared across calls, and `lastIndex` will
     * not reset to 0, causing subsequent lookups to fail or skip matches. Returning a new instance
     * via a function or a getter ensures a fresh, safe execution every time.
     */
    public get markdownImageLinkRegex() {
        return /!\[[^\]]*\]\((?:<)?(?<imgSrc>(?:[^()]|\([^()]*\))+?)(?:>)?(?:\s+(?<optionalpart>\".*?\"))?\)/g;
    }

    /**
     * Extracts all local image file paths referenced in the description of a given card.
     * The function searches for Markdown image links (e.g., ![alt text](path/to/image)) within the card's description
     * and returns an array of distinct paths to the images.
     *
     * @param card - The Card object containing the description with potential Markdown image links.
     * @returns A unique array of strings, where each string is a path to a local image file referenced in the card's description.
     */
    public async getAllLocalMarkdownImagesInCardDescription(card: Card): Promise<string[]>
    {
        const tempDirPath = (await SaveLoadManager.getTempDirectoryPath()).replace(/\\/g, '/'); //Since the path will be compared to Markdown image links, which are formatted using forward slashes. Ensure the file path uses forward slashes, converting any backslashes from Windows file paths.

        return [... new Set( //This ensures that if multiple ![]() markdown images refer to the same URL/file, each URL appears only once in the array
            [...card.description.matchAll(this.markdownImageLinkRegex)]
                .map(match => match.groups?.imgSrc).filter(imgSrc => imgSrc !== undefined)
        )].filter(imgSrc => imgSrc.startsWith(SaveLoadManager.getBoardFilesDirectory()) || imgSrc.startsWith(tempDirPath)); //We only want to retain images that are stored in locations managed by Takma. I.e. Takma's save directory or Takma's temporary folder, not paths to image files somewhere else on disk nor http/https urls to images
    }

    /**
     * Extracts all Takma-managed file paths referenced by regular Markdown links (`[label](path)`)
     * in a card's description, so `removeDanglingAttachments()` does not delete files that are
     * still linked from the description.
     */
    public getAllLocalMarkdownLinksInCardDescription(card: Card): string[]
    {
        const boardFilesDir = SaveLoadManager.getBoardFilesDirectory();
        const linkRegex = /(?<!!)\[(?:[^\[\]\\]|\\.)*\]\((?:<(?<angleHref>[^>\r\n]+)>|(?<bareHref>(?:[^()\r\n]|\([^()\r\n]*\))+?))(?:\s+"[^"\r\n]*")?\)/g;

        const paths = new Set<string>();
        for (const match of card.description.matchAll(linkRegex)) {
            let href = (match.groups?.angleHref ?? match.groups?.bareHref ?? "").trim();
            if (!href) continue;

            // Strip optional inline title when unbracketed (`path "title"`).
            if (!match.groups?.angleHref) {
                const titleMatch = href.match(/^(.+?)\s+"[^"\r\n]*"$/);
                if (titleMatch) {
                    href = titleMatch[1].trim();
                }
            }

            const normalized = href.replace(/\\/g, "/");
            if (normalized.startsWith(boardFilesDir)) {
                try {
                    paths.add(decodeURIComponent(normalized));
                } catch {
                    paths.add(normalized);
                }
            }
        }

        return [...paths];
    }

    /**
     * Get the user's preferences for showing confirmation popups before destructive actions
     */
    get showConfirmationPreferences(): ShowConfirmationPreferences
    {
        return this._showConfirmationPreferences;
    }

    /**
     * Updates a specific confirmation preference and saves the changes.
     * @param key - The preference key to update (e.g., "deleteBoard").
     * @param value - The new boolean value for the preference.
     */
    public async updateConfirmationPreference(key: keyof ShowConfirmationPreferences, value: boolean): Promise<void> {
        this._showConfirmationPreferences[key] = value;
        SaveLoadManager.saveToDisk();
    }

    /**
     * Reconciles a list of incoming labels (`newLabels`, typically from a copied item)
     * with the existing labels on a target board (`boardId`). Adds labels to the target
     * board if necessary, handling duplicates and conflicts based on both ID and content
     * (title, titleColor, color).
     *
     * Priority Logic:
     * 1. Content Match (Different ID): Reuse existing label, map incoming ID -> existing ID. **Do NOT add.**
     * 2. ID Match (Different Content): Conflict. Add incoming label with a NEW unique ID, map incoming ID -> new unique ID. **DO add.**
     * 3. No Match (Different ID, Different Content): New label. Add incoming label with its original ID. **DO add.**
     * 4. Exact Match (Same ID, Same Content): Do nothing.
     *
     * @param boardId The ID of the target board where labels should be checked/added.
     * @param newLabels An array of Label objects representing the labels associated with the item being pasted.
     * @returns A Map where keys are the *original* label IDs from `newLabels` that needed remapping,
     *          and values are the *new* label IDs they should map to on the target board.
     *          This map contains entries for cases 1 and 2 above.
     */
    public createMissingLabelsInBoard(boardId: string, newLabels: Label[]): Map<string, string>
    {
        // Map to store required ID updates: { originalId => targetBoardId }
        const updatedLabelIds = new Map<string, string>();
        const existingLabels = SaveLoadManager.getData().getBoard(boardId).labels;

        newLabels.forEach(newLabel => {
            const existingLabelById = existingLabels.find(el => el.id === newLabel.id);
            const existingLabelByContent = existingLabels.find(el =>
                el.title === newLabel.title &&
                el.titleColor === newLabel.titleColor &&
                el.color === newLabel.color
            );

            // Case 1: Content Match exists, AND it's either a different ID or no ID match was found.
            if (existingLabelByContent && (!existingLabelById || existingLabelById.id !== existingLabelByContent.id))
            {
                updatedLabelIds.set(newLabel.id, existingLabelByContent.id); // Use the existing label's ID. DO NOT add the newLabel.
            }
            // Case 2: ID Match exists, AND the content is different (or no exact content match found).
            else if (existingLabelById && (!existingLabelByContent || existingLabelById.id !== existingLabelByContent.id))
            {
                const generatedId = crypto.randomUUID();
                updatedLabelIds.set(newLabel.id, generatedId);

                SaveLoadManager.getData().addLabelToBoard(boardId, { ...newLabel, id: generatedId }); // Add the label with a new ID
            }
            // Case 3: No match by ID, no match by content. Truly new label.
            else if (!existingLabelById && !existingLabelByContent)
            {
                SaveLoadManager.getData().addLabelToBoard(boardId, newLabel); // Add the label with its original ID
            }
            // Implicit Else: Case 4 (existingLabelById && existingLabelByContent && existingLabelById.id === existingLabelByContent.id)
            // Action: Exact match exists (same ID, same content). Do nothing.
        });

        SaveLoadManager.saveToDisk();
        return updatedLabelIds;
    }

    /**
     * Returns true when running on a mobile/touch device so touch-unfriendly interactions
     * (such as list/card drag-and-drop colliding with swipe scrolling) can be disabled.
     */
    public isUserOnMobile(): boolean
    {
        if (typeof navigator === "undefined") return false;
        if (navigator.maxTouchPoints > 0 && window.matchMedia?.("(pointer: coarse)").matches)
        {
            return true;
        }

        const userAgent = navigator.userAgent || navigator.vendor || (window as unknown as {opera?: string}).opera || "";
        // Mobile user-agent pattern from http://detectmobilebrowsers.com/ as a fallback for browsers
        // or device emulators that don't report a coarse pointer.
        return /(android|bb\d+|meego).+mobile|avantgo|bada\/|blackberry|blazer|compal|elaine|fennec|hiptop|iemobile|ip(hone|od)|iris|kindle|lge |maemo|midp|mmp|mobile.+firefox|netfront|opera m(ob|in)i|palm( os)?|phone|p(ixi|re)\/|plucker|pocket|psp|series(4|6)0|symbian|treo|up\.(browser|link)|vodafone|wap|windows ce|xda|xiino/i.test(userAgent) ||
            /1207|6310|6590|3gso|4thp|50[1-6]i|770s|802s|a wa|abac|ac(er|oo|s-)|ai(ko|rn)|al(av|ca|co)|amoi|an(ex|ny|yw)|aptu|ar(ch|go)|as(te|us)|attw|au(di|-m|r |s )|avan|be(ck|ll|nq)|bi(lb|rd)|bl(ac|az)|br(e|v)w|bumb|bw-(n|u)|c55\/|capi|ccwa|cdm-|cell|chtm|cldc|cmd-|co(mp|nd)|craw|da(it|ll|ng)|dbte|dc-s|devi|dica|dmob|do(c|p)o|ds(12|-d)|el(49|ai)|em(l2|ul)|er(ic|k0)|esl8|ez([4-7]0|os|wa|ze)|fetc|fly(-|_)|g1 u|g560|gene|gf-5|g-mo|go(\.w|od)|gr(ad|un)|haie|hcit|hd-(m|p|t)|hei-|hi(pt|ta)|hp( i|ip)|hs-c|ht(c(-| |_|a|g|p|s|t)|tp)|hu(aw|tc)|i-(20|go|ma)|i230|iac( |-|\/)|ibro|idea|ig01|ikom|im1k|inno|ipaq|iris|ja(t|v)a|jbro|jemu|jigs|kddi|keji|kgt( |\/)|klon|kpt |kwc-|kyo(c|k)|le(no|xi)|lg( g|\/(k|l|u)|50|54|-[a-w])|libw|lynx|m1-w|m3ga|m50\/|ma(te|ui|xo)|mc(01|21|ca)|m-cr|me(rc|ri)|mi(o8|oa|ts)|mmef|mo(01|02|bi|de|do|t(-| |o|v)|zz)|mt(50|p1|v )|mwbp|mywa|n10[0-2]|n20[2-3]|n30(0|2)|n50(0|2|5)|n7(0(0|1)|10)|ne((c|m)-|on|tf|wf|wg|wt)|nok(6|i)|nzph|o2im|op(ti|wv)|oran|owg1|p800|pan(a|d|t)|pdxg|pg(13|-([1-8]|c))|phil|pire|pl(ay|uc)|pn-2|po(ck|rt|se)|prox|psio|pt-g|qa-a|qc(07|12|21|32|60|-[2-7]|i-)|qtek|r380|r600|raks|rim9|ro(ve|zo)|s55\/|sa(ge|ma|mm|ms|ny|va)|sc(01|h-|oo|p-)|sdk\/|se(c(-|0|1)|47|mc|nd|ri)|sgh-|shar|sie(-|m)|sk-0|sl(45|id)|sm(al|ar|b3|it|t5)|so(ft|ny)|sp(01|h-|v-|v )|sy(01|mb)|t2(18|50)|t6(00|10|18)|ta(gt|lk)|tcl-|tdg-|tel(i|m)|tim-|t-mo|to(pl|sh)|ts(70|m-|m3|m5)|tx-9|up(\.b|g1|si)|utst|v400|v750|veri|vi(rg|te)|vk(40|5[0-3]|-v)|vm40|voda|vulc|vx(52|53|60|61|70|80|81|83|85|98)|w3c(-| )|webc|whit|wi(g |nc|nw)|wmlb|wonu|x700|yas-|your|zeto|zte-/i.test(userAgent.slice(0, 4));
    }
    //endregion
}