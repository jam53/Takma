export async function join(...paths: string[]): Promise<string> {
    const cleaned = paths
        .map(p => (p ?? "").replace(/\\/g, "/"))
        .filter(p => p.length > 0);
    if (cleaned.length === 0) return "";
    return cleaned.join("/").replace(/\/+/g, "/");
}

export async function resolve(...paths: string[]): Promise<string> {
    return join(...paths);
}

export async function normalize(path: string): Promise<string> {
    return path.replace(/\\/g, "/").replace(/\/+/g, "/");
}

export async function appLocalDataDir(): Promise<string> {
    return "";
}

export async function tempDir(): Promise<string> {
    return "";
}

export async function resourceDir(): Promise<string> {
    return "";
}

export async function resolveResource(resourcePath: string): Promise<string> {
    return resourcePath;
}
