const LEADING_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Returns true for image/media URLs that the browser can fetch or display directly
 * (Vite `/assets/...`, `/src/...`, `/src-tauri/...`, `/demo/...`, `http(s)://`, `data:`, and `blob:` URLs).
 */
export function isBrowserLoadableUrl(src: string | null | undefined): boolean
{
    if (!src) return false;
    return /^(?:\/(?:demo|assets|src|src-tauri)\/|https?:\/\/|data:|blob:)/i.test(src.trim());
}

/**
 * Builds a lightweight inline SVG placeholder data URI displaying the attachment/image filename
 * (with Takma's 36-char UUID prefix stripped when present) for local desktop files that aren't
 * available on disk in the browser preview.
 */
export function createSvgPlaceholder(imgPath: string): string
{
    const rawName = imgPath.getFilename();
    const label = LEADING_UUID_REGEX.test(rawName) ? rawName.substring(36) : (rawName || "Image");
    const safeLabel = label
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="225" viewBox="0 0 400 225"><rect width="400" height="225" fill="#2c2f36"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#9ca3af" font-family="system-ui, -apple-system, sans-serif" font-size="16">${safeLabel}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function getCachedThumbnail(imgPath: string, _maxPixelSize: number = 0, _imgPathIsAbsolute: boolean = false): string | undefined
{
    if (!imgPath) return undefined;
    return isBrowserLoadableUrl(imgPath) ? imgPath : createSvgPlaceholder(imgPath);
}

export async function getThumbnail(imgPath: string, _maxPixelSize: number = 0, _imgPathIsAbsolute: boolean = false): Promise<string>
{
    if (!imgPath) return "";
    return isBrowserLoadableUrl(imgPath) ? imgPath : createSvgPlaceholder(imgPath);
}

export async function getVideoThumbnail(
    _videoPath: string,
    _maxPixelSize: number = 0,
    _videoPathIsAbsolute: boolean = false
): Promise<string | null>
{
    return null;
}
