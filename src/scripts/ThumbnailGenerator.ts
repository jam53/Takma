import {exists, writeFile, readFile, mkdir} from "@tauri-apps/plugin-fs";
import {convertFileSrc} from "@tauri-apps/api/core";
import {SaveLoadManager} from "./SaveLoad/SaveLoadManager";
import {join} from "@tauri-apps/api/path";
import {imageExtensions, videoExtensions} from "./TakmaDataFolderIO";
import {debug} from "@tauri-apps/plugin-log";
import XXH from "xxhashjs";
import ThumbnailWorker from "./Thumbnail.worker.ts?worker";

// Synchronous in-memory map of already-resolved `convertFileSrc(...)` thumbnail URLs.
// Even when a thumbnail already exists on disk, `getThumbnail(...)` is async because of Tauri IPC calls
// (`join`, `getTempDirectoryPath`, `exists`), so a freshly mounted component (such as a svelte-dnd-action
// shadow placeholder or dropped `<Card>`) would render `<img src="">` for a few frames and visibly blink.
// `getCachedThumbnail(...)` lets callers grab the URL synchronously on frame 0 while `getThumbnail(...)`
// still runs asynchronously right after to verify on disk / pick up newly generated thumbnails.
const thumbnailUrlCache = new Map<string, string>();

// Deduplicates concurrent video frame extractions for the same cache key, and remembers videos
// that failed decoding in this session (e.g. unsupported codec in an `.mkv`) so reopening a card
// doesn't repeatedly stall on a file the webview cannot decode.
const inFlightVideoThumbnails = new Map<string, Promise<string | null>>();
const failedVideoThumbnails = new Set<string>();

// Cap concurrent `<video>` decoders so a card with many video attachments doesn't exhaust
// WebView2/WebKit media decoder slots or stutter the UI.
const MAX_CONCURRENT_VIDEO_DECODES = 2;
let activeVideoDecodes = 0;
const videoDecodeQueue: Array<() => void> = [];

// Timeouts for `<video>` frame capture:
// - 8s overall ceiling so a stalled/corrupt stream never leaks a decoder indefinitely.
// - 2.5s seek fallback after `loadeddata` so `.mkv` files without a seek index still capture
//   their already-decoded first frame instead of timing out waiting for `seeked`.
const VIDEO_THUMBNAIL_TIMEOUT_MS = 8000;
const VIDEO_SEEK_FALLBACK_MS = 2500;

function runWithVideoDecodeSlot<T>(task: () => Promise<T>): Promise<T>
{
    return new Promise<T>((resolve, reject) => {
        const start = () => {
            activeVideoDecodes++;
            task().then(resolve, reject).finally(() => {
                activeVideoDecodes--;
                const next = videoDecodeQueue.shift();
                if (next) {
                    next();
                }
            });
        };

        if (activeVideoDecodes < MAX_CONCURRENT_VIDEO_DECODES) {
            start();
        } else {
            videoDecodeQueue.push(start);
        }
    });
}

// Scoped by save directory for relative paths so switching save folders mid-session cannot return stale URLs.
function getThumbnailCacheKey(imgPath: string, maxPixelSize: number, imgPathIsAbsolute: boolean): string
{
    const baseScope = imgPathIsAbsolute ? "abs" : SaveLoadManager.getSaveDirectoryPath();
    return `${baseScope}:${maxPixelSize}:${imgPath}`;
}

/**
 * Synchronously returns a previously resolved thumbnail URL from memory if available,
 * avoiding a blank frame while `getThumbnail(...)` waits on async Tauri filesystem IPC calls.
 */
export function getCachedThumbnail(imgPath: string, maxPixelSize: number, imgPathIsAbsolute: boolean = false): string | undefined
{
    return thumbnailUrlCache.get(getThumbnailCacheKey(imgPath, maxPixelSize, imgPathIsAbsolute));
}

/**
 * Retrieves a thumbnail for the given image path and target size. If a cached thumbnail already exists, it returns the cached version.
 * Otherwise, it generates a new thumbnail in the background and returns the original full-resolution image immediately.
 *
 * This method is used to display high-resolution images at smaller sizes, which helps avoid performance issues by loading scaled-down versions (thumbnails), thus reducing lag caused by loading full-resolution images.
 *
 * @param {string} imgPath - The path to the original high-resolution image.
 * @param {number} maxPixelSize - The maximum pixel size for the longest side of the thumbnail (either width or height), to which the image will be scaled down to while maintaining its aspect ratio.
 * @param {boolean} imgPathIsAbsolute - Indicates whether the provided `imgPath` is an absolute path. If false, the path will be resolved relative to Takma's save directory.
 * @returns {Promise<string>} - A promise that resolves to the URL of the thumbnail or the full-resolution image if not cached.
 */
