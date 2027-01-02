import {copyFile, mkdir, remove, writeFile} from "@tauri-apps/plugin-fs";
import {SaveLoadManager} from "./SaveLoad/SaveLoadManager";
import {join} from "@tauri-apps/api/path";
import {debug} from "@tauri-apps/plugin-log";

/**
 * Copies a file from the provided relative path (starting in Takma's save directory) to a new file in a subfolder named after the board ID within Takma's save directory.
 * Returns the new file's relative path.
 *
 * @param pathToFile - The relative path (from Takma's save directory) of the file to save.
 * @param boardID - The unique ID of the board the file is associated with.
 * @param filename - (Optional) The desired filename. If not provided, the original filename from `pathToFile` is used.
 *                   A random UUID will be prepended to the filename to ensure uniqueness.
 * @returns A promise that resolves to the relative path of the saved file.
 */
export async function saveFilePathToSaveDirectory(pathToFile: string, boardID: string, filename?: string): Promise<string>
{
    return await saveAbsoluteFilePathToSaveDirectory(await join(SaveLoadManager.getSaveDirectoryPath(), pathToFile), boardID, filename);
}

/**
 * Saves a file from an absolute path into Takma's save directory for a specific board.
 * Generates a unique filename by prepending a random UUID to the original filename to avoid conflicts.
 * Returns the relative path to the saved file.
 *
 * @param pathToFile - The absolute path of the file to be saved.
 * @param boardID - The unique ID of the board the file is associated with.
 * @param filename - (Optional) Desired filename. If not provided, the original filename from `pathToFile` is used.
 *                   A random UUID is prepended to ensure uniqueness.
 * @returns A promise that resolves to the relative path of the saved file.
 */
export async function saveAbsoluteFilePathToSaveDirectory(pathToFile: string, boardID: string, filename?: string): Promise<string>
{
    const rawFilename = crypto.randomUUID() + (filename ?? pathToFile.getFilename()); //We add a random UUID, to avoid overwriting files with the same name
    const destinationDir = await join(SaveLoadManager.getSaveDirectoryPath(), SaveLoadManager.getBoardFilesDirectory(), boardID);
    // Trim before constructing `relativeSavePath` so the path stored in `Takma.json` always matches
    // the actual filename written to disk (previously trimming only ran inside `saveAbsoluteFilePathToDisk`).
    const trimmedFilename = trimLongFilename(rawFilename, destinationDir);
    const relativeSavePath = "." + await join("/", SaveLoadManager.getBoardFilesDirectory(), boardID, trimmedFilename);

    await saveAbsoluteFilePathToDisk(
        pathToFile,
        trimmedFilename,
        destinationDir
    );

    return relativeSavePath;
}

/**
 * Copies a file from a relative path (within Takma's save directory) to the temporary folder.
 * Returns the absolute path to the file in the temporary folder.
 *
 * @param pathToFile - The relative path (from Takma's save directory) of the file to save temporarily.
 * @param filename - (Optional) The desired filename. If not provided, the original filename from `pathToFile` is used.
 *                   A random UUID will be prepended to the filename to ensure uniqueness.
 * @returns A promise that resolves to the absolute path of the saved file in the temp folder.
 */
export async function saveFilePathToTempFile(pathToFile: string, filename?: string): Promise<string>
{
    return await saveAbsoluteFilePathToTempFile(
        await join(SaveLoadManager.getSaveDirectoryPath(), pathToFile),
        filename
    );
}

/**
 * Copies a file from a relative path (within Takma's save directory) to the temporary folder.
 * Returns the absolute path to the file in the temporary folder.
 *
 * @param pathToFile - The absolute path of the file to save temporarily.
 * @param filename - (Optional) The desired filename. If not provided, the original filename from `pathToFile` is used.
 *                   A random UUID will be prepended to the filename to ensure uniqueness.
 * @returns A promise that resolves to the absolute path of the saved file in the temp folder.
 */
