<script lang="ts">
    import {fade, slide} from "svelte/transition";
    import {TakmaData} from "../scripts/SaveLoad/TakmaData";
    import {imageExtensions} from "../scripts/TakmaDataFolderIO";
    import {I18n} from "../scripts/I18n/I18n";

    interface Props {
        data: TakmaData;
        displayLanguage: string;
        firstDayOfWeek: number;
        use24HourFormat: boolean;
        onOpenBoard: (boardId: string) => void;
        onOpenCard: (boardId: string, cardId: string) => void;
    }

    let {
        data,
        displayLanguage,
        firstDayOfWeek,
        use24HourFormat,
        onOpenBoard,
        onOpenCard,
    }: Props = $props();

    const pickerLocale = I18n.t("sveltyPicker") as {
        days: string[];
        daysShort: string[];
        daysMin: string[];
        monthsShort: string[];
    };

    // Guard against missing/epoch-0 timestamps from legacy items
    const MIN_VALID_TIMESTAMP = 946684800000; // 2000-01-01T00:00:00Z

    const IMAGE_EXTENSIONS = new Set([
        ...imageExtensions,
        "jxl", "svg", "svgz", "qoi", "tga", "exr", "hdr", "dds", "pcx", "wbmp", "xbm",
        "ppm", "pgm", "pbm", "pnm", "xcf", "kra", "afphoto",
        // Camera RAW formats (beyond raw/nef/arw/cr2/nrw/k25 already in imageExtensions)
        "dng", "cr3", "crw", "orf", "rw2", "pef", "srw", "raf", "3fr", "iiq", "x3f",
        "rwl", "mrw", "sr2", "srf", "erf", "mef", "mos", "dcr", "kdc",
    ]);
    const VIDEO_EXTENSIONS = new Set([
        "mp4", "m4v", "mkv", "webm", "mov", "avi", "wmv", "flv", "f4v",
        "mpg", "mpeg", "mpe", "mpv", "m2v", "m2ts", "mts", "ts", "vob",
        "ogv", "3gp", "3g2", "asf", "rm", "rmvb", "divx", "mxf",
    ]);
    const DOCUMENT_EXTENSIONS = new Set([
        "pdf", "xps", "oxps", "ps", "djvu", "djv",
        "doc", "docx", "docm", "dot", "dotx", "dotm", "rtf", "odt", "fodt", "pages", "wpd", "wps", "abw",
        "xls", "xlsx", "xlsm", "xlsb", "xltx", "xltm", "ods", "fods", "numbers", "csv", "tsv",
        "ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "fodp", "key",
        "odg", "odf",
        "txt", "md", "markdown", "mdown", "mkd", "rst", "adoc", "asciidoc", "org", "tex", "latex", "bib", "log",
        "json", "xml", "yaml", "yml", "toml", "ini", "cfg", "conf",
        "html", "htm", "xhtml", "mhtml", "eml", "msg", "ics", "vcf",
        "epub", "mobi", "azw", "azw3", "fb2", "cbz", "cbr", "chm",
    ]);

    function isValidTimestamp(ts: unknown): ts is number
    {
        return typeof ts === "number" && Number.isFinite(ts) && ts >= MIN_VALID_TIMESTAMP;
    }

    function toLocalDateKey(date: Date): string
    {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, "0");
        const d = String(date.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function classifyAttachment(filePath: string): "images" | "videos" | "documents" | "other"
    {
        const ext = filePath.split(".").pop()?.toLowerCase().trim() ?? "";
        if (IMAGE_EXTENSIONS.has(ext)) return "images";
        if (VIDEO_EXTENSIONS.has(ext)) return "videos";
        if (DOCUMENT_EXTENSIONS.has(ext)) return "documents";
        return "other";
    }

    interface CreatedDayItem {
        kind: "board" | "list" | "card" | "checklist";
        title: string;
        boardId: string;
        boardTitle: string;
        cardId?: string;
        timestamp: number;
    }

    interface HighlightEntry {
        label: string;
        metric: string;
        title: string;
        subtext: string;
        onClick: () => void;
    }

    // Aggregate all workspace statistics in a single pass over TakmaData
    const stats = $derived.by(() => {
        const boards = data.boards;
        const now = Date.now();
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const startOfTodayMs = startOfToday.getTime();

        let activeBoards = 0;
        let archivedBoards = 0;
        let currentLists = 0;
        let currentCards = 0;
        let completedCards = 0;
        let currentChecklists = 0;
        let currentTodos = 0;
        let completedTodos = 0;
        let totalAttachments = 0;
        let currentAllWords = 0;
        let currentCardWords = 0;
        let overdueCards = 0;
        let upcomingDueCards = 0;
        let completedDueCards = 0;
        let earliestTimestamp = Infinity;

        // Card anatomy counters
        let cardsWithDescription = 0;
        let cardsWithLabels = 0;
        let cardsWithChecklists = 0;
        let cardsWithDueDate = 0;
        let cardsWithAttachments = 0;
        let cardsWithCoverImage = 0;

        // Attachment type counters
        const attachmentKinds = {images: 0, videos: 0, documents: 0, other: 0};

        // Per-day, per-weekday, per-hour, per-month creation counts & item details
        const countsByDate = new Map<string, number>();
        const itemsByDate = new Map<string, CreatedDayItem[]>();
        const countsByWeekday = new Array<number>(7).fill(0);
        const countsByHour = new Array<number>(24).fill(0);
        const countsByMonth = new Map<string, number>(); // "YYYY-MM"
        const activeYears = new Set<number>();
        const allTimestamps: number[] = [];

        function recordTimestampOnly(ts: unknown): string | null
        {
            if (!isValidTimestamp(ts)) return null;
            if (ts < earliestTimestamp) earliestTimestamp = ts;
            allTimestamps.push(ts);

            const date = new Date(ts);
            const dateKey = toLocalDateKey(date);
            countsByDate.set(dateKey, (countsByDate.get(dateKey) ?? 0) + 1);

            countsByWeekday[date.getDay()]++;
            countsByHour[date.getHours()]++;

            const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
            countsByMonth.set(monthKey, (countsByMonth.get(monthKey) ?? 0) + 1);
            activeYears.add(date.getFullYear());
            return dateKey;
        }

        function recordItem(ts: unknown, item: Omit<CreatedDayItem, "timestamp">)
        {
            const dateKey = recordTimestampOnly(ts);
            if (!dateKey || !isValidTimestamp(ts)) return;

            const dayItems = itemsByDate.get(dateKey);
            const entry: CreatedDayItem = {...item, timestamp: ts};
            if (dayItems) dayItems.push(entry);
            else itemsByDate.set(dateKey, [entry]);
        }

        // Fold in preserved creation timestamps of permanently deleted items
        for (const deletedTs of data.deletedActivityTimestamps ?? [])
        {
            recordTimestampOnly(deletedTs);
        }

        // Also fold in items currently sitting in the recycle bin so historical stats stay continuous
        // without double-counting if an item is later restored or permanently deleted.
        let trashedChecklists = 0;
        let trashedTodos = 0;
        let trashedWords = 0;

        function recordTrashedCard(card: {creationDate: number; title: string; description: string; checklists?: {creationDate: number; title: string; todos?: {content: string}[]}[]})
        {
            recordTimestampOnly(card.creationDate);
            trashedWords += TakmaData.countWords(card.title) + TakmaData.countWords(card.description);
            for (const checklist of card.checklists ?? [])
            {
                recordTimestampOnly(checklist.creationDate);
                trashedChecklists++;
                trashedWords += TakmaData.countWords(checklist.title);
                for (const todo of checklist.todos ?? [])
                {
                    trashedTodos++;
                    trashedWords += TakmaData.countWords(todo.content);
                }
            }
        }

        for (const trashed of data.trash ?? [])
        {
            if (trashed.type === "board")
            {
                recordTimestampOnly(trashed.board.creationDate);
                trashedWords += TakmaData.countWords(trashed.board.title);
                for (const list of trashed.board.lists)
                {
                    recordTimestampOnly(list.creationDate);
                    trashedWords += TakmaData.countWords(list.title);
                    for (const card of list.cards) recordTrashedCard(card);
                }
            }
            else if (trashed.type === "list")
            {
                recordTimestampOnly(trashed.list.creationDate);
                trashedWords += TakmaData.countWords(trashed.list.title);
                for (const card of trashed.list.cards) recordTrashedCard(card);
            }
            else if (trashed.type === "card")
            {
                recordTrashedCard(trashed.card);
            }
            else if (trashed.type === "checklist")
            {
                recordTimestampOnly(trashed.checklist.creationDate);
                trashedChecklists++;
                trashedWords += TakmaData.countWords(trashed.checklist.title);
                for (const todo of trashed.checklist.todos ?? [])
                {
                    trashedTodos++;
                    trashedWords += TakmaData.countWords(todo.content);
                }
            }
            else if (trashed.type === "todo")
            {
                trashedTodos++;
                trashedWords += TakmaData.countWords(trashed.todo.content);
            }
        }

        const boardCardCounts: {id: string; title: string; count: number; archived: boolean}[] = [];
        const labelUsage = new Map<string, {title: string; color: string; titleColor: string; count: number}>();

        let oldestOpenCandidate: {boardId: string; boardTitle: string; cardId: string; cardTitle: string; creationDate: number} | null = null;
        let mostDetailedCandidate: {boardId: string; boardTitle: string; cardId: string; cardTitle: string; words: number} | null = null;
        let mostTodosCandidate: {boardId: string; boardTitle: string; cardId: string; cardTitle: string; total: number; done: number} | null = null;
        let mostNeglectedBoardCandidate: {boardId: string; boardTitle: string; lastOpened: number} | null = null;

        for (const board of boards)
        {
            if (board.archived)
            {
                archivedBoards++;
            }
            else
            {
                activeBoards++;
                if (isValidTimestamp(board.lastOpened))
                {
                    if (!mostNeglectedBoardCandidate || board.lastOpened < mostNeglectedBoardCandidate.lastOpened)
                    {
                        mostNeglectedBoardCandidate = {
                            boardId: board.id,
                            boardTitle: board.title,
                            lastOpened: board.lastOpened,
                        };
                    }
                }
            }

            recordItem(board.creationDate, {
                kind: "board",
                title: board.title,
                boardId: board.id,
                boardTitle: board.title,
            });
            currentAllWords += TakmaData.countWords(board.title);

            const labelMap = new Map(board.labels.map(label => [label.id, label]));
            let cardsInBoard = 0;

            for (const list of board.lists)
            {
                currentLists++;
                currentAllWords += TakmaData.countWords(list.title);
                recordItem(list.creationDate, {
                    kind: "list",
                    title: list.title,
                    boardId: board.id,
                    boardTitle: board.title,
                });

                for (const card of list.cards)
                {
                    currentCards++;
                    cardsInBoard++;
                    if (card.complete) completedCards++;

                    recordItem(card.creationDate, {
                        kind: "card",
                        title: card.title,
                        boardId: board.id,
                        boardTitle: board.title,
                        cardId: card.id,
                    });

                    // Attachments & media types
                    const attachments = card.attachments ?? [];
                    if (attachments.length > 0)
                    {
                        cardsWithAttachments++;
                        totalAttachments += attachments.length;
                        for (const filePath of attachments)
                        {
                            attachmentKinds[classifyAttachment(filePath)]++;
                        }
                    }

                    if (card.coverImage && card.coverImage.trim().length > 0)
                    {
                        cardsWithCoverImage++;
                    }

                    // Card words (title + description + checklist titles + todo item text)
                    const cardDescriptionWords = TakmaData.countWords(card.description);
                    if (cardDescriptionWords > 0) cardsWithDescription++;
                    let cardTotalWords = TakmaData.countWords(card.title) + cardDescriptionWords;

                    // Oldest open card (prefer incomplete cards in active boards)
                    if (!board.archived && !card.complete && isValidTimestamp(card.creationDate))
                    {
                        if (!oldestOpenCandidate || card.creationDate < oldestOpenCandidate.creationDate)
                        {
                            oldestOpenCandidate = {
                                boardId: board.id,
                                boardTitle: board.title,
                                cardId: card.id,
                                cardTitle: card.title,
                                creationDate: card.creationDate,
                            };
                        }
                    }

                    // Due dates breakdown
                    if (card.dueDate !== null && card.dueDate !== "")
                    {
                        const dueMs = Number(card.dueDate);
                        if (Number.isFinite(dueMs) && dueMs > 0)
                        {
                            cardsWithDueDate++;
                            if (card.complete)
                            {
                                completedDueCards++;
                            }
                            else
                            {
                                const isOverdue = card.dueDateIsAllDayEvent
                                    ? dueMs < startOfTodayMs
                                    : dueMs < now;
                                if (isOverdue) overdueCards++;
                                else upcomingDueCards++;
                            }
                        }
                    }

                    // Checklists & todos
                    const checklists = card.checklists ?? [];
                    if (checklists.length > 0) cardsWithChecklists++;

                    let cardTodosTotal = 0;
                    let cardTodosDone = 0;
                    for (const checklist of checklists)
                    {
                        currentChecklists++;
                        cardTotalWords += TakmaData.countWords(checklist.title);
                        recordItem(checklist.creationDate, {
                            kind: "checklist",
                            title: checklist.title || card.title,
                            boardId: board.id,
                            boardTitle: board.title,
                            cardId: card.id,
                        });
                        for (const todo of checklist.todos ?? [])
                        {
                            currentTodos++;
                            cardTodosTotal++;
                            cardTotalWords += TakmaData.countWords(todo.content);
                            if (todo.completed)
                            {
                                completedTodos++;
                                cardTodosDone++;
                            }
                        }
                    }

                    currentCardWords += cardTotalWords;
                    currentAllWords += cardTotalWords;
                    if (cardTotalWords > 0 && (!mostDetailedCandidate || cardTotalWords > mostDetailedCandidate.words))
                    {
                        mostDetailedCandidate = {
                            boardId: board.id,
                            boardTitle: board.title,
                            cardId: card.id,
                            cardTitle: card.title,
                            words: cardTotalWords,
                        };
                    }

                    if (cardTodosTotal > 0 && (!mostTodosCandidate || cardTodosTotal > mostTodosCandidate.total))
                    {
                        mostTodosCandidate = {
                            boardId: board.id,
                            boardTitle: board.title,
                            cardId: card.id,
                            cardTitle: card.title,
                            total: cardTodosTotal,
                            done: cardTodosDone,
                        };
                    }

                    // Label usage (merge labels with identical title & color across boards)
                    const labelIds = card.labelIds ?? [];
                    if (labelIds.length > 0) cardsWithLabels++;
                    for (const labelId of labelIds)
                    {
                        const label = labelMap.get(labelId);
                        if (!label) continue;
                        // Legacy labels in older savefiles may omit `title` and `titleColor`
                        const labelTitle = label.title ?? "";
                        const key = `${labelTitle.trim().toLowerCase()}|${label.color.toLowerCase()}`;
                        const existing = labelUsage.get(key);
                        if (existing)
                        {
                            existing.count++;
                        }
                        else
                        {
                            labelUsage.set(key, {
                                title: labelTitle,
                                color: label.color,
                                titleColor: label.titleColor ?? "#ffffff",
                                count: 1,
                            });
                        }
                    }
                }
            }

            if (cardsInBoard > 0)
            {
                boardCardCounts.push({
                    id: board.id,
                    title: board.title,
                    count: cardsInBoard,
                    archived: board.archived,
                });
            }
        }

        // Compute current active streak (counting back from today, or yesterday if nothing created yet today)
        let currentStreak = 0;
        const streakCursor = new Date(startOfToday);
        if (!countsByDate.has(toLocalDateKey(streakCursor)))
        {
            streakCursor.setDate(streakCursor.getDate() - 1);
        }
        while (countsByDate.has(toLocalDateKey(streakCursor)))
        {
            currentStreak++;
            streakCursor.setDate(streakCursor.getDate() - 1);
        }

        // Board, list, card, checklist, and todo lifecycle counts
        const deletedBoards = Math.max(0, data.totalBoardsCreated - (activeBoards + archivedBoards));
        const deletedLists = Math.max(0, data.totalListsCreated - currentLists);
        const openCards = Math.max(0, currentCards - completedCards);
        const deletedCards = Math.max(0, data.totalCardsCreated - currentCards);
        const lifecycleTotal = Math.max(data.totalCardsCreated, currentCards);

        const deletedChecklists = (data.deletedChecklistsCount ?? 0) + trashedChecklists;
        const totalChecklists = currentChecklists + deletedChecklists;

        const openTodos = Math.max(0, currentTodos - completedTodos);
        const deletedTodos = (data.deletedTodosCount ?? 0) + trashedTodos;
        const todoLifecycleTotal = currentTodos + deletedTodos;

        // Cumulative growth curve (sampled up to 48 evenly spaced points from first item to today)
        allTimestamps.sort((a, b) => a - b);
        const growthPoints: {x: number; y: number; count: number; date: Date}[] = [];
        if (allTimestamps.length >= 2)
        {
            const startMs = allTimestamps[0];
            const endMs = Math.max(now, allTimestamps[allTimestamps.length - 1]);
            const spanMs = Math.max(1, endMs - startMs);
            const steps = 40;
            const totalItems = allTimestamps.length;
            let pointer = 0;

            for (let i = 0; i <= steps; i++)
            {
                const sampleMs = startMs + (spanMs * i) / steps;
                while (pointer < totalItems && allTimestamps[pointer] <= sampleMs)
                {
                    pointer++;
                }
                growthPoints.push({
                    x: (i / steps) * 400,
                    y: 96 - (pointer / totalItems) * 88,
                    count: pointer,
                    date: new Date(sampleMs),
                });
            }
        }

        const growthLinePoints = growthPoints.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
        const growthAreaPoints = growthPoints.length > 0
            ? `0,100 ${growthLinePoints} 400,100`
            : "";

        boardCardCounts.sort((a, b) => b.count - a.count);
        const topBoards = boardCardCounts.slice(0, 5);
        const topLabels = Array.from(labelUsage.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 10);

        const yearsList = Array.from(activeYears).sort((a, b) => b - a);
        const hasEarliest = earliestTimestamp !== Infinity;
        const daysSinceStart = hasEarliest
            ? Math.max(1, Math.floor((now - earliestTimestamp) / (1000 * 60 * 60 * 24)))
            : 0;

        // Build clickable highlights ("Hall of Fame")
        const highlights: HighlightEntry[] = [];
        if (oldestOpenCandidate)
        {
            const candidate = oldestOpenCandidate;
            const ageDays = Math.max(0, Math.floor((now - candidate.creationDate) / (1000 * 60 * 60 * 24)));
            highlights.push({
                label: I18n.t("oldestOpenCard"),
                metric: `${ageDays} ${I18n.t("days")}`,
                title: candidate.cardTitle,
                subtext: `${candidate.boardTitle} · ${new Date(candidate.creationDate).toLocaleDateString(displayLanguage, {year: "numeric", month: "short", day: "numeric"})}`,
                onClick: () => onOpenCard(candidate.boardId, candidate.cardId),
            });
        }
        if (mostDetailedCandidate)
        {
            const candidate = mostDetailedCandidate;
            highlights.push({
                label: I18n.t("mostDetailedCard"),
                metric: `${candidate.words.toLocaleString(displayLanguage)} ${I18n.t("words")}`,
                title: candidate.cardTitle,
                subtext: candidate.boardTitle,
                onClick: () => onOpenCard(candidate.boardId, candidate.cardId),
            });
        }
        if (mostTodosCandidate)
        {
            const candidate = mostTodosCandidate;
            highlights.push({
                label: I18n.t("mostTodosCard"),
                metric: `${candidate.done}/${candidate.total}`,
                title: candidate.cardTitle,
                subtext: candidate.boardTitle,
                onClick: () => onOpenCard(candidate.boardId, candidate.cardId),
            });
        }
        if (mostNeglectedBoardCandidate)
        {
            const candidate = mostNeglectedBoardCandidate;
            const daysAgo = Math.max(0, Math.floor((now - candidate.lastOpened) / (1000 * 60 * 60 * 24)));
            highlights.push({
                label: I18n.t("mostNeglectedBoard"),
                metric: `${daysAgo} ${I18n.t("days")}`,
                title: candidate.boardTitle,
                subtext: `${I18n.t("lastOpened")}: ${new Date(candidate.lastOpened).toLocaleDateString(displayLanguage, {year: "numeric", month: "short", day: "numeric"})}`,
                onClick: () => onOpenBoard(candidate.boardId),
            });
        }

        // Last 12 months trend
        const monthlyTrend: {key: string; label: string; fullLabel: string; count: number}[] = [];
        const today = new Date();
        for (let i = 11; i >= 0; i--)
        {
            const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
            monthlyTrend.push({
                key,
                label: pickerLocale.monthsShort[d.getMonth()],
                fullLabel: d.toLocaleDateString(displayLanguage, {month: "long", year: "numeric"}),
                count: countsByMonth.get(key) ?? 0,
            });
        }

        const totalBoardsCount = boards.length;
        const pct = (part: number) => (currentCards > 0 ? Math.round((part / currentCards) * 100) : 0);

        const anatomyMetrics = [
            {label: I18n.t("withDescription"), count: cardsWithDescription, percent: pct(cardsWithDescription)},
            {label: I18n.t("withLabels"), count: cardsWithLabels, percent: pct(cardsWithLabels)},
            {label: I18n.t("withChecklists"), count: cardsWithChecklists, percent: pct(cardsWithChecklists)},
            {label: I18n.t("withDueDate"), count: cardsWithDueDate, percent: pct(cardsWithDueDate)},
            {label: I18n.t("withAttachments"), count: cardsWithAttachments, percent: pct(cardsWithAttachments)},
            {label: I18n.t("withCoverImage"), count: cardsWithCoverImage, percent: pct(cardsWithCoverImage)},
        ];

        const mediaBreakdown = [
            {label: I18n.t("images"), count: attachmentKinds.images},
            {label: I18n.t("videos"), count: attachmentKinds.videos},
            {label: I18n.t("documents"), count: attachmentKinds.documents},
            {label: I18n.t("other"), count: attachmentKinds.other},
            {label: I18n.t("coverImages"), count: cardsWithCoverImage},
        ].filter(item => item.count > 0);
        const maxMediaCount = Math.max(1, ...mediaBreakdown.map(m => m.count));

        return {
            activeBoards,
            archivedBoards,
            deletedBoards,
            currentLists,
            deletedLists,
            currentCards,
            openCards,
            completedCards,
            deletedCards,
            lifecycleTotal,
            currentChecklists,
            deletedChecklists,
            totalChecklists,
            openTodos,
            completedTodos,
            deletedTodos,
            todoLifecycleTotal,
            totalAttachments,
            totalWords: currentAllWords + (data.deletedWordsWritten ?? 0) + trashedWords,
            cardsWithCoverImage,
            avgCardsPerBoard: totalBoardsCount > 0 ? (currentCards / totalBoardsCount).toFixed(1) : "0",
            avgCardsPerList: currentLists > 0 ? (currentCards / currentLists).toFixed(1) : "0",
            avgWordsPerCard: currentCards > 0 ? Math.round(currentCardWords / currentCards).toLocaleString(displayLanguage) : "0",
            anatomyMetrics,
            mediaBreakdown,
            maxMediaCount,
            overdueCards,
            upcomingDueCards,
            completedDueCards,
            hasDueDates: overdueCards + upcomingDueCards + completedDueCards > 0,
            earliestDate: hasEarliest ? new Date(earliestTimestamp) : null,
            daysSinceStart,
            currentStreak,
            countsByDate,
            itemsByDate,
            countsByWeekday,
            countsByHour,
            monthlyTrend,
            maxMonthlyCount: Math.max(1, ...monthlyTrend.map(m => m.count)),
            totalRecordedItems: allTimestamps.length,
            growthPoints,
            growthLinePoints,
            growthAreaPoints,
            yearsList,
            topBoards,
            maxBoardCards: topBoards[0]?.count ?? 1,
            topLabels,
            highlights,
        };
    });

    // Heatmap period selector ("last12" or a specific year like "2025") and clicked day inspector
    let selectedHeatmapPeriod = $state<string>("last12");
    let selectedHeatmapDateKey = $state<string | null>(null);

    // Cumulative growth chart hover scrubbing
    let hoveredGrowthIndex = $state<number | null>(null);
    const hoveredGrowthPoint = $derived(
        hoveredGrowthIndex !== null ? (stats.growthPoints[hoveredGrowthIndex] ?? null) : null
    );

    function handleGrowthMouseMove(e: MouseEvent)
    {
        if (stats.growthPoints.length < 2) return;
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        hoveredGrowthIndex = Math.round(ratio * (stats.growthPoints.length - 1));
    }

    interface HeatmapCell {
        dateKey: string;
        count: number;
        level: number;
        inRange: boolean;
        tooltip: string;
    }

    const heatmap = $derived.by(() => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        let rangeStart: Date;
        let rangeEnd: Date;

        if (selectedHeatmapPeriod === "last12")
        {
            rangeEnd = new Date(today);
            rangeStart = new Date(today);
            rangeStart.setDate(rangeStart.getDate() - 364);
        }
        else
        {
            const year = parseInt(selectedHeatmapPeriod, 10);
            rangeStart = new Date(year, 0, 1);
            rangeEnd = new Date(year, 11, 31);
        }

        // Align grid start back to the user's configured firstDayOfWeek
        const gridStart = new Date(rangeStart);
        const offsetFromFirstDay = (gridStart.getDay() - firstDayOfWeek + 7) % 7;
        gridStart.setDate(gridStart.getDate() - offsetFromFirstDay);

        // Align grid end forward to complete the last 7-day column
        const gridEnd = new Date(rangeEnd);
        const endOffset = (6 - ((gridEnd.getDay() - firstDayOfWeek + 7) % 7));
        gridEnd.setDate(gridEnd.getDate() + endOffset);

        const rawWeeks: {date: Date; dateKey: string; count: number; inRange: boolean}[][] = [];
        let maxInPeriod = 0;
        let totalInPeriod = 0;
        let busiestDate: Date | null = null;
        let busiestCount = 0;
        let longestStreak = 0;
        let runningStreak = 0;

        const cursor = new Date(gridStart);
        while (cursor <= gridEnd)
        {
            const week: {date: Date; dateKey: string; count: number; inRange: boolean}[] = [];
            for (let row = 0; row < 7; row++)
            {
                const cellDate = new Date(cursor);
                const inRange = cellDate >= rangeStart && cellDate <= rangeEnd;
                const dateKey = toLocalDateKey(cellDate);
                const count = inRange ? (stats.countsByDate.get(dateKey) ?? 0) : 0;

                if (inRange)
                {
                    totalInPeriod += count;
                    if (count > maxInPeriod) maxInPeriod = count;
                    if (count > busiestCount)
                    {
                        busiestCount = count;
                        busiestDate = cellDate;
                    }
                    if (count > 0)
                    {
                        runningStreak++;
                        if (runningStreak > longestStreak) longestStreak = runningStreak;
                    }
                    else
                    {
                        runningStreak = 0;
                    }
                }

                week.push({date: cellDate, dateKey, count, inRange});
                cursor.setDate(cursor.getDate() + 1);
            }
            rawWeeks.push(week);
        }

        // Compute intensity level (0..4) using a minimum scale floor of 4 so single items look light
        const scaleMax = Math.max(maxInPeriod, 4);
        const weeks: HeatmapCell[][] = rawWeeks.map(week =>
            week.map(cell => {
                let level = 0;
                if (cell.inRange && cell.count > 0)
                {
                    const ratio = cell.count / scaleMax;
                    if (ratio <= 0.25) level = 1;
                    else if (ratio <= 0.5) level = 2;
                    else if (ratio <= 0.75) level = 3;
                    else level = 4;
                }
                const formattedDate = cell.date.toLocaleDateString(displayLanguage, {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                });
                return {
                    dateKey: cell.dateKey,
                    count: cell.count,
                    level,
                    inRange: cell.inRange,
                    tooltip: cell.inRange ? `${formattedDate}: ${cell.count}` : "",
                };
            })
        );

        // Month labels placed above the first column where each month begins
        const monthLabels: {colIndex: number; label: string}[] = [];
        let lastMonth = -1;
        let lastLabelCol = -3;
        rawWeeks.forEach((week, colIndex) => {
            const firstInRangeDay = week.find(d => d.inRange);
            if (!firstInRangeDay) return;
            const month = firstInRangeDay.date.getMonth();
            if (month !== lastMonth)
            {
                if (colIndex - lastLabelCol >= 3)
                {
                    monthLabels.push({
                        colIndex,
                        label: pickerLocale.monthsShort[month],
                    });
                    lastLabelCol = colIndex;
                }
                lastMonth = month;
            }
        });

        const weekdayRowLabels = Array.from({length: 7}, (_, row) => {
            const dayIndex = (firstDayOfWeek + row) % 7;
            return row % 2 === 1 ? pickerLocale.daysMin[dayIndex] : "";
        });

        return {
            weeks,
            monthLabels,
            weekdayRowLabels,
            totalInPeriod,
            busiestDate,
            busiestCount,
            longestStreak,
        };
    });

    const selectedDayDetails = $derived.by(() => {
        if (!selectedHeatmapDateKey) return null;
        const [y, m, d] = selectedHeatmapDateKey.split("-").map(Number);
        const dateObj = new Date(y, m - 1, d);
        const formattedDate = dateObj.toLocaleDateString(displayLanguage, {
            weekday: "short",
            year: "numeric",
            month: "short",
            day: "numeric",
        });
        const items = [...(stats.itemsByDate.get(selectedHeatmapDateKey) ?? [])].sort(
            (a, b) => a.timestamp - b.timestamp
        );
        const totalCount = stats.countsByDate.get(selectedHeatmapDateKey) ?? items.length;
        const deletedCount = Math.max(0, totalCount - items.length);
        return {formattedDate, items, totalCount, deletedCount};
    });

    function formatItemKind(kind: CreatedDayItem["kind"]): string
    {
        switch (kind)
        {
            case "board": return I18n.t("board");
            case "list": return I18n.t("list");
            case "card": return I18n.t("card");
            case "checklist": return I18n.t("checklist");
        }
    }

    function formatTimeOfDay(timestamp: number): string
    {
        return new Date(timestamp).toLocaleTimeString(displayLanguage, {
            hour: "numeric",
            minute: "2-digit",
            hourCycle: use24HourFormat ? "h23" : "h12",
        });
    }

    // Day-of-week bars ordered by firstDayOfWeek
    const weekdayBars = $derived.by(() => {
        const ordered = Array.from({length: 7}, (_, idx) => {
            const dayIndex = (firstDayOfWeek + idx) % 7;
            return {
                dayIndex,
                label: pickerLocale.daysShort[dayIndex],
                fullLabel: pickerLocale.days[dayIndex],
                count: stats.countsByWeekday[dayIndex],
            };
        });
        const max = Math.max(1, ...ordered.map(d => d.count));
        return ordered.map(d => ({
            ...d,
            heightPercent: d.count > 0 ? Math.max(6, (d.count / max) * 100) : 0,
            isPeak: d.count > 0 && d.count === max,
        }));
    });

    // Time-of-day bars (24 hourly buckets)
    function formatHour(hour: number): string
    {
        if (use24HourFormat)
        {
            return `${String(hour).padStart(2, "0")}:00`;
        }
        const suffix = hour < 12 ? "AM" : "PM";
        const h12 = hour % 12 === 0 ? 12 : hour % 12;
        return `${h12} ${suffix}`;
    }

    const hourBars = $derived.by(() => {
        const max = Math.max(1, ...stats.countsByHour);
        return stats.countsByHour.map((count, hour) => ({
            hour,
            label: formatHour(hour),
            count,
            heightPercent: count > 0 ? Math.max(6, (count / max) * 100) : 0,
            isPeak: count > 0 && count === max,
        }));
    });

    const peakHourLabel = $derived.by(() => {
        const peak = hourBars.find(h => h.isPeak);
        return peak ? peak.label : "";
    });

    const peakWeekdayLabel = $derived.by(() => {
        const peak = weekdayBars.find(d => d.isPeak);
        return peak ? peak.fullLabel : "";
    });

    function formatNonZeroBreakdown(parts: {count: number; label: string}[]): string
    {
        return parts
            .filter(part => part.count > 0)
            .map(part => `${part.count.toLocaleString(displayLanguage)} ${part.label.toLowerCase()}`)
            .join(" · ");
    }

    const boardsBreakdown = $derived(formatNonZeroBreakdown([
        {count: stats.activeBoards, label: I18n.t("active")},
        {count: stats.archivedBoards, label: I18n.t("archived")},
        {count: stats.deletedBoards, label: I18n.t("deleted")},
    ]));

    const listsBreakdown = $derived(formatNonZeroBreakdown([
        {count: stats.currentLists, label: I18n.t("active")},
        {count: stats.deletedLists, label: I18n.t("deleted")},
    ]));

    const cardsBreakdown = $derived(formatNonZeroBreakdown([
        {count: stats.openCards, label: I18n.t("open")},
        {count: stats.completedCards, label: I18n.t("completed")},
        {count: stats.deletedCards, label: I18n.t("deleted")},
    ]));

    const checklistsBreakdown = $derived(formatNonZeroBreakdown([
        {count: stats.currentChecklists, label: I18n.t("active")},
        {count: stats.deletedChecklists, label: I18n.t("deleted")},
    ]));
