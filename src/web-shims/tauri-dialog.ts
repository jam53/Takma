interface OpenDialogFilter {
    name?: string;
    extensions?: string[];
}

interface OpenDialogOptions {
    directory?: boolean;
    multiple?: boolean;
    filters?: OpenDialogFilter[];
}

/**
 * Browser shim for `@tauri-apps/plugin-dialog`'s `open()`.
 * Opens a native `<input type="file">` picker for file selection so users can try
 * cover images, custom board backgrounds, and attachments live in-memory via `blob:` URLs.
 */
export async function open(options?: OpenDialogOptions): Promise<string | string[] | null> {
    if (options?.directory) {
        return null;
    }

    return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.multiple = Boolean(options?.multiple);

        if (options?.filters && options.filters.length > 0) {
            const exts = options.filters
                .flatMap((f) => f.extensions ?? [])
                .map((ext) => (ext.startsWith(".") ? ext : `.${ext}`));
            if (exts.length > 0) {
                input.accept = exts.join(",");
            }
        }

        let settled = false;
        const finish = (value: string | string[] | null) => {
            if (settled) return;
            settled = true;
            input.remove();
            resolve(value);
        };

        input.addEventListener("change", () => {
            const files = Array.from(input.files ?? []);
            if (files.length === 0) {
                finish(null);
                return;
            }
            const toTaggedBlobUrl = (file: File) => {
                const safeName = (file.name || "file").replace(/[\\/]/g, "_");
                // Append `#/<filename>` so `String.prototype.getFilename()` and `getFileExtension()`
                // keep working while browsers ignore URL fragments when fetching `blob:` resources.
                return `${URL.createObjectURL(file)}#/${safeName}`;
            };
            const urls = files.map(toTaggedBlobUrl);
            finish(options?.multiple ? urls : urls[0]);
        });

        input.addEventListener("cancel", () => finish(null));
        input.style.display = "none";
        document.body.appendChild(input);
        input.click();
    });
}

export async function message(msg: string, _options?: unknown): Promise<void> {
    window.alert(msg);
}
