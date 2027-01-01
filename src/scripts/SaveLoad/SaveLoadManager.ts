import {TakmaData} from "./TakmaData";
import {I18n} from "../I18n/I18n";
import "../StringExtensions";
import PopupWindow from "../../components/PopupWindow.svelte";
import {mount} from "svelte";
import {setCachedSaveFile, type CachedSaveFile} from "./WebSaveCache";
import {createDemoWorkspaceSnapshot} from "../DemoData";

export interface LoadSaveFileOptions {
    /** When provided, persists the validated save file to IndexedDB for offline PWA reuse. */
    cacheMeta?: Omit<CachedSaveFile, "savedAt" | "content">;
    /** True when loading the built-in interactive demo (never overwrites cached user data). */
    isDemo?: boolean;
}

/**
 * Web-preview SaveLoadManager: manages the in-memory `TakmaData` workspace loaded from
 * an uploaded `Takma.json`, a remote URL, IndexedDB offline cache, or the built-in live demo.
 */
export class SaveLoadManager
{
    private static saveDirectoryName: string = "Takma";
    private static saveFilename: string = `./Takma/Takma.json`;
    private static boardFilesDirectory: string = `./Takma/Files/`;
    private static saveDirectoryPath: string = "";
    private static data: TakmaData = new TakmaData();
    private static demoMode: boolean = false;

    /**
     * Validates and loads a `Takma.json` payload into a fresh `TakmaData` instance.
     * Returns `true` on success and `false` if parsing/validation failed (showing an error dialog).
     */
    public static async loadSaveFile(fileContents: string, options?: LoadSaveFileOptions): Promise<boolean>
    {
        try
        {
            const parsed = JSON.parse(fileContents);
            if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed._boards) || parsed._boards.length === 0)
            {
                throw new RangeError("Save file does not contain any boards");
            }

            const freshData = new TakmaData();
            Object.assign(freshData, parsed);
            // Web preview / demo never triggers the desktop onboarding wizard automatically.
            freshData.onboardingCompleted = true;
            this.data = freshData;
            this.demoMode = Boolean(options?.isDemo);

            await I18n.loadLanguage(this.data.displayLanguage);
            this.data.applyAppearanceSettings();

            if (!this.demoMode && options?.cacheMeta)
            {
                await setCachedSaveFile({
                    ...options.cacheMeta,
                    savedAt: Date.now(),
                    content: fileContents,
                });
            }

            return true;
        }
        catch
        {
            const popup = mount(PopupWindow, {
                props: {description: I18n.t("saveFileNotValid"), buttonType: "ok"},
                target: document.body,
                intro: true
            });
            await popup.getAnswer();
            return false;
        }
    }

    /**
     * Loads the interactive built-in demo workspace in memory without overwriting any
     * user save file cached in IndexedDB.
     */
    public static async loadDemo(): Promise<void>
    {
        const demoPayload = createDemoWorkspaceSnapshot();
        const freshData = new TakmaData();
        Object.assign(freshData, demoPayload);
        freshData.onboardingCompleted = true;
        this.data = freshData;
        this.demoMode = true;

        await I18n.loadLanguage(this.data.displayLanguage);
        this.data.applyAppearanceSettings();
    }

    /**
     * Kept for API parity with desktop `SaveLoadManager.loadSaveFileFromDisk()`.
     */
    public static async loadSaveFileFromDisk(): Promise<void> {}

    /**
     * In the web preview & live demo, edits live temporarily in memory and do not overwrite
     * the user's cached original `Takma.json`.
     */
    public static saveToDisk(): void {}

    public static async saveToDiskImmediately(): Promise<void> {}

    public static isDemoMode(): boolean
    {
        return this.demoMode;
    }

    public static getData(): TakmaData
    {
        return this.data;
    }

    public static getSaveDirectoryPath(): string
    {
        return this.saveDirectoryPath;
    }

    public static getBoardFilesDirectory(): string
    {
        return this.boardFilesDirectory;
    }

    public static async getTempDirectoryPath(): Promise<string>
    {
        return "";
    }

    public static async getSaveFilePath(): Promise<string>
    {
        return this.saveFilename;
    }

    public static getSaveDirectoryName(): string
    {
        return this.saveDirectoryName;
    }
}