</script>

<div class="statsRoot">
    <!-- Overview Counters -->
    <div class="statsGrid">
        <div class="statCard">
            <span class="statNumber">{data.totalBoardsCreated.toLocaleString(displayLanguage)}</span>
            <span class="statLabel">{I18n.t("totalBoardsCreated")}</span>
            {#if boardsBreakdown}
                <span class="statSub">{boardsBreakdown}</span>
            {/if}
        </div>
        <div class="statCard">
            <span class="statNumber">{data.totalListsCreated.toLocaleString(displayLanguage)}</span>
            <span class="statLabel">{I18n.t("totalListsCreated")}</span>
            {#if listsBreakdown}
                <span class="statSub">{listsBreakdown}</span>
            {/if}
        </div>
        <div class="statCard">
            <span class="statNumber">{data.totalCardsCreated.toLocaleString(displayLanguage)}</span>
            <span class="statLabel">{I18n.t("totalCardsCreated")}</span>
            {#if cardsBreakdown}
                <span class="statSub">{cardsBreakdown}</span>
            {/if}
        </div>
        <div class="statCard">
            <span class="statNumber">{stats.totalChecklists.toLocaleString(displayLanguage)}</span>
            <span class="statLabel">{I18n.t("checklists")}</span>
            {#if checklistsBreakdown}
                <span class="statSub">{checklistsBreakdown}</span>
            {/if}
        </div>
        <div class="statCard">
            <span class="statNumber">{stats.totalWords.toLocaleString(displayLanguage)}</span>
            <span class="statLabel">{I18n.t("wordsWritten")}</span>
            {#if stats.totalAttachments > 0}
                <span class="statSub">{stats.totalAttachments.toLocaleString(displayLanguage)} {I18n.t("attachments").toLowerCase()}</span>
            {/if}
        </div>
        <div class="statCard">
            <span class="statNumber statDateValue">
                {#if stats.earliestDate}
                    {stats.earliestDate.toLocaleDateString(displayLanguage, {year: "numeric", month: "short", day: "numeric"})}
                {:else}
                    —
                {/if}
            </span>
            <span class="statLabel">{I18n.t("usingTakmaSince")}</span>
            <span class="statSub">
                {#if stats.earliestDate}
                    {stats.daysSinceStart.toLocaleString(displayLanguage)} {I18n.t("days")}
                {:else}
                    {I18n.t("noDataYet")}
                {/if}
            </span>
        </div>
    </div>

    <!-- Card Lifecycle, Todo Lifecycle & Due Dates Snapshot -->
    {#if stats.lifecycleTotal > 0 || stats.todoLifecycleTotal > 0 || stats.hasDueDates}
        <div class="statPanel">
            {#if stats.lifecycleTotal > 0}
                <div class="lifecycleSection">
                    <div class="progressHeader">
                        <span class="panelTitle">{I18n.t("cardLifecycle")}</span>
                        <span class="panelMeta">{stats.lifecycleTotal.toLocaleString(displayLanguage)} {I18n.t("cards").toLowerCase()}</span>
                    </div>
                    <div class="stackedBarTrack">
                        {#if stats.openCards > 0}
                            <div class="stackedSegment openSegment"
                                 style="width: {(stats.openCards / stats.lifecycleTotal) * 100}%"
                                 title="{I18n.t('open')}: {stats.openCards}"
                            ></div>
                        {/if}
                        {#if stats.completedCards > 0}
                            <div class="stackedSegment completedSegment"
                                 style="width: {(stats.completedCards / stats.lifecycleTotal) * 100}%"
                                 title="{I18n.t('completed')}: {stats.completedCards}"
                            ></div>
                        {/if}
                        {#if stats.deletedCards > 0}
                            <div class="stackedSegment clearedSegment"
                                 style="width: {(stats.deletedCards / stats.lifecycleTotal) * 100}%"
                                 title="{I18n.t('deleted')}: {stats.deletedCards}"
                            ></div>
                        {/if}
                    </div>
                    <div class="lifecycleLegend">
                        {#if stats.openCards > 0}
                            <span class="legendItem">
                                <span class="legendDot openSegment"></span>
                                {I18n.t("open")}: <strong>{stats.openCards.toLocaleString(displayLanguage)}</strong>
                            </span>
                        {/if}
                        {#if stats.completedCards > 0}
                            <span class="legendItem">
                                <span class="legendDot completedSegment"></span>
                                {I18n.t("completed")}: <strong>{stats.completedCards.toLocaleString(displayLanguage)}</strong>
                            </span>
                        {/if}
                        {#if stats.deletedCards > 0}
                            <span class="legendItem">
                                <span class="legendDot clearedSegment"></span>
                                {I18n.t("deleted")}: <strong>{stats.deletedCards.toLocaleString(displayLanguage)}</strong>
                            </span>
                        {/if}
                    </div>
                </div>
            {/if}

            {#if stats.todoLifecycleTotal > 0}
                <div class="lifecycleSection" class:withTopDivider={stats.lifecycleTotal > 0}>
                    <div class="progressHeader">
                        <span class="panelTitle">{I18n.t("todoLifecycle")}</span>
                        <span class="panelMeta">{stats.todoLifecycleTotal.toLocaleString(displayLanguage)} {I18n.t("todos").toLowerCase()}</span>
                    </div>
                    <div class="stackedBarTrack">
                        {#if stats.openTodos > 0}
                            <div class="stackedSegment openSegment"
                                 style="width: {(stats.openTodos / stats.todoLifecycleTotal) * 100}%"
                                 title="{I18n.t('open')}: {stats.openTodos}"
                            ></div>
                        {/if}
                        {#if stats.completedTodos > 0}
                            <div class="stackedSegment completedSegment"
                                 style="width: {(stats.completedTodos / stats.todoLifecycleTotal) * 100}%"
                                 title="{I18n.t('completed')}: {stats.completedTodos}"
                            ></div>
                        {/if}
                        {#if stats.deletedTodos > 0}
                            <div class="stackedSegment clearedSegment"
                                 style="width: {(stats.deletedTodos / stats.todoLifecycleTotal) * 100}%"
                                 title="{I18n.t('deleted')}: {stats.deletedTodos}"
                            ></div>
                        {/if}
                    </div>
                    <div class="lifecycleLegend">
                        {#if stats.openTodos > 0}
                            <span class="legendItem">
                                <span class="legendDot openSegment"></span>
                                {I18n.t("open")}: <strong>{stats.openTodos.toLocaleString(displayLanguage)}</strong>
                            </span>
                        {/if}
                        {#if stats.completedTodos > 0}
                            <span class="legendItem">
                                <span class="legendDot completedSegment"></span>
                                {I18n.t("completed")}: <strong>{stats.completedTodos.toLocaleString(displayLanguage)}</strong>
                            </span>
                        {/if}
                        {#if stats.deletedTodos > 0}
                            <span class="legendItem">
                                <span class="legendDot clearedSegment"></span>
                                {I18n.t("deleted")}: <strong>{stats.deletedTodos.toLocaleString(displayLanguage)}</strong>
                            </span>
                        {/if}
                    </div>
                </div>
            {/if}

            {#if stats.hasDueDates}
                <div class="dueSnapshotRow" class:withTopDivider={stats.lifecycleTotal > 0 || stats.todoLifecycleTotal > 0}>
                    <span class="panelSubTitle">{I18n.t("dueDatesOverview")}</span>
                    <div class="duePills">
                        {#if stats.overdueCards > 0}
                            <span class="duePill overduePill">{stats.overdueCards} {I18n.t("overdue")}</span>
                        {/if}
                        {#if stats.upcomingDueCards > 0}
                            <span class="duePill upcomingPill">{stats.upcomingDueCards} {I18n.t("upcoming")}</span>
                        {/if}
                        {#if stats.completedDueCards > 0}
                            <span class="duePill completedPill">{stats.completedDueCards} {I18n.t("completed")}</span>
                        {/if}
                    </div>
                </div>
            {/if}
        </div>
    {/if}

    <!-- Activity Subsection -->
    <div class="subsectionHeader">
        <h3 class="subsectionTitle">{I18n.t("activity")}</h3>
        <span class="subsectionDescription">{I18n.t("activityDescription")}</span>
    </div>

    <!-- Activity Heatmap (with clickable day inspector) -->
    <div class="statPanel">
        <div class="panelHeaderRow">
            <div class="panelTitleGroup">
                <span class="panelTitle">{I18n.t("activityHeatmap")}</span>
                <span class="panelHint">{I18n.t("clickDayToInspect")}</span>
            </div>
            <div class="yearPills">
                <button class="yearPill"
                        class:active={selectedHeatmapPeriod === "last12"}
                        onclick={() => { selectedHeatmapPeriod = "last12"; selectedHeatmapDateKey = null; }}
                >
                    {I18n.t("last12Months")}
                </button>
                {#each stats.yearsList as year}
                    <button class="yearPill"
                            class:active={selectedHeatmapPeriod === String(year)}
                            onclick={() => { selectedHeatmapPeriod = String(year); selectedHeatmapDateKey = null; }}
                    >
                        {year}
                    </button>
                {/each}
            </div>
        </div>

        <div class="heatmapScroll">
            <div class="heatmapContainer">
                <div class="heatmapMonthsRow" style="--cols: {heatmap.weeks.length}">
                    <span class="heatmapAxisSpacer"></span>
                    <div class="heatmapMonthsTrack">
                        {#each heatmap.monthLabels as month}
                            <span class="heatmapMonthLabel" style="grid-column-start: {month.colIndex + 1}">{month.label}</span>
                        {/each}
                    </div>
                </div>

                <div class="heatmapBody">
                    <div class="heatmapWeekdayLabels">
                        {#each heatmap.weekdayRowLabels as dayLabel}
                            <span>{dayLabel}</span>
                        {/each}
                    </div>
                    <div class="heatmapGrid" style="--cols: {heatmap.weeks.length}">
                        {#each heatmap.weeks as week}
                            <div class="heatmapCol">
                                {#each week as cell}
                                    {#if cell.inRange}
                                        <button class="heatmapCell level-{cell.level}"
                                                class:selectedCell={selectedHeatmapDateKey === cell.dateKey}
                                                title={cell.tooltip}
                                                onclick={() => selectedHeatmapDateKey = selectedHeatmapDateKey === cell.dateKey ? null : cell.dateKey}
                                        ></button>
                                    {:else}
                                        <span class="heatmapCell outOfRange"></span>
                                    {/if}
                                {/each}
                            </div>
                        {/each}
                    </div>
                </div>
            </div>
        </div>

        <div class="heatmapFooter">
            <div class="heatmapMetrics">
                {#if heatmap.busiestDate}
                    <span>
                        {I18n.t("busiestDay")}:
                        <strong>{heatmap.busiestDate.toLocaleDateString(displayLanguage, {month: "short", day: "numeric", year: "numeric"})} ({heatmap.busiestCount})</strong>
                    </span>
                {/if}
                {#if heatmap.longestStreak > 0}
                    <span>
                        {I18n.t("longestStreak")}:
                        <strong>{heatmap.longestStreak} {I18n.t("days")}</strong>
                    </span>
                {/if}
                <span>
                    {I18n.t("currentStreak")}:
                    <strong>{stats.currentStreak} {I18n.t("days")}</strong>
                </span>
            </div>
            <div class="heatmapLegend">
                <span>{I18n.t("less")}</span>
                <span class="heatmapCell level-0"></span>
                <span class="heatmapCell level-1"></span>
                <span class="heatmapCell level-2"></span>
                <span class="heatmapCell level-3"></span>
                <span class="heatmapCell level-4"></span>
                <span>{I18n.t("more")}</span>
            </div>
        </div>

        {#if selectedDayDetails}
            <div class="dayInspector" transition:slide={{duration: 180}}>
                {#key selectedHeatmapDateKey}
                    <div class="dayInspectorBody" in:fade={{duration: 120}}>
                        <div class="dayInspectorHeader">
                            <span class="dayInspectorTitle">
                                {selectedDayDetails.formattedDate} ({selectedDayDetails.totalCount})
                            </span>
                            <button class="dayInspectorClose" onclick={() => selectedHeatmapDateKey = null} aria-label="Close">
                                ×
                            </button>
                        </div>
                        {#if selectedDayDetails.totalCount === 0}
                            <span class="dayInspectorEmpty">{I18n.t("noItemsCreatedOnDay")}</span>
                        {:else}
                            {#if selectedDayDetails.items.length > 0}
                                <div class="dayInspectorList">
                                    {#each selectedDayDetails.items as item}
                                        <button class="dayInspectorItem"
                                                onclick={() => {
                                                    if (item.cardId) onOpenCard(item.boardId, item.cardId);
                                                    else onOpenBoard(item.boardId);
                                                }}
                                        >
                                            <span class="dayItemKind">{formatItemKind(item.kind)}</span>
                                            <span class="dayItemTitle">{item.title}</span>
                                            <span class="dayItemMeta">
                                                {#if item.kind !== "board"}
                                                    {item.boardTitle} ·
                                                {/if}
                                                {formatTimeOfDay(item.timestamp)}
                                            </span>
                                        </button>
                                    {/each}
                                </div>
                            {/if}
                            {#if selectedDayDetails.deletedCount > 0}
                                <span class="dayInspectorEmpty">
                                    {selectedDayDetails.items.length > 0 ? "+" : ""}{selectedDayDetails.deletedCount} {I18n.t("deleted").toLowerCase()}
                                </span>
                            {/if}
                        {/if}
                    </div>
                {/key}
            </div>
        {/if}
    </div>

    <!-- Activity by Day of Week & Time of Day -->
    <div class="twoColGrid">
        <div class="statPanel">
            <div class="panelHeaderRow">
                <span class="panelTitle">{I18n.t("activityByDayOfWeek")}</span>
                {#if peakWeekdayLabel}
                    <span class="peakBadge">{peakWeekdayLabel}</span>
                {/if}
            </div>
            <div class="barChart weekdayChart">
                {#each weekdayBars as bar}
                    <div class="barColumn" title="{bar.fullLabel}: {bar.count}">
                        <div class="barTrack">
                            <div class="barFill"
                                 class:peak={bar.isPeak}
                                 style="height: {bar.heightPercent}%"
                            ></div>
                        </div>
                        <span class="barLabel">{bar.label}</span>
                    </div>
                {/each}
            </div>
        </div>

        <div class="statPanel">
            <div class="panelHeaderRow">
                <span class="panelTitle">{I18n.t("activityByTimeOfDay")}</span>
                {#if peakHourLabel}
                    <span class="peakBadge">{peakHourLabel}</span>
                {/if}
            </div>
            <div class="barChart hourChart">
                {#each hourBars as bar}
                    <div class="barColumn hourColumn" title="{bar.label}: {bar.count}">
                        <div class="barTrack">
                            <div class="barFill"
                                 class:peak={bar.isPeak}
                                 style="height: {bar.heightPercent}%"
                            ></div>
                        </div>
                    </div>
                {/each}
            </div>
            <div class="hourAxisLabels">
                <span>{formatHour(0)}</span>
                <span>{formatHour(6)}</span>
                <span>{formatHour(12)}</span>
                <span>{formatHour(18)}</span>
            </div>
        </div>
    </div>

    <!-- Monthly Activity Trend & Cumulative Growth -->
    <div class="twoColGrid">
        <div class="statPanel">
            <div class="panelHeaderRow">
                <span class="panelTitle">{I18n.t("monthlyActivity")}</span>
                <span class="panelMeta">{I18n.t("last12Months")}</span>
            </div>
            <div class="barChart monthlyChart">
                {#each stats.monthlyTrend as month}
                    <div class="barColumn" title="{month.fullLabel}: {month.count}">
                        <div class="barTrack">
                            <div class="barFill"
                                 class:peak={month.count > 0 && month.count === stats.maxMonthlyCount}
                                 style="height: {month.count > 0 ? Math.max(6, (month.count / stats.maxMonthlyCount) * 100) : 0}%"
                            ></div>
                        </div>
                        <span class="barLabel">{month.label}</span>
                    </div>
                {/each}
            </div>
        </div>

        <div class="statPanel">
            <div class="panelHeaderRow">
                <span class="panelTitle">{I18n.t("cumulativeGrowth")}</span>
                {#if hoveredGrowthPoint}
                    <span class="panelMeta growthHoverMeta">
                        {hoveredGrowthPoint.date.toLocaleDateString(displayLanguage, {year: "numeric", month: "short", day: "numeric"})} · {hoveredGrowthPoint.count.toLocaleString(displayLanguage)}
                    </span>
                {:else}
                    <span class="panelMeta">{stats.totalRecordedItems.toLocaleString(displayLanguage)}</span>
                {/if}
            </div>
            {#if stats.growthPoints.length >= 2}
                <div class="growthChartWrap">
                    <div class="growthPlotArea"
                         role="img"
                         aria-label={I18n.t("cumulativeGrowth")}
                         onmousemove={handleGrowthMouseMove}
                         onmouseleave={() => hoveredGrowthIndex = null}
                    >
                        <svg class="growthSvg" viewBox="0 0 400 100" preserveAspectRatio="none">
                            <defs>
                                <linearGradient id="takmaGrowthFill" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.35"/>
                                    <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02"/>
                                </linearGradient>
                            </defs>
                            <polygon points={stats.growthAreaPoints} fill="url(#takmaGrowthFill)"/>
                            <polyline points={stats.growthLinePoints}
                                      fill="none"
                                      stroke="var(--accent)"
                                      stroke-width="2.5"
                                      vector-effect="non-scaling-stroke"
                                      stroke-linecap="round"
                                      stroke-linejoin="round"
                            />
                        </svg>
                        {#if hoveredGrowthPoint}
                            <div class="growthHoverLine" style="left: {(hoveredGrowthPoint.x / 400) * 100}%"></div>
                            <div class="growthHoverDot" style="left: {(hoveredGrowthPoint.x / 400) * 100}%; top: {hoveredGrowthPoint.y}%"></div>
                        {/if}
                    </div>
                    <div class="growthAxisLabels">
                        <span>{stats.growthPoints[0].date.toLocaleDateString(displayLanguage, {month: "short", year: "numeric"})}</span>
                        <span>{stats.growthPoints[Math.floor(stats.growthPoints.length / 2)].date.toLocaleDateString(displayLanguage, {month: "short", year: "numeric"})}</span>
                        <span>{stats.growthPoints[stats.growthPoints.length - 1].date.toLocaleDateString(displayLanguage, {month: "short", year: "numeric"})}</span>
                    </div>
                </div>
            {:else}
                <span class="emptyStateText">{I18n.t("noDataYet")}</span>
            {/if}
        </div>
    </div>

    <!-- Workspace Subsection -->
    {#if stats.currentCards > 0 || stats.topBoards.length > 0 || stats.topLabels.length > 0 || stats.highlights.length > 0}
        <div class="subsectionHeader">
            <h3 class="subsectionTitle">{I18n.t("workspace")}</h3>
        </div>
    {/if}

    <!-- Card Anatomy & Averages + Attachments & Media -->
    {#if stats.currentCards > 0}
        <div class="twoColGrid">
            <div class="statPanel">
                <span class="panelTitle">{I18n.t("cardAverages")}</span>
                <div class="miniAveragesRow">
                    <div class="miniAvgTile">
                        <span class="miniAvgValue">{stats.avgCardsPerBoard}</span>
                        <span class="miniAvgLabel">{I18n.t("avgCardsPerBoard")}</span>
                    </div>
                    <div class="miniAvgTile">
                        <span class="miniAvgValue">{stats.avgCardsPerList}</span>
                        <span class="miniAvgLabel">{I18n.t("avgCardsPerList")}</span>
                    </div>
                    <div class="miniAvgTile">
                        <span class="miniAvgValue">{stats.avgWordsPerCard}</span>
                        <span class="miniAvgLabel">{I18n.t("avgWordsPerCard")}</span>
                    </div>
                </div>
                <div class="anatomyList">
                    {#each stats.anatomyMetrics as metric}
                        <div class="anatomyRow" title="{metric.count} / {stats.currentCards}">
                            <div class="anatomyRowHeader">
                                <span>{metric.label}</span>
                                <span class="anatomyPercent">{metric.percent}%</span>
                            </div>
                            <div class="miniBarTrack">
                                <div class="miniBarFill" style="width: {metric.percent}%"></div>
                            </div>
                        </div>
                    {/each}
                </div>
            </div>

            <div class="statPanel">
                <div class="panelHeaderRow">
                    <span class="panelTitle">{I18n.t("mediaAndAttachments")}</span>
                    <span class="panelMeta">{stats.totalAttachments.toLocaleString(displayLanguage)}</span>
                </div>
                {#if stats.mediaBreakdown.length > 0}
                    <div class="anatomyList">
                        {#each stats.mediaBreakdown as item}
                            <div class="anatomyRow">
                                <div class="anatomyRowHeader">
                                    <span>{item.label}</span>
                                    <span class="anatomyPercent">{item.count.toLocaleString(displayLanguage)}</span>
                                </div>
                                <div class="miniBarTrack">
                                    <div class="miniBarFill" style="width: {(item.count / stats.maxMediaCount) * 100}%"></div>
                                </div>
                            </div>
                        {/each}
                    </div>
                {:else}
                    <span class="emptyStateText">{I18n.t("noDataYet")}</span>
                {/if}
            </div>
        </div>
    {/if}

    <!-- Top Boards & Most Used Labels -->
    {#if stats.topBoards.length > 0 || stats.topLabels.length > 0}
        <div class="twoColGrid">
            {#if stats.topBoards.length > 0}
                <div class="statPanel">
                    <span class="panelTitle">{I18n.t("topBoards")}</span>
                    <div class="rankedList">
                        {#each stats.topBoards as board}
                            <button class="rankedRow" onclick={() => onOpenBoard(board.id)}>
                                <div class="rankedRowHeader">
                                    <span class="rankedName">
                                        {board.title}
                                        {#if board.archived}
                                            <span class="archivedTag">{I18n.t("archived")}</span>
                                        {/if}
                                    </span>
                                    <span class="rankedCount">{board.count}</span>
                                </div>
                                <div class="miniBarTrack">
                                    <div class="miniBarFill" style="width: {(board.count / stats.maxBoardCards) * 100}%"></div>
                                </div>
                            </button>
                        {/each}
                    </div>
                </div>
            {/if}

            {#if stats.topLabels.length > 0}
                <div class="statPanel">
                    <span class="panelTitle">{I18n.t("mostUsedLabels")}</span>
                    <div class="labelPillsWrap">
                        {#each stats.topLabels as label}
                            <span class="labelStatPill" style="background-color: {label.color}; color: {label.titleColor}" title={label.title}>
                                <span class="labelStatTitle">{label.title || "—"}</span>
                                <span class="labelStatCount">{label.count}</span>
                            </span>
                        {/each}
                    </div>
                </div>
            {/if}
        </div>
    {/if}

    <!-- Highlights (Hall of Fame) -->
    {#if stats.highlights.length > 0}
        <div class="statPanel">
            <span class="panelTitle">{I18n.t("highlights")}</span>
            <div class="highlightsGrid">
                {#each stats.highlights as highlight}
                    <button class="highlightCard" onclick={highlight.onClick}>
                        <span class="highlightCategory">{highlight.label}</span>
                        <span class="highlightMetric">{highlight.metric}</span>
                        <span class="highlightTitle" title={highlight.title}>{highlight.title}</span>
                        <span class="highlightBoard" title={highlight.subtext}>{highlight.subtext}</span>
                    </button>
                {/each}
            </div>
        </div>
    {/if}
</div>

<style>
    .statsRoot {
        display: flex;
        flex-direction: column;
        gap: 0.75em;
        margin-top: 0.4em;
    }

    .subsectionHeader {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.75em;
        flex-wrap: wrap;
        margin-top: 0.45em;
        padding: 0 0.15em;
    }

    .subsectionTitle {
        margin: 0;
        font-size: 1em;
        font-weight: 700;
        color: var(--main-text);
    }

    .subsectionDescription {
        font-size: 0.8em;
        color: var(--unselected-button);
    }

    .statsGrid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.65em;
    }

    .statCard {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 0.85em 0.65em;
        border-radius: 6px;
        background-color: rgba(var(--main-text-rgb-values), 0.03);
        gap: 0.2em;
    }

    .statNumber {
        font-size: 1.6em;
        font-weight: 700;
        color: var(--accent);
        font-variant-numeric: tabular-nums;
        line-height: 1.15;
    }

    .statDateValue {
        font-size: 1.1em;
        padding: 0.22em 0;
    }

    .statLabel {
        font-size: 0.82em;
        font-weight: 600;
        color: var(--main-text);
    }

    .statSub {
        font-size: 0.75em;
        color: var(--unselected-button);
    }

    .statPanel {
        display: flex;
        flex-direction: column;
        gap: 0.6em;
        padding: 0.85em 0.95em;
        border-radius: 6px;
        background-color: rgba(var(--main-text-rgb-values), 0.03);
    }

    .panelHeaderRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5em;
        flex-wrap: wrap;
    }

    .panelTitleGroup {
        display: flex;
        flex-direction: column;
        gap: 0.1em;
    }

    .panelTitle {
        font-size: 0.92em;
        font-weight: 600;
        color: var(--main-text);
    }

    .panelHint {
        font-size: 0.73em;
        color: var(--unselected-button);
    }

    .panelSubTitle {
        font-size: 0.84em;
        color: var(--unselected-button);
    }

    .panelMeta {
        font-size: 0.8em;
        color: var(--unselected-button);
        font-variant-numeric: tabular-nums;
    }

    .emptyStateText {
        font-size: 0.82em;
        color: var(--unselected-button);
        padding: 0.75em 0;
    }

    .peakBadge {
        font-size: 0.75em;
        font-weight: 600;
        color: var(--accent);
        background-color: color-mix(in srgb, var(--accent) 14%, transparent);
        padding: 0.15em 0.5em;
        border-radius: 999px;
    }

    .withTopDivider {
        margin-top: 0.25em;
        padding-top: 0.55em;
        border-top: 1px solid var(--border);
    }

    .progressHeader {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5em;
    }

    /* Lifecycle stacked bars */
    .lifecycleSection {
        display: flex;
        flex-direction: column;
        gap: 0.45em;
    }

    .stackedBarTrack {
        display: flex;
        width: 100%;
        height: 0.55em;
        border-radius: 999px;
        background-color: var(--border);
        overflow: hidden;
        gap: 2px;
    }

    .stackedSegment {
        height: 100%;
        transition: width 0.3s ease;
    }

    .openSegment {
        background-color: var(--accent);
    }

    .completedSegment {
        background-color: #3b9e62;
    }

    .clearedSegment {
        background-color: var(--unselected-button);
    }

    .lifecycleLegend {
        display: flex;
        align-items: center;
        gap: 1em;
        flex-wrap: wrap;
        font-size: 0.78em;
        color: var(--unselected-button);
    }

    .lifecycleLegend strong {
        color: var(--main-text);
        font-variant-numeric: tabular-nums;
    }

    .legendItem {
        display: inline-flex;
        align-items: center;
        gap: 0.35em;
    }

    .legendDot {
        width: 0.65em;
        height: 0.65em;
        border-radius: 50%;
        display: inline-block;
    }

    .dueSnapshotRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.6em;
        flex-wrap: wrap;
    }

    .duePills {
        display: flex;
        align-items: center;
        gap: 0.4em;
        flex-wrap: wrap;
    }

    .duePill {
        font-size: 0.78em;
        font-weight: 600;
        padding: 0.2em 0.55em;
        border-radius: 999px;
        font-variant-numeric: tabular-nums;
    }

    .overduePill {
        background-color: rgba(224, 82, 82, 0.16);
        color: #e05252;
    }

    .upcomingPill {
        background-color: color-mix(in srgb, var(--accent) 16%, transparent);
        color: var(--accent);
    }

    .completedPill {
        background-color: rgba(59, 158, 98, 0.16);
        color: #3b9e62;
    }

    /* Heatmap */
    .yearPills {
        display: flex;
        align-items: center;
        gap: 0.25em;
        flex-wrap: wrap;
    }

    .yearPill {
        border: none;
        background-color: var(--border);
        color: var(--main-text);
        font-size: 0.75em;
        padding: 0.25em 0.6em;
        border-radius: 4px;
        cursor: pointer;
        transition: 0.3s;
    }

    .yearPill:hover {
        background-color: var(--unselected-button);
    }

    .yearPill.active {
        color: white;
        background-color: var(--accent);
    }

    .heatmapScroll {
        overflow-x: auto;
        padding-bottom: 0.15em;
    }

    .heatmapContainer {
        --cell-size: 10px;
        --cell-gap: 2px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        width: max-content;
        min-width: 100%;
    }

    .heatmapMonthsRow {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .heatmapAxisSpacer {
        width: 24px;
        flex-shrink: 0;
    }

    .heatmapMonthsTrack {
        display: grid;
        grid-template-columns: repeat(var(--cols), var(--cell-size));
        gap: var(--cell-gap);
        font-size: 0.7em;
        color: var(--unselected-button);
        height: 14px;
        align-items: end;
    }

    .heatmapMonthLabel {
        grid-row: 1;
        white-space: nowrap;
        overflow: visible;
    }

    .heatmapBody {
        display: flex;
        align-items: stretch;
        gap: 6px;
    }

    .heatmapWeekdayLabels {
        display: flex;
        flex-direction: column;
        gap: var(--cell-gap);
        width: 24px;
        flex-shrink: 0;
        font-size: 0.66em;
        color: var(--unselected-button);
        text-align: right;
    }

    .heatmapWeekdayLabels span {
        height: var(--cell-size);
        line-height: var(--cell-size);
    }

    .heatmapGrid {
        display: flex;
        gap: var(--cell-gap);
    }

    .heatmapCol {
        display: flex;
        flex-direction: column;
        gap: var(--cell-gap);
    }

    .heatmapCell {
        width: var(--cell-size, 10px);
        height: var(--cell-size, 10px);
        padding: 0;
        border: none;
        border-radius: 2px;
        flex-shrink: 0;
        display: block;
    }

    button.heatmapCell {
        cursor: pointer;
        transition: transform 0.1s;
    }

    button.heatmapCell:hover {
        transform: scale(1.2);
    }

    button.heatmapCell.selectedCell {
        outline: 1.5px solid var(--main-text);
        outline-offset: 1px;
    }

    .heatmapCell.outOfRange {
        visibility: hidden;
    }

    .heatmapCell.level-0 {
        background-color: rgba(var(--main-text-rgb-values), 0.07);
    }

    .heatmapCell.level-1 {
        background-color: color-mix(in srgb, var(--accent) 28%, transparent);
    }

    .heatmapCell.level-2 {
        background-color: color-mix(in srgb, var(--accent) 52%, transparent);
    }

    .heatmapCell.level-3 {
        background-color: color-mix(in srgb, var(--accent) 76%, transparent);
    }

    .heatmapCell.level-4 {
        background-color: var(--accent);
    }

    .heatmapFooter {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75em;
        flex-wrap: wrap;
        font-size: 0.76em;
        color: var(--unselected-button);
    }

    .heatmapMetrics {
        display: flex;
        align-items: center;
        gap: 0.9em;
        flex-wrap: wrap;
    }

    .heatmapMetrics strong {
        color: var(--main-text);
        font-weight: 600;
    }

    .heatmapLegend {
        display: flex;
        align-items: center;
        gap: 3px;
    }

    /* Clicked day inspector */
    .dayInspector {
        margin-top: 0.25em;
        padding: 0.6em 0.75em;
        border-radius: 5px;
        background-color: rgba(var(--main-text-rgb-values), 0.04);
    }

    .dayInspectorBody {
        display: flex;
        flex-direction: column;
        gap: 0.45em;
    }

    .dayInspectorHeader {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5em;
    }

    .dayInspectorTitle {
        font-size: 0.82em;
        font-weight: 600;
        color: var(--main-text);
    }

    .dayInspectorClose {
        border: none;
        background: transparent;
        color: var(--unselected-button);
        font-size: 1.15em;
        line-height: 1;
        cursor: pointer;
        padding: 0 0.25em;
    }

    .dayInspectorClose:hover {
        color: var(--main-text);
    }

    .dayInspectorEmpty {
        font-size: 0.78em;
        color: var(--unselected-button);
    }

    .dayInspectorList {
        display: flex;
        flex-direction: column;
        gap: 0.25em;
        max-height: 11em;
        overflow-y: auto;
    }

    .dayInspectorItem {
        display: flex;
        align-items: center;
        gap: 0.5em;
        width: 100%;
        text-align: left;
        border: none;
        background: transparent;
        color: var(--main-text);
        padding: 0.3em 0.4em;
        border-radius: 4px;
        cursor: pointer;
        font-size: 0.8em;
        transition: background-color 0.15s;
    }

    .dayInspectorItem:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.07);
    }

    .dayItemKind {
        font-size: 0.8em;
        color: var(--accent);
        background-color: color-mix(in srgb, var(--accent) 14%, transparent);
        padding: 0.1em 0.4em;
        border-radius: 3px;
        flex-shrink: 0;
    }

    .dayItemTitle {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 500;
    }

    .dayItemMeta {
        font-size: 0.85em;
        color: var(--unselected-button);
        flex-shrink: 0;
        max-width: 40%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    /* Bar charts */
    .twoColGrid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.65em;
    }

    .barChart {
        display: flex;
        align-items: flex-end;
        gap: 0.35em;
        height: 5.5em;
        padding-top: 0.35em;
    }

    .hourChart {
        gap: 2px;
        height: 4.5em;
    }

    .monthlyChart {
        gap: 0.25em;
    }

    .barColumn {
        flex: 1;
        min-width: 0;
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.25em;
    }

    .barTrack {
        flex: 1;
        width: 100%;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        border-radius: 3px;
        background-color: rgba(var(--main-text-rgb-values), 0.04);
        overflow: hidden;
    }

    .barFill {
        width: 100%;
        border-radius: 3px 3px 0 0;
        background-color: color-mix(in srgb, var(--accent) 48%, transparent);
        transition: height 0.25s ease, background-color 0.2s;
    }

    .barColumn:hover .barFill {
        background-color: color-mix(in srgb, var(--accent) 78%, transparent);
    }

    .barFill.peak {
        background-color: var(--accent);
    }

    .barLabel {
        font-size: 0.68em;
        color: var(--unselected-button);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
    }

    .hourAxisLabels,
    .growthAxisLabels {
        display: flex;
        justify-content: space-between;
        font-size: 0.7em;
        color: var(--unselected-button);
    }

    .hourAxisLabels {
        margin-top: -0.35em;
    }

    /* Cumulative growth SVG */
    .growthHoverMeta {
        color: var(--main-text);
        font-weight: 600;
    }

    .growthChartWrap {
        display: flex;
        flex-direction: column;
        gap: 0.25em;
        flex: 1;
        justify-content: flex-end;
    }

    .growthPlotArea {
        position: relative;
        width: 100%;
        height: 4.6em;
        cursor: crosshair;
    }

    .growthSvg {
        width: 100%;
        height: 100%;
        display: block;
    }

    .growthHoverLine {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 1px;
        background-color: rgba(var(--main-text-rgb-values), 0.28);
        pointer-events: none;
    }

    .growthHoverDot {
        position: absolute;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: var(--accent);
        transform: translate(-50%, -50%);
        pointer-events: none;
    }

    /* Card anatomy & averages */
    .miniAveragesRow {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.4em;
    }

    .miniAvgTile {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding: 0.45em 0.3em;
        border-radius: 4px;
        background-color: rgba(var(--main-text-rgb-values), 0.04);
    }

    .miniAvgValue {
        font-size: 1.05em;
        font-weight: 700;
        color: var(--accent);
        font-variant-numeric: tabular-nums;
    }

    .miniAvgLabel {
        font-size: 0.68em;
        color: var(--unselected-button);
        line-height: 1.2;
    }

    .anatomyList {
        display: flex;
        flex-direction: column;
        gap: 0.45em;
    }

    .anatomyRow {
        display: flex;
        flex-direction: column;
        gap: 0.2em;
    }

    .anatomyRowHeader {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 0.8em;
        color: var(--main-text);
    }

    .anatomyPercent {
        color: var(--unselected-button);
        font-variant-numeric: tabular-nums;
        font-weight: 600;
    }

    /* Top boards */
    .rankedList {
        display: flex;
        flex-direction: column;
        gap: 0.45em;
    }

    .rankedRow {
        display: flex;
        flex-direction: column;
        gap: 0.25em;
        width: 100%;
        text-align: left;
        background: transparent;
        border: none;
        padding: 0.25em 0.35em;
        border-radius: 4px;
        cursor: pointer;
        color: var(--main-text);
        transition: background-color 0.15s;
    }

    .rankedRow:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.06);
    }

    .rankedRowHeader {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5em;
        font-size: 0.84em;
    }

    .rankedName {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        display: flex;
        align-items: center;
        gap: 0.4em;
    }

    .archivedTag {
        font-size: 0.78em;
        color: var(--unselected-button);
        border: 1px solid var(--border);
        border-radius: 3px;
        padding: 0 0.3em;
    }

    .rankedCount {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: var(--unselected-button);
        flex-shrink: 0;
    }

    .miniBarTrack {
        width: 100%;
        height: 0.35em;
        border-radius: 999px;
        background-color: var(--border);
        overflow: hidden;
    }

    .miniBarFill {
        height: 100%;
        border-radius: 999px;
        background-color: var(--accent);
    }

    /* Most used labels */
    .labelPillsWrap {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4em;
        align-content: flex-start;
    }

    .labelStatPill {
        display: inline-flex;
        align-items: center;
        gap: 0.4em;
        padding: 0.25em 0.55em;
        border-radius: 4px;
        font-size: 0.8em;
        font-weight: 600;
        max-width: 100%;
        box-sizing: border-box;
    }

    .labelStatTitle {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .labelStatCount {
        flex-shrink: 0;
        font-size: 0.85em;
        opacity: 0.85;
        font-variant-numeric: tabular-nums;
        padding-left: 0.35em;
        border-left: 1px solid currentColor;
    }

    /* Highlights */
    .highlightsGrid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.55em;
    }

    .highlightCard {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        text-align: left;
        gap: 0.2em;
        padding: 0.65em 0.75em;
        border-radius: 5px;
        border: none;
        background-color: rgba(var(--main-text-rgb-values), 0.04);
        color: var(--main-text);
        cursor: pointer;
        transition: background-color 0.2s;
        min-width: 0;
    }

    .highlightCard:hover {
        background-color: rgba(var(--main-text-rgb-values), 0.08);
    }

    .highlightCategory {
        font-size: 0.72em;
        color: var(--unselected-button);
        text-transform: uppercase;
        letter-spacing: 0.03em;
    }

    .highlightMetric {
        font-size: 1.15em;
        font-weight: 700;
        color: var(--accent);
        font-variant-numeric: tabular-nums;
    }

    .highlightTitle {
        font-size: 0.85em;
        font-weight: 600;
        width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .highlightBoard {
        font-size: 0.74em;
        color: var(--unselected-button);
        width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    @media only screen and (max-width: 768px) {
        .statsGrid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .twoColGrid,
        .highlightsGrid {
            grid-template-columns: 1fr;
        }
    }
</style>
