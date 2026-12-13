import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { check } from "@tauri-apps/plugin-updater";
import { useTranslation } from "../lib/i18n";
import { installUpdate, isSignatureError, RELEASES_URL } from "../lib/installUpdate";
import { getAppPrefs, setAppPrefs } from "../lib/settingsStore";
import { isSnoozed, UPDATE_SNOOZE_MS } from "../lib/updateCheck";

export default function UpdateBanner({ version }: { version: string }) {
  const { t } = useTranslation();
  // hidden until the stored "Later" is read, so it never flashes up
  const [hidden, setHidden] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAppPrefs()
      .then((prefs) => !cancelled && setHidden(isSnoozed(Date.now(), prefs?.updateSnooze, version)))
      .catch(() => !cancelled && setHidden(false));
    return () => {
      cancelled = true;
    };
  }, [version]);

  async function install() {
    setInstalling(true);
    setError(null);
    setProgress(null);
    try {
      const update = await check();
      if (!update) {
        setHidden(true);
        return;
      }
      await installUpdate(update, setProgress);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(isSignatureError(message) ? t("ui.oldKey") : message);
    } finally {
      setInstalling(false);
    }
  }

  function later() {
    setHidden(true);
    void setAppPrefs({ updateSnooze: { version, until: Date.now() + UPDATE_SNOOZE_MS } });
  }

  if (hidden) return null;

  return (
    <div className="update-banner" role="status">
      <span className="update-banner-text">
        {t("updates.banner").replace("{version}", version)}
        {error && <span className="status-error">{error}</span>}
      </span>
      {error && (
        <button type="button" onClick={() => openUrl(RELEASES_URL)}>
          {t("ui.downloadInstaller")}
        </button>
      )}
      <button type="button" className="btn-primary" onClick={install} disabled={installing}>
        {installing
          ? `${t("ui.downloading")}${progress === null ? "" : ` ${progress}%`}`
          : t("updates.install")}
      </button>
      <button type="button" onClick={later} disabled={installing}>
        {t("updates.later")}
      </button>
    </div>
  );
}
