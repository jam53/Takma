import leven from 'leven';

export interface ParsedSearchQuery {
    /** Exact phrases wrapped in double quotes (lowercased, trimmed). */
    phrases: string[];
    /** Remaining unquoted words (lowercased). */
    words: string[];
}

export interface HighlightSegment {
    text: string;
    highlighted: boolean;
}

const WORD_TOKEN_REGEX = /[\p{L}\p{N}]+/gu;

/**
 * Returns the maximum allowed Levenshtein edit distance for a query word of a given length.
 * Scaling by length prevents short queries (1-3 chars like "go" or "bug") from matching almost
 * every short word in the dictionary while still catching real typos on longer words.
 */
function getAllowedFuzzyDistance(wordLength: number, maxFuzzyDistance?: number): number {
    const lengthScaled = wordLength <= 3 ? 0 : wordLength <= 7 ? 1 : 2;
    return maxFuzzyDistance !== undefined ? Math.min(lengthScaled, maxFuzzyDistance) : lengthScaled;
}

/**
 * Returns true if `a` and `b` differ only by swapping two adjacent characters (e.g. "taks" vs "task").
 * Standard Levenshtein counts a transposition as 2 edits, which would otherwise fail the distance-1
 * threshold for 4-7 character words.
 */
function isSingleAdjacentTransposition(a: string, b: string): boolean {
    if (a.length !== b.length || a.length < 4) {
        return false;
    }
    let i = 0;
    while (i < a.length && a[i] === b[i]) {
        i++;
    }
    if (i + 1 >= a.length) {
        return false;
    }
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/**
 * Parses a search query into exact quoted phrases and remaining unquoted words, supporting mixed
 * queries such as `"project scope" plan`. Unclosed trailing quotes are treated as a phrase while
 * the user is still typing.
 */
export function parseSearchQuery(searchQuery: string): ParsedSearchQuery {
    const normalized = searchQuery.toLowerCase().trim();
    if (normalized.length === 0) {
        return { phrases: [], words: [] };
    }

    const phrases: string[] = [];
    const remainingParts: string[] = [];
    let i = 0;

    while (i < normalized.length) {
        if (normalized[i] === '"') {
            const closeIdx = normalized.indexOf('"', i + 1);
            if (closeIdx !== -1) {
                const phrase = normalized.slice(i + 1, closeIdx).trim();
                if (phrase.length > 0) {
                    phrases.push(phrase);
                }
                i = closeIdx + 1;
            } else {
                const trailingPhrase = normalized.slice(i + 1).trim();
                if (trailingPhrase.length > 0) {
                    phrases.push(trailingPhrase);
                }
                break;
            }
        } else {
            const nextQuote = normalized.indexOf('"', i);
            const slice = nextQuote === -1 ? normalized.slice(i) : normalized.slice(i, nextQuote);
            remainingParts.push(slice);
            i = nextQuote === -1 ? normalized.length : nextQuote;
        }
    }

    const words = remainingParts
        .join(' ')
        .split(/\s+/)
        .filter(w => w.length > 0);

    return { phrases, words };
}

/**
 * Strips Markdown and inline HTML syntax (such as colored `<span>` tags, `<details>`/`<summary>`,
 * image paths, and emphasis markers) so search matches and context snippets operate on readable
 * text rather than raw markup or image UUID filenames.
 */
export function stripMarkdownForSearch(markdown: string): string {
    if (!markdown) {
        return "";
    }

    return markdown
        // Replace Markdown images `![alt](path)` with their alt text so local `./Files/<uuid>` paths don't pollute search
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        // Strip inline HTML tags (`<span style="color: ...">`, `<details>`, `<summary>`, etc.)
        .replace(/<\/?[a-z][^>]*>/gi, ' ')
        // Unwrap Markdown links `[label](url)` while keeping the label text
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        // Strip heading/blockquote prefixes and emphasis/code delimiters
        .replace(/^\s{0,3}(?:#{1,6}\s+|>\s*)/gm, '')
        .replace(/(\*\*|__|~~|\+\+|`)/g, '')
        .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1')
        .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

function tokenizeWords(lowerText: string): string[] {
    return lowerText.match(WORD_TOKEN_REGEX) ?? [];
}

function wordMatchesTarget(
    queryWord: string,
    lowerText: string,
    targetWordSet: Set<string>,
    maxFuzzyDistance?: number
): "exact" | "fuzzy" | null {
    // Fast path: literal substring match (also covers punctuation/symbol queries like "c++", "v1.8", "#fff")
    if (lowerText.includes(queryWord)) {
        return "exact";
    }

    const allowedDistance = getAllowedFuzzyDistance(queryWord.length, maxFuzzyDistance);
    if (allowedDistance === 0) {
        return null;
    }

    for (const targetWord of targetWordSet) {
        // Length difference is a lower bound on Levenshtein distance; skip impossible candidates cheaply
        if (targetWord.length < 4 || Math.abs(targetWord.length - queryWord.length) > allowedDistance) {
            continue;
        }
        if (
            leven(queryWord, targetWord) <= allowedDistance ||
            isSingleAdjacentTransposition(queryWord, targetWord)
        ) {
            return "fuzzy";
        }
    }

    return null;
}

/**
 * Evaluates a search query against a body of text, returning whether every phrase and word matched
 * along with whether any term required fuzzy matching.
 */
export function matchSearchInText(
    searchQuery: string,
    searchableText: string,
    maxFuzzyDistance?: number
): { matched: boolean; usedFuzzy: boolean } {
    const { phrases, words } = parseSearchQuery(searchQuery);
    if (phrases.length === 0 && words.length === 0) {
        return { matched: true, usedFuzzy: false };
    }

    const lowerText = searchableText.toLowerCase();

    for (const phrase of phrases) {
        if (!lowerText.includes(phrase)) {
            return { matched: false, usedFuzzy: false };
        }
    }

    if (words.length === 0) {
        return { matched: true, usedFuzzy: false };
    }

    // Lazily tokenize words only if a query word misses the fast substring check
    let targetWordSet: Set<string> | null = null;
    let usedFuzzy = false;

    for (const word of words) {
        if (lowerText.includes(word)) {
            continue;
        }

        const allowedDistance = getAllowedFuzzyDistance(word.length, maxFuzzyDistance);
        if (allowedDistance === 0) {
            return { matched: false, usedFuzzy: false };
        }

        if (targetWordSet === null) {
            targetWordSet = new Set(tokenizeWords(lowerText));
        }

        const result = wordMatchesTarget(word, lowerText, targetWordSet, maxFuzzyDistance);
        if (result === null) {
            return { matched: false, usedFuzzy: false };
        }
        if (result === "fuzzy") {
            usedFuzzy = true;
        }
    }

    return { matched: true, usedFuzzy };
}

/**
 * Text search logic supporting empty queries, `"exact phrases"`, mixed quoted/unquoted queries,
 * and length-scaled fuzzy matching (exact only for 1-3 chars, 1 edit + adjacent transpositions
 * for 4-7 chars, up to 2 edits for 8+ chars).
 *
 * @param searchQuery The string to search for.
 * @param searchableText The body of text to search within.
 * @param maxFuzzyDistance Optional cap on Levenshtein distance for fuzzy matching.
 * @returns True if all query phrases and words match, false otherwise.
 */
export function performSearchInText(searchQuery: string, searchableText: string, maxFuzzyDistance?: number): boolean {
    return matchSearchInText(searchQuery, searchableText, maxFuzzyDistance).matched;
}

/**
 * Finds all character ranges `[start, end)` in `text` that match any phrase or word in `searchQuery`
 * (including fuzzy word matches), merged and sorted in ascending order.
 */
export function findMatchRanges(text: string, searchQuery: string): Array<[number, number]> {
    const { phrases, words } = parseSearchQuery(searchQuery);
    if (!text || (phrases.length === 0 && words.length === 0)) {
        return [];
    }

    const lowerText = text.toLowerCase();
    const ranges: Array<[number, number]> = [];

    // Collect literal substring matches for all phrases and words
    for (const term of [...phrases, ...words]) {
        let searchFrom = 0;
        while (searchFrom < lowerText.length) {
            const idx = lowerText.indexOf(term, searchFrom);
            if (idx === -1) break;
            ranges.push([idx, idx + term.length]);
            searchFrom = idx + term.length;
        }
    }

    // Only highlight fuzzy matches for unquoted words that didn't already match literally in this text
    const fuzzyWords = words.filter(w => getAllowedFuzzyDistance(w.length) > 0 && !lowerText.includes(w));
    if (fuzzyWords.length > 0) {
        const tokenRegex = new RegExp(WORD_TOKEN_REGEX.source, 'gu');
        let match: RegExpExecArray | null;
        while ((match = tokenRegex.exec(lowerText)) !== null) {
            const token = match[0];
            if (token.length < 4) continue;
            for (const qWord of fuzzyWords) {
                const allowed = getAllowedFuzzyDistance(qWord.length);
                if (Math.abs(token.length - qWord.length) > allowed) continue;
                if (leven(qWord, token) <= allowed || isSingleAdjacentTransposition(qWord, token)) {
                    ranges.push([match.index, match.index + token.length]);
                    break;
                }
            }
        }
    }

    if (ranges.length === 0) {
        return [];
    }

    // Merge overlapping or adjacent ranges
    ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged: Array<[number, number]> = [ranges[0]];
    for (let i = 1; i < ranges.length; i++) {
        const prev = merged[merged.length - 1];
        const curr = ranges[i];
        if (curr[0] <= prev[1]) {
            prev[1] = Math.max(prev[1], curr[1]);
        } else {
            merged.push(curr);
        }
    }

    return merged;
}

/**
 * Splits `text` into plain and highlighted segments matching `searchQuery` (exact phrases,
 * substrings, and fuzzy word matches). Returning structured segments lets Svelte render matches
 * safely without `{@html}`.
 */
export function getHighlightSegments(text: string, searchQuery: string): HighlightSegment[] {
    if (!text) {
        return [];
    }

    const ranges = findMatchRanges(text, searchQuery);
    if (ranges.length === 0) {
        return [{ text, highlighted: false }];
    }

    const segments: HighlightSegment[] = [];
    let cursor = 0;
    for (const [start, end] of ranges) {
        if (start > cursor) {
            segments.push({ text: text.slice(cursor, start), highlighted: false });
        }
        segments.push({ text: text.slice(start, end), highlighted: true });
        cursor = end;
    }
    if (cursor < text.length) {
        segments.push({ text: text.slice(cursor), highlighted: false });
    }
    return segments;
}

/**
 * Extracts a compact snippet centered around the first match in `text` (snapped to word
 * boundaries with `…` ellipses when truncated), or `null` if `text` has no match for `searchQuery`.
 */
export function extractMatchSnippet(text: string, searchQuery: string, radius: number = 40): string | null {
    const cleanText = text.replace(/\s+/g, ' ').trim();
    if (!cleanText) {
        return null;
    }

    const ranges = findMatchRanges(cleanText, searchQuery);
    if (ranges.length === 0) {
        return null;
    }

    const [matchStart, matchEnd] = ranges[0];
    let start = Math.max(0, matchStart - radius);
    let end = Math.min(cleanText.length, matchEnd + radius);

    // Snap boundaries to nearby whitespace so snippets don't start or end mid-word
    if (start > 0) {
        const spaceAfter = cleanText.indexOf(' ', start);
        if (spaceAfter !== -1 && spaceAfter < matchStart) {
            start = spaceAfter + 1;
        }
    }
    if (end < cleanText.length) {
        const spaceBefore = cleanText.lastIndexOf(' ', end);
        if (spaceBefore > matchEnd) {
            end = spaceBefore;
        }
    }

    const prefix = start > 0 ? '…' : '';
    const suffix = end < cleanText.length ? '…' : '';
    return `${prefix}${cleanText.slice(start, end).trim()}${suffix}`;
}
