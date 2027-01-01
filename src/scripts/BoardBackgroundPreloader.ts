import {isBrowserLoadableUrl} from "./ThumbnailGenerator";

const MAX_CACHED_BACKGROUNDS = 8;

const decodedCache = new Map<string, { url: string; img: HTMLImageElement }>();
const inFlightPreloads = new Map<string, Promise<string>>();

export function getDecodedBoardBackgroundUrl(relativePath: string): string | null
{
    if (!relativePath || !isBrowserLoadableUrl(relativePath)) return null;
    const entry = decodedCache.get(relativePath);
    if (!entry) return null;

    decodedCache.delete(relativePath);
    decodedCache.set(relativePath, entry);
    return entry.url;
}

/**
 * Pre-decodes real browser-loadable board backgrounds (such as bundled `/demo/*.avif` wallpapers)
 * and returns `""` for local desktop paths that don't exist in the browser so boards fall back
 * cleanly to the theme `--background-color`.
 */
export function preloadBoardBackground(relativePath: string): Promise<string>
{
    if (!relativePath || !isBrowserLoadableUrl(relativePath)) return Promise.resolve("");

    const cachedUrl = getDecodedBoardBackgroundUrl(relativePath);
    if (cachedUrl) return Promise.resolve(cachedUrl);

    const existing = inFlightPreloads.get(relativePath);
    if (existing) return existing;

    const promise = (async () => {
        try
        {
            const img = new Image();
            img.src = relativePath;
            try
            {
                await img.decode();
            }
            catch
            {
                // Still use the resolved URL if decode() rejects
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
            decodedCache.set(relativePath, {url: relativePath, img});
            return relativePath;
        }
        finally
        {
            inFlightPreloads.delete(relativePath);
        }
    })();

    inFlightPreloads.set(relativePath, promise);
    return promise;
}

export function evictBoardBackground(relativePath: string): void
{
    if (!relativePath) return;
    decodedCache.delete(relativePath);
}
