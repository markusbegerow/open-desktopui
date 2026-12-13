// Downloads and installs an update and restarts the app. Used by the banner and
// by Settings → About.
import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import type { Update } from "@tauri-apps/plugin-updater";

export const RELEASES_URL = "https://github.com/markusbegerow/open-desktopui/releases/latest";

export async function installUpdate(update: Update, onProgress: (percent: number) => void): Promise<void> {
  let total = 0;
  let received = 0;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
    } else if (event.event === "Progress") {
      received += event.data.chunkLength;
      if (total > 0) onProgress(Math.min(100, Math.round((received / total) * 100)));
    } else if (event.event === "Finished") {
      // The oikb daemon would keep files in the install folder locked.
      invoke("stop_daemon_for_update").catch(() => {});
    }
  });
  await relaunch();
}

// The update was signed with a key this version doesn't know; only the manual
// installer helps then.
export function isSignatureError(message: string): boolean {
  return /signature|different key/i.test(message);
}
