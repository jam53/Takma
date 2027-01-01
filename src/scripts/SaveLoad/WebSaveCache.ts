const DB_NAME = "takma-web-preview";
const DB_VERSION = 1;
const STORE_NAME = "savefiles";
const LAST_SAVE_KEY = "lastSaveFile";

export interface CachedSaveFile {
    fileName: string;
    source: "file" | "url";
    sourceUrl?: string;
    savedAt: number; // Unix timestamp in milliseconds
    content: string; // Raw Takma.json text
}

function openCacheDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            reject(new Error("IndexedDB is unavailable"));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Retrieves the most recently uploaded or URL-loaded `Takma.json` from IndexedDB,
 * allowing the installed PWA to reopen the user's boards 100% offline.
 */
export async function getCachedSaveFile(): Promise<CachedSaveFile | null> {
    try {
        const db = await openCacheDb();
        return await new Promise<CachedSaveFile | null>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readonly");
            const req = tx.objectStore(STORE_NAME).get(LAST_SAVE_KEY);
            req.onsuccess = () => resolve((req.result as CachedSaveFile | undefined) ?? null);
            req.onerror = () => reject(req.error);
            tx.oncomplete = () => db.close();
        });
    } catch {
        return null;
    }
}

/**
 * Persists a validated `Takma.json` file into IndexedDB so it survives page reloads
 * and offline PWA launches (without hitting `localStorage`'s ~5 MB size limit).
 */
export async function setCachedSaveFile(entry: CachedSaveFile): Promise<void> {
    try {
        const db = await openCacheDb();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            tx.objectStore(STORE_NAME).put(entry, LAST_SAVE_KEY);
            tx.oncomplete = () => {
                db.close();
                resolve();
            };
            tx.onerror = () => {
                db.close();
                reject(tx.error);
            };
        });
    } catch (err) {
        console.warn("Failed to cache save file in IndexedDB:", err);
    }
}

/**
 * Removes the cached `Takma.json` from IndexedDB.
 */
export async function clearCachedSaveFile(): Promise<void> {
    try {
        const db = await openCacheDb();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            tx.objectStore(STORE_NAME).delete(LAST_SAVE_KEY);
            tx.oncomplete = () => {
                db.close();
                resolve();
            };
            tx.onerror = () => {
                db.close();
                reject(tx.error);
            };
        });
    } catch {
        // Ignore cleanup errors when storage is restricted
    }
}