export async function saveAbsoluteFilePathToTempFile(pathToFile: string, filename?: string): Promise<string>
{
    return await saveAbsoluteFilePathToDisk(
        pathToFile,
        crypto.randomUUID() + (filename ?? pathToFile.getFilename()), //We add a random UUID, to avoid overwriting files with the same name
        await SaveLoadManager.getTempDirectoryPath()
    );
}

/**
 * Saves an ArrayBuffer to a temporary file. Returns the absolute path to the saved file.
 *
 * @param arrayBuffer - The ArrayBuffer to save.
 * @param filename - (Optional) The desired filename. A random UUID will be prepended to the filename to ensure uniqueness. If not provided a default name is given.
 * @returns A promise that resolves to the absolute path of the saved file in the temp folder.
 */
export async function saveArrayBufferToTempFile(arrayBuffer: ArrayBuffer, filename?: string): Promise<string> {
    const tempDir = await SaveLoadManager.getTempDirectoryPath();
    const trimmedFilename = trimLongFilename(crypto.randomUUID() + (filename ?? ".bin"), tempDir);
    const absoluteSavePath = await join(tempDir, trimmedFilename);

    debug(`Writing ${arrayBuffer.byteLength} bytes to "${absoluteSavePath}"`);

    await mkdir(absoluteSavePath.getDirectoryPath(), {recursive: true});
    await writeFile(absoluteSavePath, new Uint8Array(arrayBuffer));
    return absoluteSavePath;
}

/**
 * Copies a file from an absolute path to the specified save directory.
 * Returns the absolute path to the saved file.
 *
 * @param pathToFile - The absolute path of the file to be saved.
 * @param filename - The name of the file to save.
 * @param savePath - The absolute path of the destination directory where the file will be saved.
 * @returns A promise that resolves to the absolute path of the saved file.
 */
async function saveAbsoluteFilePathToDisk(pathToFile: string, filename: string, savePath: string): Promise<string>
{
    savePath = await join(savePath, trimLongFilename(filename, savePath));
    debug(`Copying "${pathToFile}" to "${savePath}"`);

    await mkdir(savePath.getDirectoryPath(), {recursive: true});

    await copyFile(pathToFile, savePath);

    return savePath
}

/**
 * Saves a File object to Takma's save directory for a specific board.
 * The file's data is read and stored, and a random UUID is prepended to the filename to avoid conflicts.
 * Returns the relative path to the saved file.
 *
 * @param file - The File object to save.
 * @param boardID - The unique ID of the board the file is associated with.
 * @returns A promise that resolves to the relative path of the saved file.
 */
export async function saveFileToSaveDirectory(file: File, boardID: string): Promise<string>
{
    const fileData = new Uint8Array(await file.arrayBuffer());

    const rawName = file.name?.trim();
    // Some clipboard image blobs arrive with an empty filename; derive an extension from the MIME type
    // so saved images still have a recognizable extension on disk.
    const mimeSubtype = file.type?.startsWith("image/") ? file.type.split("/")[1]?.split("+")[0] : "";
    const fallbackName = mimeSubtype ? `image.${mimeSubtype}` : "file";
    const filename = crypto.randomUUID() + (rawName || fallbackName);

    return await saveArrayBufferToSaveDirectory(fileData, filename, boardID);
}

/**
 * Saves a binary `Uint8Array` to Takma's save directory for a specific board.
 * A file with the specified filename is created, and the binary data is written to disk.
 * Returns the relative path to the saved file.
 *
 * @param uint8Array - The `Uint8Array` containing the binary file data.
 * @param filename - The desired name for the file to be saved.
 * @param boardID - The unique ID of the board the file is associated with.
 * @returns A promise that resolves to the relative path of the saved file.
 */
