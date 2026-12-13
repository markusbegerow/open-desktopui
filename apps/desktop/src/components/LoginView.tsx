import { FormEvent, useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentUser, login } from "../lib/openWebUiClient";
import { syncServerAvatar } from "../lib/serverAvatar";
import { pullFolders } from "../lib/folderSync";
import {
  addOrUpdateServer,
  getDisconnected,
  getOpenWebUiConfig,
  listServers,
  setAppPrefs,
  setDisconnected,
} from "../lib/settingsStore";
import {
  applyOikbForServer,
  cancelAddServer,
  finishAddServer,
  removeServerAndReload,
  switchServer,
  takeSignInRequest,
} from "../lib/serverSwitch";
import ProfilePicker from "./ProfilePicker";
import { useTranslation } from "../lib/i18n";
import { isInsecureRemoteUrl } from "../lib/network";

type Step = "loading" | "choose" | "server" | "credentials";
type Server = Awaited<ReturnType<typeof listServers>>[number];

// Credit bottom-left, app version bottom-right — same as the splash screen.
function LoginFooter() {
  const { t } = useTranslation();
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => {});
  }, []);
  return (
    <>
      <span className="login-credit">{t("login.developedBy")} Markus Begerow</span>
      {version && <span className="login-version">v{version}</span>}
    </>
  );
}

