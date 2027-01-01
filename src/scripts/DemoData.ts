import type { Board } from "./Board";
import bgWorkspace from "../../src-tauri/resources/backgrounds/Si3uDrAg0n-SunsetEffort6Quality80.webp";
import bgTravel from "../../src-tauri/resources/backgrounds/TheSacredForestInTheMoonlight_ChinjuForest_20250602084809Cleaned_waifu2x_noise0_scale2xQuality70Effort10.avif";
import bgArchive from "../../src-tauri/resources/backgrounds/marek-piwnicki-xfixPcc5aOE-unsplashEffort6Quality75.webp";
import coverWelcome from "../../src-tauri/resources/backgrounds/indigo dahlia, macro photography, frozen leaves, ice cold, translucent, realistic - DALLE_edited_photos_v2_x4Effort6Quality75.webp";
import inlineScenery from "../../src-tauri/resources/backgrounds/tobias-reich-JLl83G_pFpc-unsplashEffort6Quality70.webp";

/** Bundled wallpapers reused directly from `src-tauri/resources/backgrounds/` via Vite static imports. */
export const DEMO_BOARD_BACKGROUNDS: string[] = [
    bgWorkspace,
    bgTravel,
    bgArchive,
    coverWelcome,
    inlineScenery,
];

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Generates a self-contained, interactive demo workspace for `https://takma.jam54.com/?demo`.
 *
 * Uses relative timestamps so the Due Dates Overview (calendar & list) and Settings Statistics
 * (activity heatmap & growth charts) always look current regardless of when the demo is opened,
 * and statically imports backgrounds directly from `src-tauri/resources/backgrounds/` so there are
 * no duplicate image files in `public/` and every asset works 100% offline.
 */
