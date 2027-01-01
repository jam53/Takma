import {createSvgPlaceholder, isBrowserLoadableUrl} from "./ThumbnailGenerator";

/**
 * Resolves an image source for DOM rendering in the web preview / live demo.
 *
 * Bundled demo assets (`/demo/...`), remote `http(s)://` URLs, and `data:`/`blob:` URIs render
 * directly. Local desktop paths from uploaded `Takma.json` files (e.g. `./Takma/Files/...`)
 * aren't accessible from the browser, so they fall back to a clean inline SVG placeholder.
 */
export function getImageUrl(imageSrc: string): string
{
    if (!imageSrc)
    {
        return "";
    }
    if (isBrowserLoadableUrl(imageSrc))
    {
        return imageSrc;
    }
    return createSvgPlaceholder(imageSrc);
}
