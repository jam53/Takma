<script lang="ts">
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {selectedBoardId, selectedCardId} from "../../scripts/Stores.svelte.js";
    import {I18n} from "../../scripts/I18n/I18n";
    import PopupWindow from "../PopupWindow.svelte";
    import { mount } from "svelte";

    async function handleClick()
    {
        const deleteBoardFunction = async () => {
            await SaveLoadManager.getData().deleteBoard(selectedBoardId.value);

            selectedBoardId.value = "";
            selectedCardId.value = "";
        }

        if (!SaveLoadManager.getData().showConfirmationPreferences.deleteBoard)
        {
            await deleteBoardFunction();
        }
        else
        {
            const popup = mount(PopupWindow, {
                props: {description: I18n.t("confirmBoardRemoval"), buttonType: "yesno", showConfirmation: true},
                target: document.body,
                intro: true
            });

            if (await popup.getAnswer() === true)
            {
                await SaveLoadManager.getData().updateConfirmationPreference("deleteBoard", popup.getShowConfirmationAgain());
                await deleteBoardFunction();
            }
        }
    }
</script>

<button class="deleteButton" onclick={handleClick} title={I18n.t("deleteBoard")}>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="1.1 0 21.8 24" class="deleteIcon">
        <path fill-rule="evenodd" d="M16.5 4.478v.227a48.816 48.816 0 013.878.512.75.75 0 11-.256 1.478l-.209-.035-1.005 13.07a3 3 0 01-2.991 2.77H8.084a3 3 0 01-2.991-2.77L4.087 6.66l-.209.035a.75.75 0 01-.256-1.478A48.567 48.567 0 017.5 4.705v-.227c0-1.564 1.213-2.9 2.816-2.951a52.662 52.662 0 013.369 0c1.603.051 2.815 1.387 2.815 2.951zm-6.136-1.452a51.196 51.196 0 013.273 0C14.39 3.05 15 3.684 15 4.478v.113a49.488 49.488 0 00-6 0v-.113c0-.794.609-1.428 1.364-1.452zm-.355 5.945a.75.75 0 10-1.5.058l.347 9a.75.75 0 101.499-.058l-.346-9zm5.48.058a.75.75 0 10-1.498-.058l-.347 9a.75.75 0 001.5.058l.345-9z" clip-rule="evenodd" />
    </svg>
</button>

<style>
    .deleteButton {
        background-color: transparent;
        border: none;
        height: inherit;
        padding: 0;
        margin: 0;
    }

    .deleteIcon {
        fill: var(--unselected-button);
        height: inherit;
        transition: 0.5s;
        cursor: pointer;
        -webkit-filter: drop-shadow(2px 2px 2px rgba(0, 0, 0, .35));
    }

    .deleteIcon:hover {
        fill: var(--selected-button);
    }
</style>