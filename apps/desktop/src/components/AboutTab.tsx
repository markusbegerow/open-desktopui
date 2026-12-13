import { useTranslation } from "../lib/i18n";
import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { check, Update } from "@tauri-apps/plugin-updater";
import { installUpdate, isSignatureError, RELEASES_URL } from "../lib/installUpdate";
import { version } from "../../package.json";

type UpdateStatus = "idle" | "checking" | "upToDate" | "available" | "downloading" | "error";

const REPO_URL = "https://github.com/markusbegerow/open-desktopui";
const ISSUES_URL = `${REPO_URL}/issues`;
const LINKEDIN_SHARE_URL = `https://www.linkedin.com/sharing/share-offsite/?url=${REPO_URL}`;
const COFFEE_URL = "https://paypal.me/MarkusBegerow?country.x=DE&locale.x=de_DE";
const WEBSITE_URL = "https://www.markus-begerow.de";
const LINKEDIN_URL = "https://linkedin.com/in/markusbegerow";
const GITHUB_URL = "https://github.com/markusbegerow";
const TWITTER_URL = "https://x.com/markusbegerow";

function LinkButton({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <button type="button" className="link-button" onClick={() => openUrl(url)}>
      {children}
    </button>
  );
}

export default function AboutTab() {
  const { t } = useTranslation();
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>("idle");
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<Update | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [showManualLink, setShowManualLink] = useState(false);

  async function handleCheckForUpdates() {
    setUpdateStatus("checking");
    setUpdateError(null);
    try {
      const update = await check();
      if (update) {
        setPendingUpdate(update);
        setUpdateStatus("available");
      } else {
        setUpdateStatus("upToDate");
      }
    } catch (err) {
      setUpdateStatus("error");
      const message = err instanceof Error ? err.message : String(err);
      setUpdateError(
        message.includes("Could not fetch a valid release JSON")
          ? t("ui.manifestMissing")
          : message,
      );
    }
  }

  async function handleInstallUpdate() {
    if (!pendingUpdate) return;
    setUpdateStatus("downloading");
    setProgress(null);
    setShowManualLink(false);
    try {
      await installUpdate(pendingUpdate, setProgress);
    } catch (err) {
      setUpdateStatus("error");
      const message = err instanceof Error ? err.message : String(err);
      if (isSignatureError(message)) {
        setUpdateError(
          t("ui.oldKey"),
        );
        setShowManualLink(true);
      } else {
        setUpdateError(message);
      }
    }
  }

  return (
    <div>
      <fieldset>
        <legend>{t("ui.aboutApp")}</legend>
        <h3 className="about-app-name">Open DesktopUI <span className="hint">v{version}</span></h3>
        <p>
          {t("ui.aboutText")}
        </p>
        <div className="row">
          <button
            type="button"
            onClick={updateStatus === "available" ? handleInstallUpdate : handleCheckForUpdates}
            disabled={updateStatus === "checking" || updateStatus === "downloading"}
          >
            {updateStatus === "checking" && t("ui.checking")}
            {updateStatus === "downloading" &&
              (progress === null ? t("ui.downloading") : `${t("ui.downloading")} ${progress}%`)}
            {updateStatus === "available" &&
              t("ui.installUpdate").replace("{version}", pendingUpdate?.version ?? "")}
            {(updateStatus === "idle" || updateStatus === "upToDate" || updateStatus === "error") &&
              t("ui.checkUpdates")}
          </button>
          {updateStatus === "upToDate" && <span className="status-ok">{t("ui.upToDate")}</span>}
        </div>
        {updateStatus === "error" && <p className="status-error">{updateError}</p>}
        {updateStatus === "error" && showManualLink && (
          <div className="row">
            <LinkButton url={RELEASES_URL}>⬇️ {t("ui.downloadInstaller")}</LinkButton>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>{t("ui.getInvolved")}</legend>
        <p className="hint">{t("ui.issuesHint")}</p>
        <div className="row">
          <LinkButton url={ISSUES_URL}>🐛 {t("ui.reportBugs")}</LinkButton>
          <LinkButton url={ISSUES_URL}>💡 {t("ui.requestFeatures")}</LinkButton>
          <LinkButton url={REPO_URL}>⭐ {t("ui.starRepo")}</LinkButton>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("ui.supportProject")}</legend>
        <p className="hint">{t("ui.supportHint")}</p>
        <div className="row">
          <LinkButton url={LINKEDIN_SHARE_URL}>💼 {t("ui.shareLinkedIn")}</LinkButton>
          <LinkButton url={COFFEE_URL}>☕ {t("ui.coffee")}</LinkButton>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("ui.contact")}</legend>
        <div className="row">
          <LinkButton url={WEBSITE_URL}>🌐 {t("ui.website")}</LinkButton>
          <LinkButton url={LINKEDIN_URL}>🧑‍💻 LinkedIn</LinkButton>
          <LinkButton url={GITHUB_URL}>💾 GitHub</LinkButton>
          <LinkButton url={TWITTER_URL}>✉️ Twitter</LinkButton>
        </div>
      </fieldset>
    </div>
  );
}