async function saveArrayBufferToSaveDirectory(uint8Array: Uint8Array, filename: string, boardID: string): Promise<string>
{
    const destinationDir = await join(SaveLoadManager.getSaveDirectoryPath(), SaveLoadManager.getBoardFilesDirectory(), boardID);
    const trimmedFilename = trimLongFilename(filename, destinationDir);

    const relativeSavePath = "." + await join("/", SaveLoadManager.getBoardFilesDirectory(), boardID, trimmedFilename);
    const absoluteSavePath = await join(destinationDir, trimmedFilename);
    debug(`Writing ${uint8Array.byteLength} bytes to "${absoluteSavePath}"`);

    await mkdir(absoluteSavePath.getDirectoryPath(), {recursive: true});

    await writeFile(absoluteSavePath, uint8Array);

    return relativeSavePath;
}

/**
 * Removes a file from Takma's save directory.
 *
 * @param pathToFile - The relative path (within Takma's save directory) of the file to be removed.
 * @returns A promise that resolves when the file is successfully deleted.
 */
export async function removeFileFromSaveDirectory(pathToFile: string)
{
    debug(`Removing file "${await join(SaveLoadManager.getSaveDirectoryPath(), pathToFile)}"`);
    await remove(await join(SaveLoadManager.getSaveDirectoryPath(), pathToFile));
}

/**
 * Trims a filename so it stays within both the 255-character filesystem filename limit and
 * Windows' 260-character `MAX_PATH` limit when `directoryPath` is known, while preserving
 * the 36-character UUID prefix and file extension.
 *
 * @param filename - The target filename (typically `<36-char-uuid><originalName>`).
 * @param directoryPath - Optional absolute destination directory path used to enforce the full-path cap.
 */
function trimLongFilename(filename: string, directoryPath?: string): string
{
    const maxFilenameLength = 255;
    // Classic Win32 apps (e.g. Notepad) and ShellExecute fail with "The system cannot find the
    // path specified" when a file's full path exceeds 259 chars (MAX_PATH = 260 incl. NUL).
    // Capping at 255 chars leaves a small margin and keeps synced save folders openable on Windows.
    const maxFullPathLength = 255;
    // Keep at least the 36-char UUID prefix plus 1 character of the original name so
    // `Attachments.svelte`'s `substring(36)` never slices into the UUID on deep save directories.
    const minPreservedPrefixLength = 37;

    let effectiveMaxLength = maxFilenameLength;
    if (directoryPath)
    {
        const normalizedDir = directoryPath.replace(/[\\/]+$/, "");
        const maxFilenameForPath = maxFullPathLength - normalizedDir.length - 1; // -1 for path separator
        effectiveMaxLength = Math.min(maxFilenameLength, maxFilenameForPath);
    }

    const rawExt = filename.getFileExtension();
    // Ignore absurdly long post-dot suffixes so a filename like `a.verylongtext...` still trims cleanly.
    const fileExtension = rawExt && rawExt.length <= 20 ? "." + rawExt : "";
    const targetMaxLength = Math.max(minPreservedPrefixLength + fileExtension.length, effectiveMaxLength);

    if (filename.length <= targetMaxLength)
    {
        return filename;
    }

    if (fileExtension)
    {
        return filename.substring(0, targetMaxLength - fileExtension.length) + fileExtension;
    }

    return filename.substring(0, targetMaxLength);
}

/**
 * All image file extensions that we can display with `<img src="">`
 */
export let imageExtensions: string[] = ["jpg", "jpeg", "jpe", "jif", "jfif", "jfi", "png", "gif", "webp", "tiff", "tif", "psd", "raw", "nef", "arw", "cr2", "nrw", "k25", "bmp", "dib", "heif", "heic", "ind", "indd", "indt", "jp2", "j2k", "jpf", "jpx", "jpm", "mj2", "ai", "eps", "apng", "avif", "pjpeg", "pjp", "ico", "cur"];

/**
 * Video file extensions that we attempt to extract preview thumbnails from via `<video>`.
 * Unsupported containers/codecs on the current OS gracefully fall back to the file extension badge.
 */
export const videoExtensions: string[] = ["mp4", "m4v", "webm", "mov", "mkv", "ogv", "avi", "wmv", "flv", "3gp", "mts", "m2ts"];