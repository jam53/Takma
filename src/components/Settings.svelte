<script lang="ts">
    import {blur, slide} from "svelte/transition";
    import {mount, onMount} from "svelte";
    import {I18n} from "../scripts/I18n/I18n";
    import {clickOutside} from "../scripts/ClickOutside";
    import {SaveLoadManager} from "../scripts/SaveLoad/SaveLoadManager";
    import {TakmaData} from "../scripts/SaveLoad/TakmaData";
    import type {ShowConfirmationPreferences, SortBoardsFunctionName} from "../scripts/Board";
    import {getVersion} from "@tauri-apps/api/app";
    import {build} from "../../package.json";
    import {info} from "@tauri-apps/plugin-log";
    import {i18nVersion, selectedBoardId, selectedCardId} from "../scripts/Stores.svelte";
    import ThemeToggleButton from "./NavBar/ThemeToggleButton.svelte";
    import OrderBoardsMenu from "./NavBar/OrderBoardsMenu.svelte";
    import SettingsStatistics from "./SettingsStatistics.svelte";
    import RecycleBin from "./RecycleBin.svelte";

    let showPopup = $state(true);
    let overlayElement: HTMLElement | null = $state(null);
    let contentElement: HTMLElement | null = $state(null);
    let activeSection = $state("general");
    let openDropdown = $state<string | null>(null);
    let dropdownSearchQuery = $state("");
    let dropdownHighlightedIndex = $state(-1);
    let sortMenuOpen = $state(false);
    let sortMenuClosedAt = 0;

    function focusOnMount(node: HTMLElement)
    {
        node.focus();
    }

    function scrollDropdownOptionIntoView(container: EventTarget | null, index: number)
    {
        if (!(container instanceof HTMLElement)) return;
        requestAnimationFrame(() => {
            const btn = container.querySelector<HTMLElement>(`button[data-dropdown-index="${index}"]`);
            btn?.scrollIntoView({ block: "nearest" });
        });
    }

    const data = SaveLoadManager.getData();

    // Local reactive state synced to TakmaData
    let displayLanguage = $state(I18n.getActiveLanguageCode());
    let sortBoardsFunctionName = $state<SortBoardsFunctionName>(data.sortBoardsFunctionName);
    let darkTheme = $state(data.darkTheme);
    let accentColor = $state(data.accentColor);
    let showLabelsText = $state(data.showLabelsText);
    let cardsFullscreen = $state(data.cardsFullscreen);
    let listWidth = $state(data.listWidth);
    let listFontSize = $state(data.listFontSize);
    let firstDayOfWeek = $state(data.firstDayOfWeek);
    let use24HourFormat = $state(data.use24HourFormat);
    let showDueDateTimeOnCards = $state(data.showDueDateTimeOnCards);
    let trashRetentionDays = $state(data.trashRetentionDays);
    let trashCount = $state(data.trash.length);
    let trashSizeBytes = $state<number | null>(null);
    let confirmationPrefs = $state<ShowConfirmationPreferences>({...data.showConfirmationPreferences});

    let installedVersion = $state("");

    const sections = [
        {id: "general", label: I18n.t("general")},
        {id: "appearance", label: I18n.t("appearance")},
        {id: "dateAndTime", label: I18n.t("dateAndTime")},
        {id: "confirmations", label: I18n.t("confirmations")},
        {id: "statistics", label: I18n.t("statistics")},
    ];

    const languages = I18n.getLanguageOptions();

    const accentPresets = [
        "#3b81f4",
        "#8b5cf6",
        "#ec4899",
        "#e73136",
        "#f5771e",
        "#1f845a",
        "#0ea5e9",
    ];

    const confirmationItems: {key: keyof ShowConfirmationPreferences; label: string}[] = [
        {key: "deleteBoard", label: I18n.t("deleteBoard")},
        {key: "deleteList", label: I18n.t("deleteList")},
        {key: "deleteCard", label: I18n.t("deleteCard")},
        {key: "deleteLabel", label: I18n.t("deleteLabel")},
        {key: "deleteChecklist", label: I18n.t("deleteChecklist")},
        {key: "deleteAttachment", label: I18n.t("deleteAttachment")},
        {key: "deleteCoverImage", label: I18n.t("deleteCoverImage")},
        {key: "deleteCustomBoardBackground", label: I18n.t("deleteCustomBoardBackground")},
    ];

    const defaultAccentForPicker = $derived(
        accentColor || (darkTheme ? "#3b81f4" : "#0078be")
    );

    const sortBoardLabels: Record<SortBoardsFunctionName, string> = {
        sortByCreationDateAscending: I18n.t("sortByCreationDateAscending"),
        sortByCreationDateDescending: I18n.t("sortByCreationDateDescending"),
        sortByMostRecentlyOpened: I18n.t("sortByMostRecentlyOpened"),
        sortByLeastRecentlyOpened: I18n.t("sortByLeastRecentlyOpened"),
        sortAlphabeticallyAscending: I18n.t("sortAlphabeticallyAscending"),
        sortAlphabeticallyDescending: I18n.t("sortAlphabeticallyDescending"),
        dontSort: I18n.t("shuffle"),
    };

    const dayNames = (I18n.t("sveltyPicker") as {days: string[]}).days;
    const firstDayOptions = [1, 2, 3, 4, 5, 6, 0].map(dayIndex => ({
        value: String(dayIndex),
        label: dayNames[dayIndex],
    }));

    const timeFormatOptions = [
        {value: "24", label: I18n.t("timeFormat24Hour")},
        {value: "12", label: I18n.t("timeFormat12Hour")},
    ];

    const languageOptions = languages.map(lang => ({value: lang.code, label: lang.label, searchTerms: lang.searchTerms}));

    const trashRetentionOptions = [
        {value: "7", label: `7 ${I18n.t("days")}`},
        {value: "14", label: `14 ${I18n.t("days")}`},
        {value: "30", label: `30 ${I18n.t("days")}`},
        {value: "90", label: `90 ${I18n.t("days")}`},
        {value: "0", label: I18n.t("never")},
    ];

    async function refreshTrashSummary()
    {
        trashCount = data.trash.length;
        if (trashCount === 0)
        {
            trashSizeBytes = 0;
            return;
        }
        const sizes = await data.getTrashSizeBytes();
        trashSizeBytes = sizes.totalBytes;
    }

    $effect(() => {
        void refreshTrashSummary();
        const syncTrash = () => {
            void refreshTrashSummary();
        };
        window.addEventListener("takma-workspace-changed", syncTrash);
        return () => window.removeEventListener("takma-workspace-changed", syncTrash);
    });

    function handleTrashRetentionChange(value: string)
    {
        const days = Number(value);
        trashRetentionDays = days;
        data.trashRetentionDays = days;
    }

    const listWidthMin = 8;
    const listWidthMax = 50;
    const listWidthRecommendedMin = 14;
    const listWidthRecommendedMax = 28;

    const listFontSizeMin = 50;
    const listFontSizeMax = 250;
    const listFontSizeRecommendedMin = 75;
    const listFontSizeRecommendedMax = 150;

    const listWidthFill = $derived(Math.min(100, Math.max(0, ((listWidth - listWidthMin) / (listWidthMax - listWidthMin)) * 100)));
    const listFontSizeFill = $derived(Math.min(100, Math.max(0, ((listFontSize - listFontSizeMin) / (listFontSizeMax - listFontSizeMin)) * 100)));

    const listWidthRecommendedStart = (listWidthRecommendedMin - listWidthMin) / (listWidthMax - listWidthMin);
    const listWidthRecommendedEnd = (listWidthRecommendedMax - listWidthMin) / (listWidthMax - listWidthMin);
    const listFontSizeRecommendedStart = (listFontSizeRecommendedMin - listFontSizeMin) / (listFontSizeMax - listFontSizeMin);
    const listFontSizeRecommendedEnd = (listFontSizeRecommendedMax - listFontSizeMin) / (listFontSizeMax - listFontSizeMin);

    const sampleDueDate = new Date(2026, 11, 15, 14, 30);
    const previewDueDateText = $derived(
        sampleDueDate.toLocaleString(
            displayLanguage,
            showDueDateTimeOnCards
                ? {minute: "numeric", hour: "numeric", hourCycle: use24HourFormat ? "h23" : "h12", day: "numeric", month: "long"}
                : {day: "numeric", month: "long"}
        )
    );

    onMount(async () => {
        info("Opening settings menu");
        installedVersion = await getVersion();
    });

    $effect(() => {
        overlayElement?.focus();
    });

    $effect(() => {
        const observer = new MutationObserver(() => {
            darkTheme = document.documentElement.getAttribute("data-theme") !== "light";
        });
        observer.observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme"]});
        return () => observer.disconnect();
    });

    function handleKeyDown(e: KeyboardEvent)
    {
        e.stopPropagation();

        if (e.key === "Escape" && openDropdown !== null)
        {
            openDropdown = null;
            return;
        }

        if (e.key === "Escape" || (e.key.toLowerCase() === "w" && e.ctrlKey))
        {
            closePopup();
        }
    }

    function closePopup()
    {
        showPopup = false;
    }

    function scrollToSection(sectionId: string)
    {
        activeSection = sectionId;
        const target = contentElement?.querySelector(`#settings-section-${sectionId}`);
        target?.scrollIntoView({behavior: "smooth", block: "start"});
    }

    function handleContentScroll()
    {
        if (!contentElement) return;

        // If scrolled all the way to the bottom, highlight the last section
        if (contentElement.scrollTop + contentElement.clientHeight >= contentElement.scrollHeight - 8)
        {
            activeSection = sections[sections.length - 1].id;
            return;
        }

        const containerTop = contentElement.getBoundingClientRect().top;
        let current = sections[0].id;

        for (const section of sections)
        {
            const el = contentElement.querySelector(`#settings-section-${section.id}`);
            if (el && el.getBoundingClientRect().top - containerTop <= 48)
            {
                current = section.id;
            }
        }
        activeSection = current;
    }

    async function handleLanguageChange(newLanguage: string)
    {
        displayLanguage = newLanguage;
        localStorage.setItem("displayLanguage", newLanguage);
        await data.setDisplayLanguage(newLanguage);
        await I18n.loadLanguage(newLanguage);
        closePopup();
        // Remount the app tree in place instead of `location.reload()` so temporary in-memory
        // web preview / live demo edits stay intact when switching languages.
        i18nVersion.value++;
    }

    function openSortBoardsMenu(e: MouseEvent)
    {
        openDropdown = null;
        // Clicking the trigger while OrderBoardsMenu is open closes it in capture phase via clickOutside;
        // avoid immediately re-opening on the same click.
        if (sortMenuOpen || performance.now() - sortMenuClosedAt < 50) return;

        sortMenuOpen = true;
        const triggerRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const anchoredClickEvent = {clientX: triggerRect.left, clientY: triggerRect.bottom + 5} as MouseEvent;
        mount(OrderBoardsMenu, {
            props: {
                clickEvent: anchoredClickEvent,
                onSortChanged: () => {
                    sortBoardsFunctionName = data.sortBoardsFunctionName;
                },
                onClose: () => {
                    sortMenuOpen = false;
                    sortMenuClosedAt = performance.now();
                    overlayElement?.focus();
                },
            },
            target: document.body,
            intro: true,
        });
    }

    function handleShowLabelsTextChange(show: boolean)
    {
        showLabelsText = show;
        data.showLabelsText = show;
    }

    function handleCardsFullscreenChange(fullscreen: boolean)
    {
        cardsFullscreen = fullscreen;
        data.cardsFullscreen = fullscreen;
    }

    function handleAccentColorChange(newColor: string)
    {
        accentColor = newColor;
        data.accentColor = newColor;
    }

    function handleListWidthChange(newWidth: number)
    {
        listWidth = newWidth;
        data.listWidth = newWidth;
    }

    function handleListFontSizeChange(newFontSize: number)
    {
        listFontSize = newFontSize;
        data.listFontSize = newFontSize;
    }

    function handleFirstDayOfWeekChange(newFirstDay: number)
    {
        firstDayOfWeek = newFirstDay;
        data.firstDayOfWeek = newFirstDay;
    }

    function handleTimeFormatChange(use24Hour: boolean)
    {
        use24HourFormat = use24Hour;
        data.use24HourFormat = use24Hour;
    }

    function handleShowDueDateTimeChange(showTime: boolean)
    {
        showDueDateTimeOnCards = showTime;
        data.showDueDateTimeOnCards = showTime;
    }

    async function handleConfirmationToggle(key: keyof ShowConfirmationPreferences, value: boolean)
    {
        confirmationPrefs[key] = value;
        await data.updateConfirmationPreference(key, value);
    }
