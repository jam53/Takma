export function convertFileSrc(filePath: string): string {
    return filePath;
}

export async function invoke<T = unknown>(_cmd: string, _args?: Record<string, unknown>): Promise<T> {
    return null as T;
}
