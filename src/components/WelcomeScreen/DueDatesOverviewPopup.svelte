<svelte:head>
    <style>
        [data-theme="dark"] {
            --dueDateItemBorder: var(--border);
            --dueDateItemBorderDanger: #4d0408;
            --dueDateItemBorderWarning: #814c00;
            --dueDateItemBorderSuccess: #004d26;

            --dueDateItemBackground: #2d2d2d;
            --dueDateItemBackgroundDanger: #2d0607;
            --dueDateItemBackgroundWarning: #4b3305;
            --dueDateItemBackgroundSuccess: #002d16;

            --dueDateItemColor: var(--main-text);
            --dueDateItemColorDanger: #ff9ea1;
            --dueDateItemColorWarning: #ffb84d;
            --dueDateItemColorSuccess: #98ffb4;

            --brightnessOnHover: 130%;
        }

        [data-theme="light"] {
            --dueDateItemBorder: var(--border);
            --dueDateItemBorderDanger: #ff4d52;
            --dueDateItemBorderWarning: #e69500;
            --dueDateItemBorderSuccess: #00a651;

            --dueDateItemBackground: #ffffff;
            --dueDateItemBackgroundDanger: #ffdddd;
            --dueDateItemBackgroundWarning: #fff5e0;
            --dueDateItemBackgroundSuccess: #e0ffe8;

            --dueDateItemColor: rgba(var(--main-text-rgb-values), 0.8);
            --dueDateItemColorDanger: #e55259;
            --dueDateItemColorWarning: #eaa336;
            --dueDateItemColorSuccess: #228b22;

            --brightnessOnHover: 90%;
        }
    </style>
