export const BaseDirectory = {
    Resource: 0,
} as const;

export async function exists(path: string, _options?: unknown): Promise<boolean> {
    return /^(?:\/(?:demo|assets|src|src-tauri)\/|https?:\/\/|data:|blob:)/i.test(path);
}

export async function readDir(_path: string, _options?: unknown): Promise<Array<{ name: string; isFile: boolean; isDirectory: boolean }>> {
    return [];
}

export async function readFile(_path: string, _options?: unknown): Promise<Uint8Array> {
    return new Uint8Array();
}

export async function readTextFile(_path: string, _options?: unknown): Promise<string> {
    return "";
}

export async function writeFile(_path: string, _data: Uint8Array, _options?: unknown): Promise<void> {}
export async function writeTextFile(_path: string, _contents: string, _options?: unknown): Promise<void> {}
export async function copyFile(_from: string, _to: string, _options?: unknown): Promise<void> {}
export async function mkdir(_path: string, _options?: unknown): Promise<void> {}
export async function remove(_path: string, _options?: unknown): Promise<void> {}

export async function stat(_path: string, _options?: unknown) {
    return { size: 0, isFile: false, isDirectory: false, isSymlink: false };
}
