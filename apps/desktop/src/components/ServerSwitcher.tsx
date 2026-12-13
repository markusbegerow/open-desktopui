// Choosing between the stored Open WebUI servers (sidebar, sign-in screen) and
// managing them (Settings → Account).
import { useEffect, useState } from "react";
import { confirm } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listServers, renameServer } from "../lib/settingsStore";
import { removeServerAndReload, startAddServer, switchServer } from "../lib/serverSwitch";
import { useTranslation } from "../lib/i18n";

type Server = Awaited<ReturnType<typeof listServers>>[number];

const ADD = "__add__";
// The sidebar and the settings list each hold their own copy of the servers.
const CHANGED_EVENT = "opendesktopui:servers-changed";

function useServers() {
  const [servers, setServers] = useState<Server[]>([]);
  const [error, setError] = useState<string | null>(null);
  const reload = () =>
    listServers()
      .then(setServers)
      .catch((err) => setError(String(err)));
  useEffect(() => {
    void reload();
    window.addEventListener(CHANGED_EVENT, reload);
    return () => window.removeEventListener(CHANGED_EVENT, reload);
  }, []);
  const run = (action: () => Promise<unknown>) => {
    setError(null);
    action()
      .then(() => window.dispatchEvent(new Event(CHANGED_EVENT)))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };
  return { servers, error, run };
}

export default function ServerSwitcher() {
  const { t } = useTranslation();
  const { servers, error, run } = useServers();
  // Switching closes the other windows, so only the main one offers it.
  if (servers.length === 0 || getCurrentWindow().label !== "main") return null;
  const active = servers.find((s) => s.active)?.id ?? "";
  return (
    <div className="server-switcher">
      <select
        aria-label={t("servers.server")}
        value={active}
        onChange={(e) => {
          const id = e.target.value;
          run(() => (id === ADD ? startAddServer() : switchServer(id)));
        }}
      >
        {!active && <option value="">{t("servers.choose")}</option>}
        {servers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
        <option value={ADD}>{t("servers.add")}</option>
      </select>
      {error && <p className="status-error">{error}</p>}
    </div>
  );
}

export function ServerList() {
  const { t } = useTranslation();
  const { servers, error, run } = useServers();

  async function remove(server: Server) {
    const ok = await confirm(`${server.name}: ${t("servers.removeConfirm")}`, {
      title: t("servers.remove"),
      kind: "warning",
    });
    if (ok) run(() => removeServerAndReload(server.id));
  }

  return (
    <fieldset>
      <legend>{t("servers.title")}</legend>
      {servers.map((s) => (
        <div className="row server-row" key={s.id}>
          <div className="server-main">
            <input
              type="text"
              aria-label={t("servers.name")}
              defaultValue={s.name}
              onBlur={(e) => run(() => renameServer(s.id, e.target.value))}
            />
            <span className="hint">{s.baseUrl}</span>
          </div>
          {s.active ? (
            <span className="server-status signed-in">{t("servers.active")}</span>
          ) : (
            <button type="button" onClick={() => run(() => switchServer(s.id))}>
              {t("servers.switch")}
            </button>
          )}
          <button type="button" className="btn-danger" onClick={() => void remove(s)}>
            {t("servers.remove")}
          </button>
        </div>
      ))}
      <button type="button" className="btn-primary" onClick={() => run(startAddServer)}>
        {t("servers.add")}
      </button>
      {error && <p className="status-error">{error}</p>}
    </fieldset>
  );
}
