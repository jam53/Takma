export async function writeText(text: string): Promise<void> {
    try {
        await navigator.clipboard?.writeText(text);
    } catch {
        // Clipboard API may be blocked in non-HTTPS or unfocused contexts
    }
}

export async function readText(): Promise<string> {
    try {
        return (await navigator.clipboard?.readText()) ?? "";
    } catch {
        return "";
    }
}
