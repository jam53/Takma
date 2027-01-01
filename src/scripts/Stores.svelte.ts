import type {Board, Card, Label, List} from "./Board";

export const selectedBoardId: { value: string } = $state({value: ""}); //When a board is selected/being displayed this holds that board's id. When we are on the welcome screen, i.e. when there is no board selected this is an empty string
export const selectedCardId: { value: string } = $state({value: ""}); //When a card is selected/being displayed this holds that card's id. When there is no card selected this will be an empty string.
export const searchBarValue: { value: string } = $state({value: ""}); //This contains the value of the searchbar
export const cardFilters: { labelIds: string[], dueDate: number, complete: boolean, incomplete: boolean } = $state({labelIds: [], dueDate: Number.MAX_SAFE_INTEGER, complete: false, incomplete: false}) //The board screen will filter the cards based on these values.
export const dueDatesOverviewPopupIsVisible: { value: boolean } = $state({value: false}); //True if the DueDatesOverviewPopup is being shown else false.
/**
 * Reactive store holding the card currently copied to the clipboard.
 * - `card`: Contains the data of the copied card (deep copy).
 *          Is `null` if no card is currently copied.
 * - `referencedLabels`: Stores the *original Label objects* associated with the copied card,
 *                      retrieved from the source board. This is crucial for reconciling
 *                      labels when pasting into a potentially different board.
 */
export const copiedCard: { card: Card | null, referencedLabels: Label[] } = $state({card: null, referencedLabels: []});
/**
 * Reactive store holding the list currently copied to the clipboard.
 * - `list`: Contains the data of the copied list and its cards (deep copy).
 *           Is `null` if no list is currently copied.
 * - `referencedLabels`: Stores the *original Label objects* associated with *all cards* within
 *                      the copied list, retrieved from the source board. This is used
 *                      for label reconciliation during pasting into a potentially different board.
 */
export const copiedList: { list: List | null, referencedLabels: Label[] } = $state({list: null, referencedLabels: []});
export const copiedBoard: { value: Board | null } = $state({value: null}); //Contains either `null` or a `Board`. `null` means the user hasn't copied anything yet, a `Board` value means the user copied a board, which can be pasted on the welcome screen.
export const invalidateLabels: { value: boolean } = $state({value: false}); //This is used in conjunction with the `{#key}` attribute to forcibly rerender labels when either their color and/or text changed. The actual boolean value (true/false) is irrelevant. Changing the value (toggling between true and false) invalidates the `{#key}` attribute, which in turn triggers a re-render of the labels.
export const listsSortOrder: { value: ((lists: List[]) => List[]) | null } = $state({value: null}); // Pending list reorder operation chosen from OrderListsMenu, or `null` when idle.
export const isSaveLocationSet: { value: boolean } = $state({value: false}); // `true` once a save file or the live demo is loaded into memory; setting back to `false` returns to the landing screen.
// Incremented when the display language changes on the web so UI components remount in place
// with the new locale without calling `location.reload()` (which would discard in-memory edits).
export const i18nVersion: { value: number } = $state({value: 0});

export interface BoardTransitionRect {
    top: number;
    left: number;
    width: number;
    height: number;
}

export const boardTransition: {
    active: boolean;
    phase: "idle" | "opening" | "closing";
    boardId: string;
    hiddenBoardId: string;
    suppressButtonIntro: boolean;
    pendingOpen: { boardId: string; rect: BoardTransitionRect; thumbnailSource: string } | null;
} = $state({
    active: false,
    phase: "idle",
    boardId: "",
    hiddenBoardId: "",
    suppressButtonIntro: false,
    pendingOpen: null,
});