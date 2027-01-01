export class PhysicalPosition {
    x: number;
    y: number;
    constructor(x: number, y: number) {
        this.x = x;
        this.y = y;
    }
}

export class PhysicalSize {
    width: number;
    height: number;
    constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
    }
}

const noopUnlisten = async () => () => {};

const mockWebviewWindow = {
    label: "main",
    isMaximized: async () => true,
    isFullscreen: async () => false,
    onResized: noopUnlisten,
    onMoved: noopUnlisten,
    onCloseRequested: noopUnlisten,
    close: async () => {},
    minimize: async () => {},
    maximize: async () => {},
    unmaximize: async () => {},
    toggleMaximize: async () => {},
    setSize: async () => {},
    setPosition: async () => {},
    show: async () => {},
    hide: async () => {},
    setFocus: async () => {},
    innerSize: async () => new PhysicalSize(window.innerWidth, window.innerHeight),
    outerPosition: async () => new PhysicalPosition(0, 0),
};

export function getCurrentWebviewWindow() {
    return mockWebviewWindow;
}

export class WebviewWindow {
    label: string;
    constructor(label: string, _options?: Record<string, unknown>) {
        this.label = label;
    }
    once(_event: string, _handler: (...args: unknown[]) => void) {}
    async setFocus() {}
    async close() {}
    static async getByLabel(_label: string) {
        return null;
    }
}

export async function currentMonitor() {
    return null;
}
