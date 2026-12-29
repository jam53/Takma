import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/**
 * @param {DataTransfer | null} clipboardData
 * @returns {File[]}
 */
function extractClipboardFiles(clipboardData) {
    if (!clipboardData) {
        return [];
    }

    if (clipboardData.files && clipboardData.files.length > 0) {
        return Array.from(clipboardData.files);
    }

    // Some webviews/OS clipboards (especially when both `text/html` and an image blob are present)
    // expose pasted image blobs only via `clipboardData.items` rather than `clipboardData.files`.
    if (clipboardData.items && clipboardData.items.length > 0) {
        const files = [];
        for (const item of Array.from(clipboardData.items)) {
            if (item.kind === "file") {
                const file = item.getAsFile();
                if (file) {
                    files.push(file);
                }
            }
        }
        return files;
    }

    return [];
}

/**
 * @param {import("./types").FileHandlePluginOptions} options
 */
const FileHandlePlugin = ({ key, editor, onPaste, onDrop, allowedMimeTypes }) =>
    new Plugin({
        key: key || new PluginKey("fileHandler"),
        props: {
            handleDrop(view, event) {
                if (!onDrop) {
                    return false;
                }
                if (!event.dataTransfer?.files.length) {
                    return false;
                }

                const pos = view.posAtCoords({ left: event.clientX, top: event.clientY });
                let files = Array.from(event.dataTransfer.files);
                if (allowedMimeTypes) {
                    files = files.filter((file) => allowedMimeTypes.includes(file.type));
                }
                if (files.length === 0) {
                    return false;
                }

                event.preventDefault();
                event.stopPropagation();
                onDrop(editor, files, pos?.pos || 0);
                return true;
            },
            handlePaste(_view, event) {
                if (!onPaste) {
                    return false;
                }

                let files = extractClipboardFiles(event.clipboardData);
                if (files.length === 0) {
                    return false;
                }

                if (allowedMimeTypes) {
                    files = files.filter((file) => allowedMimeTypes.includes(file.type));
                }
                if (files.length === 0) {
                    return false;
                }

                const htmlContent = event.clipboardData?.getData("text/html") ?? "";
                const result = onPaste(editor, files, htmlContent);

                // Respect an explicit boolean from `onPaste`: returning `true` consumes the event so
                // ProseMirror won't also paste an expiring/hotlinked `<img>` from `text/html` (e.g.
                // Discord or browser "Copy Image"), while `false` defers to ProseMirror's HTML paste
                // (e.g. Excel/Word pastes that include a preview bitmap alongside real text/tables).
                const handled = typeof result === "boolean" ? result : htmlContent.length === 0;
                if (handled) {
                    event.preventDefault();
                    event.stopPropagation();
                    return true;
                }

                return false;
            },
        },
    });

const FileHandler = Extension.create({
    name: "fileHandler",
    addOptions: () => ({
        onPaste: undefined,
        onDrop: undefined,
        allowedMimeTypes: undefined,
    }),
    addProseMirrorPlugins() {
        return [
            FileHandlePlugin({
                key: new PluginKey(this.name),
                editor: this.editor,
                allowedMimeTypes: this.options.allowedMimeTypes,
                onDrop: this.options.onDrop,
                onPaste: this.options.onPaste,
            }),
        ];
    },
});

export { FileHandlePlugin, FileHandler, FileHandler as default };
