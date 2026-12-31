<script lang="ts">
    import "./stylesheets/fonts.css";
    import WelcomeScreen from "./components/WelcomeScreen/WelcomeScreen.svelte";
    import {SaveLoadManager} from "./scripts/SaveLoad/SaveLoadManager";
    import NavBar from "./components/NavBar/NavBar.svelte";
    import {boardTransition, isSaveLocationSet, selectedBoardId, selectedCardId} from "./scripts/Stores.svelte.js";
    import BoardScreen from "./components/BoardScreen/BoardScreen.svelte";
    import type {Board} from "./scripts/Board";
    import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow";
    import {currentMonitor, PhysicalPosition, PhysicalSize} from "@tauri-apps/api/window";
    import ChooseSaveLocationScreen from "./components/WelcomeScreen/ChooseSaveLocationScreen.svelte";
    import paintDrops from "./images/PaintDropsScuNET2x_Brightness19Saturation10CleanedEffort6Quality90.webp";
    import {I18n} from "./scripts/I18n/I18n";
    import {listen} from "@tauri-apps/api/event";
    import PopupWindow from "./components/PopupWindow.svelte";
    import {invoke} from "@tauri-apps/api/core";
    import {toast} from "svelte-sonner";
    import {mount, tick, untrack} from "svelte";
    import {debug, error, info, warn} from "@tauri-apps/plugin-log";
    import {getVersion} from "@tauri-apps/api/app";
    import {build} from "../package.json";
    import {platform} from "@tauri-apps/plugin-os";
    import {getDecodedBoardBackgroundUrl, preloadBoardBackground} from "./scripts/BoardBackgroundPreloader";

    const appWindow = getCurrentWebviewWindow();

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
        if (!board)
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
                if (selectedBoardId.value === currentBoardId && imgUrl)
                {
                    lastBoardBgUrl = imgUrl;
                    document.body.style.backgroundImage = `url('${imgUrl.replace(/'/g, "\\'")}')`;
                    document.body.style.backgroundColor = `transparent`;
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

    async function handleDeepLink(takmaLink: string)
    {
        info("Received deep link: " + takmaLink);
        const takmaLinkPattern = /takma:\/\/([\w-]+)(?:\/([\w-]+))?/i; //Link to a card `takma://<board id>/<card id>`. Link to a board `takma://<board id>`
        // `takma:\/\/` - This part matches the literal characters "takma://" in the string.
        // `([\w-]+)` - This is the first capturing group (`(...)`) and it matches one or more word characters `(\w)` or hyphens (`-`). The hyphen is included within the character set `[\w-]`. Word characters include uppercase and lowercase letters, digits, and underscores. This capturing group captures the board ID.
        // `(?:\/([\w-]+))?` - This is a non-capturing group (`(?:...)`) followed by a question mark ?, which makes it optional. It matches a forward slash (`\/`) followed by one or more word characters or hyphens. The hyphen is included within the character set `[\w-]`. This capturing group captures the card ID, which is also allowed to contain hyphens. The non-capturing group is used because we're not interested in capturing the forward slash itself.
        // `/i` - This is a flag indicating case-insensitive matching. It allows the pattern to match both uppercase and lowercase characters.

        let match = takmaLink.match(takmaLinkPattern);
        let boardId = match[1];
        let cardId = match[2];

        let boardTitle;
        let cardTitle;

        try
        {
            await loadSaveFile();
            boardTitle = SaveLoadManager.getData().getBoard(boardId).title;
            cardTitle = SaveLoadManager.getData().getCard(boardId, cardId).title;
        }
        catch (e)
        {
            if (boardTitle === undefined)
            {
                warn("Deep link contained invalid board id");
                mount(PopupWindow, {props: {description: I18n.t("boardIdNotFound", takmaLink.toString()), buttonType: "ok"}, target: document.body, intro: true});
            }
            else if (boardTitle !== undefined && cardId !== undefined && cardTitle === undefined)
            {
                warn("Deep link contained invalid card id");
                mount(PopupWindow, {props: {description: I18n.t("cardIdNotFound", takmaLink.toString()), buttonType: "ok"}, target: document.body, intro: true});
            }
        }
        finally
        {
            if (boardTitle != undefined && cardTitle != undefined)
            {
                selectedBoardId.value = boardId;
                selectedCardId.value = cardId;
            }
            else if (boardTitle != undefined)
            {
                selectedBoardId.value = boardId;
                selectedCardId.value = "";
            }
        }
    }

    // listen to the 'deep-link-received' event
    listen("deep-link-received", event => {
        const takmaLink = event.payload as string;
        handleDeepLink(takmaLink);
    });
    processPendingDeepLink();

    async function processPendingDeepLink()
    {
        try
        {
            const pendingLink = await invoke<string | null>("take_pending_deep_link");

            if (pendingLink)
            {
                handleDeepLink(pendingLink);
            }
        }
        catch (err)
        {
            error(`Failed to process pending deep link: ${err}`);
        }
    }

    // The code below makes it so when we lose focus by alt+tabbing, the last element gets refocused when we alt+tab/switch back to the Takma tab. Otherwise it gets annoying when trying to type something over and alt+tabbing in between, since you would have to first click on the element you were typing on so it would regain focus, before you would be able to continue typing
    let lastFocusedElement = document.activeElement;
    window.addEventListener("focus", () => lastFocusedElement = document.activeElement, true);
    window.addEventListener("blur", () => lastFocusedElement?.focus());

    window.clearLastFocusedElement = () => {
        lastFocusedElement = null;
    };

    /**
     * This function will be called when this component enters the DOM, AKA for this component in particular when the app is launched. It then restores the window state Takma was in the last time it was open.
     * This function also does some checks to make sure the window can fit on the screen. In the event that the window wouldn't fit on screen, it gets repositioned and made smaller.
     */
    async function restoreWindowState()
    {
        await info("Restoring application window state")
        let windowState = SaveLoadManager.getData().windowState;

        if (windowState.fullscreen)
        {
            await appWindow.maximize();
        }
        else
        {
            const monitorSize = (await currentMonitor()).size;

            windowState.x = Math.max(0, windowState.x); //If a part of the window is outside of the screen, towards the left or the top, we set the position back to within the bounds of the screen.
            windowState.y = Math.max(0, windowState.y);

            if (windowState.x + windowState.width > monitorSize.width && windowState.width < monitorSize.width)
            {//If the window will be off-screen, but less wide than the screen, reposition it so it fits within the bounds of the screen
                windowState.x = 0;
            }
            else if (windowState.x + windowState.width > monitorSize.width && windowState.width > monitorSize.width)
            {//If the window is wider than the screen, make it smaller and reposition it to fit within the bounds of the screen
                windowState.x = 0;
                windowState.width = Math.round(monitorSize.width * (2 / 3));
            }

            if (windowState.y + windowState.height > monitorSize.height - 100 && windowState.height < monitorSize.height)
            {//-100 is to account for the height of the windows taskbar
                windowState.y = 0;
            }
            else if (windowState.y + windowState.height > monitorSize.height - 100 && windowState.height > monitorSize.height)
            {//-100 is to account for the height of the windows taskbar
                windowState.y = 0;
                windowState.height = Math.round(monitorSize.height * (2 / 3));
            }

            await appWindow.setPosition(new PhysicalPosition(windowState.x, windowState.y));
            await appWindow.unmaximize();
            await appWindow.setSize(new PhysicalSize(windowState.width, windowState.height));
        }

        //Add listeners to get notified about future changes concerning the window state
        appWindow.onMoved(({ payload: position }) => {
            SaveLoadManager.getData().setWindowStatePosition(position.x, position.y)
        });

        appWindow.onResized(async ({payload: size}) =>
        {
            if (!(await appWindow.isMinimized()))
            {//We don't want to save the size of the window when it is minimized. That would cause the Takma window to be very small the next time it is opened.
                SaveLoadManager.getData().setWindowStateSize(size.width, size.height, await appWindow.isMaximized())
            }
        });
    }

    //We may only call the appWindow methods we use in `restoreWindowState()` once this component/the app has loaded, otherwise it crashes
    let navBarElement = $state(null);
    $effect(() => navBarElement !== null && restoreWindowState());

    window.addEventListener("keydown", e => {
        if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "w" && SaveLoadManager.getData().onboardingCompleted)
        {
            appWindow.close();
        }
        else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "w" && !SaveLoadManager.getData().onboardingCompleted)
        {
            toast(I18n.t("shortcutNotAvailableDuringOnboarding"));
        }
    });

    // region log any exceptions that may occur
    window.onerror = (message, source, line) => {
        error(`${message} at ${source} on line: ${line}`);
    };

    window.addEventListener('unhandledrejection', event => {
        error(`Uncaught (in promise): ${event.reason}`);
    });
    //endregion

    /**
     * Loads a save file from disk if a save location is set.
     * @returns Returns true if the save file was loaded, false otherwise.
     */
    async function loadSaveFile(): Promise<Boolean>
    {
        // Read `isSaveLocationSet.value` synchronously BEFORE the first `await` so Svelte 5 tracks it
        // as a reactive dependency of `{#await loadSaveFile()}`. Reading it after an `await` breaks
        // tracking, leaving `WelcomeScreen` mounted when the user clicks "Change save location".
        const saveLocationSet = isSaveLocationSet.value;

        // Load the detected / pre-selected locale first so even ChooseSaveLocationScreen or
        // a corrupted-save-file dialog renders in the user's language.
        await I18n.loadLanguage(SaveLoadManager.getData().displayLanguage);

        if (!saveLocationSet)
        {
            return false;
        }
        else
        {
            await SaveLoadManager.loadSaveFileFromDisk();
            // Reload in case the saved `displayLanguage` differs from the initial browser/localStorage value.
            await I18n.loadLanguage(SaveLoadManager.getData().displayLanguage);
            SaveLoadManager.getData().applyAppearanceSettings();
            await SaveLoadManager.getData().purgeExpiredTrash();
            return true;
        }
    }

    const VERSION_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
    // Check wall-clock elapsed time on a 15-minute poll plus focus/visibility events rather than
    // a single `setTimeout(..., 24h)`, because timers pause while the PC sleeps or hibernates and
    // would otherwise drift by days before running the next check.
    const VERSION_CHECK_POLL_MS = 15 * 60 * 1000;
    let lastVersionCheckAt = 0;
    let isVersionCheckInFlight = false;

    async function versionCheck() {
        if (isVersionCheckInFlight) return;
        isVersionCheckInFlight = true;
        // Stamp the attempt up front so offline users don't trigger repeated failed fetches on
        // every window focus or visibility change.
        lastVersionCheckAt = Date.now();

        try {
            const currentVersion = `${await getVersion()} (${build})`;

            const response = await fetch(`https://cdn.jam54.com/Artifacts/applicationsVersions.properties?TakmaVersionCheck&v=${currentVersion}&os=${platform()}`, { cache: "no-store" });
            const latestVersion = ((await response.text()).match(/^appVersion10\s*=\s*(.+)$/m))![1].trim();

            await debug(`Installed Takma version: ${currentVersion} - latest available version: ${latestVersion}`);
        } catch (ex) {
            await warn(`Failed to perform version check: ${ex}`);
        } finally {
            isVersionCheckInFlight = false;
        }
    }

    function maybeRunVersionCheck() {
        if (Date.now() - lastVersionCheckAt >= VERSION_CHECK_INTERVAL_MS) {
            void versionCheck();
        }
    }

    if (!import.meta.env.DEV) {
        void versionCheck();
        setInterval(maybeRunVersionCheck, VERSION_CHECK_POLL_MS);
        window.addEventListener("focus", maybeRunVersionCheck);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
                maybeRunVersionCheck();
            }
        });
    }
</script>

<main class="wrapper" id="main">
{#await loadSaveFile()}
    <h1>{I18n.t("loadSaveFile")}</h1>
{:then isSaveFileLoaded}
    <NavBar bind:this={navBarElement}/>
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
{/await}
</main>

<style>
    .wrapper {
        height: calc(100vh - 30px); /* 100vh minus the 30px titlebar in index.html */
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