</script>

{#snippet takmaDropdown(id: string, selectedValue: string, options: {value: string; label: string; searchTerms?: string}[], onSelect: (value: string) => void, searchable: boolean = false)}
    {@const isOpen = openDropdown === id}
    {@const selectedLabel = options.find(option => option.value === selectedValue)?.label ?? selectedValue}
    {@const normalizedQuery = searchable ? dropdownSearchQuery.trim().toLowerCase() : ""}
    {@const visibleOptions = normalizedQuery === ""
        ? options
        : options.filter(option => `${option.label} ${option.searchTerms ?? ""}`.toLowerCase().includes(normalizedQuery))}
    <div class="dropdown"
         use:clickOutside
         onclick_outside={() => { if (openDropdown === id) { openDropdown = null; dropdownSearchQuery = ""; dropdownHighlightedIndex = -1; } }}
         onkeydown={(e) => {
             if (!isOpen) return;
             if (e.key === "ArrowDown" || e.key === "ArrowUp")
             {
                 if (visibleOptions.length === 0) return;
                 e.preventDefault();
                 e.stopPropagation();
                 const count = visibleOptions.length;
                 dropdownHighlightedIndex = e.key === "ArrowDown"
                     ? (dropdownHighlightedIndex < 0 || dropdownHighlightedIndex >= count - 1 ? 0 : dropdownHighlightedIndex + 1)
                     : (dropdownHighlightedIndex <= 0 || dropdownHighlightedIndex >= count ? count - 1 : dropdownHighlightedIndex - 1);
                 scrollDropdownOptionIntoView(e.currentTarget, dropdownHighlightedIndex);
             }
             else if (e.key === "Enter")
             {
                 const isOptionButton = e.target instanceof HTMLButtonElement && e.target.classList.contains("dropdownOption");
                 if (isOptionButton) return;
                 const targetIdx = dropdownHighlightedIndex >= 0 && dropdownHighlightedIndex < visibleOptions.length
                     ? dropdownHighlightedIndex
                     : (searchable && visibleOptions.length > 0 ? 0 : -1);
                 if (targetIdx !== -1)
                 {
                     e.preventDefault();
                     e.stopPropagation();
                     const chosen = visibleOptions[targetIdx];
                     openDropdown = null;
                     dropdownSearchQuery = "";
                     dropdownHighlightedIndex = -1;
                     if (chosen.value !== selectedValue)
                     {
                         onSelect(chosen.value);
                     }
                 }
             }
             else if (e.key === "Escape")
             {
                 e.stopPropagation();
                 if (searchable && dropdownSearchQuery !== "")
                 {
                     dropdownSearchQuery = "";
                     dropdownHighlightedIndex = -1;
                 }
                 else
                 {
                     openDropdown = null;
                     dropdownHighlightedIndex = -1;
                 }
             }
         }}
    >
        <button class="dropdownTrigger"
                class:open={isOpen}
                onclick={(e) => {
                    e.stopPropagation();
                    openDropdown = isOpen ? null : id;
                    dropdownSearchQuery = "";
                    dropdownHighlightedIndex = -1;
                }}
        >
            <span class="dropdownTriggerText">{selectedLabel}</span>
            <svg class="dropdownChevron" class:rotated={isOpen} stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"></path></svg>
        </button>
        {#if isOpen}
            <div class="dropdownMenu" class:searchableDropdownMenu={searchable} transition:slide={{duration: 180}}>
                {#if searchable}
                    <div class="dropdownSearchHeader">
                        <input class="dropdownSearchInput"
                               type="text"
                               use:focusOnMount
                               bind:value={dropdownSearchQuery}
                               oninput={() => dropdownHighlightedIndex = dropdownSearchQuery.trim() !== "" ? 0 : -1}
                               placeholder={I18n.t("searchPlaceholder")}
                               onclick={(e) => e.stopPropagation()}
                        />
                    </div>
                {/if}
                <div class="dropdownOptionsList">
                    {#each visibleOptions as option, index}
                        <button data-dropdown-index={index}
                                class="dropdownOption"
                                class:selected={option.value === selectedValue}
                                class:highlighted={dropdownHighlightedIndex === index}
                                onmouseenter={() => dropdownHighlightedIndex = index}
                                onclick={(e) => {
                                    e.stopPropagation();
                                    openDropdown = null;
                                    dropdownSearchQuery = "";
                                    dropdownHighlightedIndex = -1;
                                    if (option.value !== selectedValue)
                                    {
                                        onSelect(option.value);
                                    }
                                }}
                        >
                            <span>{option.label}</span>
                            {#if option.value === selectedValue}
                                <svg class="dropdownCheck" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clip-rule="evenodd"/></svg>
                            {/if}
                        </button>
                    {:else}
                        <div class="dropdownNoResults">{I18n.t("noResultsFound")}</div>
                    {/each}
                </div>
            </div>
        {/if}
    </div>
{/snippet}

{#snippet resetIconButton(visible: boolean, onReset: () => void)}
    <button class="resetButton"
            class:hidden={!visible}
            title={I18n.t("resetToDefault")}
            tabindex={visible ? 0 : -1}
            onclick={onReset}
    >
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3"/>
        </svg>
    </button>
{/snippet}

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
                <h1>{I18n.t("settings")}</h1>
                <svg onclick={closePopup} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke-width="1.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/>
                </svg>
            </div>
            <hr class="headerDivider"/>

            <div class="settingsLayout">
                <aside class="sidebar">
                    <nav class="toc">
                        {#each sections as section}
                            <button class="tocItem"
                                    class:active={activeSection === section.id}
                                    onclick={() => scrollToSection(section.id)}
                            >
                                {section.label}
                            </button>
                        {/each}
                    </nav>

                    <div class="versionFooter">
                        {#if installedVersion}
                            <span class="versionText">Takma {installedVersion} ({build})</span>
                        {/if}
                    </div>
                </aside>

                <div class="content" bind:this={contentElement} onscroll={handleContentScroll}>
                    <!-- General -->
                    <section id="settings-section-general" class="settingsSection">
                        <h2 class="sectionHeader">{I18n.t("general")}</h2>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("changeDisplayLanguage")}</span>
                            {@render takmaDropdown("language", displayLanguage, languageOptions, (val) => handleLanguageChange(val), true)}
                        </div>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("defaultBoardSortOrder")}</span>
                            <button class="dropdownTrigger" class:open={sortMenuOpen} onclick={openSortBoardsMenu}>
                                <span class="dropdownTriggerText">{sortBoardLabels[sortBoardsFunctionName]}</span>
                                <svg class="dropdownChevron" class:rotated={sortMenuOpen} stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"></path></svg>
                            </button>
                        </div>

                        <div class="settingRow">
                            <div class="settingLabelGroup">
                                <span class="settingLabel">{I18n.t("recycleBin")}</span>
                                <span class="settingSubLabel">
                                    {#if trashCount > 0}
                                        {I18n.t("itemsInRecycleBin", String(trashCount))}{trashSizeBytes !== null ? ` · ${TakmaData.formatByteSize(trashSizeBytes)}` : ""}
                                    {:else}
                                        {I18n.t("recycleBinEmpty")}
                                    {/if}
                                </span>
                            </div>
                            <button class="secondaryActionButton" onclick={() => {
                                closePopup();
                                mount(RecycleBin, {target: document.body, intro: true});
                            }}>
                                {I18n.t("openRecycleBin")}
                            </button>
                        </div>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("recycleBinAutoDeleteAfter")}</span>
                            {@render takmaDropdown("trashRetention", String(trashRetentionDays), trashRetentionOptions, (val) => handleTrashRetentionChange(val))}
                        </div>
                    </section>

                    <hr class="sectionDivider"/>

                    <!-- Appearance -->
                    <section id="settings-section-appearance" class="settingsSection">
                        <h2 class="sectionHeader">{I18n.t("appearance")}</h2>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("colorTheme")}</span>
                            <ThemeToggleButton/>
                        </div>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("accentColor")}</span>
                            <div class="accentControls">
                                {@render resetIconButton(accentColor !== "", () => handleAccentColorChange(""))}
                                <div class="presetSwatches">
                                    {#each accentPresets as preset}
                                        <button class="swatch"
                                                class:selectedSwatch={accentColor.toLowerCase() === preset.toLowerCase()}
                                                style="background-color: {preset}"
                                                title={preset}
                                                onclick={() => handleAccentColorChange(preset)}
                                        ></button>
                                    {/each}
                                </div>
                                <input type="color"
                                       class="colorInput"
                                       value={defaultAccentForPicker}
                                       oninput={(e) => handleAccentColorChange((e.currentTarget as HTMLInputElement).value)}
                                />
                            </div>
                        </div>

                        <div class="settingRow clickableRow"
                             onclick={() => handleShowLabelsTextChange(!showLabelsText)}
                        >
                            <span class="settingLabel">{I18n.t("showLabelTextOnCards")}</span>
                            <input type="checkbox"
                                   checked={showLabelsText}
                                   onclick={(e) => e.stopPropagation()}
                                   onchange={(e) => handleShowLabelsTextChange((e.currentTarget as HTMLInputElement).checked)}
                            />
                        </div>

                        <div class="settingRow clickableRow"
                             onclick={() => handleCardsFullscreenChange(!cardsFullscreen)}
                        >
                            <span class="settingLabel">{I18n.t("openCardsInFullscreen")}</span>
                            <input type="checkbox"
                                   checked={cardsFullscreen}
                                   onclick={(e) => e.stopPropagation()}
                                   onchange={(e) => handleCardsFullscreenChange((e.currentTarget as HTMLInputElement).checked)}
                            />
                        </div>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("listWidth")}</span>
                            <div class="rangeControls">
                                {@render resetIconButton(listWidth !== 17.25, () => handleListWidthChange(17.25))}
                                <div class="sliderTrackWrapper">
                                    <input type="range"
                                           class="takmaSlider"
                                           style="--fill-percent: {listWidthFill}%"
                                           min={listWidthMin}
                                           max={listWidthMax}
                                           step="0.25"
                                           value={listWidth}
                                           oninput={(e) => handleListWidthChange(parseFloat((e.currentTarget as HTMLInputElement).value))}
                                    />
                                    <span class="recommendedRange"
                                          style="--rec-start: {listWidthRecommendedStart}; --rec-end: {listWidthRecommendedEnd};"
                                    ></span>
                                </div>
                                <span class="rangeValue">{listWidth.toFixed(2)} rem</span>
                            </div>
                        </div>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("listFontSize")}</span>
                            <div class="rangeControls">
                                {@render resetIconButton(listFontSize !== 100, () => handleListFontSizeChange(100))}
                                <div class="sliderTrackWrapper">
                                    <input type="range"
                                           class="takmaSlider"
                                           style="--fill-percent: {listFontSizeFill}%"
                                           min={listFontSizeMin}
                                           max={listFontSizeMax}
                                           step="5"
                                           value={listFontSize}
                                           oninput={(e) => handleListFontSizeChange(parseInt((e.currentTarget as HTMLInputElement).value, 10))}
                                    />
                                    <span class="recommendedRange"
                                          style="--rec-start: {listFontSizeRecommendedStart}; --rec-end: {listFontSizeRecommendedEnd};"
                                    ></span>
                                </div>
                                <span class="rangeValue">{listFontSize}%</span>
                            </div>
                        </div>

                        <div class="listPreviewFrame">
                            <div class="previewList" style="width: {listWidth}rem; font-size: {listFontSize}%;">
                                <div class="previewListHeader">
                                    <span>{I18n.t("listTitle")}</span>
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M6.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0zM12.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0zM18.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
                                    </svg>
                                </div>
                                <div class="previewCards">
                                    <div class="previewCard">
                                        <div class="previewLabels">
                                            {#if showLabelsText}
                                                <span class="previewLabelWithText" style="background-color: var(--accent)">{I18n.t("labels")}</span>
                                            {:else}
                                                <span class="previewLabel" style="background-color: var(--accent)"></span>
                                            {/if}
                                        </div>
                                        <span class="previewCardTitle">{I18n.t("cardTitle")}</span>
                                        <div class="previewCardIcons">
                                            <div class="previewMeta">
                                                <svg style="height: 1em" stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="64 64 896 896" xmlns="http://www.w3.org/2000/svg"><path d="M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm0 820c-205.4 0-372-166.6-372-372s166.6-372 372-372 372 166.6 372 372-166.6 372-372 372z"></path><path d="M686.7 638.6L544.1 535.5V288c0-4.4-3.6-8-8-8H488c-4.4 0-8 3.6-8 8v275.4c0 2.6 1.2 5 3.3 6.5l165.4 120.6c3.6 2.6 8.6 1.8 11.2-1.7l28.6-39c2.6-3.7 1.8-8.7-1.8-11.2z"></path></svg>
                                                <span>{previewDueDateText}</span>
                                            </div>
                                            <div class="previewMeta">
                                                <svg style="height: 1em" stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M168.531 215.469l-29.864 29.864 96 96L448 128l-29.864-29.864-183.469 182.395-66.136-65.062zm236.802 189.864H106.667V106.667H320V64H106.667C83.198 64 64 83.198 64 106.667v298.666C64 428.802 83.198 448 106.667 448h298.666C428.802 448 448 428.802 448 405.333V234.667h-42.667v170.666z"></path></svg>
                                                <span>2/4</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div class="previewCard">
                                        <span class="previewCardTitle">{I18n.t("efficientTaskManagement")}</span>
                                    </div>
                                </div>
                                <div class="previewAddCard">
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                                        <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                    </svg>
                                    <span>{I18n.t("addACard")}</span>
                                </div>
                            </div>
                        </div>
                    </section>

                    <hr class="sectionDivider"/>

                    <!-- Date & Time -->
                    <section id="settings-section-dateAndTime" class="settingsSection">
                        <h2 class="sectionHeader">{I18n.t("dateAndTime")}</h2>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("firstDayOfWeek")}</span>
                            {@render takmaDropdown("firstDayOfWeek", String(firstDayOfWeek), firstDayOptions, (val) => handleFirstDayOfWeekChange(parseInt(val, 10)))}
                        </div>

                        <div class="settingRow">
                            <span class="settingLabel">{I18n.t("timeFormat")}</span>
                            {@render takmaDropdown("timeFormat", use24HourFormat ? "24" : "12", timeFormatOptions, (val) => handleTimeFormatChange(val === "24"))}
                        </div>

                        <div class="settingRow clickableRow"
                             onclick={() => handleShowDueDateTimeChange(!showDueDateTimeOnCards)}
                        >
                            <span class="settingLabel">{I18n.t("showDueDateTimeOnCards")}</span>
                            <input type="checkbox"
                                   checked={showDueDateTimeOnCards}
                                   onclick={(e) => e.stopPropagation()}
                                   onchange={(e) => handleShowDueDateTimeChange((e.currentTarget as HTMLInputElement).checked)}
                            />
                        </div>
                    </section>

                    <hr class="sectionDivider"/>

                    <!-- Confirmations -->
                    <section id="settings-section-confirmations" class="settingsSection">
                        <h2 class="sectionHeader">{I18n.t("confirmations")}</h2>
                        <p class="sectionDescription">{I18n.t("confirmBeforeDeleting")}</p>

                        {#each confirmationItems as item}
                            <div class="settingRow clickableRow"
                                 onclick={() => handleConfirmationToggle(item.key, !confirmationPrefs[item.key])}
                            >
                                <span class="settingLabel">{item.label}</span>
                                <input type="checkbox"
                                       checked={confirmationPrefs[item.key]}
                                       onclick={(e) => e.stopPropagation()}
                                       onchange={(e) => handleConfirmationToggle(item.key, (e.currentTarget as HTMLInputElement).checked)}
                                />
                            </div>
                        {/each}
                    </section>

                    <hr class="sectionDivider"/>

                    <!-- Statistics -->
                    <section id="settings-section-statistics" class="settingsSection">
                        <h2 class="sectionHeader">{I18n.t("statistics")}</h2>

                        <SettingsStatistics
                            {data}
                            {displayLanguage}
                            {firstDayOfWeek}
                            {use24HourFormat}
                            onOpenBoard={(boardId) => {
                                selectedBoardId.value = boardId;
                                closePopup();
                            }}
                            onOpenCard={(boardId, cardId) => {
                                selectedBoardId.value = boardId;
                                selectedCardId.value = cardId;
                                closePopup();
                            }}
                        />
                    </section>

                    {#if installedVersion}
                        <div class="mobileVersionFooter">
                            <span class="versionText">Takma {installedVersion} ({build})</span>
                        </div>
                    {/if}
                </div>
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

        width: min(56em, 90vw);
        height: min(40em, 82vh);
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .titleDiv {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-shrink: 0;
    }

    .titleDiv h1 {
        margin: 0;
        font-size: 1.5em;
    }

    .titleDiv svg {
        height: 1.8em;
        cursor: pointer;
        stroke: var(--unselected-button);
        transition: 0.2s;
    }

    .titleDiv svg:hover {
        stroke: var(--selected-button);
    }

    .headerDivider {
        border: 1px solid var(--border);
        margin: 0.75em 0 0 0;
        flex-shrink: 0;
    }

    .settingsLayout {
        display: flex;
        flex: 1;
        min-height: 0;
    }

    .sidebar {
        width: 13.5em;
        flex-shrink: 0;
        border-right: 2px solid var(--border);
        padding: 0.75em 0.75em 0.25em 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 1em;
    }

    .toc {
        display: flex;
        flex-direction: column;
        gap: 0.25em;
    }

    .tocItem {
        text-align: left;
        background: transparent;
        border: none;
        border-left: 3px solid transparent;
        color: var(--unselected-button);
        padding: 0.5em 0.75em;
        border-radius: 4px;
        font-size: 0.95em;
        cursor: pointer;
        transition: 0.2s;
    }

    .tocItem:hover {
        color: var(--main-text);
        background-color: rgba(var(--main-text-rgb-values), 0.06);
    }

    .tocItem.active {
        color: var(--main-text);
        font-weight: 600;
        border-left-color: var(--accent);
        background-color: rgba(var(--main-text-rgb-values), 0.08);
    }

    .versionFooter {
        border-top: 2px solid var(--border);
        padding-top: 0.75em;
        display: flex;
        flex-direction: column;
        gap: 0.25em;
        font-size: 0.8em;
        color: var(--unselected-button);
    }

    .versionText {
        font-weight: 600;
        color: var(--unselected-button);
    }

    .content {
        flex: 1;
        overflow-y: auto;
        padding: 0 0.75em 1.5em 1.25em;
    }

    .settingsSection {
        padding-bottom: 0.5em;
    }

    .sectionHeader {
        position: sticky;
        top: 0;
        background-color: var(--background-color);
        margin: 0;
        padding: 0.75em 0 0.5em 0;
        font-size: 1.25em;
        z-index: 5;
    }

    .sectionDescription {
        margin: 0 0 0.75em 0;
        font-size: 0.9em;
        color: var(--unselected-button);
    }

    .sectionDivider {
        border: 1px solid var(--border);
        margin: 0.75em 0 0.25em 0;
    }

    .settingRow {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 1.5em;
        padding: 0.55em 0.5em;
        border-radius: 6px;
        transition: background-color 0.15s;
    }

    .clickableRow {
        cursor: pointer;
    }

    .clickableRow:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.05);
    }

    .settingLabel {
        user-select: none;
    }

    .settingLabelGroup {
        display: flex;
        flex-direction: column;
        gap: 0.15em;
    }

    .settingSubLabel {
        font-size: 0.8em;
        color: var(--unselected-button);
        user-select: none;
    }

    .dropdown {
        position: relative;
    }

    .dropdownTrigger {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75em;
        min-width: 12em;
        background: none;
        color: var(--main-text);
        border: 2px solid var(--border);
        border-radius: 4px;
        padding: 0.45em 0.7em;
        font-size: 0.95em;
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

    .dropdownMenu {
        position: absolute;
        top: calc(100% + 0.35em);
        right: 0;
        min-width: 100%;
        width: max-content;
        max-height: 15em;
        overflow: hidden;
        z-index: 20;
        padding: 0;
        display: flex;
        flex-direction: column;
        background-color: rgba(var(--background-color-rgb-values), 0.75);
        backdrop-filter: blur(10px);
        border-radius: 5px;
        border: 1px solid rgba(var(--background-color-rgb-values), 0.4);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
    }

    .searchableDropdownMenu {
        min-width: max(100%, 15em);
        max-height: 18em;
    }

    .dropdownSearchHeader {
        padding: 6px 6px 2px 6px;
        flex-shrink: 0;
    }

    .dropdownSearchInput {
        width: 100%;
        box-sizing: border-box;
        padding: 0.4em 0.55em;
        border-radius: 5px;
        border: 2px solid var(--border);
        background-color: rgba(var(--background-color-rgb-values), 0.85);
        color: var(--main-text);
        font-size: 0.9em;
        outline: none;
        transition: border-color 0.2s;
    }

    .dropdownSearchInput:hover {
        border-color: var(--unselected-button);
    }

    .dropdownSearchInput:focus, .dropdownSearchInput:focus-visible {
        border-color: var(--accent);
        /* Suppress the global 3px `*:focus-visible` ring in styles.css so focus matches Takma's standard 2px input border. */
        box-shadow: none;
    }

    .dropdownOptionsList {
        overflow-y: auto;
        flex: 1;
        min-height: 0;
        /* Keep padding inside the scroll area so option hover shadows and `3px` keyboard focus rings aren't clipped. */
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .searchableDropdownMenu .dropdownOptionsList {
        padding-top: 4px;
    }

    .dropdownNoResults {
        padding: 0.5em 0.6em;
        font-size: 0.9em;
        color: var(--unselected-button);
        text-align: center;
    }

    .dropdownOption {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75em;
        width: 100%;
        text-align: left;
        border: none;
        border-radius: 5px;
        background-color: transparent;
        color: var(--main-text);
        font-size: 0.95em;
        padding: 0.45em 0.6em;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 0.2s, box-shadow 0.2s;
    }

    .dropdownOption:hover, .dropdownOption.highlighted {
        background-color: rgba(var(--background-color-rgb-values), 0.9);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
    }

    .dropdownOption.selected {
        color: var(--accent);
        font-weight: 600;
    }

    .dropdownCheck {
        width: 1em;
        height: 1em;
        flex-shrink: 0;
        color: var(--accent);
    }

    .accentControls {
        display: flex;
        align-items: center;
        gap: 0.45em;
        flex-wrap: wrap;
        justify-content: flex-end;
    }

    .presetSwatches {
        display: flex;
        align-items: center;
        gap: 0.35em;
    }

    .swatch {
        width: 1.5em;
        height: 1.5em;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
        padding: 0;
        transition: transform 0.15s, border-color 0.15s;
    }

    .swatch:hover {
        transform: scale(1.12);
    }

    .swatch.selectedSwatch {
        border-color: var(--main-text);
        transform: scale(1.12);
    }

    .colorInput {
        -webkit-appearance: none;
        appearance: none;
        width: 1.5em;
        height: 1.5em;
        margin: 0;
        padding: 0;
        border: none;
        border-radius: 0.25em;
        background: transparent;
        cursor: pointer;
        transition: transform 0.15s;
    }

    .colorInput:hover {
        transform: scale(1.12);
    }

    .colorInput::-webkit-color-swatch-wrapper {
        padding: 0;
    }

    .colorInput::-webkit-color-swatch {
        border: none;
        border-radius: 0.25em;
    }

    .colorInput::-moz-color-swatch {
        border: none;
        border-radius: 0.25em;
    }

    .rangeControls {
        display: flex;
        align-items: center;
        gap: 0.65em;
    }

    .sliderTrackWrapper {
        position: relative;
        display: flex;
        align-items: center;
        width: 10.5em;
        height: 1.1em;
        flex-shrink: 0;
    }

    /* Styled to match Takma's checklist progress bar */
    .takmaSlider {
        position: relative;
        z-index: 1;
        -webkit-appearance: none;
        appearance: none;
        width: 100%;
        height: 0.65em;
        margin: 0;
        border-radius: 999px;
        background: linear-gradient(
            to right,
            var(--accent) 0%,
            var(--accent) var(--fill-percent, 50%),
            var(--border) var(--fill-percent, 50%),
            var(--border) 100%
        );
        outline: none;
        cursor: pointer;
        transition: filter 0.2s;
    }

    /* Faint vertical tick lines marking the recommended range, aligned with the thumb's center travel */
    .recommendedRange {
        position: absolute;
        top: -0.05em;
        bottom: -0.05em;
        left: calc(0.55em + (100% - 1.1em) * var(--rec-start));
        right: calc(0.55em + (100% - 1.1em) * (1 - var(--rec-end)));
        border-left: 1.5px solid rgba(var(--main-text-rgb-values), 0.25);
        border-right: 1.5px solid rgba(var(--main-text-rgb-values), 0.25);
        pointer-events: none;
    }

    .takmaSlider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 1.1em;
        height: 1.1em;
        border-radius: 50%;
        background: var(--accent);
        border: none;
        cursor: pointer;
        transition: transform 0.15s, background-color 0.2s;
    }

    .takmaSlider::-webkit-slider-thumb:hover {
        transform: scale(1.15);
        background: var(--accent-button-hover);
    }

    .takmaSlider:active::-webkit-slider-thumb {
        transform: scale(1.2);
    }

    .takmaSlider::-moz-range-thumb {
        width: 1.1em;
        height: 1.1em;
        border-radius: 50%;
        background: var(--accent);
        border: none;
        cursor: pointer;
        transition: transform 0.15s, background-color 0.2s;
    }

    .takmaSlider::-moz-range-thumb:hover {
        transform: scale(1.15);
        background: var(--accent-button-hover);
    }

    .rangeValue {
        width: 6em;
        flex-shrink: 0;
        white-space: nowrap;
        text-align: right;
        font-variant-numeric: tabular-nums;
        font-size: 0.9em;
        color: var(--unselected-button);
    }

    .resetButton {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        background-color: transparent;
        color: var(--unselected-button);
        border: none;
        border-radius: 4px;
        width: 1.9em;
        height: 1.9em;
        padding: 0;
        cursor: pointer;
        transition: color 0.2s, background-color 0.2s, opacity 0.2s;
    }

    .resetButton:hover {
        color: var(--main-text);
        background-color: rgba(var(--main-text-rgb-values), 0.1);
    }

    .resetButton.hidden {
        opacity: 0;
        pointer-events: none;
    }

    .resetButton svg {
        width: 1.15em;
        height: 1.15em;
    }

    .listPreviewFrame {
        margin-top: 0.75em;
        padding: 1em;
        border: 1px dashed var(--border);
        border-radius: 6px;
        background: linear-gradient(135deg, rgba(var(--main-text-rgb-values), 0.04), rgba(var(--main-text-rgb-values), 0.09));
        overflow-x: auto;
        display: flex;
        justify-content: safe center;
        user-select: none;
    }

    .previewList {
        flex-shrink: 0;
        pointer-events: none;
        background-color: rgba(var(--background-color-rgb-values), 0.7);
        border-radius: 4px;
        color: var(--main-text);
        border: 1px solid var(--border);
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.15);
    }

    .previewListHeader {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-weight: bold;
        padding: 0.75em 0.65em 0.25em 0.75em;
    }

    .previewListHeader svg {
        width: 1.5em;
        stroke: var(--main-text);
        flex-shrink: 0;
    }

    .previewCards {
        padding: 0.5em;
        display: flex;
        flex-direction: column;
        gap: 0.5em;
    }

    .previewCard {
        border-radius: 4px;
        border: 1px solid var(--border);
        background: rgba(var(--background-color-rgb-values), 0.85);
        padding: 0.5em;
        display: flex;
        flex-direction: column;
    }

    .previewLabels {
        display: flex;
        gap: 0.5em;
        padding-bottom: 0.5em;
    }

    .previewLabel {
        height: 0.5em;
        width: 2.4em;
        border-radius: 100px;
    }

    .previewLabelWithText {
        padding: 0.15em 0.55em;
        border-radius: 4px;
        font-size: 0.78em;
        font-weight: 600;
        color: white;
    }

    .saveLocationRow {
        align-items: flex-start;
        flex-direction: column;
        gap: 0.55em;
    }

    .saveLocationInfo {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.4em;
        width: 100%;
    }

    .saveLocationPath {
        word-break: break-all;
        user-select: all;
    }

    .saveLocationActions {
        display: flex;
        gap: 0.5em;
        flex-wrap: wrap;
    }

    .secondaryActionButton {
        background-color: var(--border);
        color: var(--main-text);
        border: none;
        border-radius: 4px;
        padding: 0.45em 0.8em;
        font-size: 0.9em;
        cursor: pointer;
        transition: 0.3s;
    }

    .secondaryActionButton:hover {
        background-color: var(--unselected-button);
    }

    .previewCardTitle {
        word-break: break-word;
    }

    .previewCardIcons {
        display: flex;
        flex-wrap: wrap;
        column-gap: 1em;
        row-gap: 0.25em;
        align-items: center;
        padding-top: 0.5em;
    }

    .previewMeta {
        display: flex;
        gap: 0.25em;
        align-items: center;
    }

    .previewAddCard {
        display: flex;
        align-items: center;
        gap: 0.5em;
        padding: 0.5em 0.75em 0.75em 0.75em;
        color: var(--unselected-button);
    }

    .previewAddCard svg {
        width: 1em;
        flex-shrink: 0;
    }

    [type=checkbox] {
        width: 1.5em;
        height: 1.5em;
        margin: 0;
        color: var(--accent);
        vertical-align: middle;
        -webkit-appearance: none;
        background: none;
        outline: 0;
        flex-grow: 0;
        flex-shrink: 0;
        border-radius: 0.25em;
        transition: background 300ms;
        cursor: pointer;
    }

    [type=checkbox]::before {
        content: "";
        color: transparent;
        display: block;
        width: inherit;
        height: inherit;
        border-radius: inherit;
        border: 0;
        background-color: transparent;
        background-size: contain;
        box-shadow: inset 0 0 0 2px var(--border);
        transition: 0.3s;
    }

    [type=checkbox]:hover::before {
        box-shadow: inset 0 0 0 2px var(--unselected-button);
    }

    [type=checkbox]:checked {
        background-color: currentcolor;
    }

    [type=checkbox]:checked::before {
        box-shadow: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='2 2 20 20'%3E %3Cpath d='M15.88 8.29L10 14.17l-1.88-1.88a.996.996 0 1 0-1.41 1.41l2.59 2.59c.39.39 1.02.39 1.41 0L17.3 9.7a.996.996 0 0 0 0-1.41c-.39-.39-1.03-.39-1.42 0z' fill='%23fff'/%3E %3C/svg%3E");
    }

    .mobileVersionFooter {
        display: none;
    }

    /* Collapse the fixed 13.5em desktop sidebar into a horizontal scrollable tab bar on mobile
       so the settings content keeps the full popup width. */
    @media only screen and (max-width: 768px) {
        .popup {
            width: calc(100vw - 1.5rem);
            height: min(44em, 88dvh);
            padding: 0.85rem;
            box-sizing: border-box;
        }

        .settingsLayout {
            flex-direction: column;
        }

        .sidebar {
            width: 100%;
            border-right: none;
            border-bottom: 2px solid var(--border);
            padding: 0.4em 0;
            flex-direction: row;
            align-items: center;
            overflow-x: auto;
            scrollbar-width: none;
            gap: 0.5em;
        }

        .sidebar::-webkit-scrollbar {
            display: none;
        }

        .toc {
            flex-direction: row;
            gap: 0.25em;
            flex-shrink: 0;
        }

        .tocItem {
            white-space: nowrap;
            border-left: none;
            border-bottom: 3px solid transparent;
            padding: 0.4em 0.65em;
            font-size: 0.9em;
        }

        .tocItem.active {
            border-left-color: transparent;
            border-bottom-color: var(--accent);
        }

        .sidebar .versionFooter {
            display: none;
        }

        .mobileVersionFooter {
            display: block;
            margin-top: 1em;
            padding-top: 0.75em;
            border-top: 2px solid var(--border);
            font-size: 0.8em;
            text-align: center;
        }

        .content {
            padding: 0 0.25em 1.25em 0.25em;
        }

        .settingRow {
            flex-wrap: wrap;
            gap: 0.55em;
            padding: 0.55em 0.25em;
        }

        .dropdownTrigger {
            min-width: 9em;
            max-width: 100%;
        }

        .dropdownMenu {
            max-width: calc(100vw - 3rem);
        }

        .rangeControls {
            width: 100%;
            justify-content: space-between;
        }

        .sliderTrackWrapper {
            flex: 1;
            width: auto;
            min-width: 6em;
        }

        .rangeValue {
            width: auto;
            min-width: 4.2em;
        }
    }
</style>