export function createDemoWorkspaceSnapshot(): Record<string, unknown> {
    const now = Date.now();
    const todayAt = (hour: number) => {
        const d = new Date(now);
        d.setHours(hour, 0, 0, 0);
        return d.getTime();
    };

    const tourBoardId = "demo-board-tour";
    const travelBoardId = "demo-board-japan";
    const archiveBoardId = "demo-board-archive";

    const cardWelcomeId = "demo-card-welcome";
    const cardTipsId = "demo-card-tips";
    const cardReleaseId = "demo-card-release";
    const cardSearchId = "demo-card-search";
    const cardOfflineId = "demo-card-offline";
    const cardDone1Id = "demo-card-done-1";
    const cardDone2Id = "demo-card-done-2";

    const lblFeature = "demo-lbl-feature";
    const lblDesign = "demo-lbl-design";
    const lblUrgent = "demo-lbl-urgent";
    const lblPersonal = "demo-lbl-personal";

    const lblTripBooking = "demo-lbl-booking";
    const lblTripFood = "demo-lbl-food";
    const lblTripSight = "demo-lbl-sight";

    const boards: Board[] = [
        {
            id: tourBoardId,
            title: "Takma Feature Tour",
            creationDate: now - 42 * DAY_MS,
            lastOpened: now - 10 * 60 * 1000,
            backgroundImagePath: bgWorkspace,
            favourite: true,
            archived: false,
            labels: [
                { id: lblFeature, color: "#3b81f4", title: "Feature", titleColor: "#ffffff" },
                { id: lblDesign, color: "#8b5cf6", title: "Design", titleColor: "#ffffff" },
                { id: lblUrgent, color: "#e73136", title: "Priority", titleColor: "#ffffff" },
                { id: lblPersonal, color: "#1f845a", title: "Tips", titleColor: "#ffffff" },
            ],
            lists: [
                {
                    id: "demo-list-start",
                    title: "Start Here",
                    creationDate: now - 42 * DAY_MS,
                    cards: [
                        {
                            id: cardWelcomeId,
                            title: "Welcome to Takma! Click to explore rich cards",
                            creationDate: now - 30 * DAY_MS,
                            dueDate: String(todayAt(18) + 2 * DAY_MS),
                            dueDateIsAllDayEvent: false,
                            complete: false,
                            coverImage: coverWelcome,
                            labelIds: [lblFeature, lblPersonal],
                            attachments: [
                                coverWelcome,
                            ],
                            checklists: [
                                {
                                    id: "demo-cl-1",
                                    title: "Try these interactive actions",
                                    creationDate: now - 28 * DAY_MS,
                                    todos: [
                                        { id: "demo-t-1", completed: true, content: "Open a card to see rich Markdown, checklists, and attachments" },
                                        { id: "demo-t-2", completed: false, content: "Type '/' on an empty line in the description to try the slash command palette" },
                                        { id: "demo-t-3", completed: false, content: "Drag cards between lists or drag entire lists to reorder them" },
                                        { id: "demo-t-4", completed: false, content: "Open Due Dates (clock icon) or Settings -> Statistics in the top bar" },
                                    ],
                                },
                            ],
                            description: `# Offline-first Kanban, zero accounts

Takma stores everything locally in a single \`Takma.json\` file, with no cloud lock-in, no subscriptions, and instant startup.

You can format notes with **bold**, *italic*, __underline__, ~~strikethrough~~, and <span style="color: #e05a2b">custom text colors</span>, or jump directly to other cards using Takma links like takma://${tourBoardId}/${cardTipsId}.

<details open>
<summary>Collapsible summary section (try clicking to fold!)</summary>

Collapsible sections keep long cards tidy. You can nest lists, code snippets, or tables inside them:

- [x] Rich WYSIWYG Markdown editor (Tiptap) + raw Markdown switcher
- [x] Searchable \`/\` slash commands (\`/summary\`, \`/table\`, \`/task\`, \`/code\`)
- [ ] Download the full desktop app for Windows, macOS, or Linux

</details>

| Feature | Desktop App | Web Preview / Demo |
| --- | --- | --- |
| Drag & drop cards and lists | Full persistence | Live in-memory |
| Rich Markdown & slash commands | Full support | Full support |
| Calendar, Search & Statistics | Full support | Full support |
| Local files & video thumbnails | Full disk access | Demo bundled assets |

\`\`\`ts
// Tip: hover any card and press Shift + Click for quick delete (with Undo & Recycle Bin!)
const offlineFirst = true;
\`\`\`

![Inline sample image](${inlineScenery})
`,
                        },
                        {
                            id: cardTipsId,
                            title: "Keyboard shortcuts & power-user tricks",
                            creationDate: now - 25 * DAY_MS,
                            dueDate: null,
                            dueDateIsAllDayEvent: false,
                            complete: false,
                            coverImage: "",
                            labelIds: [lblPersonal],
                            attachments: [],
                            checklists: [],
                            description: `## Handy shortcuts to try right now

- **\`/\` on an empty line**: Opens the searchable slash command palette. Type \`/summary\`, \`/table\`, \`/task\`, \`/h2\`, or \`/code\` and press **Tab** or **Enter**.
- **\`Ctrl + Shift + F\`**: Jump to the global search bar (supports quoted exact phrases like \`"slash commands"\` and shows match context).
- **\`Shift + Click\`** on a card: Quickly moves it to the **Recycle Bin** (with an instant **Undo** toast!).
- **\`Esc\`**: Closes popups, cards, search, or returns to the home screen.
- **Right-click** any board tile, list menu, or card for duplicate, copy/paste, and sorting options.

Jump back to the welcome card: takma://${tourBoardId}/${cardWelcomeId}
`,
                        },
                    ],
                },
                {
                    id: "demo-list-progress",
                    title: "In Progress",
                    creationDate: now - 40 * DAY_MS,
                    cards: [
                        {
                            id: cardReleaseId,
                            title: "Prepare v1.9 release notes & screenshots",
                            creationDate: now - 14 * DAY_MS,
                            dueDate: String(todayAt(16)),
                            dueDateIsAllDayEvent: false,
                            complete: false,
                            coverImage: "",
                            labelIds: [lblUrgent, lblDesign],
                            attachments: [],
                            checklists: [
                                {
                                    id: "demo-cl-2",
                                    title: "Release checklist",
                                    creationDate: now - 12 * DAY_MS,
                                    todos: [
                                        { id: "demo-t-5", completed: true, content: "Capture Settings & Statistics screenshots" },
                                        { id: "demo-t-6", completed: true, content: "Test Linux hidden-directory asset loading" },
                                        { id: "demo-t-7", completed: false, content: "Publish interactive demo on takma.jam54.com" },
                                    ],
                                },
                            ],
                            description: `> Notice how this card's due date dot in the **Due Dates Overview** calendar automatically uses its first label color (red **Priority**)!

Check the **Due Dates** (clock icon) in the top bar to switch between Month, Week, Day, and List views.`,
                        },
                        {
                            id: cardSearchId,
                            title: "Try fuzzy search & label filtering",
                            creationDate: now - 9 * DAY_MS,
                            dueDate: String(todayAt(12) + 4 * DAY_MS),
                            dueDateIsAllDayEvent: true,
                            complete: false,
                            coverImage: "",
                            labelIds: [lblFeature],
                            attachments: [],
                            checklists: [],
                            description: `Use the **Filter** button in the top bar to filter this board by label, due date window, or completion status, or type a keyword in the **Search** bar to see highlighted snippets from card descriptions and checklists.`,
                        },
                        {
                            id: cardOfflineId,
                            title: "Install this PWA for offline mobile access",
                            creationDate: now - 5 * DAY_MS,
                            dueDate: String(todayAt(10) - 1 * DAY_MS),
                            dueDateIsAllDayEvent: true,
                            complete: false,
                            coverImage: "",
                            labelIds: [lblDesign],
                            attachments: [],
                            checklists: [],
                            description: `Install **Takma Web Preview** as a PWA on your phone, upload your \`Takma.json\` once, and open your boards anytime, even in airplane mode!`,
                        },
                    ],
                },
                {
                    id: "demo-list-done",
                    title: "Done",
                    creationDate: now - 38 * DAY_MS,
                    cards: [
                        {
                            id: cardDone1Id,
                            title: "Add Recycle Bin with 30-day recovery & Undo toasts",
                            creationDate: now - 20 * DAY_MS,
                            dueDate: String(todayAt(14) - 3 * DAY_MS),
                            dueDateIsAllDayEvent: false,
                            complete: true,
                            coverImage: "",
                            labelIds: [lblFeature],
                            attachments: [],
                            checklists: [],
                            description: `Deleted boards, lists, cards, checklists, todos, and attachments go to the **Recycle Bin** (found in Settings) so accidental deletes are always one click away from restoration.`,
                        },
                        {
                            id: cardDone2Id,
                            title: "Support 53 display languages with searchable picker",
                            creationDate: now - 16 * DAY_MS,
                            dueDate: null,
                            dueDateIsAllDayEvent: false,
                            complete: true,
                            coverImage: "",
                            labelIds: [lblFeature, lblDesign],
                            attachments: [],
                            checklists: [],
                            description: `Try switching the display language in **Settings** to see the interface update right away.`,
                        },
                    ],
                },
            ],
        },
        {
            id: travelBoardId,
            title: "Weekend Trip to Japan",
            creationDate: now - 24 * DAY_MS,
            lastOpened: now - 2 * HOUR_MS,
            backgroundImagePath: bgTravel,
            favourite: false,
            archived: false,
            labels: [
                { id: lblTripBooking, color: "#0ea5e9", title: "Booking", titleColor: "#ffffff" },
                { id: lblTripSight, color: "#10b981", title: "Sights", titleColor: "#ffffff" },
                { id: lblTripFood, color: "#f59e0b", title: "Food", titleColor: "#111111" },
            ],
            lists: [
                {
                    id: "demo-list-packing",
                    title: "Packing List",
                    creationDate: now - 24 * DAY_MS,
                    cards: [
                        {
                            id: "demo-card-pack",
                            title: "Carry-on essentials",
                            creationDate: now - 22 * DAY_MS,
                            dueDate: String(todayAt(9) + 6 * DAY_MS),
                            dueDateIsAllDayEvent: true,
                            complete: false,
                            coverImage: "",
                            labelIds: [lblTripBooking],
                            attachments: [],
                            checklists: [
                                {
                                    id: "demo-cl-pack",
                                    title: "Documents & Tech",
                                    creationDate: now - 22 * DAY_MS,
                                    todos: [
                                        { id: "demo-tp-1", completed: true, content: "Passport & JR Pass voucher" },
                                        { id: "demo-tp-2", completed: true, content: "Universal power adapter + power bank" },
                                        { id: "demo-tp-3", completed: false, content: "Download offline maps & eSIM QR code" },
                                        { id: "demo-tp-4", completed: false, content: "Comfortable walking shoes" },
                                    ],
                                },
                            ],
                            description: "Everything that stays in the backpack during the flight.",
                        },
                    ],
                },
                {
                    id: "demo-list-places",
                    title: "Places to Visit",
                    creationDate: now - 21 * DAY_MS,
                    cards: [
                        {
                            id: "demo-card-kyoto",
                            title: "Fushimi Inari & Arashiyama Bamboo Grove",
                            creationDate: now - 19 * DAY_MS,
                            dueDate: String(todayAt(7) + 8 * DAY_MS),
                            dueDateIsAllDayEvent: false,
                            complete: false,
                            coverImage: inlineScenery,
                            labelIds: [lblTripSight],
                            attachments: [],
                            checklists: [],
                            description: `Go early (~07:00) to beat the crowds and catch the morning light through the torii gates.\n\n![Scenery](${inlineScenery})`,
                        },
                        {
                            id: "demo-card-ramen",
                            title: "Late-night ramen & matcha spots",
                            creationDate: now - 18 * DAY_MS,
                            dueDate: null,
                            dueDateIsAllDayEvent: false,
                            complete: false,
                            coverImage: "",
                            labelIds: [lblTripFood],
                            attachments: [],
                            checklists: [],
                            description: `- Ichiran (classic tonkotsu)\n- Uji matcha soft serve near Byodoin\n- Nishiki Market street food walk`,
                        },
                    ],
                },
            ],
        },
        {
            id: archiveBoardId,
            title: "2025 Archive",
            creationDate: now - 180 * DAY_MS,
            lastOpened: now - 60 * DAY_MS,
            backgroundImagePath: bgArchive,
            favourite: false,
            archived: true,
            labels: [],
            lists: [
                {
                    id: "demo-list-arch",
                    title: "Completed Goals",
                    creationDate: now - 180 * DAY_MS,
                    cards: [
                        {
                            id: "demo-card-arch-1",
                            title: "Learn Rust & ship first Tauri v2 desktop app",
                            creationDate: now - 175 * DAY_MS,
                            dueDate: null,
                            dueDateIsAllDayEvent: false,
                            complete: true,
                            coverImage: "",
                            labelIds: [],
                            attachments: [],
                            checklists: [],
                            description: "Archived boards stay tucked under **Show archived boards** on the home screen until you need them again.",
                        },
                    ],
                },
            ],
        },
    ];

    // Spread historical activity timestamps across the last few weeks so Settings -> Statistics
    // renders a lively activity heatmap out of the box.
    const deletedActivityTimestamps = [35, 31, 27, 23, 19, 15, 11, 8, 6, 4, 2, 1].map(
        daysAgo => now - daysAgo * DAY_MS
    );

    return {
        _darkTheme: window.matchMedia("(prefers-color-scheme: dark)").matches,
        _cardsFullscreen: false,
        _totalBoardsCreated: 5,
        _totalListsCreated: 12,
        _totalCardsCreated: 24,
        _sortBoardsFunctionName: "sortByMostRecentlyOpened",
        _displayLanguage: localStorage.getItem("displayLanguage") ?? "en",
        _onboardingCompleted: true,
        _easterEggBoardAdded: true,
        _showLabelsText: true,
        _accentColor: "",
        _firstDayOfWeek: 1,
        _use24HourFormat: true,
        _showDueDateTimeOnCards: true,
        _dueDatesOverviewCalendarView: true,
        _dueDatesOverviewCalendarMode: "dayGridMonth",
        _listWidth: 17.25,
        _listFontSize: 100,
        _deletedActivityTimestamps: deletedActivityTimestamps,
        _deletedChecklistsCount: 1,
        _deletedTodosCount: 5,
        _deletedWordsWritten: 140,
        _trashRetentionDays: 30,
        _trash: [
            {
                id: "demo-trash-card-1",
                type: "card",
                deletedAt: now - 2 * HOUR_MS,
                originalBoardId: tourBoardId,
                originalBoardTitle: "Takma Feature Tour",
                originalListId: "demo-list-progress",
                originalListTitle: "In Progress",
                originalIndex: 2,
                card: {
                    id: "demo-card-trashed-sample",
                    title: "Example deleted card (click Restore to bring it back!)",
                    creationDate: now - 7 * DAY_MS,
                    dueDate: null,
                    dueDateIsAllDayEvent: false,
                    complete: false,
                    coverImage: "",
                    labelIds: [lblPersonal],
                    attachments: [],
                    checklists: [],
                    description: "This card lives in the **Recycle Bin**. You can preview deleted cards, lists, boards, checklists, todos, and attachments before restoring or permanently removing them.",
                },
            },
        ],
        _boards: boards,
    };
}
