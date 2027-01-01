<script lang="ts">
    import "./stylesheets/fonts.css";
    import WelcomeScreen from "./components/WelcomeScreen/WelcomeScreen.svelte";
    import {SaveLoadManager} from "./scripts/SaveLoad/SaveLoadManager";
    import NavBar from "./components/NavBar/NavBar.svelte";
    import {boardTransition, i18nVersion, isSaveLocationSet, selectedBoardId} from "./scripts/Stores.svelte.js";
    import BoardScreen from "./components/BoardScreen/BoardScreen.svelte";
    import type {Board} from "./scripts/Board";
    import ChooseSaveLocationScreen from "./components/WelcomeScreen/ChooseSaveLocationScreen.svelte";
    import paintDrops from "./images/PaintDropsScuNET2x_Brightness19Saturation10CleanedEffort6Quality90.webp";
    import {I18n} from "./scripts/I18n/I18n";
    import {tick, untrack} from "svelte";
    import {error, info} from "@tauri-apps/plugin-log";
    import {getDecodedBoardBackgroundUrl, preloadBoardBackground} from "./scripts/BoardBackgroundPreloader";
    import {isBrowserLoadableUrl} from "./scripts/ThumbnailGenerator";

    let overlayVisible = $state(false);
    let overlayImageSource = $state("");
    let overlayStyle = $state("");
    let overlayFadingOut = $state(false);
    let welcomeReceding = $state(false);

    let previousBoardId = "";
    let lastBoardBgUrl = "";
    let transitionToken = 0;
    let transitionTimers: ReturnType<typeof setTimeout>[] = [];

    function scheduleTransitionTimeout(fn: () => void, ms: number)
    {
        const id = setTimeout(fn, ms);
        transitionTimers.push(id);
    }

    function clearTransitionTimers()
    {
        for (const id of transitionTimers) clearTimeout(id);
        transitionTimers = [];
    }

    function extractLiveBodyBackgroundUrl(): string
    {
        const raw = document.body.style.backgroundImage;
        const match = raw.match(/url\(["']?(.*?)["']?\)/);
        return match?.[1] || lastBoardBgUrl;
    }

    function setBodyBackgroundImmediately(imgUrl: string)
    {
        const prevTransition = document.body.style.transition;
        document.body.style.transition = "none";
        if (imgUrl)
        {
            document.body.style.backgroundImage = `url('${imgUrl.replace(/'/g, "\\'")}')`;
            document.body.style.backgroundColor = "transparent";
        }
        else
        {
            document.body.style.backgroundImage = "";
            document.body.style.backgroundColor = "var(--background-color)";
        }
        document.body.getBoundingClientRect();
        document.body.style.transition = prevTransition;
    }

    async function runOpenBoardTransition(boardId: string, rect: {top: number; left: number; width: number; height: number}, thumbnailSource: string)
    {
        const token = ++transitionToken;
        clearTransitionTimers();

        const board = SaveLoadManager.getData().getBoard(boardId);
        // Boards from uploaded desktop `Takma.json` files reference local disk wallpapers that
        // aren't available in the browser. Skip the wallpaper expand overlay for those so we
        // don't stretch an SVG placeholder across the whole viewport; keep the clean theme background.
        if (!board || !isBrowserLoadableUrl(board.backgroundImagePath))
        {
            selectedBoardId.value = boardId;
            return;
        }

        boardTransition.active = true;
        boardTransition.phase = "opening";
        boardTransition.boardId = boardId;
        boardTransition.hiddenBoardId = boardId;
        boardTransition.suppressButtonIntro = false;

        const cachedFullUrlOfBackgroundImage = getDecodedBoardBackgroundUrl(board.backgroundImagePath);
        overlayImageSource = cachedFullUrlOfBackgroundImage ?? thumbnailSource;
        overlayFadingOut = false;
        welcomeReceding = false;
        overlayStyle = `top: ${rect.top}px; left: ${rect.left}px; width: ${rect.width}px; height: ${rect.height}px; border-radius: 5px; transition: none;`;
        overlayVisible = true;

        // If not already decoded on hover, pre-decode the full-res wallpaper off-thread (reusing any in-flight hover preload)
        let decodedFullUrlOfBackgroundImage: string | null = cachedFullUrlOfBackgroundImage;
        let hasHandedOffToBody = false;
        if (!cachedFullUrlOfBackgroundImage && board.backgroundImagePath)
        {
            void preloadBoardBackground(board.backgroundImagePath).then(fullUrl => {
                if (token !== transitionToken || !fullUrl) return;
                decodedFullUrlOfBackgroundImage = fullUrl;
                if (hasHandedOffToBody && selectedBoardId.value === boardId)
                {
                    lastBoardBgUrl = fullUrl;
                    setBodyBackgroundImmediately(fullUrl);
                }
            });
        }

        // Double rAF guarantees the browser paints the initial button rect before transitioning.
        // Schedule the mount/handoff timers *inside* this callback rather than before it: on slow
        // frames (e.g. software-rendered Linux VMs), two rAF ticks can take longer than 100ms,
        // which would otherwise fire the mount timer (resetting `welcomeReceding = false`) *before*
        // this callback sets `welcomeReceding = true`, leaving the welcome screen permanently dimmed
        // and unclickable when returning from the board.
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (token !== transitionToken) return;
                welcomeReceding = true;
                overlayStyle = "top: 0px; left: 0px; width: 100vw; height: 100vh; border-radius: 0px; transition: top 260ms cubic-bezier(0.22, 1, 0.36, 1), left 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1), height 260ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 260ms cubic-bezier(0.22, 1, 0.36, 1);";

                // Mount BoardScreen once the steep ease-out expand covers ~75-80% of the viewport so
                // lists flow directly out of the expand without pausing until the background settles.
                scheduleTransitionTimeout(() => {
                    if (token !== transitionToken) return;
                    selectedBoardId.value = boardId;
                    welcomeReceding = false;
                }, 100);

                // Once the expand lands, hand off the background seamlessly to document.body and remove the overlay
                scheduleTransitionTimeout(() => {
                    if (token !== transitionToken || selectedBoardId.value !== boardId) return;
                    hasHandedOffToBody = true;
                    lastBoardBgUrl = decodedFullUrlOfBackgroundImage ?? thumbnailSource;
                    setBodyBackgroundImmediately(lastBoardBgUrl);

                    requestAnimationFrame(() => {
                        if (token !== transitionToken) return;
                        overlayVisible = false;
                        welcomeReceding = false;
                        boardTransition.active = false;
                        boardTransition.phase = "idle";
                        boardTransition.boardId = "";
                        boardTransition.hiddenBoardId = "";
                    });
                }, 270);
            });
        });
    }

    async function runCloseBoardTransition(closingBoardId: string, bgUrl: string)
    {
        const token = ++transitionToken;
        clearTransitionTimers();
        welcomeReceding = false;

        boardTransition.active = true;
        boardTransition.phase = "closing";
        boardTransition.boardId = closingBoardId;
        boardTransition.hiddenBoardId = closingBoardId;
        boardTransition.suppressButtonIntro = true;

        overlayImageSource = bgUrl;
        overlayFadingOut = false;
        overlayStyle = "top: 0px; left: 0px; width: 100vw; height: 100vh; border-radius: 0px; transition: none;";
        overlayVisible = true;

        setBodyBackgroundImmediately("");

        // Wait for WelcomeScreen and its BoardButtons to render so we can measure the target rect
        await tick();
        requestAnimationFrame(() => {
            if (token !== transitionToken) return;
            const targetEl = document.querySelector<HTMLElement>(`[data-board-id="${CSS.escape(closingBoardId)}"]`);
            const rect = targetEl?.getBoundingClientRect();
            const isTargetVisible = Boolean(
                rect &&
                rect.width > 0 &&
                rect.height > 0 &&
                rect.bottom > 0 &&
                rect.top < window.innerHeight &&
                rect.right > 0 &&
                rect.left < window.innerWidth
            );

            if (isTargetVisible && rect)
            {
                overlayStyle = `top: ${rect.top}px; left: ${rect.left}px; width: ${rect.width}px; height: ${rect.height}px; border-radius: 5px; transition: top 280ms cubic-bezier(0.22, 1, 0.36, 1), left 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1), height 280ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 80ms ease-out;`;

                scheduleTransitionTimeout(() => {
                    if (token !== transitionToken) return;
                    boardTransition.hiddenBoardId = "";
                    overlayFadingOut = true;
                }, 240);

                scheduleTransitionTimeout(() => {
                    if (token !== transitionToken) return;
                    overlayVisible = false;
                    overlayFadingOut = false;
                    boardTransition.active = false;
                    boardTransition.phase = "idle";
                    boardTransition.boardId = "";
                    boardTransition.suppressButtonIntro = false;
                }, 330);
            }
            else
            {
                boardTransition.hiddenBoardId = "";
                overlayStyle = "top: 0px; left: 0px; width: 100vw; height: 100vh; border-radius: 0px; transition: opacity 180ms ease-out;";
                requestAnimationFrame(() => {
                    if (token !== transitionToken) return;
                    overlayFadingOut = true;
                });
                scheduleTransitionTimeout(() => {
                    if (token !== transitionToken) return;
                    overlayVisible = false;
                    overlayFadingOut = false;
                    boardTransition.active = false;
                    boardTransition.phase = "idle";
                    boardTransition.boardId = "";
                    boardTransition.suppressButtonIntro = false;
                }, 200);
            }
        });
    }

    // Trigger expand transition when a BoardButton is clicked
    $effect(() => {
        const pending = boardTransition.pendingOpen;
        if (!pending) return;
        untrack(() => {
            boardTransition.pendingOpen = null;
            void runOpenBoardTransition(pending.boardId, pending.rect, pending.thumbnailSource);
        });
    });

    /**
     * Sets the background image of the body to the image of the selected board
     * and plays the shrink transition when returning from a board to the welcome screen.
     */
    $effect(() => {
        const saveSet = isSaveLocationSet.value;
        const currentBoardId = selectedBoardId.value;
        const prevId = previousBoardId;
        previousBoardId = currentBoardId;

        if (!saveSet)
        {
            untrack(() => {
                clearTransitionTimers();
                overlayVisible = false;
                welcomeReceding = false;
                boardTransition.active = false;
                boardTransition.phase = "idle";
                boardTransition.hiddenBoardId = "";
                boardTransition.suppressButtonIntro = false;
            });
            void info("No save file has been set");
            document.body.style.backgroundImage = `url('${paintDrops.replace(/'/g, "\\'")}')`;
            document.body.style.backgroundColor = `transparent`;
        }
        else if (currentBoardId !== "")
        {
            // If an open-board expand transition is handling this board, let it hand off the background when it lands
            const isHandledByOpenTransition = untrack(
                () => boardTransition.phase === "opening" && boardTransition.boardId === currentBoardId
            );
            if (isHandledByOpenTransition) return;

            // Cancel any in-flight close transition if a board is opened via search/deep link/etc.
            untrack(() => {
                if (boardTransition.active)
                {
                    transitionToken++;
                    clearTransitionTimers();
                    overlayVisible = false;
                    welcomeReceding = false;
                    boardTransition.active = false;
                    boardTransition.phase = "idle";
                    boardTransition.hiddenBoardId = "";
                    boardTransition.suppressButtonIntro = false;
                }
            });

            void (async () => {
                const board: Board = SaveLoadManager.getData().getBoard(currentBoardId);
                if (!board) return;
                const imgUrl: string = await preloadBoardBackground(board.backgroundImagePath);

                // Set the background image only if the current boardId hasn't changed during the image loading process.
                if (selectedBoardId.value === currentBoardId)
                {
                    if (imgUrl)
                    {
                        lastBoardBgUrl = imgUrl;
                        document.body.style.backgroundImage = `url('${imgUrl.replace(/'/g, "\\'")}')`;
                        document.body.style.backgroundColor = `transparent`;
                    }
                    else
                    {
                        lastBoardBgUrl = "";
                        document.body.style.backgroundImage = "";
                        document.body.style.backgroundColor = `var(--background-color)`;
                    }
                }
            })();
        }
        else
        {
            const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            const liveBgUrl = extractLiveBodyBackgroundUrl();
            if (prevId !== "" && liveBgUrl && !prefersReducedMotion)
            {
                untrack(() => {
                    void runCloseBoardTransition(prevId, liveBgUrl);
                });
            }
            else
            {
                welcomeReceding = false;
                document.body.style.backgroundImage = "";
                document.body.style.backgroundColor = `var(--background-color)`;
            }
        }
    });

    // The code below makes it so when we lose focus by alt+tabbing, the last element gets refocused when we alt+tab/switch back to the Takma tab. Otherwise it gets annoying when trying to type something over and alt+tabbing in between, since you would have to first click on the element you were typing on so it would regain focus, before you would be able to continue typing
    let lastFocusedElement = document.activeElement;
    window.addEventListener("focus", () => lastFocusedElement = document.activeElement, true);
    window.addEventListener("blur", () => (lastFocusedElement as HTMLElement | null)?.focus?.());

    window.clearLastFocusedElement = () => {
        lastFocusedElement = null;
    };

    // region log any exceptions that may occur
    window.onerror = (message, source, line) => {
        error(`${message} at ${source} on line: ${line}`);
    };

    window.addEventListener('unhandledrejection', event => {
        error(`Uncaught (in promise): ${event.reason}`);
    });
    //endregion

    // One-shot guard so exiting the live demo returns to the landing screen instead of
    // immediately auto-entering the demo again.
    let handledInitialDemoParam = false;

    function isDemoUrl(): boolean
    {
        const params = new URLSearchParams(window.location.search);
        const normalizedPath = window.location.pathname.replace(/\/+$/, "");
        return params.has("demo") || normalizedPath === "/demo";
    }

    /**
     * Prepares the active locale and workspace state for the web preview / live demo.
     * @returns Returns true if a save file or the live demo is loaded, false to show the landing screen.
     */
    async function loadSaveFile(): Promise<boolean>
    {
        // Read `isSaveLocationSet.value` synchronously BEFORE the first `await` so Svelte 5 tracks it
        // as a reactive dependency of `{#await loadSaveFile()}`. Reading it after an `await` breaks
        // tracking, leaving `WelcomeScreen` mounted when the user switches save files or exits demo.
        const saveLocationSet = isSaveLocationSet.value;

        // Auto-launch the interactive demo when visited directly via `/?demo` or `/demo`.
        if (!saveLocationSet && !handledInitialDemoParam && isDemoUrl())
        {
            handledInitialDemoParam = true;
            await SaveLoadManager.loadDemo();
            isSaveLocationSet.value = true;
            return true;
        }
        handledInitialDemoParam = true;

        // Load the detected / pre-selected locale first so the landing screen renders in the user's language.
        await I18n.loadLanguage(SaveLoadManager.getData().displayLanguage);

        if (!saveLocationSet)
        {
            return false;
        }
        else
        {
            SaveLoadManager.getData().applyAppearanceSettings();
            return true;
        }
    }
