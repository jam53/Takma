<script module lang="ts">
    import {Editor, markInputRule} from '@tiptap/core';
    import {I18n} from "../../../scripts/I18n/I18n";
    import StarterKit from '@tiptap/starter-kit';
    import Bold from '@tiptap/extension-bold';
    import {CodeBlockLowlight} from "@tiptap/extension-code-block-lowlight";
    import {all, createLowlight} from "lowlight";
    import {TaskItem} from "@tiptap/extension-task-item";
    import {Underline} from "@tiptap/extension-underline";
    import {TextStyle} from "@tiptap/extension-text-style";
    import {Image} from "@tiptap/extension-image";
    import {Marked, Tokenizer} from "marked";
    import Details from "@tiptap/extension-details";
    import {getImageUrl} from "../../../scripts/ImageUrl";
    import {imageExtensions} from "../../../scripts/TakmaDataFolderIO";

    // Shared lazily-initialized lowlight instance so all ~192 grammars are registered at most once
    // per session (instead of synchronously on every card open), and cards without code blocks pay 0ms.
    let cachedLowlight: ReturnType<typeof createLowlight> | null = null;
    function getSharedLowlight(): ReturnType<typeof createLowlight> {
        if (!cachedLowlight) {
            cachedLowlight = createLowlight(all);
        }
        return cachedLowlight;
    }

    const lazyLowlight = {
        highlight: (...args: Parameters<ReturnType<typeof createLowlight>['highlight']>) => getSharedLowlight().highlight(...args),
        highlightAuto: (...args: Parameters<ReturnType<typeof createLowlight>['highlightAuto']>) => getSharedLowlight().highlightAuto(...args),
        listLanguages: () => getSharedLowlight().listLanguages(),
        registered: (aliasOrName: string) => getSharedLowlight().registered(aliasOrName),
    };

    /**
     * Returns true if the character at `index` is preceded by an odd number of backslashes.
     */
    function isEscapedAt(str: string, index: number): boolean {
        let backslashes = 0;
        for (let b = index - 1; b >= 0 && str[b] === "\\"; b--) {
            backslashes++;
        }
        return backslashes % 2 === 1;
    }

    /**
     * Matches a balanced `<span style="...color: ...">...</span>` starting at index 0 of `src`,
     * tracking nested `<span>` depth so inner spans (such as `data-takma-link` spans) don't
     * prematurely close the outer colored span.
     */
    function matchBalancedColorSpan(src: string): { raw: string; inner: string; color: string } | null {
        const openMatch = src.match(/^<span\b([^>]*)>/i);
        if (!openMatch) return null;

        const styleMatch = openMatch[1].match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (!styleMatch) return null;

        const styleVal = styleMatch[1] ?? styleMatch[2] ?? "";
        const colorMatch = styleVal.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
        if (!colorMatch) return null;

        const color = colorMatch[1].trim();
        if (!color) return null;

        const openTagLen = openMatch[0].length;
        const tagRegex = /<\/?span\b[^>]*>/gi;
        tagRegex.lastIndex = openTagLen;
        let depth = 1;
        let match;
        while ((match = tagRegex.exec(src)) !== null) {
            if (match[0].startsWith("</")) {
                depth--;
                if (depth === 0) {
                    return {
                        raw: src.slice(0, match.index + match[0].length),
                        inner: src.slice(openTagLen, match.index),
                        color,
                    };
                }
            } else if (!match[0].endsWith("/>")) {
                depth++;
            }
        }
        return null;
    }

    /**
     * Inline Marked tokenizer for Takma's `__text__` underline syntax (and legacy `++text++`),
     * recursively lexing the inner content so nested bold/italic/color marks parse properly.
     */
    function parseUnderlineToken(src: string, lexer: any) {
        const delim = src.startsWith("__") ? "__" : src.startsWith("++") ? "++" : null;
        if (!delim) return undefined;
        // Reject triple delimiters (`___`/`+++`) or delimiters followed immediately by whitespace
        if (src.length <= 4 || src[2] === delim[0] || /\s/.test(src[2])) return undefined;

        const lineEnd = src.indexOf("\n");
        const line = lineEnd === -1 ? src : src.slice(0, lineEnd);

        for (let i = 3; i < line.length - 1; i++) {
            if (line[i] !== delim[0] || line[i + 1] !== delim[0] || isEscapedAt(line, i)) continue;
            let runEnd = i;
            while (runEnd < line.length && line[runEnd] === delim[0]) runEnd++;
            const closeLen = runEnd - i;
            if (closeLen === 2 && !/\s/.test(line[i - 1])) {
                const raw = line.slice(0, i + 2);
                const inner = line.slice(2, i);
                if (inner.length === 0) return undefined;
                return {
                    type: "underline",
                    raw,
                    text: inner,
                    tokens: lexer.inlineTokens(inner),
                };
            }
            i = runEnd - 1;
        }
        return undefined;
    }

    /**
     * Fallback for asterisk emphasis (`*`, `**`, `***`) when CommonMark's punctuation-flanking
     * rule rejects valid intraword mark combinations (e.g. `a**bcd__efgh__**i` or legacy
     * `sdfq***__sffqsfd__***qsfdqsfd`) because `*` sits between a letter and punctuation.
     */
    function parseIntrawordAsteriskEmphasis(src: string, lexer: any) {
        const openMatch = src.match(/^(\*{1,3})(?!\s|\*)/);
        if (!openMatch) return undefined;
        const openLen = openMatch[1].length;

        const lineEnd = src.indexOf("\n");
        const line = lineEnd === -1 ? src : src.slice(0, lineEnd);

        for (let i = openLen + 1; i < line.length; i++) {
            if (line[i] !== "*" || isEscapedAt(line, i)) continue;

            let runEnd = i;
            while (runEnd < line.length && line[runEnd] === "*") runEnd++;
            const closeLen = runEnd - i;

            const compatibleClose =
                openLen === 1 ? (closeLen === 1 || closeLen === 3) :
                openLen === 2 ? (closeLen === 2 || closeLen === 3) :
                closeLen >= 3;

            if (i > openLen && !/\s/.test(line[i - 1]) && compatibleClose) {
                const consumeLen = openLen === 1 || openLen === 3 ? 1 : 2;
                const raw = line.slice(0, i + openLen);
                const inner = raw.slice(consumeLen, raw.length - consumeLen);
                if (inner.length === 0) return undefined;
                return {
                    type: consumeLen === 1 ? "em" : "strong",
                    raw,
                    text: inner,
                    tokens: lexer.inlineTokens(inner),
                };
            }
            i = runEnd - 1;
        }
        return undefined;
    }

    /**
     * Fallback for GFM strikethrough (`~~text~~`) when CommonMark's punctuation-flanking rule
     * rejects intraword combinations such as `a~~**bcd**~~e`.
     */
    function parseIntrawordStrikethrough(src: string, lexer: any) {
        if (!/^~~(?!\s|~)/.test(src)) return undefined;

        const lineEnd = src.indexOf("\n");
        const line = lineEnd === -1 ? src : src.slice(0, lineEnd);

        for (let i = 3; i < line.length - 1; i++) {
            if (line[i] !== "~" || line[i + 1] !== "~" || isEscapedAt(line, i)) continue;
            let runEnd = i;
            while (runEnd < line.length && line[runEnd] === "~") runEnd++;
            const closeLen = runEnd - i;
            if (closeLen === 2 && !/\s/.test(line[i - 1])) {
                const raw = line.slice(0, i + 2);
                const inner = line.slice(2, i);
                if (inner.length === 0) return undefined;
                return {
                    type: "del",
                    raw,
                    text: inner,
                    tokens: lexer.inlineTokens(inner),
                };
            }
            i = runEnd - 1;
        }
        return undefined;
    }

    /**
     * Creates a fresh Marked instance for each editor so custom extensions never accumulate on
     * Marked's global singleton across card opens, and delegates to standard CommonMark rules first
     * before applying intraword fallbacks for `*` and `~~`.
     */
    function createMarkedInstance(): Marked {
        const instance = new Marked({ gfm: true, breaks: true });
        instance.use({
            tokenizer: {
                emStrong(src: string, maskedSrc: string, prevChar: string = "") {
                    const standard = Tokenizer.prototype.emStrong.call(this, src, maskedSrc, prevChar);
                    if (standard) return standard;
                    // Never fall back on `_` so snake_case identifiers like `my_var_name` stay plain text
                    if (src[0] !== "*") return undefined;
                    return parseIntrawordAsteriskEmphasis(src, this.lexer);
                },
                del(src: string, maskedSrc: string, prevChar: string = "") {
                    const standard = Tokenizer.prototype.del.call(this, src, maskedSrc, prevChar);
                    if (standard) return standard;
                    return parseIntrawordStrikethrough(src, this.lexer);
                },
            },
        });
        return instance;
    }

    // Stateless extensions configured once at module scope instead of calling `.extend()`/`.configure()`
    // on every card open.
    const StarterKitExtension = StarterKit.configure({
        codeBlock: false,
        bold: false,
        link: false,
        underline: false,
    });

    const CodeBlockLowlightExtension = CodeBlockLowlight.configure({
        exitOnTripleEnter: false,
        lowlight: lazyLowlight,
    }).extend({
        addKeyboardShortcuts() {
            return {
                Tab: () => {
                    // Insert spaces when hitting the tab key while in a code block, rather than selecting/jumping to the next element in the DOM
                    if (this.editor.isActive("codeBlock"))
                    {
                        const { state, dispatch } = this.editor.view;
                        const { from, to } = state.selection;

                        dispatch(state.tr.insertText('    ', from, to));
                        return true;
                    }
                    return false;
                },
            }
        },
    });

    const TaskItemExtension = TaskItem.configure({
        nested: true
    });

    const BoldExtension = Bold.extend({
        addInputRules() {
            return [
                markInputRule({
                    // Regex for matching `** **`. Explicitly not matching `__ __` for bold, which is the default behaviour. However, since we defined `__ __` as the syntax for underlining we ensure that we don't match `__ __` for bold
                    find: /(?:^|\s)(\*\*(?!\s+\*\*)((?:[^*]+))\*\*(?!\s+\*\*))$/,
                    type: this.type,
                }),
            ];
        },
    });

    const UnderlineExtension = Underline.extend({
        // Higher priority than Bold/Italic (100) so combined marks serialize as `__***text***__`
        // rather than `***__text__***`, keeping `*` delimiters adjacent to letters when nested.
        priority: 110,
        markdownTokenName: 'underline',
        // Parse `__text__` (and legacy `++text++`) directly inside Marked's inline lexer instead of
        // pre-processing raw markdown with a regex, so code blocks and inline code like `__init__`
        // are never mangled and nested markdown inside underlined spans parses cleanly.
        markdownTokenizer: {
            name: 'underline',
            level: 'inline',
            start(src: string) {
                const underscoreIdx = src.indexOf('__');
                const plusIdx = src.indexOf('++');
                if (underscoreIdx === -1) return plusIdx;
                if (plusIdx === -1) return underscoreIdx;
                return Math.min(underscoreIdx, plusIdx);
            },
            tokenize(src: string, _tokens: any, lexer: any) {
                return parseUnderlineToken(src, lexer);
            },
        },
        // Add input rule for `__ __`
        addInputRules() {
            return [
                markInputRule({
                    // Regex to match `__ __`
                    find: /(?:^|\s)(__(?!\s+__)((?:[^_]+))__(?!\s+__))$/,
                    type: this.type,
                }),
            ];
        },
        parseMarkdown(token: any, helpers: any) {
            return helpers.applyMark(this.name || 'underline', helpers.parseInline(token.tokens || []));
        },
        // Ensure underline is serialized as `__text__` in Markdown instead of the default `++text++`
        renderMarkdown: (mark: any, helpers: any) => {
            return `__${helpers.renderChildren(mark)}__`;
        },
    });

    const TextStyleExtension = TextStyle.extend({
        // Higher priority than Underline (110) and Bold/Italic (100) so color spans wrap inner
        // markdown marks cleanly as `<span style="color: ...">...</span>`.
        priority: 120,
        markdownTokenName: 'textStyleColor',
        // Tokenize `<span style="color: ...">...</span>` natively in Marked's inline lexer and
        // recursively lex its inner content as Markdown. Without this, `@tiptap/markdown` merges
        // `<span ...>` through `</span>` as a raw HTML token and parses it via DOMParser, which
        // turns inner `**bold**` / `***__text__***` into literal text and causes exponential
        // backslash-escaping (`\\\\\\\*`) on subsequent saves.
        markdownTokenizer: {
            name: 'textStyleColor',
            level: 'inline',
            start(src: string) {
                return src.search(/<span\b[^>]*\bstyle\s*=\s*["'][^"']*color\s*:/i);
            },
            tokenize(src: string, _tokens: any, lexer: any) {
                const matched = matchBalancedColorSpan(src);
                if (!matched) return undefined;
                return {
                    type: 'textStyleColor',
                    raw: matched.raw,
                    color: matched.color,
                    text: matched.inner,
                    tokens: lexer.inlineTokens(matched.inner),
                };
            },
        },
        parseMarkdown(token: any, helpers: any) {
            return helpers.applyMark('textStyle', helpers.parseInline(token.tokens || []), { color: token.color });
        },
        renderMarkdown: (node: any, helpers: any) => {
            const color = node.attrs?.color;
            if (color) {
                return `<span style="color: ${color}">${helpers.renderChildren(node)}</span>`;
            }
            return helpers.renderChildren(node);
        },
    }); // Needs to be added before the Color extension

    /**
     * Resolves an image `src` attribute for DOM rendering.
     * Only URL-decodes local paths (which `normalizeSpacesInImagePaths` encodes as `%20`);
     * remote `http(s)://` URLs (such as signed CDN URLs) and `data:` URIs are left untouched so
     * percent-encoded query parameters or bare `%` characters are never corrupted or throw `URIError`.
     */
    function resolveImageSrcForRender(rawSrc: string | null | undefined): string {
        if (!rawSrc) {
            return "";
        }
        if (/^(https?:\/\/|data:)/i.test(rawSrc)) {
            return rawSrc;
        }
        try {
            return getImageUrl(decodeURIComponent(rawSrc));
        } catch {
            return getImageUrl(rawSrc);
        }
    }

    /**
     * Returns true when clipboard HTML represents a standalone image copy (such as Discord or browser
     * "Copy Image", which puts an `<img>` tag in `text/html` alongside the PNG blob in `files`),
     * and false when it contains real text or structured content (such as Excel tables, Word text,
     * or mixed text+image web selections that also attach a preview bitmap to `clipboardData.files`).
     */
    function isImageOnlyHtml(html: string): boolean {
        if (!html.trim()) {
            return true;
        }

        const doc = new DOMParser().parseFromString(html, "text/html");
        const { body } = doc;
        if (!body || !body.querySelector("img")) {
            return false;
        }

        body.querySelectorAll("style, script, noscript").forEach((el) => el.remove());
        if ((body.textContent ?? "").trim().length > 0) {
            return false;
        }

        const nonImageStructuredSelector = "table, pre, code, ul, ol, blockquote, hr, iframe, video, audio, svg, canvas";
        return !body.querySelector(nonImageStructuredSelector);
    }

    function isImageFile(file: File): boolean {
        if (file.type?.toLowerCase().startsWith("image/")) {
            return true;
        }
        const ext = file.name?.getFileExtension().toLowerCase();
        return Boolean(ext && imageExtensions.includes(ext));
    }

    const ImageExtension = Image.configure({
        inline: true,
        allowBase64: true,
    }).extend({
        renderHTML({HTMLAttributes})
        {
            return ['img', {...HTMLAttributes, src: resolveImageSrcForRender(HTMLAttributes.src)}]
        }
    });

    const DetailsExtension = Details.configure({
        persist: true,
        HTMLAttributes: {
            class: 'details',
        },
    });

    interface SlashCommandDescriptor {
        id: string;
        label: () => string;
        title: () => string;
        /** Primary short slash command displayed as a muted hint in the menu (e.g. `/summary`). */
        command: string;
        /** Canonical English aliases matched alongside the localized label when typing `/query`. */
        aliases: string[];
        svg: string;
        svgSuffix?: string;
        headingOnly?: boolean;
        /** Optional active check for button styling (only used on Heading). */
        activeCheck?: (editor: Editor) => boolean;
    }

    const SLASH_SVG_HEADING = `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 64C0 46.3 14.3 32 32 32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 112 224 0 0-112-16 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 144 0 176 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-144-224 0 0 144 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-176L48 96 32 96C14.3 96 0 81.7 0 64z"></path></svg>`;

    const SLASH_COMMANDS: SlashCommandDescriptor[] = [
        {
            id: 'heading',
            label: () => I18n.t("heading"),
            title: () => I18n.t("heading"),
            command: '/heading, /h1–h6',
            aliases: ['heading', 'h', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
            svg: SLASH_SVG_HEADING,
            activeCheck: (ed) => ed.isActive('heading', { level: 1 }),
        },
        {
            id: 'biggerHeading',
            label: () => I18n.t("biggerHeading"),
            title: () => I18n.t("biggerHeading"),
            command: '/bigger',
            aliases: ['bigger'],
            svg: SLASH_SVG_HEADING,
            svgSuffix: '+',
            headingOnly: true,
            activeCheck: (ed) => ed.isActive('heading', { level: 1 }),
        },
        {
            id: 'smallerHeading',
            label: () => I18n.t("smallerHeading"),
            title: () => I18n.t("smallerHeading"),
            command: '/smaller',
            aliases: ['smaller'],
            svg: SLASH_SVG_HEADING,
            svgSuffix: '-',
            headingOnly: true,
            activeCheck: (ed) => ed.isActive('heading', { level: 1 }),
        },
        {
            id: 'codeBlock',
            label: () => I18n.t("codeBlock"),
            title: () => I18n.t("codeBlock"),
            command: '/code',
            aliases: ['code', 'codeblock', 'pre', 'snippet'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 640 512" xmlns="http://www.w3.org/2000/svg"><path d="M392.8 1.2c-17-4.9-34.7 5-39.6 22l-128 448c-4.9 17 5 34.7 22 39.6s34.7-5 39.6-22l128-448c4.9-17-5-34.7-22-39.6zm80.6 120.1c-12.5 12.5-12.5 32.8 0 45.3L562.7 256l-89.4 89.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0l112-112c12.5-12.5 12.5-32.8 0-45.3l-112-112c-12.5-12.5-32.8-12.5-45.3 0zm-306.7 0c-12.5-12.5-32.8-12.5-45.3 0l-112 112c-12.5 12.5-12.5 32.8 0 45.3l112 112c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L77.3 256l89.4-89.4c12.5-12.5 12.5-32.8 0-45.3z"></path></svg>`,
        },
        {
            id: 'quote',
            label: () => I18n.t("quote"),
            title: () => I18n.t("quote"),
            command: '/quote',
            aliases: ['quote', 'blockquote'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 216C0 149.7 53.7 96 120 96l8 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-8 0c-30.9 0-56 25.1-56 56l0 8 64 0c35.3 0 64 28.7 64 64l0 64c0 35.3-28.7 64-64 64l-64 0c-35.3 0-64-28.7-64-64l0-32 0-32 0-72zm256 0c0-66.3 53.7-120 120-120l8 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-8 0c-30.9 0-56 25.1-56 56l0 8 64 0c35.3 0 64 28.7 64 64l0 64c0 35.3-28.7 64-64 64l-64 0c-35.3 0-64-28.7-64-64l0-32 0-32 0-72z"></path></svg>`,
        },
        {
            id: 'bulletList',
            label: () => I18n.t("genericList"),
            title: () => `${I18n.t("genericList")} (Ctrl + Shift + 8)`,
            command: '/bullet',
            aliases: ['bullet', 'ul', 'list', 'unordered', 'bullets'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M40 48C26.7 48 16 58.7 16 72l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24L40 48zM192 64c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32L192 64zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-288 0zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-288 0zM16 232l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24l-48 0c-13.3 0-24 10.7-24 24zM40 368c-13.3 0-24 10.7-24 24l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24l-48 0z"></path></svg>`,
        },
        {
            id: 'orderedList',
            label: () => I18n.t("numberedList"),
            title: () => `${I18n.t("numberedList")}  (Ctrl + Shift + 7)`,
            command: '/numbered',
            aliases: ['numbered', 'ol', 'ordered', 'numbers'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M61.77 401l17.5-20.15a19.92 19.92 0 0 0 5.07-14.19v-3.31C84.34 356 80.5 352 73 352H16a8 8 0 0 0-8 8v16a8 8 0 0 0 8 8h22.83a157.41 157.41 0 0 0-11 12.31l-5.61 7c-4 5.07-5.25 10.13-2.8 14.88l1.05 1.93c3 5.76 6.29 7.88 12.25 7.88h4.73c10.33 0 15.94 2.44 15.94 9.09 0 4.72-4.2 8.22-14.36 8.22a41.54 41.54 0 0 1-15.47-3.12c-6.49-3.88-11.74-3.5-15.6 3.12l-5.59 9.31c-3.72 6.13-3.19 11.72 2.63 15.94 7.71 4.69 20.38 9.44 37 9.44 34.16 0 48.5-22.75 48.5-44.12-.03-14.38-9.12-29.76-28.73-34.88zM496 224H176a16 16 0 0 0-16 16v32a16 16 0 0 0 16 16h320a16 16 0 0 0 16-16v-32a16 16 0 0 0-16-16zm0-160H176a16 16 0 0 0-16 16v32a16 16 0 0 0 16 16h320a16 16 0 0 0 16-16V80a16 16 0 0 0-16-16zm0 320H176a16 16 0 0 0-16 16v32a16 16 0 0 0 16 16h320a16 16 0 0 0 16-16v-32a16 16 0 0 0-16-16zM16 160h64a8 8 0 0 0 8-8v-16a8 8 0 0 0-8-8H64V40a8 8 0 0 0-8-8H32a8 8 0 0 0-7.14 4.42l-8 16A8 8 0 0 0 24 64h8v64H16a8 8 0 0 0-8 8v16a8 8 0 0 0 8 8zm-3.91 160H80a8 8 0 0 0 8-8v-16a8 8 0 0 0-8-8H41.32c3.29-10.29 48.34-18.68 48.34-56.44 0-29.06-25-39.56-44.47-39.56-21.36 0-33.8 10-40.46 18.75-4.37 5.59-3 10.84 2.8 15.37l8.58 6.88c5.61 4.56 11 2.47 16.12-2.44a13.44 13.44 0 0 1 9.46-3.84c3.33 0 9.28 1.56 9.28 8.75C51 248.19 0 257.31 0 304.59v4C0 316 5.08 320 12.09 320z"></path></svg>`,
        },
        {
            id: 'taskList',
            label: () => I18n.t("taskList"),
            title: () => `${I18n.t("taskList")} (Ctrl + Shift + 9)`,
            command: '/task',
            aliases: ['task', 'tasks', 'tasklist', 'todo', 'checkbox', 'checklist'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M152.1 38.2c9.9 8.9 10.7 24 1.8 33.9l-72 80c-4.4 4.9-10.6 7.8-17.2 7.9s-12.9-2.4-17.6-7L7 113C-2.3 103.6-2.3 88.4 7 79s24.6-9.4 33.9 0l22.1 22.1 55.1-61.2c8.9-9.9 24-10.7 33.9-1.8zm0 160c9.9 8.9 10.7 24 1.8 33.9l-72 80c-4.4 4.9-10.6 7.8-17.2 7.9s-12.9-2.4-17.6-7L7 273c-9.4-9.4-9.4-24.6 0-33.9s24.6-9.4 33.9 0l22.1 22.1 55.1-61.2c8.9-9.9 24-10.7 33.9-1.8zM224 96c0-17.7 14.3-32 32-32l224 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-224 0c-17.7 0-32-14.3-32-32zm0 160c0-17.7 14.3-32 32-32l224 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-224 0c-17.7 0-32-14.3-32-32zM160 416c0-17.7 14.3-32 32-32l288 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-288 0c-17.7 0-32-14.3-32-32zM48 368a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"></path></svg>`,
        },
        {
            id: 'horizontalRule',
            label: () => I18n.t("insertHorizontalLine"),
            title: () => I18n.t("insertHorizontalLine"),
            command: '/hr',
            aliases: ['hr', 'line', 'divider', 'rule', 'horizontal'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M2 12.75a.75.75 0 0 1 .75-.75h18.5a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1-.75-.75Z"></path></svg>`,
        },
        {
            id: 'imageUrl',
            label: () => I18n.t("setImageUsingUrl"),
            title: () => I18n.t("setImageUsingUrl"),
            command: '/url',
            aliases: ['url', 'image', 'img', 'imageurl', 'picture'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 96C0 60.7 28.7 32 64 32l384 0c35.3 0 64 28.7 64 64l0 320c0 35.3-28.7 64-64 64L64 480c-35.3 0-64-28.7-64-64L0 96zM323.8 202.5c-4.5-6.6-11.9-10.5-19.8-10.5s-15.4 3.9-19.8 10.5l-87 127.6L170.7 297c-4.6-5.7-11.5-9-18.7-9s-14.2 3.3-18.7 9l-64 80c-5.8 7.2-6.9 17.1-2.9 25.4s12.4 13.6 21.6 13.6l96 0 32 0 208 0c8.9 0 17.1-4.9 21.2-12.8s3.6-17.4-1.4-24.7l-120-176zM112 192a48 48 0 1 0 0-96 48 48 0 1 0 0 96z"></path></svg>`,
        },
        {
            id: 'imageFile',
            label: () => I18n.t("setImageUsingFile"),
            title: () => I18n.t("setImageUsingFile"),
            command: '/file',
            aliases: ['file', 'image', 'img', 'imagefile', 'upload', 'picture'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 384 512" xmlns="http://www.w3.org/2000/svg"><path d="M64 0C28.7 0 0 28.7 0 64L0 448c0 35.3 28.7 64 64 64l256 0c35.3 0 64-28.7 64-64l0-288-128 0c-17.7 0-32-14.3-32-32L224 0 64 0zM256 0l0 128 128 0L256 0zM64 256a32 32 0 1 1 64 0 32 32 0 1 1 -64 0zm152 32c5.3 0 10.2 2.6 13.2 6.9l88 128c3.4 4.9 3.7 11.3 1 16.5s-8.2 8.6-14.2 8.6l-88 0-40 0-48 0-48 0c-5.8 0-11.1-3.1-13.9-8.1s-2.8-11.2 .2-16.1l48-80c2.9-4.8 8.1-7.8 13.7-7.8s10.8 2.9 13.7 7.8l12.8 21.4 48.3-70.2c3-4.3 7.9-6.9 13.2-6.9z"></path></svg>`,
        },
        {
            id: 'table',
            label: () => I18n.t("insertTable"),
            title: () => I18n.t("insertTable"),
            command: '/table',
            aliases: ['table', 'grid'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M64 256l0-96 160 0 0 96L64 256zm0 64l160 0 0 96L64 416l0-96zm224 96l0-96 160 0 0 96-160 0zM448 256l-160 0 0-96 160 0 0 96zM64 32C28.7 32 0 60.7 0 96L0 416c0 35.3 28.7 64 64 64l384 0c35.3 0 64-28.7 64-64l0-320c0-35.3-28.7-64-64-64L64 32z"></path></svg>`,
        },
        {
            id: 'collapsibleSection',
            label: () => I18n.t("collapsibleSection"),
            title: () => I18n.t("collapsibleSection"),
            command: '/summary',
            aliases: ['summary', 'details', 'collapsible', 'collapse', 'toggle', 'spoiler', 'fold'],
            svg: `<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M4 3.5L9 8.49955L4 13.5V3.5ZM21 19.9995V17.9995H3V19.9995H21ZM21 12.9995V10.9995H12V12.9995H21ZM21 5.99951V3.99951H12V5.99951H21Z"></path></svg>`,
        },
    ];

    /**
     * Extracts the inline slash command query when the cursor sits in a paragraph or heading
     * containing only `/<query>` (no spaces or second slash, so Unix paths like `/home/user` don't
     * trigger the menu). Returns `null` when no slash command is active.
     */
    function getSlashCommandContext(state: Editor['state']): { query: string; nodePos: number } | null {
        const { selection } = state;
        if (!selection.empty) return null;

        const anchor = selection.$anchor;
        const currentNode = anchor.parent;
        if (currentNode.type.name !== 'paragraph' && currentNode.type.name !== 'heading') {
            return null;
        }

        const match = currentNode.textContent.trim().match(/^\/([^\s/]*)$/);
        if (!match) return null;

        return {
            query: match[1].toLowerCase(),
            nodePos: anchor.before(anchor.depth),
        };
    }

    /**
     * Filters and ranks slash commands against `query` (matching canonical English aliases as well
     * as the active localized label). Empty queries return the full toolbar in default order.
     */
    function getMatchingSlashCommands(query: string, headingActive: boolean): SlashCommandDescriptor[] {
        const available = SLASH_COMMANDS.filter(cmd => !cmd.headingOnly || headingActive);
        if (!query) {
            return available;
        }

        const scored: Array<{ cmd: SlashCommandDescriptor; score: number }> = [];
        for (const cmd of available) {
            const label = cmd.label().toLowerCase();
            let score = 0;

            if (cmd.aliases.includes(query) || label === query) {
                score = 3;
            } else if (cmd.aliases.some(alias => alias.startsWith(query))) {
                score = 2;
            } else if (label.startsWith(query) || label.split(/\s+/).some(word => word.startsWith(query))) {
                score = 1.5;
            } else if (label.includes(query) || cmd.aliases.some(alias => alias.includes(query))) {
                score = 1;
            }

            if (score > 0) {
                scored.push({ cmd, score });
            }
        }

        return scored
            .sort((a, b) => b.score - a.score)
            .map(entry => entry.cmd);
    }

    /**
     * Returns true when a link `href` points to a local file, folder, or Takma save-directory
     * attachment rather than a web or external-scheme URL.
     *
     * Matches:
     * - Windows drive paths (`C:\...`, `C:/...`)
     * - UNC network paths (`\\server\share\...`, `//server/share/...`)
     * - Unix/macOS absolute paths (`/home/...`, `/Users/...`)
     * - Dot-relative paths (`./Takma/Files/...`, `.\Takma\Files\...`, `../...`)
     * - `file://` URIs (`file:///C:/...`, `file:///home/...`)
     */
    function isLocalFileHref(rawHref: string | null | undefined): boolean {
        if (!rawHref) {
            return false;
        }
        const href = rawHref.trim();
        if (!href) {
            return false;
        }
        return (
            /^file:\/\//i.test(href) ||
            /^[a-zA-Z]:[\\/]/.test(href) ||
            /^(?:\\\\[^\\]+\\|\/\/[^/]+\/)/.test(href) ||
            /^\/(?!\/)/.test(href) ||
            /^\.\.?[\\/]/.test(href)
        );
    }

    /**
     * Normalizes user-entered link targets from the `Ctrl+K` / "Set Link" prompt.
     * Strips surrounding quotes (Windows Explorer's "Copy as path" wraps paths in `"..."`)
     * and converts backslashes to forward slashes on local paths so CommonMark does not
     * treat `\` before punctuation (e.g. `\_`, `\\`, `\(`) as escape sequences.
     */
    function normalizeLinkInput(rawInput: string): string {
        let cleaned = rawInput.trim();
        if (
            (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
            (cleaned.startsWith("'") && cleaned.endsWith("'"))
        ) {
            const unwrapped = cleaned.slice(1, -1).trim();
            if (isLocalFileHref(unwrapped)) {
                cleaned = unwrapped;
            }
        }
        if (isLocalFileHref(cleaned) && !/^file:\/\//i.test(cleaned)) {
            cleaned = cleaned.replace(/\\/g, "/");
        }
        return cleaned;
    }

    function hasUnbalancedParens(value: string): boolean {
        let depth = 0;
        for (let i = 0; i < value.length; i++) {
            if (value[i] === '(') {
                depth++;
            } else if (value[i] === ')') {
                depth--;
                if (depth < 0) {
                    return true;
                }
            }
        }
        return depth !== 0;
    }

    /**
     * Formats a Markdown link destination using CommonMark `<...>` angle brackets whenever
     * the destination contains whitespace, angle brackets, or unbalanced parentheses.
     * Without `<...>`, Marked fails to parse links like `[doc](C:/Program Files/file.pdf)`.
     */
    function formatMarkdownLinkDestination(href: string): string {
        if (/[\s<>]/.test(href) || hasUnbalancedParens(href)) {
            const escaped = href.replace(/</g, "%3C").replace(/>/g, "%3E");
            return `<${escaped}>`;
        }
        return href;
    }

    function safeDecodeUriComponent(value: string): string {
        try {
            return decodeURIComponent(value);
        } catch {
            return value;
        }
    }

    /**
     * Normalizes local file/folder Markdown links (`[label](path)`) before feeding raw Markdown
     * into Marked/Tiptap. Converts Windows backslashes to forward slashes (since CommonMark eats
     * `\` before punctuation even inside `<...>`) and wraps destinations containing spaces or
     * unbalanced parentheses in `<...>`.
     *
     * Skips fenced code blocks and inline code spans so literal example paths inside code are
     * never altered.
     */
    function normalizeLocalMarkdownLinks(markdownContent: string): string {
        // Match fenced code blocks (``` or ~~~) and inline code spans (`...`) to leave them untouched.
        const codeSegmentRegex = /(?:^|\r?\n)[ \t]*(`{3,}|~{3,})[^\r\n]*(?:\r?\n[\s\S]*?)?\r?\n[ \t]*\1[ \t]*(?=\r?\n|$)|(`+)(?!`)[\s\S]*?\2/g;

        // Match non-image Markdown links `[label](<dest> "title")` or `[label](dest "title")`.
        // - `(?<!!)` skips `![alt](img)` image links.
        // - Supports one level of balanced nested parentheses inside unbracketed paths (e.g. `file (1).pdf`).
        const markdownLinkRegex = /(?<!!)\[((?:[^\[\]\\]|\\.)*)\]\((?:<([^>\r\n]+)>(\s+"[^"\r\n]*")?|((?:[^()\r\n]|\([^()\r\n]*\))+?))\)/g;

        const transformPlainText = (segment: string): string =>
            segment.replace(markdownLinkRegex, (match, label: string, angleDest?: string, angleTitle?: string, bareDest?: string) => {
                let rawDest = angleDest ?? bareDest ?? "";
                let titlePart = angleTitle ?? "";

                if (!angleDest && rawDest) {
                    const titleMatch = rawDest.match(/^(.+?)\s+("[^"\r\n]*")$/);
                    if (titleMatch) {
                        rawDest = titleMatch[1];
                        titlePart = " " + titleMatch[2];
                    }
                }

                const trimmedDest = rawDest.trim();
                if (!isLocalFileHref(trimmedDest)) {
                    return match;
                }

                const normalizedDest = /^file:\/\//i.test(trimmedDest)
                    ? trimmedDest
                    : trimmedDest.replace(/\\/g, "/");

                const formattedDest = formatMarkdownLinkDestination(normalizedDest);
                return `[${label}](${formattedDest}${titlePart})`;
            });

        let result = "";
        let lastIndex = 0;
        let codeMatch: RegExpExecArray | null;
        while ((codeMatch = codeSegmentRegex.exec(markdownContent)) !== null) {
            if (codeMatch.index > lastIndex) {
                result += transformPlainText(markdownContent.slice(lastIndex, codeMatch.index));
            }
            result += codeMatch[0];
            lastIndex = codeMatch.index + codeMatch[0].length;
        }
        if (lastIndex < markdownContent.length) {
            result += transformPlainText(markdownContent.slice(lastIndex));
        }

        return result;
    }
</script>

<script lang="ts">
    import {onDestroy, onMount, tick} from 'svelte';
    import {BubbleMenu} from "@tiptap/extension-bubble-menu";
    import {TaskList} from "@tiptap/extension-task-list";
    import {TableCell} from "@tiptap/extension-table-cell";
    import {Table} from "@tiptap/extension-table";
    import {TableRow} from "@tiptap/extension-table-row";
    import {TableHeader} from "@tiptap/extension-table-header";
    import {FloatingMenu} from "@tiptap/extension-floating-menu";
    import {Link} from "@tiptap/extension-link";
    import {selectedBoardId} from "../../../scripts/Stores.svelte.js";
    import {open as openDialog} from "@tauri-apps/plugin-dialog";
    import {TakmaLinkExtensionSvelte} from "../../../scripts/Tiptap/TakmaLinkExtension.svelte";
    import {Color} from "@tiptap/extension-color";
    import {FileHandler} from "../../../scripts/Tiptap/FileHandler";
    import {
        saveAbsoluteFilePathToSaveDirectory,
        saveFileToSaveDirectory
    } from "../../../scripts/TakmaDataFolderIO";
    import {Placeholder} from "@tiptap/extension-placeholder";
    import {openPath, openUrl} from "@tauri-apps/plugin-opener";
    import {exists} from "@tauri-apps/plugin-fs";
    import {join} from "@tauri-apps/api/path";
    import {warn} from "@tauri-apps/plugin-log";
    import {toast} from "svelte-sonner";
    import TextEditorActionButtons from "./TextEditorActionButtons.svelte";
    import {Markdown} from "@tiptap/markdown";
    import {DetailsContent, DetailsSummary} from "@tiptap/extension-details";
    import {SaveLoadManager} from "../../../scripts/SaveLoad/SaveLoadManager";

    interface Props {
        cardDescription: string;
        switchToPlainTextEditor: () => void;
        editable?: boolean;
        sanitizeMarkdownImageFilePath: (filePath: string) => string;
    }

    let {
        cardDescription = $bindable(),
        switchToPlainTextEditor,
        editable = true,
        sanitizeMarkdownImageFilePath,
    }: Props = $props();

    let editorElement: HTMLDivElement;
    let bubbleMenuElement: HTMLDivElement;
    let floatingMenuElement: HTMLDivElement;
    let editor: Editor | null = $state(null);

    let isTableActive = $state(false);
    let isLinkActive = $state(false);
    let isSelectionEmpty = $state(false);
    let isHeading = $state(false);
    let slashQuery = $state("");
    let selectedSlashIndex = $state(0);
    let filteredSlashCommands = $derived(getMatchingSlashCommands(slashQuery, isHeading));
    let dismissedSlashPos: number | null = null;
    let lastSlashText = "";
    let isDestroyed = false;
    let transactionSyncScheduled = false;

    // Roll the 1-in-10 inline slash command tip once per empty paragraph position so the placeholder
    // stays steady across ProseMirror transactions/keystrokes instead of flickering randomly.
    let lastPlaceholderPos: number | null = null;
    let emptyLinePlaceholder = "";

    // Keep the keyboard-selected slash command scrolled into view if the menu scrolls on small viewports.
    $effect(() => {
        void selectedSlashIndex;
        void filteredSlashCommands.length;
        floatingMenuElement?.querySelector<HTMLElement>('.slash-selected')?.scrollIntoView({ block: 'nearest' });
    });

    function executeSlashCommand(cmdId: string, query: string): void {
        switch (cmdId) {
            case 'heading': {
                const levelMatch = query.match(/^h([1-6])$/);
                const level = (levelMatch ? Number(levelMatch[1]) : 1) as 1 | 2 | 3 | 4 | 5 | 6;
                runCommandAndRemoveSlash(chain => chain.toggleHeading({ level }));
                break;
            }
            case 'biggerHeading':
                adjustHeading(1, true);
                break;
            case 'smallerHeading':
                adjustHeading(-1, true);
                break;
            case 'codeBlock':
                runCommandAndRemoveSlash(chain => chain.toggleCodeBlock());
                break;
            case 'quote':
                runCommandAndRemoveSlash(chain => chain.toggleBlockquote());
                break;
            case 'bulletList':
                runCommandAndRemoveSlash(chain => chain.toggleBulletList());
                break;
            case 'orderedList':
                runCommandAndRemoveSlash(chain => chain.toggleOrderedList());
                break;
            case 'taskList':
                runCommandAndRemoveSlash(chain => chain.toggleTaskList());
                break;
            case 'horizontalRule':
                runCommandAndRemoveSlash(chain => chain.setHorizontalRule());
                break;
            case 'imageUrl':
                handleInsertImageUrl();
                break;
            case 'imageFile':
                void handleInsertImageFile();
                break;
            case 'table':
                runCommandAndRemoveSlash(chain => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }));
                break;
            case 'collapsibleSection':
                runCommandAndRemoveSlash(chain => chain.setDetails());
                break;
        }
    }

    let colorUpdateRafId: number | null = null;
    let pendingColor: string | null = null;

    // Throttle native `<input type="color">` drag events to at most one ProseMirror transaction per
    // animation frame. Calling `.setColor()` without `.focus()` keeps the color dialog from fighting
    // focus while dragging (BubbleMenu stays open because the color input is inside `bubbleMenuElement`).
    function handleColorInput(e: Event): void {
        pendingColor = (e.target as HTMLInputElement).value;
        if (colorUpdateRafId !== null) {
            return;
        }
        colorUpdateRafId = requestAnimationFrame(() => {
            colorUpdateRafId = null;
            if (isDestroyed || pendingColor === null) {
                return;
            }
            const colorToApply = pendingColor;
            pendingColor = null;
            editor?.chain().setColor(colorToApply).run();
        });
    }

    function handleColorChange(e: Event): void {
        if (colorUpdateRafId !== null) {
            cancelAnimationFrame(colorUpdateRafId);
            colorUpdateRafId = null;
        }
        pendingColor = null;
        editor?.chain().setColor((e.target as HTMLInputElement).value).run();
    }

    onMount(() => {
        if (!bubbleMenuElement || !floatingMenuElement)
        {
            console.error("Menu elements not found on mount!");
            return;
        }

        editor = new Editor({
            element: editorElement,
            content: normalizeContentForTiptapEditor(cardDescription),
            contentType: 'markdown',
            editable: editable,
            editorProps: {
                attributes: {
                    spellcheck: "false"
                },
                handleKeyDown(view, event) {
                    const ctx = getSlashCommandContext(view.state);
                    if (!ctx || dismissedSlashPos === ctx.nodePos) {
                        return false;
                    }

                    const headingActive = view.state.selection.$anchor.parent.type.name === 'heading';
                    const matches = getMatchingSlashCommands(ctx.query, headingActive);
                    if (matches.length === 0) {
                        return false;
                    }

                    if (event.key === 'Tab' && !event.shiftKey) {
                        event.preventDefault();
                        const target = matches[Math.min(selectedSlashIndex, matches.length - 1)];
                        executeSlashCommand(target.id, ctx.query);
                        return true;
                    }
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        const target = matches[Math.min(selectedSlashIndex, matches.length - 1)];
                        executeSlashCommand(target.id, ctx.query);
                        return true;
                    }
                    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                        event.preventDefault();
                        selectedSlashIndex = (selectedSlashIndex + 1) % matches.length;
                        return true;
                    }
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                        event.preventDefault();
                        selectedSlashIndex = (selectedSlashIndex - 1 + matches.length) % matches.length;
                        return true;
                    }
                    if (event.key === 'Escape') {
                        // Dismiss only the slash menu and stop propagation so CardDetails stays open.
                        // `FloatingMenu` skips `shouldShow` when a transaction has no doc/selection change,
                        // so pass its `'hide'` meta command to hide it immediately.
                        event.preventDefault();
                        event.stopPropagation();
                        dismissedSlashPos = ctx.nodePos;
                        view.dispatch(view.state.tr.setMeta('floatingMenu', 'hide'));
                        return true;
                    }
                    return false;
                },
                handleClickOn(view, pos, node, nodePos, event, direct) {
                    const targetElement = event.target as HTMLElement;

                    // Handle LMB clicks on links via Tauri's opener plugin (`openPath` for local files/folders/attachments,
                    // `openUrl` for web/external URLs) so they open in the system default app instead of a new Tauri window.
                    const anchor = targetElement.closest("a");
                    const href = anchor?.getAttribute('href');
                    if (event.button === 0 && href) {
                        event.preventDefault();
                        event.stopPropagation();
                        void openLinkHref(href);
                        return true; // Signals that the "click" was handled
                    }

                    return false; // Let Tiptap handle other clicks
                },
            },
            extensions: [
                StarterKitExtension,
                BubbleMenu.configure({
                    element: bubbleMenuElement,
                    options: {
                        placement: "top-start"
                    },
                }),
                // Floating menu, for slash commands on a line starting with `/`
                FloatingMenu.extend({
                    addOptions() {
                        return {
                            ...this.parent?.(),
                            shouldShow: ({ state }) => {
                                const ctx = getSlashCommandContext(state);
                                if (!ctx || dismissedSlashPos === ctx.nodePos) {
                                    return false;
                                }
                                const headingActive = state.selection.$anchor.parent.type.name === 'heading';
                                return getMatchingSlashCommands(ctx.query, headingActive).length > 0;
                            },
                        };
                    },
                }).configure({
                    element: floatingMenuElement,
                    options: {
                        placement: 'bottom-start',
                    },
                }),
                Markdown.configure({
                    // Use a dedicated Marked instance per editor (instead of mutating the global `marked` singleton)
                    // with intraword fallbacks for `*` and `~~` when CommonMark rejects valid combinations like
                    // `a**bcd__efgh__**i` or `sdfq***__sffqsfd__***qsfdqsfd` next to punctuation delimiters.
                    marked: createMarkedInstance(),
                    markedOptions: {
                        gfm: true,
                        breaks: true,
                    }
                }),
                CodeBlockLowlightExtension,
                TaskList,
                TaskItemExtension,
                Table,
                TableRow,
                TableHeader,
                TableCell,
                TakmaLinkExtensionSvelte,
                Link.configure({
                    // Link clicks are handled in `editorProps.handleClickOn` via `@tauri-apps/plugin-opener`;
                    // disabling Tiptap's built-in handler prevents its `window.open()` fallback in the webview.
                    openOnClick: false,
                    autolink: true, // If enabled, adds links as you type
                    isAllowedUri: (url, ctx) => ctx.defaultValidate(url) || isLocalFileHref(url),
                    shouldAutoLink: (url) => {
                        // List of extensions which shouldn't be auto linked.
                        // We do not want these extensions to be auto linked, despite them being valid TLDs, as they
                        // correspond to well known file types. This prevents confusion when typing a filename and
                        // having it suddenly turn into a hyperlink.
                        const ignoredTLDs = [".md", ".zip", ".sh", ".py", ".rs", ".app", ".mov", ".pub"]

                        // Only block the auto link if the text was typed as a plain filename (without a http/https prefix)
                        // and ends with one of our ignored file extensions.
                        return !ignoredTLDs.some(ext => !url.toLowerCase().startsWith("http") && url.toLowerCase().endsWith(ext));
                    },
                    linkOnPaste: true, // Adds a link to the current selection if the pasted content only contains an url
                }).extend({
                    addKeyboardShortcuts() {
                        return {
                            'Mod-k': () => {
                                setLink();
                                return true;
                            },
                        }
                    },
                    renderHTML({HTMLAttributes}) {
                        return ['a', {...HTMLAttributes, title: HTMLAttributes.href}]
                    },
                    renderMarkdown(node: any, h: any) {
                        const href = node.attrs?.href ?? "";
                        const title = node.attrs?.title ?? "";
                        const text = h.renderChildren(node);
                        const destination = formatMarkdownLinkDestination(href);
                        return title ? `[${text}](${destination} "${title}")` : `[${text}](${destination})`;
                    },
                }),
                BoldExtension,
                UnderlineExtension,
                TextStyleExtension,
                Color,
                ImageExtension,
                FileHandler.configure({
                    onPaste: (currentEditor, files, htmlContent) => {
                        const imageFiles = files.filter(isImageFile);
                        if (imageFiles.length === 0) {
                            return false;
                        }

                        // Defer to ProseMirror when the clipboard contains rich HTML with real text or tables
                        // (e.g. Excel/Word pastes that also attach a preview bitmap). For pure image pastes
                        // and image-only HTML (e.g. Discord or browser "Copy Image", which puts an expiring
                        // CDN `<img>` alongside the PNG blob), save the local blob(s) instead and consume the paste.
                        if (htmlContent && !isImageOnlyHtml(htmlContent)) {
                            return false;
                        }

                        const boardId = selectedBoardId.value;
                        (async () => {
                            for (const file of imageFiles) {
                                const savedPath = sanitizeMarkdownImageFilePath(await saveFileToSaveDirectory(file, boardId));
                                if (currentEditor.isDestroyed) {
                                    return;
                                }
                                currentEditor.chain().focus().insertContent({
                                    type: 'image',
                                    attrs: { src: savedPath },
                                }).run();
                            }
                        })();

                        return true;
                    },
                }),
                DetailsExtension,
                DetailsContent,
                DetailsSummary,
                Placeholder.configure({
                    placeholder: ({ editor, pos }) => {
                        // Use O(1) ProseMirror `editor.isEmpty` instead of `editor.getMarkdown() === ""`;
                        // Placeholder runs on every transaction, so serializing Markdown here caused heavy typing lag.
                        if (editor.isEmpty) {
                            return I18n.t("addDetailedDescriptionMarkdown");
                        }
                        if (pos !== lastPlaceholderPos || !emptyLinePlaceholder) {
                            lastPlaceholderPos = pos;
                            emptyLinePlaceholder = Math.random() < 0.1
                                ? I18n.t("typeSlashCommandTip")
                                : I18n.t("typeSlashForCommands");
                        }
                        return emptyLinePlaceholder;
                    },
                }),
            ],
            onTransaction: () => {
                // Re-enable the slash menu as soon as the user moves to another paragraph or edits the slash text.
                if (editor) {
                    const ctx = getSlashCommandContext(editor.state);
                    const currentSlashText = ctx ? `/${ctx.query}` : "";
                    if (!ctx || ctx.nodePos !== dismissedSlashPos || currentSlashText !== lastSlashText) {
                        if (dismissedSlashPos !== null && (!ctx || ctx.nodePos !== dismissedSlashPos || currentSlashText !== lastSlashText)) {
                            dismissedSlashPos = null;
                        }
                    }
                    lastSlashText = currentSlashText;
                }

                // Defer state updates to after Svelte finishes its current reactive batch, coalescing
                // multiple transactions within the same tick into a single pass.
                // When clicking a TakmaLink, the selectedCardId $state change triggers a synchronous
                // re-render, during which the editor loses focus. The blur fires a ProseMirror
                // transaction, and Svelte 5 forbids $state mutations mid-render (`state_unsafe_mutation`).
                // tick() waits until the current render pass completes before updating.
                if (transactionSyncScheduled) {
                    return;
                }
                transactionSyncScheduled = true;
                tick().then(() => {
                    transactionSyncScheduled = false;
                    if (isDestroyed) {
                        return;
                    }
                    isTableActive = editor?.isActive('table') ?? false;
                    isLinkActive = editor?.isActive('link') ?? false;
                    isSelectionEmpty = editor?.state.selection.empty ?? false;
                    isHeading = editor?.isActive('heading') ?? false;
                    const nextSlashQuery = editor ? (getSlashCommandContext(editor.state)?.query ?? "") : "";
                    if (nextSlashQuery !== slashQuery) {
                        slashQuery = nextSlashQuery;
                        selectedSlashIndex = 0;
                    }
                });
            },
            onUpdate: ({editor}) => {
                let markdown = editor.getMarkdown();
                markdown = denormalizeSpacesInImagePaths(markdown);
                cardDescription = tiptapDetailsSummaryToMarkdownSyntax(markdown);
            },
            onCreate: ({editor}) => {
                // Force placeholder to show on initial load if editor is empty
                // This ensures the placeholder is visible without requiring user interaction
                if (editor.isEmpty) {
                    // Trigger a view update to show the placeholder
                    // This forces the placeholder extension to re-evaluate and display
                    const { state, view } = editor;
                    const transaction = state.tr;
                    view.dispatch(transaction);
                }
            },
        });
    });

    /**
     * Focuses the editor without scrolling its container, used when auto-focusing an empty
     * card description as the CardDetails popup opens.
     */
    export function focusEditor(): boolean
    {
        if (!editor || editor.isDestroyed || !editable)
        {
            return false;
        }
        editor.commands.focus('end', { scrollIntoView: false });
        return true;
    }

    /**
     * This function solves the problem where custom "takma://" links aren't recognized as links when the editor is initially loaded. Causing them to be displayed as a plain text string, rather than being displayed as the TakmaLink.svelte component. We solve this by parsing any Takma links and wrapping them with angle brackets, which will allow Tiptap's Markdown processor to recognize the Takma links as actual links.
      */
    function parseTakmaLinks(markdownContent: string): string
    {
        // Regex to find takma:// links that are not already wrapped in our span
        // - (?<!data-takma-link=") keeps already-processed spans intact
        // - (takma:\/\/[\w-]+(?:\/[\w-]+)?) captures the full link
        const takmaRegex = /(?<!data-takma-link=")(takma:\/\/[\w-]+(?:\/[\w-]+)?)/g;

        // Wrap plain takma links with an inline HTML span that our custom node
        // parses via parseHTML(). This avoids the Markdown -> link mark path
        // which would otherwise render as a regular link in TipTap v3.
        return markdownContent.replace(takmaRegex, (_match, link) => {
            return `<span data-takma-link="${link}">${link}</span>`;
        });
    }

    onDestroy(() => {
        isDestroyed = true;
        if (colorUpdateRafId !== null)
        {
            cancelAnimationFrame(colorUpdateRafId);
            colorUpdateRafId = null;
        }
        pendingColor = null;
        if (editor)
        {
            editor.destroy();
            editor = null;
        }
    });

    const runCommand = (command: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => {
        if (editor)
        {
            command(editor.chain().focus()).run();
        }
    }

    /**
     * Removes the active `/<command>` text from the current line if present, then runs the
     * provided command inside the same ProseMirror chain so Ctrl+Z undoes both as one step.
     */
    const runCommandAndRemoveSlash = (command: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => {
        if (!editor) return;

        const { state } = editor;
        const anchor = state.selection.$anchor;
        const currentNode = anchor.parent;
        const chain = editor.chain().focus();

        if (currentNode.textContent.trim().startsWith('/')) {
            const nodeStart = anchor.start(anchor.depth);
            const nodeEnd = anchor.end(anchor.depth);
            chain.deleteRange({ from: nodeStart, to: nodeEnd });
        }

        command(chain).run();
    }

    const setLink = () => {
        // Get the current URL if we are editing an existing link
        const previousUrl = editor?.getAttributes('link').href || "";

        const url = window.prompt(I18n.t("urlOfLink"), previousUrl);

        // If the user cancelled the prompt
        if (url === null)
        {
            return;
        }

        const normalizedUrl = normalizeLinkInput(url);

        // If the user cleared the input i.e. wants to remove the link
        if (normalizedUrl === "")
        {
            editor?.chain().focus().extendMarkRange('link').unsetLink().run();
            return;
        }

        editor?.chain().focus().extendMarkRange('link').setLink({ href: normalizedUrl }).run();
    }

    /**
     * Resolves a local link `href` into 1–2 candidate OS filesystem paths (percent-decoded first,
     * falling back to the raw string in case a filename literally contains `%20`).
     */
    async function resolveLocalPathCandidates(href: string): Promise<string[]> {
        const saveDir = SaveLoadManager.getSaveDirectoryPath();
        const isWindows = /^[a-zA-Z]:[\\/]|^\\\\/.test(saveDir);
        const toOsSeparators = (p: string) => isWindows ? p.replace(/\//g, "\\") : p;

        if (/^file:\/\//i.test(href)) {
            let pathPart = href.replace(/^file:\/\//i, "");
            if (/^localhost\//i.test(pathPart)) {
                pathPart = pathPart.slice("localhost".length);
            }
            if (/^\/[a-zA-Z]:[\\/]/.test(pathPart)) {
                // Standard Windows file URI: `file:///C:/Users/...` -> `C:/Users/...`
                pathPart = pathPart.slice(1);
            } else if (!pathPart.startsWith("/")) {
                // UNC file URI: `file://server/share/...` -> `//server/share/...`
                pathPart = "//" + pathPart;
            }
            const decoded = toOsSeparators(safeDecodeUriComponent(pathPart));
            const raw = toOsSeparators(pathPart);
            return decoded !== raw ? [decoded, raw] : [decoded];
        }

        if (/^\.\.?[\\/]/.test(href)) {
            const decoded = await join(saveDir, safeDecodeUriComponent(href));
            const raw = await join(saveDir, href);
            return decoded !== raw ? [decoded, raw] : [decoded];
        }

        const decoded = toOsSeparators(safeDecodeUriComponent(href));
        const raw = toOsSeparators(href);
        return decoded !== raw ? [decoded, raw] : [decoded];
    }

    /**
     * Opens a clicked link from the description: local files, folders, and relative Takma
     * attachment paths open via `openPath()`; external URLs open via `openUrl()`.
     */
    async function openLinkHref(rawHref: string): Promise<void> {
        const href = rawHref.trim();
        if (!href) {
            return;
        }

        if (isLocalFileHref(href)) {
            try {
                const candidates = await resolveLocalPathCandidates(href);
                let targetPath: string | null = null;
                let sawUncertainCheck = false;

                for (const candidate of candidates) {
                    try {
                        if (await exists(candidate)) {
                            targetPath = candidate;
                            break;
                        }
                    } catch {
                        // Some UNC shares or restricted parent paths can fail `exists()` even when
                        // the OS shell can still open them; fall back to trying `openPath()`.
                        sawUncertainCheck = true;
                    }
                }

                if (!targetPath) {
                    if (sawUncertainCheck && candidates.length > 0) {
                        targetPath = candidates[0];
                    } else {
                        await warn(`Linked local path does not exist: "${candidates[0] ?? href}"`);
                        toast.error(I18n.t("fileNoLongerExists"));
                        return;
                    }
                }

                await openPath(targetPath);
            } catch (err) {
                await warn(`Failed to open local link "${href}": ${err}`);
                toast.error(I18n.t("fileNoLongerExists"));
            }
            return;
        }

        try {
            await openUrl(href);
        } catch (err) {
            await warn(`Failed to open URL "${href}": ${err}`);
        }
    }

    /**
     * Adjusts the heading level of the Tiptap node at the current cursor position.
     *
     * - If the node at the cursor is already a heading:
     *   - Calculates a new heading level by subtracting the `value` from the current level.
     *   - A positive `value` *decreases* the heading level number (e.g., H3 becomes H2 if value is 1), therefore *increasing* the size of the heading.
     *   - A negative `value` *increases* the heading level number (e.g., H2 becomes H3 if value is -1), therefore *decreasing* the size of the heading.
     *   - The resulting level is clamped between 1 and 6 (inclusive).
     * - If the node at the cursor is not a heading (e.g., a paragraph):
     *   - Converts the node to a level 1 heading, ignoring the `value` parameter.
     *
     * @param value The amount to adjust the heading level by. Positive decreases level number (increasing the size of the heading), negative increases level number (decreasing the size of the heading).
     */
    function adjustHeading(value: number, removeSlash: boolean = false)
    {
        const runner = removeSlash ? runCommandAndRemoveSlash : runCommand;
        runner(chain =>
            chain.command(({ state, commands }) => {
                const { $from: from } = state.selection
                const node = from.node()

                if (node.type.name === "heading")
                {
                    const currentLevel = node.attrs.level;
                    const newLevel = Math.max(Math.min(currentLevel - value, 6), 1);
                    return commands.setNode("heading", {level: newLevel});
                }
                // If it's not a heading yet, make the line a heading
                else
                {
                    return commands.setNode("heading", { level: 1 });
                }
            })
        )
    }

    /**
     * Handles inserting an image into the Tiptap editor by prompting the user for a URL that points to an image
     */
    function handleInsertImageUrl()
    {
        const imgUrl = window.prompt(I18n.t("urlOfImage"));

        if (imgUrl)
        {
            runCommandAndRemoveSlash(chain => chain.setImage({src: imgUrl}));
        }
    }

    /**
     * Handles inserting an image into the Tiptap editor by showing a file picker to select an image file from disk
     */
    async function handleInsertImageFile()
    {
        const selected = await openDialog({
            multiple: false,
            filters: [{
                name: I18n.t("image"),
                extensions: imageExtensions
            }]
        });

        if (selected !== null && typeof(selected) === "string")
        {
            let imgUrl = sanitizeMarkdownImageFilePath(await saveAbsoluteFilePathToSaveDirectory(selected, selectedBoardId.value))
            runCommandAndRemoveSlash(chain => chain.setImage({src: imgUrl}));
        }
    }

    /**
     * Runs all custom parsing logic required before loading content into the Tiptap editor.
     *
     * @param markdownContent The raw Markdown string.
     * @returns The fully processed Markdown string ready for the Tiptap editor.
     */
    function normalizeContentForTiptapEditor(markdownContent: string): string {
        markdownContent = parseTakmaLinks(markdownContent);
        markdownContent = ensureBlockWrapperForImages(markdownContent);
        markdownContent = markdownDetailsSummaryToTiptapSyntax(markdownContent);
        markdownContent = normalizeSpacesInImagePaths(markdownContent);
        markdownContent = normalizeLocalMarkdownLinks(markdownContent);

        return markdownContent;
    }

    /**
     * Pre-processes Markdown content to insert a Zero Width Space (ZWSP)
     * before standalone inline images. This fixes a Tiptap V3 schema validation issue
     * (contentMatchAt) when an inline node is the first element after an empty block.
     * @param markdownContent The original Markdown string.
     * @returns The processed Markdown string.
     */
    function ensureBlockWrapperForImages(markdownContent: string): string {
        const ZWSP = '\u200B';

        // Regex: Finds an image markdown link: ![]()
        //        that is preceded only by the start of the string (^) or one or more newline characters (\n+).
        // The image link itself is captured in group 2.
        const imageOnlyRegex = /(\n|^)(\s*!\[.*?\]\(.*?\))/g;

        markdownContent = markdownContent.replace(imageOnlyRegex, (match, p1_preceding, p2_image) => {
            // p1_preceding is the preceding newlines/start of string
            // p2_image is the image markdown

            return p1_preceding + ZWSP + p2_image.trim();
        });

        return markdownContent;
    }

    /**
     * Converts Tiptap specific ":::details" Markdown syntax into standard HTML <details> and <summary> tags.
     *
     * @param text The raw markdown from Tiptap's editor.getMarkdown().
     * @returns Markdown mixed with standard HTML <details> and <summary> tags.
     */
    function tiptapDetailsSummaryToMarkdownSyntax(text: string): string {
        while (true) {
            // Find all openers
            // We list "detailsSummary" and "detailsContent" BEFORE "details"
            // so the regex doesn't prematurely match the "details" prefix.
            const openerRegex = /^:::(detailsSummary|detailsContent|details)(.*)$/gm;

            let lastOpener = null;
            let match;

            // Find the deepest/last nested block
            while ((match = openerRegex.exec(text)) !== null) {
                lastOpener = match;
            }

            if (!lastOpener) break;

            const [fullLine, tagName, params] = lastOpener;
            const startIndex = lastOpener.index;

            // Find the closer ":::"
            const textAfterOpener = text.slice(startIndex + fullLine.length);
            const closerRegex = /^:::$/m;
            const closerMatch = closerRegex.exec(textAfterOpener);

            if (!closerMatch) break;

            const closerIndexRelative = closerMatch.index;
            const closerLength = closerMatch[0].length;

            // Extract and Trim Content
            const rawContent = textAfterOpener.slice(0, closerIndexRelative);
            const content = rawContent.trim();

            // Generate Replacement HTML
            let replacement = "";
            if (tagName === "detailsSummary") {
                replacement = `<summary>${content}</summary>`;
            } else if (tagName === "detailsContent") {
                // Unwrap content: Just return the text inside
                replacement = content;
            } else if (tagName === "details") {
                // Check for {open} in the params captured from the first line
                const openAttr = params && params.includes("{open}") ? " open" : "";
                replacement = `<details${openAttr}>\n${content}\n</details>`;
            }

            // Replace
            const totalBlockLength = fullLine.length + closerIndexRelative + closerLength;
            text = text.slice(0, startIndex) + replacement + text.slice(startIndex + totalBlockLength);
        }

        return text;
    }

    /**
     * Converts standard HTML <details> and <summary> tags back into Tiptap specific ":::details" Markdown syntax.
     *
     * @param text The text containing HTML <details> and <summary> tags
     * @returns Text converted back to Tiptap Markdown syntax
     */
    function markdownDetailsSummaryToTiptapSyntax(text: string): string {
        // We loop until no <details> tags remain in the text
        while (true) {
            // REGEX EXPLANATION:
            // <details\b([^>]*)>       -> Match opening tag and capture attributes (Group 1)
            // (                         -> Start Group 2 (The Content)
            //   (?:                     -> Start non-capturing group for repetition
            //     (?!<details\b)        -> Negative Lookahead: Stop if we see a nested <details> start tag
            //     [\s\S]                -> Match ANY character (including newlines!)
            //   )*?                     -> Repeat lazily
            // )                         -> End Group 2
            // <\/details>               -> Match closing tag
            const leafDetailsRegex = /<details\b([^>]*)>((?:(?!<details\b)[\s\S])*?)<\/details>/i;

            const match = text.match(leafDetailsRegex);

            // If no match is found, we are done
            if (!match) break;

            // Perform the replacement for this specific block
            text = text.replace(leafDetailsRegex, (wholeMatch, attrs, innerContent) => {
                const openSyntax = attrs && attrs.toLowerCase().includes("open") ? " {open}" : "";

                // Extract <summary> using the same [\s\S] trick for safety
                const summaryRegex = /<summary>([\s\S]*?)<\/summary>/i;
                const summaryMatch = innerContent.match(summaryRegex);

                let summaryText = "Details"; // Default fallback
                let contentText = innerContent;

                if (summaryMatch) {
                    summaryText = summaryMatch[1].trim();
                    // Remove the summary tag to leave just the content
                    contentText = innerContent.replace(summaryRegex, "").trim();
                } else {
                    contentText = innerContent.trim();
                }

                // Return Tiptap Format
                // We ensure there are blank lines between every block so Tiptap parses it correctly.
                return `
:::details${openSyntax}

:::detailsSummary

${summaryText}

:::

:::detailsContent

${contentText}

:::

:::
`;
            });
        }

        return text;
    }

    /**
     * Replaces spaces in Markdown image paths with `%20` (URL encoding).
     *
     * This ensures Tiptap correctly parses images with spaces in their file paths. 
     * By default, Tiptap follows the CommonMark spec (https://spec.commonmark.org/0.18/#link-destination), 
     * which doesn't allow unencoded spaces in image paths unless wrapped in `< >`. 
     * If spaces aren't encoded as `%20` but left as is, Tiptap parses the `![]()` syntax as a regular text node rather
     * than an image.
     */
    function normalizeSpacesInImagePaths(markdownContent: string): string {
        return markdownContent.replaceAll(SaveLoadManager.getData().markdownImageLinkRegex, (match, imgSrc) => {
            if (!/^(https?:\/\/|data:)/i.test(imgSrc)) {
                return match.replace(imgSrc, imgSrc.replace(/\\/g, "/").replace(/\s/g, "%20"));
            }
            return match.replace(imgSrc, imgSrc.replace(/\s/g, "%20"));
        });
    }

    /**
     * Reverts URL-encoded spaces (`%20`) back to regular spaces in Markdown image file paths.
     * 
     * This undoes the encoding applied by {@link normalizeSpacesInImagePaths}. We only decode local file paths
     * and leave `http`/`https` URLs untouched, as they may legitimately require `%20`.
     */
    function denormalizeSpacesInImagePaths(markdownContent: string): string {
        return markdownContent.replaceAll(SaveLoadManager.getData().markdownImageLinkRegex, (match, imgSrc) => {
            if (!imgSrc.match(/^(http|https)/)) {
                return match.replace(imgSrc, imgSrc.replaceAll("%20", " "));
            }
            else {
                return match;
            }
        });
    }
</script>

<!-- Tiptap text editor component -->
<div bind:this={editorElement} class="editor-content" class:noBorder={!editable}></div>

<!-- Buttons to switch to the plain text editor, copy the description as Markdown or to copy the description as plain text -->
{#if cardDescription && editor && editable}
    <TextEditorActionButtons {cardDescription} tiptapEditor={editor} otherEditorName={I18n.t("plainTextEditor")} switchToOtherTextEditor={switchToPlainTextEditor}/>
{/if}

<!-- Floating Menu -->
<!-- Shown as a labeled command palette when typing `/` or an inline `/command` (e.g. `/summary`) -->
<div bind:this={floatingMenuElement} class="floating-menu">
    {#if editor && editable}
        {#each filteredSlashCommands as cmd, idx (cmd.id)}
            <button
                    onmousedown={(e) => e.preventDefault()}
                    onclick={() => executeSlashCommand(cmd.id, slashQuery)}
                    onmouseenter={() => selectedSlashIndex = idx}
                    class:active={cmd.activeCheck?.(editor) ?? false}
                    class:slash-selected={idx === Math.min(selectedSlashIndex, filteredSlashCommands.length - 1)}
                    class="menu-button"
                    title={cmd.title()}
            >
                {@html cmd.svg}{#if cmd.svgSuffix}{cmd.svgSuffix}{/if}
                <span class="slash-command-label">{cmd.label()}</span>
                <span class="slash-command-hint">{cmd.command}</span>
                {#if idx === Math.min(selectedSlashIndex, filteredSlashCommands.length - 1)}
                    <kbd class="slash-key-hint" aria-hidden="true">Tab</kbd>
                {/if}
            </button>
        {/each}
    {/if}
</div>

<!-- Bubble Menu -->
<!-- Shown on text selection or when within a table -->
<div bind:this={bubbleMenuElement} class="bubble-menu">
    {#if editor && editable}
        {#if !isSelectionEmpty}
            <button
                    onclick={() => runCommand(chain => chain.toggleBold())}
                    class:active={editor.isActive('bold')}
                    class="menu-button"
                    title={`${I18n.t("bold")} (Ctrl + B)`}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 384 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 64C0 46.3 14.3 32 32 32l48 0 16 0 128 0c70.7 0 128 57.3 128 128c0 31.3-11.3 60.1-30 82.3c37.1 22.4 62 63.1 62 109.7c0 70.7-57.3 128-128 128L96 480l-16 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-160L48 96 32 96C14.3 96 0 81.7 0 64zM224 224c35.3 0 64-28.7 64-64s-28.7-64-64-64L112 96l0 128 112 0zM112 288l0 128 144 0c35.3 0 64-28.7 64-64s-28.7-64-64-64l-32 0-112 0z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.toggleItalic())}
                    class:active={editor.isActive('italic')}
                    class="menu-button"
                    title={`${I18n.t("italic")} (Ctrl + I)`}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 384 512" xmlns="http://www.w3.org/2000/svg"><path d="M128 64c0-17.7 14.3-32 32-32l192 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-58.7 0L160 416l64 0c17.7 0 32 14.3 32 32s-14.3 32-32 32L32 480c-17.7 0-32-14.3-32-32s14.3-32 32-32l58.7 0L224 96l-64 0c-17.7 0-32-14.3-32-32z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.toggleUnderline())}
                    class:active={editor.isActive('underline')}
                    class="menu-button"
                    title={`${I18n.t("underline")} (Ctrl+U)`}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M16 64c0-17.7 14.3-32 32-32l96 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 128c0 53 43 96 96 96s96-43 96-96l0-128-16 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l96 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 128c0 88.4-71.6 160-160 160s-160-71.6-160-160L64 96 48 96C30.3 96 16 81.7 16 64zM0 448c0-17.7 14.3-32 32-32l384 0c17.7 0 32 14.3 32 32s-14.3 32-32 32L32 480c-17.7 0-32-14.3-32-32z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.toggleStrike())}
                    class:active={editor.isActive('strikethrough')}
                    class="menu-button"
                    title={I18n.t("strikethrough")}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M161.3 144c3.2-17.2 14-30.1 33.7-38.6c21.1-9 51.8-12.3 88.6-6.5c11.9 1.9 48.8 9.1 60.1 12c17.1 4.5 34.6-5.6 39.2-22.7s-5.6-34.6-22.7-39.2c-14.3-3.8-53.6-11.4-66.6-13.4c-44.7-7-88.3-4.2-123.7 10.9c-36.5 15.6-64.4 44.8-71.8 87.3c-.1 .6-.2 1.1-.2 1.7c-2.8 23.9 .5 45.6 10.1 64.6c4.5 9 10.2 16.9 16.7 23.9L32 224c-17.7 0-32 14.3-32 32s14.3 32 32 32l448 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-209.9 0-.4-.1-1.1-.3c-36-10.8-65.2-19.6-85.2-33.1c-9.3-6.3-15-12.6-18.2-19.1c-3.1-6.1-5.2-14.6-3.8-27.4zM348.9 337.2c2.7 6.5 4.4 15.8 1.9 30.1c-3 17.6-13.8 30.8-33.9 39.4c-21.1 9-51.7 12.3-88.5 6.5c-18-2.9-49.1-13.5-74.4-22.1c-5.6-1.9-11-3.7-15.9-5.4c-16.8-5.6-34.9 3.5-40.5 20.3s3.5 34.9 20.3 40.5c3.6 1.2 7.9 2.7 12.7 4.3c0 0 0 0 0 0s0 0 0 0c24.9 8.5 63.6 21.7 87.6 25.6c0 0 0 0 0 0l.2 0c44.7 7 88.3 4.2 123.7-10.9c36.5-15.6 64.4-44.8 71.8-87.3c3.6-21 2.7-40.4-3.1-58.1l-75.7 0c7 5.6 11.4 11.2 13.9 17.2z"></path></svg>
            </button>
            {#if !isHeading}
                <button
                        onclick={() => runCommand(chain => chain.toggleHeading({ level: 1 }))}
                        class:active={editor.isActive('heading', { level: 1 })}
                        class="menu-button"
                        title={I18n.t("heading")}
                >
                    <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 64C0 46.3 14.3 32 32 32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 112 224 0 0-112-16 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 144 0 176 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-144-224 0 0 144 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-176L48 96 32 96C14.3 96 0 81.7 0 64z"></path></svg>
                </button>
            {:else}
                <button
                        onclick={() => runCommand(chain => chain.toggleHeading({ level: 1 }))}
                        class:active={editor.isActive('heading', { level: 1 })}
                        class="menu-button"
                        title={I18n.t("heading")}
                >
                    <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 64C0 46.3 14.3 32 32 32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 112 224 0 0-112-16 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 144 0 176 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-144-224 0 0 144 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-176L48 96 32 96C14.3 96 0 81.7 0 64z"></path></svg>
                </button>
                <button
                        onclick={() => adjustHeading(1)}
                        class:active={editor.isActive('heading', { level: 1 })}
                        class="menu-button"
                        title={I18n.t("biggerHeading")}
                >
                    <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 64C0 46.3 14.3 32 32 32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 112 224 0 0-112-16 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 144 0 176 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-144-224 0 0 144 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-176L48 96 32 96C14.3 96 0 81.7 0 64z"></path></svg>+
                </button>
                <button
                        onclick={() => adjustHeading(-1)}
                        class:active={editor.isActive('heading', { level: 1 })}
                        class="menu-button"
                        title={I18n.t("smallerHeading")}
                >
                    <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 64C0 46.3 14.3 32 32 32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 112 224 0 0-112-16 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l48 0 48 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 144 0 176 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-144-224 0 0 144 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-48 0-48 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-176L48 96 32 96C14.3 96 0 81.7 0 64z"></path></svg>-
                </button>
            {/if}
            <button
                    onclick={setLink}
                    class:active={editor.isActive('link')}
                    class="menu-button"
                    title={`${I18n.t("setLink")} (Ctrl + K)`}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 640 512" xmlns="http://www.w3.org/2000/svg"><path d="M579.8 267.7c56.5-56.5 56.5-148 0-204.5c-50-50-128.8-56.5-186.3-15.4l-1.6 1.1c-14.4 10.3-17.7 30.3-7.4 44.6s30.3 17.7 44.6 7.4l1.6-1.1c32.1-22.9 76-19.3 103.8 8.6c31.5 31.5 31.5 82.5 0 114L422.3 334.8c-31.5 31.5-82.5 31.5-114 0c-27.9-27.9-31.5-71.8-8.6-103.8l1.1-1.6c10.3-14.4 6.9-34.4-7.4-44.6s-34.4-6.9-44.6 7.4l-1.1 1.6C206.5 251.2 213 330 263 380c56.5 56.5 148 56.5 204.5 0L579.8 267.7zM60.2 244.3c-56.5 56.5-56.5 148 0 204.5c50 50 128.8 56.5 186.3 15.4l1.6-1.1c14.4-10.3 17.7-30.3 7.4-44.6s-30.3-17.7-44.6-7.4l-1.6 1.1c-32.1 22.9-76 19.3-103.8-8.6C74 372 74 321 105.5 289.5L217.7 177.2c31.5-31.5 82.5-31.5 114 0c27.9 27.9 31.5 71.8 8.6 103.9l-1.1 1.6c-10.3 14.4-6.9 34.4 7.4 44.6s34.4 6.9 44.6-7.4l1.1-1.6C433.5 260.8 427 182 377 132c-56.5-56.5-148-56.5-204.5 0L60.2 244.3z"></path></svg>
            </button>
            {#if isLinkActive}
                <button
                        onclick={() => runCommand(chain => chain.unsetLink())}
                        class="menu-button"
                        title={I18n.t("unsetLink")}
                >
                    <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 640 512" xmlns="http://www.w3.org/2000/svg"><path d="M38.8 5.1C28.4-3.1 13.3-1.2 5.1 9.2S-1.2 34.7 9.2 42.9l592 464c10.4 8.2 25.5 6.3 33.7-4.1s6.3-25.5-4.1-33.7L489.3 358.2l90.5-90.5c56.5-56.5 56.5-148 0-204.5c-50-50-128.8-56.5-186.3-15.4l-1.6 1.1c-14.4 10.3-17.7 30.3-7.4 44.6s30.3 17.7 44.6 7.4l1.6-1.1c32.1-22.9 76-19.3 103.8 8.6c31.5 31.5 31.5 82.5 0 114l-96 96-31.9-25C430.9 239.6 420.1 175.1 377 132c-52.2-52.3-134.5-56.2-191.3-11.7L38.8 5.1zM239 162c30.1-14.9 67.7-9.9 92.8 15.3c20 20 27.5 48.3 21.7 74.5L239 162zM406.6 416.4L220.9 270c-2.1 39.8 12.2 80.1 42.2 110c38.9 38.9 94.4 51 143.6 36.3zm-290-228.5L60.2 244.3c-56.5 56.5-56.5 148 0 204.5c50 50 128.8 56.5 186.3 15.4l1.6-1.1c14.4-10.3 17.7-30.3 7.4-44.6s-30.3-17.7-44.6-7.4l-1.6 1.1c-32.1 22.9-76 19.3-103.8-8.6C74 372 74 321 105.5 289.5l61.8-61.8-50.6-39.9z"></path></svg>
                </button>
            {/if}
            <button
                    onclick={() => runCommand(chain => chain.toggleCode())}
                    class="menu-button"
                    title={`${I18n.t("code")} (Ctrl + E)`}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M190.4 354.1L91.9 256l98.4-98.1-30-29.9L32 256l128.4 128 30-29.9zm131.2 0L420 256l-98.4-98.1 30-29.9L480 256 351.6 384l-30-29.9z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.toggleCodeBlock())}
                    class="menu-button"
                    title={I18n.t("codeBlock")}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 640 512" xmlns="http://www.w3.org/2000/svg"><path d="M392.8 1.2c-17-4.9-34.7 5-39.6 22l-128 448c-4.9 17 5 34.7 22 39.6s34.7-5 39.6-22l128-448c4.9-17-5-34.7-22-39.6zm80.6 120.1c-12.5 12.5-12.5 32.8 0 45.3L562.7 256l-89.4 89.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0l112-112c12.5-12.5 12.5-32.8 0-45.3l-112-112c-12.5-12.5-32.8-12.5-45.3 0zm-306.7 0c-12.5-12.5-32.8-12.5-45.3 0l-112 112c-12.5 12.5-12.5 32.8 0 45.3l112 112c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L77.3 256l89.4-89.4c12.5-12.5 12.5-32.8 0-45.3z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.toggleBlockquote())}
                    class="menu-button"
                    title={I18n.t("quote")}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 216C0 149.7 53.7 96 120 96l8 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-8 0c-30.9 0-56 25.1-56 56l0 8 64 0c35.3 0 64 28.7 64 64l0 64c0 35.3-28.7 64-64 64l-64 0c-35.3 0-64-28.7-64-64l0-32 0-32 0-72zm256 0c0-66.3 53.7-120 120-120l8 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-8 0c-30.9 0-56 25.1-56 56l0 8 64 0c35.3 0 64 28.7 64 64l0 64c0 35.3-28.7 64-64 64l-64 0c-35.3 0-64-28.7-64-64l0-32 0-32 0-72z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.toggleBulletList())}
                    class="menu-button"
                    title={`${I18n.t("genericList")} (Ctrl + Shift + 8)`}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M40 48C26.7 48 16 58.7 16 72l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24L40 48zM192 64c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32L192 64zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-288 0zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-288 0zM16 232l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24l-48 0c-13.3 0-24 10.7-24 24zM40 368c-13.3 0-24 10.7-24 24l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24l-48 0z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.toggleOrderedList())}
                    class="menu-button"
                    title={`${I18n.t("numberedList")}  (Ctrl + Shift + 7)`}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M61.77 401l17.5-20.15a19.92 19.92 0 0 0 5.07-14.19v-3.31C84.34 356 80.5 352 73 352H16a8 8 0 0 0-8 8v16a8 8 0 0 0 8 8h22.83a157.41 157.41 0 0 0-11 12.31l-5.61 7c-4 5.07-5.25 10.13-2.8 14.88l1.05 1.93c3 5.76 6.29 7.88 12.25 7.88h4.73c10.33 0 15.94 2.44 15.94 9.09 0 4.72-4.2 8.22-14.36 8.22a41.54 41.54 0 0 1-15.47-3.12c-6.49-3.88-11.74-3.5-15.6 3.12l-5.59 9.31c-3.72 6.13-3.19 11.72 2.63 15.94 7.71 4.69 20.38 9.44 37 9.44 34.16 0 48.5-22.75 48.5-44.12-.03-14.38-9.12-29.76-28.73-34.88zM496 224H176a16 16 0 0 0-16 16v32a16 16 0 0 0 16 16h320a16 16 0 0 0 16-16v-32a16 16 0 0 0-16-16zm0-160H176a16 16 0 0 0-16 16v32a16 16 0 0 0 16 16h320a16 16 0 0 0 16-16V80a16 16 0 0 0-16-16zm0 320H176a16 16 0 0 0-16 16v32a16 16 0 0 0 16 16h320a16 16 0 0 0 16-16v-32a16 16 0 0 0-16-16zM16 160h64a8 8 0 0 0 8-8v-16a8 8 0 0 0-8-8H64V40a8 8 0 0 0-8-8H32a8 8 0 0 0-7.14 4.42l-8 16A8 8 0 0 0 24 64h8v64H16a8 8 0 0 0-8 8v16a8 8 0 0 0 8 8zm-3.91 160H80a8 8 0 0 0 8-8v-16a8 8 0 0 0-8-8H41.32c3.29-10.29 48.34-18.68 48.34-56.44 0-29.06-25-39.56-44.47-39.56-21.36 0-33.8 10-40.46 18.75-4.37 5.59-3 10.84 2.8 15.37l8.58 6.88c5.61 4.56 11 2.47 16.12-2.44a13.44 13.44 0 0 1 9.46-3.84c3.33 0 9.28 1.56 9.28 8.75C51 248.19 0 257.31 0 304.59v4C0 316 5.08 320 12.09 320z"></path></svg>
            </button>
            <button
                    onclick={handleInsertImageUrl}
                    class="menu-button"
                    title={I18n.t("setImageUsingUrl")}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg"><path d="M0 96C0 60.7 28.7 32 64 32l384 0c35.3 0 64 28.7 64 64l0 320c0 35.3-28.7 64-64 64L64 480c-35.3 0-64-28.7-64-64L0 96zM323.8 202.5c-4.5-6.6-11.9-10.5-19.8-10.5s-15.4 3.9-19.8 10.5l-87 127.6L170.7 297c-4.6-5.7-11.5-9-18.7-9s-14.2 3.3-18.7 9l-64 80c-5.8 7.2-6.9 17.1-2.9 25.4s12.4 13.6 21.6 13.6l96 0 32 0 208 0c8.9 0 17.1-4.9 21.2-12.8s3.6-17.4-1.4-24.7l-120-176zM112 192a48 48 0 1 0 0-96 48 48 0 1 0 0 96z"></path></svg>
            </button>
            <button
                    onclick={handleInsertImageFile}
                    class="menu-button"
                    title={I18n.t("setImageUsingFile")}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 384 512" xmlns="http://www.w3.org/2000/svg"><path d="M64 0C28.7 0 0 28.7 0 64L0 448c0 35.3 28.7 64 64 64l256 0c35.3 0 64-28.7 64-64l0-288-128 0c-17.7 0-32-14.3-32-32L224 0 64 0zM256 0l0 128 128 0L256 0zM64 256a32 32 0 1 1 64 0 32 32 0 1 1 -64 0zm152 32c5.3 0 10.2 2.6 13.2 6.9l88 128c3.4 4.9 3.7 11.3 1 16.5s-8.2 8.6-14.2 8.6l-88 0-40 0-48 0-48 0c-5.8 0-11.1-3.1-13.9-8.1s-2.8-11.2 .2-16.1l48-80c2.9-4.8 8.1-7.8 13.7-7.8s10.8 2.9 13.7 7.8l12.8 21.4 48.3-70.2c3-4.3 7.9-6.9 13.2-6.9z"></path></svg>
            </button>
            <button
                    onclick={() => runCommand(chain => chain.unsetAllMarks())}
                    class="menu-button"
                    title={I18n.t("clearFormatting")}
            >
                <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="2 4 18 18" xmlns="http://www.w3.org/2000/svg"><path d="M3.27 5 2 6.27l6.97 6.97L6.5 19h3l1.57-3.66L16.73 21 18 19.73 3.55 5.27 3.27 5zM6 5v.18L8.82 8h2.4l-.72 1.68 2.1 2.1L14.21 8H20V5H6z"/></svg>
            </button>
            <input
                    type="color"
                    class="menu-color-picker menu-button"
                    title={I18n.t("setTextColor")}
                    oninput={handleColorInput}
                    onchange={handleColorChange}
            />
        {/if}
        {#if isTableActive}
            <button onclick={() => runCommand(chain => chain.addColumnBefore())} class="menu-button" title="Add column before">{`←${I18n.t("column")}`}</button>
            <button onclick={() => runCommand(chain => chain.addColumnAfter())} class="menu-button" title="Add column after">{`${I18n.t("column")}→`}</button>
            <button onclick={() => runCommand(chain => chain.deleteColumn())} class="menu-button" title="Delete column">{I18n.t("deleteColumn")}</button>
            <button onclick={() => runCommand(chain => chain.addRowBefore())} class="menu-button" title="Add row before">{`↑${I18n.t("row")}`}</button>
            <button onclick={() => runCommand(chain => chain.addRowAfter())} class="menu-button" title="Add row after">{`${I18n.t("row")}↓`}</button>
            <button onclick={() => runCommand(chain => chain.deleteRow())} class="menu-button" title="Delete row">{I18n.t("deleteRow")}</button>
            <button onclick={() => runCommand(chain => chain.deleteTable())} class="menu-button" title="Delete table">{I18n.t("deleteTable")}</button>
        {/if}
    {/if}
</div>

<style>
    .floating-menu, .bubble-menu {
        /*
         * Hide the menus by default and keep them out of document flow so they don't reserve
         * invisible height below the editor before Tiptap positions them.
         * Tiptap will dynamically add `style="visibility: visible; opacity: 1;"` and `top`/`left` to show them.
         */
        position: absolute;
        top: 0;
        left: 0;
        visibility: hidden;
        opacity: 0;

        display: flex;
        flex-wrap: wrap;
        max-width: 22em;
        background-color: var(--background-color);
        padding: 0.25em;
        border-radius: 5px;
        box-shadow: 0 0 0.6em rgba(var(--main-text-rgb-values), 0.25);
        pointer-events: auto; /* Allow interaction */
        z-index: 1;
    }

    .floating-menu {
        flex-direction: column;
        flex-wrap: nowrap;
        min-width: 17em;
        max-width: 26em;
        max-height: 22em;
        overflow-y: auto;
        gap: 0.1em;
        z-index: 10;
    }

    .floating-menu .menu-button {
        width: 100%;
        margin: 0;
        padding: 0.35rem 0.6rem;
        /* Disable the background fade so row selection and the conditional Tab badge snap in lockstep. */
        transition: none;
    }

    .slash-command-hint {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.8em;
        color: var(--unselected-button);
        margin-left: 0.75em;
    }

    .menu-button {
        display: flex;
        align-items: center;
        gap: 0.45em;
        background: none;
        border: none;
        color: var(--main-text);
        padding: 0.3rem 0.6rem;
        margin: 0 0.1rem;
        cursor: pointer;
        border-radius: 3px;
        font-size: 0.9em;
        transition: background-color 0.2s ease;
        white-space: nowrap;
        align-content: center;
    }

    .bubble-menu .menu-button:hover,
    .floating-menu .menu-button.slash-selected {
        background-color: var(--border);
    }

    .slash-command-label {
        flex: 1;
        text-align: left;
    }

    .slash-key-hint {
        font-family: inherit;
        font-size: 0.75em;
        padding: 0.05em 0.4em;
        border-radius: 3px;
        border: 1px solid var(--unselected-button);
        color: var(--unselected-button);
        margin-left: 0.35em;
    }

    .menu-button.active {
        color: var(--main-text);
    }

    .menu-button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    .menu-button :global(svg) {
        width: 1.25em;
        height: 1.25em;
        flex-shrink: 0;
    }

    /* Tiptap editor content styling */
    .editor-content :global(.ProseMirror) {
        border: 2px solid transparent;
        padding: 0.5em 0.25em;
        min-height: 3em;
        border-radius: 0.5em;
        outline: none;
        transition: 0.3s;
        font-feature-settings: 'liga' on, 'clig' on !important;
        font-variant-ligatures: common-ligatures !important;
        word-break: break-word;
        white-space: break-spaces;
    }

    :global(.editor-content *:first-child) {
        margin-top: 0;
    }

    :global(.editor-content *:last-child) {
        margin-bottom: 0;
    }

    .editor-content :global(.ProseMirror-focused), .editor-content:hover :global(.ProseMirror) {
        box-shadow: 0 0 0 0;
        border: 2px solid var(--accent);
    }

    .noBorder :global(.ProseMirror-focused), .noBorder:hover :global(.ProseMirror) {
        border: 2px solid transparent;
    }

    .editor-content :global(a) {
        color: var(--color-accent-fg);
        cursor: pointer;
    }

    .editor-content :global(a:hover) {
        text-decoration: underline;
    }

    /* Ensures hyperlinked text remains visually distinct when selected.
       Standard selection highlighting overrides the text color, making links look identical to plain text. */
    .editor-content :global(a::selection) {
        color: var(--color-accent-fg);
        text-decoration: underline;

        background-color: rgba(var(--main-text-rgb-values), 0.1);
    }

    :global(.details) {
        display: flex;
        gap: 0.25rem;
        margin: 1.5rem 0;
        border: 1px solid var(--border);
        border-radius: 0.5rem;
        padding: 0.5rem;
    }

    :global(.details summary) {
        font-weight: bold;
    }

    :global(.details > button) {
        align-items: center;
        background: transparent;
        display: flex;
        font-size: 0.625rem;
        height: 1.25rem;
        justify-content: center;
        line-height: 1;
        margin-top: 0.1rem;
        padding: 0;
        width: 1.25rem;
        border: none;
        border-radius: 0.5em;
        transition: 0.2s;
        cursor: pointer;
    }

    :global(.details > button:hover) {
        background-color: var(--border);
    }

    :global(.details > button::before) {
        transition: 0.3s;
        content: '\25B6';
    }

    :global(.details.is-open > button::before) {
        transform: rotate(90deg);
    }

    :global(.details > div) {
        display: flex;
        flex-direction: column;
        gap: 1rem;
        width: 100%;
    }

    :global(.details > div > [data-type="detailsContent"] > :last-child) {
        margin-bottom: 0.5rem;
    }

    :global(.details .details) {
        margin: 0.5rem 0;
    }

    :global(summary::marker) {
        content: none;
    }

    /* Tiptap TaskList renders `<ul data-type="taskList"><li data-checked="..."><label><input type="checkbox"><span></span></label><div><p>...</p></div></li></ul>`.
       Without flex layout and list-style reset, checkboxes show bullet markers and push text onto the next line. */
    .editor-content :global(ul[data-type="taskList"]) {
        list-style: none;
        padding-left: 0;
    }

    .editor-content :global(ul[data-type="taskList"] li) {
        display: flex;
        align-items: flex-start;
        gap: 0.5em;
    }

    .editor-content :global(ul[data-type="taskList"] li > label) {
        flex: 0 0 auto;
        user-select: none;
        /* Match `.markdown-body`'s 1.5 line-height so the checkbox centers vertically on
           the first line even when a task item wraps across multiple lines. */
        display: flex;
        align-items: center;
        height: 1.5em;
    }

    .editor-content :global(ul[data-type="taskList"] li > div) {
        flex: 1 1 auto;
        min-width: 0;
    }

    .editor-content :global(ul[data-type="taskList"] li > div > p) {
        margin: 0;
    }

    /* Scope line-through to the item's own content rather than `> div` so checking a
       parent task does not cascade strikethrough onto unchecked nested subtasks. */
    .editor-content :global(ul[data-type="taskList"] li[data-checked="true"] > div > :not(ul):not(ol)) {
        text-decoration: line-through;
    }

    /* Matches Takma's custom checkbox styling (`CheckLists.svelte`, `Settings.svelte`),
       sized at 1.1em (~17.6px because `.markdown-body input` inherits 16px font-size)
       so it sits slightly smaller than checklist checkboxes (~20px) inside rich text. */
    .editor-content :global(ul[data-type="taskList"] input[type="checkbox"]) {
        width: 1.1em;
        height: 1.1em;
        margin: 0;
        color: var(--accent);
        -webkit-appearance: none;
        appearance: none;
        background: none;
        border: none;
        outline: 0;
        flex-grow: 0;
        flex-shrink: 0;
        border-radius: 0.25em;
        transition: background 300ms;
        cursor: pointer;
    }

    .editor-content :global(ul[data-type="taskList"] input[type="checkbox"]:focus) {
        outline: 0;
    }

    .editor-content :global(ul[data-type="taskList"] input[type="checkbox"]::before) {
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

    .editor-content :global(ul[data-type="taskList"] input[type="checkbox"]:hover::before) {
        box-shadow: inset 0 0 0 2px var(--unselected-button);
    }

    .editor-content :global(ul[data-type="taskList"] input[type="checkbox"]:checked) {
        background-color: currentcolor;
    }

    .editor-content :global(ul[data-type="taskList"] input[type="checkbox"]:checked::before) {
        box-shadow: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='2 2 20 20'%3E %3Cpath d='M15.88 8.29L10 14.17l-1.88-1.88a.996.996 0 1 0-1.41 1.41l2.59 2.59c.39.39 1.02.39 1.41 0L17.3 9.7a.996.996 0 0 0 0-1.41c-.39-.39-1.03-.39-1.42 0z' fill='%23fff'/%3E %3C/svg%3E");
    }

    .editor-content.noBorder :global(ul[data-type="taskList"] input[type="checkbox"]) {
        pointer-events: none;
    }

    .editor-content :global(ul[data-type="taskList"] ul[data-type="taskList"]) {
        padding-left: 1.5em;
    }

    .menu-color-picker {
        appearance: none;
        border: none;
        width: 2.5em;
        height: 2em;
        padding: 0.25em 0.5em;
    }

    .menu-color-picker::-webkit-color-swatch-wrapper {
        padding: 0;
    }

    .menu-color-picker::-webkit-color-swatch {
        border: none;
        border-radius: 0.25em;
    }

    /* Placeholder text for when the text editor is empty */
    :global(.tiptap p.is-editor-empty:first-child::before) {
        color: var(--unselected-button);
        content: attr(data-placeholder);
        float: left;
        height: 0;
        pointer-events: none;
    }

    :global(.ProseMirror p.is-empty::before) {
        /* Use the content from the data attribute added by the Tiptap placeholder extension */
        content: attr(data-placeholder);

        /* Styling to make it look like ghost text */
        color: var(--border);
        float: left; /* Helps with layout, e.g. placing cursor in front of the placeholder text */
        height: 0; /* Prevents the placeholder from affecting line height */
        pointer-events: none; /* Allows clicks to pass through to the underlying editor */
    }
</style>