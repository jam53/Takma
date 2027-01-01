import { version } from "../../package.json";

export async function getVersion(): Promise<string> {
    return version;
}
