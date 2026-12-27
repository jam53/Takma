import {convertFileSrc} from "@tauri-apps/api/core";
import {join} from "@tauri-apps/api/path";
import {SaveLoadManager} from "./SaveLoad/SaveLoadManager";

const MAX_CACHED_BACKGROUNDS = 8;

// Map preserves insertion order, giving O(1) LRU eviction while keeping decoded HTMLImageElement instances alive.
const decodedCache = new Map<string, { url: string; img: HTMLImageElement }>();
const inFlightPreloads = new Map<string, Promise<string>>();

/**
 * Synchronously returns the full-resolution asset URL if this board background has already been
 * decoded and is present in the LRU cache, or `null` otherwise.
 */
export function getDecodedBoardBackgroundUrl(relativePath: string): string | null
{
    if (!relativePath) return null;
    const entry = decodedCache.get(relativePath);
    if (!entry) return null;

    // Refresh LRU recency
    decodedCache.delete(relativePath);
    decodedCache.set(relativePath, entry);
    return entry.url;
}

/**
 * Resolves and off-thread decodes a board's full-resolution background image via `img.decode()`,
 * deduplicating concurrent requests and storing the decoded image in a bounded LRU cache.
 */
export function preloadBoardBackground(relativePath: string): Promise<string>
{
    if (!relativePath) return Promise.resolve("");

    const cachedUrl = getDecodedBoardBackgroundUrl(relativePath);
    if (cachedUrl) return Promise.resolve(cachedUrl);

    const existing = inFlightPreloads.get(relativePath);
    if (existing) return existing;

    const promise = (async () => {
        try
        {
            const url = convertFileSrc(await join(SaveLoadManager.getSaveDirectoryPath(), relativePath));
            const img = new Image();
            img.src = url;
            try
            {
                await img.decode();
            }
            catch
            {
                // Still use the resolved URL if decode() rejects (e.g. animated or unsupported format)
            }

            if (decodedCache.has(relativePath))
            {
                decodedCache.delete(relativePath);
            }
            else if (decodedCache.size >= MAX_CACHED_BACKGROUNDS)
            {
                const oldestKey = decodedCache.keys().next().value;
                if (oldestKey !== undefined) decodedCache.delete(oldestKey);
            }
            decodedCache.set(relativePath, {url, img});
            return url;
        }
        finally
        {
            inFlightPreloads.delete(relativePath);
        }
    })();

    inFlightPreloads.set(relativePath, promise);
    return promise;
}

/**
 * Removes a board background from the decoded cache (e.g. after the user replaces or deletes it).
 */
export function evictBoardBackground(relativePath: string): void
{
    if (!relativePath) return;
    decodedCache.delete(relativePath);
}