</script>

<main class="wrapper" id="main">
{#await loadSaveFile()}
    <h1>{I18n.t("loadSaveFile")}</h1>
{:then isSaveFileLoaded}
    {#key i18nVersion.value}
        <NavBar/>
        {#if !isSaveFileLoaded}
            <ChooseSaveLocationScreen/>
        {:else}
            {#if selectedBoardId.value === ""}
                <div class="scroll-container" class:welcomeReceding>
                    <!--If we also want to be able to scroll on the board screen, we should ideally place it in this div. But we don't want that; we only want to be able to scroll in the lists, not the entire board screen itself.-->
                    <WelcomeScreen/>
                </div>
            {/if}
            {#if overlayVisible}
                <div class="boardTransitionOverlay" class:fadingOut={overlayFadingOut} style={overlayStyle}>
                    <img class="boardTransitionImg" src={overlayImageSource} alt=""/>
                </div>
            {/if}
            {#if selectedBoardId.value !== ""}
                <BoardScreen/>
            {/if}
        {/if}
    {/key}
{/await}
</main>

<style>
    .wrapper {
        height: 100vh;
        height: 100dvh;
        display: flex;
        flex-direction: column;
        border: none;
        position: relative;
    }

    .scroll-container {
        flex: 1;
        min-height: 0;
        position: relative;
        z-index: 0;
        overflow-y: auto;
        overflow-x: hidden;
        transition: opacity 220ms ease, transform 220ms ease;
    }

    .scroll-container.welcomeReceding {
        opacity: 0.25;
        transform: scale(0.985);
        pointer-events: none;
    }

    .boardTransitionOverlay {
        position: fixed;
        z-index: 0;
        overflow: hidden;
        pointer-events: none;
        will-change: top, left, width, height, border-radius, opacity;
        opacity: 1;
    }

    .boardTransitionOverlay.fadingOut {
        opacity: 0;
    }

    .boardTransitionImg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: center center;
        display: block;
    }
</style>