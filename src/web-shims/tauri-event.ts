export async function listen<T = unknown>(
    _event: string,
    _handler: (event: { payload: T }) => void
): Promise<() => void> {
    return () => {};
}

export async function emitTo(_target: string, _event: string, _payload?: unknown): Promise<void> {}
