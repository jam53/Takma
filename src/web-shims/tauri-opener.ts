export async function openUrl(url: string | URL): Promise<void> {
    window.open(String(url), "_blank", "noopener,noreferrer");
}

export async function openPath(path: string): Promise<void> {
    if (/^(?:\/(?:demo|assets|src|src-tauri)\/|https?:\/\/|data:|blob:)/i.test(path)) {
        window.open(path, "_blank", "noopener,noreferrer");
    }
}

export async function revealItemInDir(_path: string | string[]): Promise<void> {}