export async function getThumbnail(imgPath: string, maxPixelSize: number, imgPathIsAbsolute: boolean = false): Promise<string>
{
    const hashedImgName: string = XXH.h64(imgPath + maxPixelSize, 0).toString(16); // We include both the `imgPath` and `maxPixelSize` in the hash to handle cases where the same `imgPath` is used in multiple places in the UI with different resolutions. If we only hashed the `imgPath`, we could risk overwriting cached images that were previously generated at different resolutions. By hashing both the image URL and the target size, we ensure that each unique image/size combination has its own cached thumbnail, avoiding conflicts between different resolution variants.

    let absoluteImgPath = imgPathIsAbsolute ? imgPath : await join(SaveLoadManager.getSaveDirectoryPath(), imgPath); // Image paths in Takma are stored relative to the save directory. This resolves the relative path to an absolute one.
    let absoluteThumbnailPath = await join(await SaveLoadManager.getTempDirectoryPath(), hashedImgName);

    const cacheKey = getThumbnailCacheKey(imgPath, maxPixelSize, imgPathIsAbsolute);

    // We don't generate thumbnails for GIFs, to preserve their motion.
    if (absoluteImgPath.getFileExtension().toLowerCase() === "gif" || !imageExtensions.includes(absoluteImgPath.getFileExtension().toLowerCase()))
    {
        const url = convertFileSrc(absoluteImgPath);
        thumbnailUrlCache.set(cacheKey, url);
        return url;
    }
    else if (await exists(absoluteThumbnailPath))
    {
        const url = convertFileSrc(absoluteThumbnailPath);
        thumbnailUrlCache.set(cacheKey, url);
        return url;
    }
    else
    {
        generateThumbnailInWorker(absoluteImgPath, maxPixelSize, absoluteThumbnailPath).then(
            url => thumbnailUrlCache.set(cacheKey, url),
            () => {}
        ); // We don't await this function since we want the thumbnail generation to happen in the background, instead we immediately return the full res image below
        const url = convertFileSrc(absoluteImgPath); // Return the original full-resolution image while the thumbnail is being generated asynchronously.
        thumbnailUrlCache.set(cacheKey, url);
        return url;
    }
}

/**
 * Generates a thumbnail inside a Web Worker for the given image by scaling it to the target size and saves it to the specified directory.
 *
 * The worker:
 * - receives an ArrayBuffer (original image data)
 * - decodes and scales it using OffscreenCanvas
 * - sends back a WebP buffer
 *
 * This avoids blocking the main UI thread.
 *
 * @param {string} imgPath - The path to the source image.
 * @param {number} maxPixelSize - The maximum pixel size for the thumbnail's longest side (width or height).
 * @param {string} thumbnailPath - The absolute path where the thumbnail will be saved.
 * @returns {Promise<string>} - A promise that resolves to the URL of the saved thumbnail.
 */
async function generateThumbnailInWorker(
    imgPath: string,
    maxPixelSize: number,
    thumbnailPath: string
): Promise<string>
{
    return new Promise(async (resolve, reject) => {
        const worker = new ThumbnailWorker();

        worker.onmessage = async (
            e: MessageEvent<{ buffer?: ArrayBuffer; error?: string }>
        ) => {
            if (e.data.error) {
                console.error("Thumbnail worker error:", e.data.error);
                worker.terminate();
                reject(new Error(e.data.error));
                return;
            }

            try {
                const buffer = e.data.buffer!;
                await mkdir(thumbnailPath.getDirectoryPath(), {recursive: true});
                await writeFile(thumbnailPath, new Uint8Array(buffer));
                worker.terminate();
                resolve(convertFileSrc(thumbnailPath));
            } catch (err) {
                worker.terminate();
                reject(err);
            }
        };

        try {
            const fileBytes: Uint8Array = await readFile(imgPath);

            worker.postMessage(
                {
                    fileBytes: fileBytes.buffer,
                    maxPixelSize,
                },
                [fileBytes.buffer] // Transfer ownership to worker
            );
        } catch (err) {
            worker.terminate();
            reject(err);
        }
    });
}