export default function LoginView({
  onSignedIn,
  notice,
  adding = false,
}: {
  onSignedIn: () => void;
  notice?: string | null;
  // Signing in to a further server, next to the ones already stored.
  adding?: boolean;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("loading");
  const [baseUrl, setBaseUrl] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<"idle" | "signing-in" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [insecureWarningAcked, setInsecureWarningAcked] = useState(false);
  const [servers, setServers] = useState<Server[]>([]);
  // The stored profile being signed in to; unset for a new server.
  const [chosenId, setChosenId] = useState<string | undefined>(undefined);

  function askForPassword(server: Server) {
    setChosenId(server.id);
    setBaseUrl(server.baseUrl);
    setEmail(server.email ?? "");
    setPassword("");
    setError(null);
    setStep("credentials");
  }

  useEffect(() => {
    // With stored profiles one of them is picked; only a first run (or adding
    // another server) starts at the server-URL step.
    if (adding) {
      setStep("server");
      return;
    }
    const requested = takeSignInRequest();
    listServers()
      .then((list) => {
        setServers(list);
        const wanted = list.find((s) => s.id === requested);
        if (wanted) askForPassword(wanted);
        else setStep(list.length > 0 ? "choose" : "server");
      })
      .catch(() => setStep("server"));
  }, [adding]);

  async function handlePick(server: Server) {
    if (!server.signedIn) {
      askForPassword(server);
      return;
    }
    // Still signed in. The active one only needs the app to open it.
    const wasDisconnected = await getDisconnected();
    try {
      await setDisconnected(false);
      if (server.active && (await getOpenWebUiConfig())?.apiKey) window.location.reload();
      else await switchServer(server.id);
    } catch (err) {
      await setDisconnected(wasDisconnected);
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRemove(server: Server) {
    try {
      await removeServerAndReload(server.id);
      const list = await listServers();
      setServers(list);
      if (list.length === 0) setStep("server");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function handleAddFromPicker() {
    setChosenId(undefined);
    setBaseUrl("");
    setEmail("");
    setPassword("");
    setError(null);
    setStep("server");
  }

  function handleContinue(e: FormEvent) {
    e.preventDefault();
    if (!baseUrl.trim()) return;
    if (isInsecureRemoteUrl(baseUrl.trim()) && !insecureWarningAcked) {
      setInsecureWarningAcked(true);
      return;
    }
    setStep("credentials");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setStatus("signing-in");
    setError(null);
    try {
      const url = baseUrl.trim().replace(/\/+$/, "");
      const token = await login(url, email.trim(), password);

      // Fetch the account's id/name before saving, so the per-account scope
      // key (Addendum 9) and the display name (Addendum 7) can both be set
      // in the same pass — this is also what powers scoping local chat
      // history/dashboard stats per account, not just personalization.
      let accountId: string | undefined;
      let user: Awaited<ReturnType<typeof getCurrentUser>> | undefined;
      try {
        user = await getCurrentUser(url, token);
        if (user.id) accountId = `${url}|${user.id}`;
      } catch {
        // Non-fatal: falls back to the "unscoped" history bucket and the
        // manual Settings display-name field.
      }

      const serverId = await addOrUpdateServer({ baseUrl: url, apiKey: token, accountId, email: email.trim() }, chosenId);
      // After saving: name and picture belong to the server just signed in to.
      if (user) {
        if (user.name) await setAppPrefs({ displayName: user.name });
        await syncServerAvatar(url, token, user);
      }
      // Needs the saved session (and account scope), hence after the line above.
      await pullFolders();

      // Also wire the local oikb sync daemon's own default connection
      // (~/.config/oikb/config.yaml) — previously only happened if the user
      // manually hit Save in Settings; now that those fields are read-only
      // once signed in (Addendum 6), sign-in itself is the one place left
      // that establishes the connection for both chat and KB sync.
      try {
        await applyOikbForServer(serverId);
      } catch {
        // Non-fatal: chat still works even if this fails; KB sync just
        // won't have a default connection until Settings/daemon are checked.
      }
      await setDisconnected(false);
      finishAddServer();
      onSignedIn();
      // Force a full remount so App.tsx re-checks auth from a clean state —
      // more robust than relying on the callback alone, which can lag under
      // Vite's hot-reload while iterating on this screen.
      window.location.reload();
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (step === "loading") {
    return <div className="login-view" />;
  }

  const otherServers = adding ? (
    <button type="button" className="link-button" onClick={() => void cancelAddServer()}>
      {t("login.cancel")}
    </button>
  ) : servers.length > 0 ? (
    <button type="button" className="link-button" onClick={() => setStep("choose")}>
      {t("login.backToServers")}
    </button>
  ) : null;

  if (step === "choose") {
    return (
      <div className="login-view">
        <ProfilePicker
          servers={servers}
          notice={notice}
          error={error}
          onPick={(server) => void handlePick(server)}
          onRemove={(server) => void handleRemove(server)}
          onAdd={handleAddFromPicker}
        />
        <LoginFooter />
      </div>
    );
  }

  if (step === "server") {
    return (
      <div className="login-view">
        <form className="login-card" onSubmit={handleContinue}>
          <img src="/logo.png" alt="Open DesktopUI" className="login-logo" />
          <h1>{t("login.connectTitle")}</h1>
          {notice && <p className="status-error">{notice}</p>}
          <p className="hint">{t("login.connectHint")}</p>
          <label>
            {t("login.serverUrl")}
            <input
              type="text"
              placeholder="http://localhost:3000"
              value={baseUrl}
              onChange={(e) => {
                setBaseUrl(e.target.value);
                setInsecureWarningAcked(false);
              }}
              autoFocus
            />
          </label>
          {insecureWarningAcked && isInsecureRemoteUrl(baseUrl.trim()) && (
            <p className="status-error">
              {t("login.insecure")}
            </p>
          )}
          <button type="submit" disabled={!baseUrl.trim()}>
            {t(insecureWarningAcked && isInsecureRemoteUrl(baseUrl.trim()) ? "login.continueAnyway" : "login.continue")}
          </button>
          {otherServers}
        </form>
        <LoginFooter />
      </div>
    );
  }

  return (
    <div className="login-view">
      {status === "signing-in" && (
        <div className="signing-in-overlay">
          <div className="signing-in-message">
            <span className="thinking-indicator">
              <span className="thinking-dot" />
              <span className="thinking-dot" />
              <span className="thinking-dot" />
            </span>
            {t("login.signingIn")}
          </div>
        </div>
      )}
      <form className="login-card" onSubmit={handleSubmit}>
        <img src="/logo.png" alt="Open DesktopUI" className="login-logo" />
        <h1>{t("login.signIn")}</h1>
        {notice && <p className="status-error">{notice}</p>}
        <p className="hint server-line">
          {baseUrl}{" "}
          <button type="button" className="link-button inline" onClick={() => setStep("server")}>
            {t("login.change")}
          </button>
        </p>

        <label>
          {t("login.email")}
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </label>
        <label>
          {t("login.password")}
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>

        {error && <p className="status-error">{error}</p>}

        <button type="submit" disabled={status === "signing-in"}>
          {t(status === "signing-in" ? "login.signingIn" : "login.signIn")}
        </button>

        {!adding && (
          <>
            <p className="hint">
              {t("login.apiKeyHint")}
            </p>
            <button
              type="button"
              className="link-button"
              onClick={() => void setDisconnected(false).then(onSignedIn)}
            >
              {t("login.skip")}
            </button>
          </>
        )}
        {otherServers}
      </form>
      <LoginFooter />
    </div>
  );
}