</svelte:head>
<script lang="ts">
    import {blur, fade, slide} from "svelte/transition";
    import {onMount, tick} from "svelte";
    import {SaveLoadManager} from "../../scripts/SaveLoad/SaveLoadManager";
    import {dueDatesOverviewPopupIsVisible, selectedBoardId, selectedCardId} from "../../scripts/Stores.svelte.js";
    import {I18n} from "../../scripts/I18n/I18n";
    import {info} from "@tauri-apps/plugin-log";
    import {Calendar, TimeGrid, DayGrid} from '@event-calendar/core';
    import '@event-calendar/core/index.css';
    import type {DueDatesCalendarMode} from "../../scripts/Board";

    const VALID_CALENDAR_MODES: ReadonlySet<string> = new Set<DueDatesCalendarMode>(["timeGridDay", "timeGridWeek", "dayGridMonth"]);

    let showPopup = $state(true); dueDatesOverviewPopupIsVisible.value = true;
    let showCalendarView = $state(SaveLoadManager.getData().dueDatesOverviewCalendarView);
    let popupElement: HTMLElement | null = $state(null);
    let resizeTransitionTimer: ReturnType<typeof setTimeout> | undefined;

    async function toggleCalendarView()
    {
        if (!popupElement || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        {
            showCalendarView = !showCalendarView;
            SaveLoadManager.getData().dueDatesOverviewCalendarView = showCalendarView;
            return;
        }

        clearTimeout(resizeTransitionTimer);
        const startRect = popupElement.getBoundingClientRect();

        showCalendarView = !showCalendarView;
        SaveLoadManager.getData().dueDatesOverviewCalendarView = showCalendarView;
        await tick();

        // Measure the natural target size (including max-height/scrollbar) before locking for the transition
        popupElement.style.transition = "";
        popupElement.style.width = "";
        popupElement.style.height = "";
        popupElement.style.overflow = "";
        const targetRect = popupElement.getBoundingClientRect();

        popupElement.style.width = `${startRect.width}px`;
        popupElement.style.height = `${startRect.height}px`;
        popupElement.style.overflow = "hidden";
        popupElement.getBoundingClientRect();

        popupElement.style.transition = "width 0.3s cubic-bezier(0.22, 1, 0.36, 1), height 0.3s cubic-bezier(0.22, 1, 0.36, 1)";
        popupElement.style.width = `${targetRect.width}px`;
        popupElement.style.height = `${targetRect.height}px`;

        resizeTransitionTimer = setTimeout(() => {
            if (popupElement)
            {
                popupElement.style.width = "";
                popupElement.style.height = "";
                popupElement.style.transition = "";
                popupElement.style.overflow = "";
            }
        }, 310);
    }

    onMount(() =>
    {
        info("Opening due dates overview popup");
        window.addEventListener("keydown", listenToKeyDown);
    });

    function listenToKeyDown(e: KeyboardEvent)
    {
        if (e.key === "Escape" || (e.key.toLowerCase() === "w" && e.ctrlKey))
        {
            e.stopPropagation();
            e.preventDefault();
            closePopup();
        }
    }

    function removeKeyDownListeners()
    {
        window.removeEventListener("keydown", listenToKeyDown);
    }

    function closePopup()
    {
        clearTimeout(resizeTransitionTimer);
        if (popupElement)
        {
            popupElement.style.transition = "";
            popupElement.style.width = "";
            popupElement.style.height = "";
            popupElement.style.overflow = "";
        }
        showPopup = false; dueDatesOverviewPopupIsVisible.value = false;
        removeKeyDownListeners();
    }

    interface CardWithDueDate
    {
        cardTitle: string,
        boardOrListTitle: string,
        dueDate: number,
        dueDateIsAllDayEvent: boolean,
        boardId: string,
        cardId: string,
        complete: boolean,
        firstLabelColor: string | null,
        firstLabelTitleColor: string | null,
        firstLabelTitle: string,
    }

    function getAllCardsWithDueDates(): CardWithDueDate[]
    {
        info("Fetching all cards with due dates");

        let allDueDates: CardWithDueDate[] = [];
        SaveLoadManager.getData().boards.forEach(board =>
            board.lists.forEach(list =>
                list.cards.filter(card => card.dueDate !== null).forEach(card => {
                    const firstLabel = card.labelIds
                        .map(labelId => board.labels.find(label => label.id === labelId))
                        .find(label => label !== undefined) ?? null;

                    allDueDates.push({
                        cardTitle: card.title,
                        boardOrListTitle: selectedBoardId.value === "" ? board.title : list.title,
                        dueDate: parseInt(card.dueDate!),
                        dueDateIsAllDayEvent: card.dueDateIsAllDayEvent,
                        boardId: board.id,
                        cardId: card.id,
                        complete: card.complete,
                        firstLabelColor: firstLabel?.color ?? null,
                        firstLabelTitleColor: firstLabel?.titleColor ?? null,
                        firstLabelTitle: firstLabel?.title ?? "",
                    });
                })
            )
        );

        if (selectedBoardId.value !== "")
        {//This will be true in the case that the DueDatesOverviewPopup is opened on the boardscreen. In that case we only want to show the due dates of that board
            allDueDates = allDueDates.filter(dueDate => dueDate.boardId === selectedBoardId.value);
        }

        return allDueDates;
    }

    function calculateAllDueDates()
    {
        function removeValueFromArray(array, value)
        {
            let index = array.indexOf(value);
            if (index > -1)
            {
                array.splice(index, 1);
            }
        }

        let allCardsWithDueDate = getAllCardsWithDueDates();

        return [
            {value: 0, title: I18n.t("overdue"), color: "danger"},
            {value: 24 * 60 * 60 * 1000, title: I18n.t("dueNextDay"), color: "warning"},
            {value: 7 * 24 * 60 * 60 * 1000, title: I18n.t("dueNextWeek"), color: "normal"},
            {value: 30 * 24 * 60 * 60 * 1000, title: I18n.t("dueNextMonth"), color: "normal"},
            {value: 365 * 24 * 60 * 60 * 1000, title: I18n.t("dueNextYear"), color: "normal"},
            {value: 10 * 365 * 24 * 60 * 60 * 1000, title: I18n.t("dueNextDecade"), color: "normal"},
            {value: 100 * 365 * 24 * 60 * 60 * 1000, title: I18n.t("dueNextCentury"), color: "normal"},
            {value: Number.MIN_SAFE_INTEGER, title: I18n.t("completed"), color: "success"},
        ].map(dueDateValue =>
        {
            let cardsWithDueDate: CardWithDueDate[] = [];

            allCardsWithDueDate.sort((a,b) => a.dueDate - b.dueDate).forEach(card =>
            {
                if (!card.complete && card.dueDate - Date.now() < dueDateValue.value || card.complete && dueDateValue.value === Number.MIN_SAFE_INTEGER)
                {
                    cardsWithDueDate.push(card);
                }
            });

            cardsWithDueDate.forEach(card => removeValueFromArray(allCardsWithDueDate, card));

            return {
                ...dueDateValue,
                dueDates: cardsWithDueDate,
            }
        });
    }

    function openCard(boardId: string, cardId: string) {
        selectedBoardId.value = boardId;
        selectedCardId.value = cardId;
        closePopup();
    }

    function getCalendarOptions() {
        const hourCycle = SaveLoadManager.getData().use24HourFormat ? "h23" : "h12";
        const savedMode = SaveLoadManager.getData().dueDatesOverviewCalendarMode;
        const initialView: DueDatesCalendarMode = VALID_CALENDAR_MODES.has(savedMode) ? savedMode : "timeGridWeek";
        const computedBodyStyle = window.getComputedStyle(document.body);
        const accentColor = computedBodyStyle.getPropertyValue("--accent");
        const successTextColor = computedBodyStyle.getPropertyValue("--dueDateItemColorSuccess");
        const successBackgroundColor = computedBodyStyle.getPropertyValue("--dueDateItemBackgroundSuccess");

        return {
            view: initialView,
            viewDidMount: (info: any) => {
                const viewType = info?.view?.type;
                if (
                    typeof viewType === "string" &&
                    VALID_CALENDAR_MODES.has(viewType) &&
                    SaveLoadManager.getData().dueDatesOverviewCalendarMode !== viewType
                ) {
                    SaveLoadManager.getData().dueDatesOverviewCalendarMode = viewType as DueDatesCalendarMode;
                }
            },
            locale: SaveLoadManager.getData().displayLanguage,
            weekNumbers: true,
            allDayContent: I18n.t("allDay"),
            height: '65vh', // We need to define a height, in order for the `scrollTime` property to work
            scrollTime: new Date().toTimeString().split(' ')[0], // Scrolls to the current time in the calendar view
            nowIndicator: true,
            displayEventEnd: false,
            firstDay: SaveLoadManager.getData().firstDayOfWeek,
            slotLabelFormat: { hour: 'numeric', minute: '2-digit', hourCycle },
            eventTimeFormat: { hour: 'numeric', minute: '2-digit', hourCycle },
            views: {
                timeGridWeek: {
                    titleFormat: { year: 'numeric', month: 'long', day: 'numeric' },
                    dayHeaderFormat: { weekday: 'long', day: 'numeric' }
                }
            },
            buttonText: {
                today: I18n.t("sveltyPicker").todayBtn,
                timeGridDay: I18n.t("day"),
                timeGridWeek: I18n.t("week"),
                dayGridMonth: I18n.t("month")
            },
            headerToolbar: {
                start: 'prev,next today',
                center: 'title',
                end: 'timeGridDay,timeGridWeek,dayGridMonth'
            },
            eventClick: (info: any) => {
                openCard(info.event.extendedProps.boardId, info.event.extendedProps.cardId);
            },
            // Custom event content renderer to securely build and format calendar events:
            // 1. Escaping: Using programmatic DOM construction (document.createElement and textContent)
            //    rather than raw HTML template strings ensures the browser automatically escapes the event
            //    title and metadata, preventing potential HTML injection or layout rendering bugs.
            // 2. Accurate Time formatting: Instead of displaying the grid's visual block start time, we display
            //    the actual due date's local start time. This is especially important for late-night tasks starting
            //    at/after 23:00, which we shift back by 1 hour on the grid (see events mapping below) so they
            //    don't bleed past midnight into the next day.
            eventContent: (info: any) => {
                const titleElement = document.createElement("h4");
                titleElement.className = "ec-event-title";

                if (!info.event.allDay) {
                    const realDate = new Date(info.event.extendedProps.dueDate);
                    const timeString = realDate.toLocaleTimeString(
                        SaveLoadManager.getData().displayLanguage,
                        { hour: "2-digit", minute: "2-digit", hourCycle }
                    );
                    titleElement.title = `${timeString} - ${info.event.title}`;
                }
                else {
                    titleElement.title = info.event.title;
                }

                const cardTitleSpan = document.createElement("span");
                cardTitleSpan.className = "ec-event-card-title";
                cardTitleSpan.textContent = info.event.extendedProps.cardTitle;
                titleElement.appendChild(cardTitleSpan);

                const secondarySpan = document.createElement("span");
                secondarySpan.className = "ec-event-secondary";
                secondarySpan.textContent = " | " + info.event.extendedProps.boardOrListTitle;
                titleElement.appendChild(secondarySpan);

                return { domNodes: [titleElement] };
            },
            events: getAllCardsWithDueDates().map(cardWithDueDate => {
                let start = new Date(cardWithDueDate.dueDate);
                let end: Date;

                if (cardWithDueDate.dueDateIsAllDayEvent) {
                    start.setHours(0, 0, 0, 0);
                    end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
                } else {
                    const hour = start.getHours();
                    // The EventCalendar component requires both a start and an end time to draw them as blocks in the
                    // calendar view. Because our due dates represent a single point in time we need to calculate an
                    // appropriate start/end date.
                    // - Normal Case: We shift the end time forward by 1 hour (adding 1 hour) to display a standard
                    //   1-hour block in the grid.
                    // - Late-Night Case (>= 23:00): If we were to add 1 hour to the end time, the event block would
                    //   cross the midnight boundary and visually span into the next day, which is misleading.
                    //   To prevent this bleed-over while still preserving the same 1-hour block size, we shift the
                    //   start time 1 hour back on the grid and set the end time to the original due date.
                    // Note: The custom eventContent renderer (defined above) reads the original un-shifted due date
                    // to display the correct time label on the event, regardless of these grid layout adjustments.
                    if (hour >= 23) {
                        start.setHours(hour - 1);
                        end = new Date(cardWithDueDate.dueDate);
                    } else {
                        end = new Date(cardWithDueDate.dueDate + 60 * 60 * 1000);
                    }
                }

                // Completed cards keep their green completion styling; otherwise color by the card's
                // first label (falling back to the app accent color when unlabeled).
                const backgroundColor = cardWithDueDate.complete
                    ? successBackgroundColor
                    : (cardWithDueDate.firstLabelColor ?? accentColor);
                const textColor = cardWithDueDate.complete
                    ? successTextColor
                    : (cardWithDueDate.firstLabelColor ? (cardWithDueDate.firstLabelTitleColor || "white") : "white");

                return {
                    id: cardWithDueDate.cardId,
                    title: `${cardWithDueDate.cardTitle} | ${cardWithDueDate.boardOrListTitle}`,
                    start,
                    end,
                    allDay: cardWithDueDate.dueDateIsAllDayEvent,
                    backgroundColor,
                    textColor,
                    extendedProps: {
                        boardId: cardWithDueDate.boardId,
                        cardId: cardWithDueDate.cardId,
                        dueDate: cardWithDueDate.dueDate,
                        cardTitle: cardWithDueDate.cardTitle,
                        boardOrListTitle: cardWithDueDate.boardOrListTitle,
                    }
                };
            })
        };
    }
</script>

{#if showPopup}
    <div transition:blur|global class="overlay" onclick={closePopup}>
        <div bind:this={popupElement} transition:slide|global class="popup" onclick={(e) => e.stopPropagation()}>
            <!-- When the user clicks outside the popup, the popup should close. However, when the user clicks on the popup itself, the click event should not be captured by the containing/overlay div. In order to prevent the click event from propagating up to the overlay and triggering the closure of the popup, e.stopPropagation() is called-->
            <div class="titleDiv">
                {#if selectedBoardId.value === ""}
                    <h1>{I18n.t("dueDatesOverview")}</h1>
                {:else}
                    <h1>{SaveLoadManager.getData().getBoard(selectedBoardId.value).title + " " + I18n.t("dueDatesOverview").toLowerCase()}</h1>
                {/if}
                <svg onclick={closePopup} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke-width="1.5" >
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
            </div>
            <hr/>
            <button class="calendarListButton"
                    onclick={toggleCalendarView}
            >
                {#if showCalendarView}
                    <svg style="width: 1.5em; height: 1.5em" stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M2.5 12a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5m0-4a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5m0-4a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5"></path></svg>
                {:else}
                    <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M152 24c0-13.3-10.7-24-24-24s-24 10.7-24 24l0 40L64 64C28.7 64 0 92.7 0 128l0 16 0 48L0 448c0 35.3 28.7 64 64 64l320 0c35.3 0 64-28.7 64-64l0-256 0-48 0-16c0-35.3-28.7-64-64-64l-40 0 0-40c0-13.3-10.7-24-24-24s-24 10.7-24 24l0 40L152 64l0-40zM48 192l352 0 0 256c0 8.8-7.2 16-16 16L64 464c-8.8 0-16-7.2-16-16l0-256z"></path></svg>
                {/if}
                <span>
                    {showCalendarView ? I18n.t("openListView") : I18n.t("openCalendarView")}
                </span>
            </button>
            {#if !showCalendarView}
                <div in:fade={{duration: 200}}>
                    {#if getAllCardsWithDueDates().length === 0 && selectedBoardId.value === ""}
                        <span>{I18n.t("noCardsWithDueDates")}</span>
                    {:else if getAllCardsWithDueDates().length === 0 && selectedBoardId.value !== ""}
                        <span>{I18n.t("noCardsWithDueDatesOnThisBoard")}</span>
                    {/if}
                    {#each calculateAllDueDates() as dueDateValue}
                        {#if dueDateValue.dueDates.length > 0}
                            <h2>{dueDateValue.title}</h2>
                        {/if}
                        {#each dueDateValue.dueDates as dueDateItem}
                            <div class="dueDateItem" class:danger={dueDateValue.color === "danger"} class:warning={dueDateValue.color === "warning"} class:success={dueDateValue.color === "success"}
                                 onclick={() => openCard(dueDateItem.boardId, dueDateItem.cardId)}
                            >
                                <h4>
                                    {#if dueDateItem.firstLabelColor}<span class="labelDot" style="background-color: {dueDateItem.firstLabelColor}" title={dueDateItem.firstLabelTitle}></span>{/if}<span class="dueDateCardTitle">{dueDateItem.cardTitle}</span><span class="dueDateSecondary">{" | "}{dueDateItem.boardOrListTitle}</span>
                                </h4>
                                <hr>
                                <span>
                                    {(new Date(parseInt(dueDateItem.dueDate))).toLocaleString(SaveLoadManager.getData().displayLanguage, dueDateItem.dueDateIsAllDayEvent ? {dateStyle: "full"} : {dateStyle: "full", timeStyle: "short", hourCycle: SaveLoadManager.getData().use24HourFormat ? "h23" : "h12"})}
                                </span>
                            </div>
                        {/each}
                    {/each}
                </div>
            {:else}
                <div class="ec-wrapper" class:ec-dark={SaveLoadManager.getData().darkTheme} in:fade={{duration: 200}}>
                    <Calendar plugins={[TimeGrid, DayGrid]} options={getCalendarOptions()} />
                </div>
            {/if}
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
    }

    .popup {
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background-color: var(--background-color);
        padding: 1rem;
        border-radius: 0.5rem;
        box-shadow: 0 0.25rem 0.5rem rgba(0, 0, 0, 0.3);
        box-sizing: border-box;

        max-height: 80vh;
        overflow: auto;
    }

    .popup h1 {
        margin: 0;
    }

    .titleDiv {
        display: flex;
        gap: 5em;
        justify-content: space-between;
        align-items: center;
    }

    .titleDiv svg {
        height: 2em;
        cursor: pointer;
        stroke: var(--unselected-button);
        transition: 0.2s;
    }

    .titleDiv svg:hover {
        stroke: var(--selected-button);
    }

    hr {
        border: 1px solid var(--border);
        margin-bottom: 1em;
    }

    h2 {
        margin-bottom: 0.25em;
    }

    .dueDateItem {
        border: 1px solid currentColor;
        border-radius: 6px;
        padding: 0.5em 0.75em;
        cursor: pointer;
        transition: 0.4s;
        margin-bottom: 0.5em;

        border-color: var(--dueDateItemBorder);
        background-color: var(--dueDateItemBackground);
        color: var(--dueDateItemColor);
    }

    .dueDateItem:hover {
        filter: brightness(var(--brightnessOnHover));
    }

    .danger {
        border-color: var(--dueDateItemBorderDanger);
        background-color: var(--dueDateItemBackgroundDanger);
        color: var(--dueDateItemColorDanger);
    }

    .warning {
        border-color: var(--dueDateItemBorderWarning);
        background-color: var(--dueDateItemBackgroundWarning);
        color: var(--dueDateItemColorWarning);
    }

    .success {
        border-color: var(--dueDateItemBorderSuccess);
        background-color: var(--dueDateItemBackgroundSuccess);
        color: var(--dueDateItemColorSuccess);
    }

    .dueDateItem h4 {
        margin: 0;
        word-break: break-all;
        font-weight: unset;
    }

    .dueDateCardTitle {
        font-weight: 500;
    }

    .dueDateSecondary {
        font-weight: 300;
    }

    .labelDot {
        display: inline-block;
        /* Use an even integer pixel size and offset so subpixel rounding doesn't snap width and
           height differently (e.g. 10x11) and make the circle look slightly oval. */
        width: 10px;
        height: 10px;
        border-radius: 50%;
        margin-right: 0.45em;
        vertical-align: middle;
        position: relative;
        top: -1px;
    }

    .dueDateItem > span {
        font-weight: 200;
        word-break: break-all;
    }

    .dueDateItem hr {
        border: 1px solid currentColor;
        filter: opacity(50%);
    }

    .calendarListButton {
        display: flex;
        background-color: var(--border);
        border-radius: 4px;
        border: none;
        align-items: center;
        gap: 0.5em;
        cursor: pointer;
        transition: 0.3s;
        height: 2em;
        font-size: medium;
        width: 100%;
        justify-content: center;
        margin-bottom: 0.5em;
        color: var(--main-text);
    }

    .calendarListButton:hover {
        filter: brightness(70%);
    }

    .calendarListButton svg {
        width: 1.25em;
        height: 1.25em;
    }

    .ec-wrapper {
        width: 80vw;
    }

    .ec-wrapper :global(.ec-main) {
        border-radius: 4px;
    }

    /* The `--ec` related properties are for the <Calendar> component from "@event-calendar/core" */
    .ec-wrapper :global(.ec) {
        --ec-bg-color: var(--background-color);
        --ec-text-color: var(--main-text);
        --ec-border-color: var(--border);
        --ec-button-bg-color: var(--border);
        --ec-button-border-color: var(--border);
        --ec-button-text-color: var(--main-text);
        --ec-button-active-bg-color: var(--accent);
        --ec-button-active-border-color: var(--accent);
        --ec-button-active-text-color: white;
        --ec-today-bg-color: var(--border);
        --ec-highlight-color: var(--border);
        --ec-event-bg-color: var(--accent);
        --ec-event-text-color: white;
        --ec-now-indicator-color: var(--danger);
    }

    .ec-wrapper :global(.ec-event) {
        cursor: pointer;
    }

    .ec-wrapper :global(.ec-event-title) {
        padding-left: 0.25em;
    }

    .ec-wrapper :global(.ec-event-card-title) {
        font-weight: 500;
    }

    .ec-wrapper :global(.ec-event-secondary) {
        font-weight: 300;
    }

    @media only screen and (max-width: 768px) {
        .popup {
            width: calc(100vw - 1.5rem);
            max-width: calc(100vw - 1.5rem);
            max-height: 85dvh;
            padding: 0.85rem;
        }

        .titleDiv {
            gap: 1em;
        }

        .ec-wrapper {
            width: 100%;
        }

        .ec-wrapper :global(.ec-toolbar) {
            flex-wrap: wrap;
            gap: 0.4em;
        }
    }
</style>