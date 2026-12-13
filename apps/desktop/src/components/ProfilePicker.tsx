// The first sign-in step once servers are stored: pick one and connect.
import { useState } from "react";
import { confirm } from "@tauri-apps/plugin-dialog";
import type { listServers } from "../lib/settingsStore";
import { useTranslation } from "../lib/i18n";

type Server = Awaited<ReturnType<typeof listServers>>[number];

export default function ProfilePicker({
  servers,
  notice,
  error,
  onPick,
  onRemove,
  onAdd,
}: {
  servers: Server[];
  notice?: string | null;
  error: string | null;
  onPick: (server: Server) => void;
  onRemove: (server: Server) => void;
  onAdd: () => void;
}) {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    servers.find((s) => s.id === selectedId) ?? servers.find((s) => s.active) ?? servers[0];

  async function remove(server: Server) {
    const ok = await confirm(
      `${server.name}: ${t("login.removeConfirm")}`,
      { title: t("login.removeServer"), kind: "warning" },
    );
    if (ok) onRemove(server);
  }

  return (
    <form
      className="login-card profile-picker"
      onSubmit={(e) => {
        e.preventDefault();
        if (selected) onPick(selected);
      }}
    >
      <img src="/logo.png" alt="Open DesktopUI" className="login-logo" />
      <h1>{t("login.welcome")}</h1>
      <p className="login-subtitle">{t("login.chooseHint")}</p>
      {notice && <p className="status-error">{notice}</p>}
      <label>
        {t("login.server")}
        <select value={selected?.id ?? ""} onChange={(e) => setSelectedId(e.target.value)} autoFocus>
          {servers.map((server) => (
            <option key={server.id} value={server.id}>
              {[server.name, server.displayName ?? server.email].filter(Boolean).join(" – ")}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <div className="server-details">
          <span className="server-url">{selected.baseUrl}</span>
          <span className={selected.signedIn ? "server-status signed-in" : "server-status"}>
            {t(selected.signedIn ? "login.signedIn" : "login.passwordRequired")}
          </span>
        </div>
      )}
      {error && <p className="status-error">{error}</p>}
      <button type="submit" disabled={!selected}>
        {t("login.connect")}
      </button>
      <div className="server-actions">
        <button type="button" className="link-button" onClick={onAdd}>
          + {t("login.addServer")}
        </button>
        {selected && (
          <button type="button" className="link-button danger" onClick={() => void remove(selected)}>
            {t("login.removeServer")}
          </button>
        )}
      </div>
    </form>
  );
}
