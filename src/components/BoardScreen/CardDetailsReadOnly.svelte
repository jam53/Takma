<script lang="ts">
    import type {Card, Label} from "../../scripts/Board";
    import Attachments from "./Attachments.svelte";
    import CheckLists from "./CheckLists.svelte";
    import DueDateChip from "./DueDateChip.svelte";
    import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow";
    import TipTap from "./Tiptap/Tiptap.svelte";

    interface Props {
        card: Card;
        labels: Label[];
        cardIsReadOnlyMessage?: string;
        dueDateMessage?: string;
        completedMessage?: string;
        checklistMessage?: string;
        attachmentsMessage?: string;
        embedded?: boolean;
    }

    let {
        card,
        labels,
        cardIsReadOnlyMessage = "",
        dueDateMessage = undefined,
        completedMessage = undefined,
        checklistMessage = undefined,
        attachmentsMessage = undefined,
        embedded = false,
    }: Props = $props();

    $effect(() => {
        if (embedded) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" || (e.ctrlKey && e.key.toLowerCase() === "w") || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "w"))
            {
                getCurrentWebviewWindow().close();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    });
</script>

<div class="container" class:embedded>
    {#if !embedded && card.title.trim()}
        <h1 style={`text-decoration: ${card.complete ? "line-through" : "none"}`}>
            {card.title}
        </h1>
        <hr>
    {/if}

    <div class="labels">
        {#each labels as label}
            <div style="background-color: {label.color}" title={label.title ?? ""}>
                <span style="color: {label.titleColor ?? '#ffffff'}">
                    {label.title ?? ""}
                </span>
            </div>
        {/each}
    </div>

    {#if !embedded}
        <div class="cardIsReadOnly">
            <span>{cardIsReadOnlyMessage}</span>
        </div>
    {/if}

    <DueDateChip
        dueDate={card.dueDate}
        dueDateIsAllDayEvent={card.dueDateIsAllDayEvent}
        complete={card.complete}
        focusOnCardDetailsFunction={() => {}}
        readOnly={true}
        dueDateTitle={dueDateMessage}
        completedTitle={completedMessage}
    />

    {#if card.description.trim()}
        <div class="markdown-body">
            {#key card.id}
                <TipTap
                    cardDescription={card.description}
                    editable={false}
                    switchToPlainTextEditor={() => {}}
                    sanitizeMarkdownImageFilePath={(p) => p}
                />
            {/key}
        </div>
    {/if}

    <CheckLists checklists={card.checklists} readOnly={true} checklistTitlePlaceholder={checklistMessage} />
    <Attachments attachments={card.attachments} isCardFullscreen={true} readOnly={true} attachmentsTitle={attachmentsMessage} />
</div>

<style>
    .container {
        padding: 1em;
        background: var(--background-color);
        color: var(--main-text);
    }

    .container.embedded {
        padding: 0;
        background: transparent;
    }

    h1 {
        margin: 0 0 0.5em 0;
    }

    .labels {
        width: 0;
        min-width: 100%;
        padding-bottom: 0.5em;
        display: flex;
        gap: 0.5em;
        flex-wrap: wrap;
    }

    .labels:empty {
        padding: 0;
    }

    .labels div {
        height: 1.5em;
        min-width: 2.5em;
        max-width: 100%;
        border-radius: 4px;
        transition: 0.2s;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .labels div span {
        padding: 0 0.5em;
        text-overflow: ellipsis;
        overflow: hidden;
        white-space: nowrap;
        min-width: 0;
    }

    hr {
        border: 1px solid var(--border);
        margin-bottom: 0.75em;
    }

    .cardIsReadOnly {
        display: flex;
        background-color: var(--border);
        border-radius: 4px;
        border: none;
        align-items: center;
        gap: 0.5em;
        transition: 0.3s;
        height: 2em;
        font-size: medium;
        width: 100%;
        justify-content: center;
        margin-bottom: 0.5em;
        color: white;
    }

    .cardIsReadOnly {
        background-color: var(--warning);
    }

    .container :global(.todosHolder) {
        gap: 0.5em;
        margin-bottom: 1.5em;
    }
</style>