/**
 * Retrieves or generates a cached thumbnail for a local video file.
 *
 * Unlike {@link getThumbnail} for images, a video cannot be displayed directly in an `<img>`
 * tag while generating, so this awaits frame extraction on first load and returns `null` if
 * the webview cannot decode the video's container or codec (allowing callers to fall back
 * cleanly to the file extension badge).
 *
 * Extracted thumbnails are cached in Takma's temp directory using the same hash scheme as
 * image thumbnails, so subsequent opens resolve from disk without spawning a `<video>` decoder.
 *
 * @param videoPath - Relative (from Takma's save directory) or absolute path to the video file.
 * @param maxPixelSize - Target pixel size for the shorter edge of the thumbnail.
 * @param videoPathIsAbsolute - Whether `videoPath` is already an absolute filesystem path.
 * @returns A `convertFileSrc(...)` URL for the cached WebP/JPEG thumbnail, or `null` on decode failure.
 */
export async function getVideoThumbnail(
    videoPath: string,
    maxPixelSize: number,
    videoPathIsAbsolute: boolean = false
): Promise<string | null>
{
    const ext = videoPath.getFileExtension().toLowerCase();
    if (!videoExtensions.includes(ext))
    {
        return null;
    }

    const cacheKey = getThumbnailCacheKey(videoPath, maxPixelSize, videoPathIsAbsolute);
    if (failedVideoThumbnails.has(cacheKey))
    {
        return null;
    }

    const hashedName: string = XXH.h64(videoPath + maxPixelSize, 0).toString(16);
    const absoluteVideoPath = videoPathIsAbsolute
        ? videoPath
        : await join(SaveLoadManager.getSaveDirectoryPath(), videoPath);
    const absoluteThumbnailPath = await join(await SaveLoadManager.getTempDirectoryPath(), hashedName);

    if (await exists(absoluteThumbnailPath))
    {
        const url = convertFileSrc(absoluteThumbnailPath);
        thumbnailUrlCache.set(cacheKey, url);
        return url;
    }

    const existingJob = inFlightVideoThumbnails.get(cacheKey);
    if (existingJob)
    {
        return existingJob;
    }

    const job = runWithVideoDecodeSlot(async (): Promise<string | null> => {
        try {
            // Re-check disk cache in case another caller finished while this job was queued.
            if (await exists(absoluteThumbnailPath)) {
                const url = convertFileSrc(absoluteThumbnailPath);
                thumbnailUrlCache.set(cacheKey, url);
                return url;
            }

            const videoUrl = convertFileSrc(absoluteVideoPath);
            const buffer = await extractVideoFrameAsWebp(videoUrl, maxPixelSize, videoPath);
            if (!buffer) {
                failedVideoThumbnails.add(cacheKey);
                return null;
            }

            await mkdir(absoluteThumbnailPath.getDirectoryPath(), {recursive: true});
            await writeFile(absoluteThumbnailPath, new Uint8Array(buffer));

            const url = convertFileSrc(absoluteThumbnailPath);
            thumbnailUrlCache.set(cacheKey, url);
            return url;
        } catch (err) {
            void debug(`Video thumbnail generation failed for "${videoPath}": ${err}`);
            failedVideoThumbnails.add(cacheKey);
            return null;
        } finally {
            inFlightVideoThumbnails.delete(cacheKey);
        }
    });

    inFlightVideoThumbnails.set(cacheKey, job);
    return job;
}

function encodeCanvasToThumbnailBuffer(canvas: HTMLCanvasElement): Promise<ArrayBuffer | null>
{
    const toBlobWithType = (type: string): Promise<Blob | null> =>
        new Promise(resolve => canvas.toBlob(blob => resolve(blob), type, 0.85));

    return (async () => {
        const blob = (await toBlobWithType("image/webp")) ?? (await toBlobWithType("image/jpeg"));
        return blob ? await blob.arrayBuffer() : null;
    })();
}

/**
 * Decodes a representative frame from `videoUrl` using an off-DOM `<video>` element and
 * encodes it to a scaled WebP (or JPEG fallback) buffer.
 *
 * Streams directly from Tauri's `asset://` protocol instead of reading the whole file into
 * RAM via `readFile()`, which avoids OOMing on large recordings. Always releases the `<video>`
 * source in teardown so Windows file handles are not left locked.
 */
function extractVideoFrameAsWebp(
    videoUrl: string,
    maxPixelSize: number,
    debugLabel: string
): Promise<ArrayBuffer | null>
{
    return new Promise((resolve) => {
        const video = document.createElement("video");
        // Required so drawing from Tauri's cross-origin `asset://` protocol does not taint the canvas.
        video.crossOrigin = "anonymous";
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";

        let settled = false;
        let seekPending = false;
        let overallTimer: ReturnType<typeof setTimeout> | null = null;
        let seekFallbackTimer: ReturnType<typeof setTimeout> | null = null;

        const cleanup = () => {
            if (overallTimer !== null) {
                clearTimeout(overallTimer);
                overallTimer = null;
            }
            if (seekFallbackTimer !== null) {
                clearTimeout(seekFallbackTimer);
                seekFallbackTimer = null;
            }
            video.removeEventListener("loadedmetadata", onLoadedMetadata);
            video.removeEventListener("loadeddata", onLoadedData);
            video.removeEventListener("seeked", onSeeked);
            video.removeEventListener("error", onError);
            // Explicitly clear src + call load() to abort range requests and release OS file handles.
            video.pause();
            video.removeAttribute("src");
            video.load();
        };

        const finish = (buffer: ArrayBuffer | null) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(buffer);
        };

        const captureFrame = () => {
            if (settled) return;
            if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
                return;
            }

            // Lock immediately before async `toBlob` so late video events cannot trigger a second capture.
            settled = true;

            try {
                const minDim = Math.min(video.videoWidth, video.videoHeight);
                let scale = Math.min(1, maxPixelSize / minDim);
                let w = Math.max(1, Math.round(video.videoWidth * scale));
                let h = Math.max(1, Math.round(video.videoHeight * scale));

                // Clamp extreme aspect ratios so ultra-wide recordings don't allocate huge canvases.
                const maxEdgeCap = maxPixelSize * 3;
                if (Math.max(w, h) > maxEdgeCap) {
                    const clampScale = maxEdgeCap / Math.max(w, h);
                    w = Math.max(1, Math.round(w * clampScale));
                    h = Math.max(1, Math.round(h * clampScale));
                }

                const canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    cleanup();
                    resolve(null);
                    return;
                }

                ctx.drawImage(video, 0, 0, w, h);
                cleanup();

                encodeCanvasToThumbnailBuffer(canvas).then(
                    buffer => resolve(buffer),
                    () => resolve(null)
                );
            } catch (err) {
                void debug(`Canvas frame capture failed for "${debugLabel}": ${err}`);
                cleanup();
                resolve(null);
            }
        };

        const onLoadedMetadata = () => {
            if (settled) return;
            // Seek slightly past t=0 to avoid black fade-in frames while staying near the start
            // of the stream so only the initial bytes are fetched over range requests.
            const targetTime = Number.isFinite(video.duration) && video.duration > 0.2
                ? Math.min(1, video.duration * 0.1)
                : 0;

            if (targetTime > 0) {
                seekPending = true;
                video.currentTime = targetTime;
            } else if (video.readyState >= 2 && video.videoWidth > 0) {
                captureFrame();
            }
        };

        const onLoadedData = () => {
            if (settled) return;
            if (!seekPending) {
                captureFrame();
            } else if (seekFallbackTimer === null && video.videoWidth > 0) {
                // Some `.mkv` recordings lack a Cues seek table and stall on `currentTime = ...`;
                // if `seeked` doesn't arrive promptly, fall back to the already-decoded frame.
                seekFallbackTimer = setTimeout(() => {
                    captureFrame();
                }, VIDEO_SEEK_FALLBACK_MS);
            }
        };

        const onSeeked = () => {
            captureFrame();
        };

        const onError = () => {
            const code = video.error?.code ?? "unknown";
            void debug(`Video element failed to decode "${debugLabel}" (MediaError code ${code})`);
            finish(null);
        };

        overallTimer = setTimeout(() => {
            if (!settled && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
                captureFrame();
            } else {
                void debug(`Timed out extracting video thumbnail for "${debugLabel}"`);
                finish(null);
            }
        }, VIDEO_THUMBNAIL_TIMEOUT_MS);

        video.addEventListener("loadedmetadata", onLoadedMetadata);
        video.addEventListener("loadeddata", onLoadedData);
        video.addEventListener("seeked", onSeeked);
        video.addEventListener("error", onError);

        video.src = videoUrl;
        video.load();
    });
}