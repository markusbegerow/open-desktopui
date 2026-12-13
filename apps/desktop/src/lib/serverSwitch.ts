// Moving between Open WebUI servers: every change of the active server goes
// through here, so that the oikb daemon never syncs one server's folders with
// another's connection. The window is reloaded afterwards, which drops all
// state belonging to the previous server.
import { invoke } from "@tauri-apps/api/core";
import {
  getOikbDaemonConfig,
  getOikbSources,
  getOikbSourcesSeeded,
  getServerConnection,
  hasAnyOikbSources,
  listServers,
  removeServer,
  setActiveServer,
  setOikbSources,
  setOikbSourcesSeeded,
  signOut,
} from "./settingsStore";

const ADDING_KEY = "opendesktopui:adding-server";
const SIGN_IN_KEY = "opendesktopui:sign-in-to";

// Takes over sources already in `.oikb.yaml` (hand-written, or from before the
// app kept its own list). Once only: afterwards the file is written from the
// app's list and holds whichever server was active last.
export async function seedOikbSources(yamlPath: string): Promise<void> {
  if (!yamlPath || (await getOikbSourcesSeeded())) return;
  if (!(await hasAnyOikbSources())) {
    try {
      const existing = await invoke<{ name: string; folder: string; kb_id: string; interval: string }[]>(
        "read_oikb_sources",
        { yamlPath },
      );
      await setOikbSources(
        existing.map((e) => ({
          id: crypto.randomUUID(),
          name: e.name,
          folder: e.folder,
          kbId: e.kb_id,
          enabled: true,
          interval: e.interval || "1h",
        })),
      );
    } catch {
      return; // unreadable: leave the file alone and try again next time
    }
  }
  await setOikbSourcesSeeded();
}

// Before leaving a server: keep what the file holds for it.
async function seedForCurrentServer(): Promise<void> {
  const daemon = await getOikbDaemonConfig();
  if (daemon?.yamlPath) await seedOikbSources(daemon.yamlPath);
}

// Points oikb at one server: daemon stopped, then its connection and sources
// written, then the daemon started again if it has anything to do.
export async function applyOikbForServer(id: string | undefined): Promise<void> {
  await invoke("stop_daemon_for_update");
  const target = id ? await getServerConnection(id) : null;
  // Both or neither: oikb merges its config, so a URL without a token would
  // send the previous server's token to the new one.
  if (!target?.baseUrl || !target.apiKey) return;
  await invoke("set_oikb_global_config", { url: target.baseUrl, token: target.apiKey });

  const daemon = await getOikbDaemonConfig();
  if (!daemon?.yamlPath || !(await getOikbSourcesSeeded())) return;
  const sources = (await getOikbSources(target.scope)).filter((s) => s.enabled);
  await invoke("write_oikb_sources", {
    yamlPath: daemon.yamlPath,
    sources: sources.map((s) => ({ name: s.name, folder: s.folder, kb_id: s.kbId, interval: s.interval })),
  });
  if (daemon.oikbMainPath && sources.length > 0) {
    // Not awaited: the switch shouldn't wait for the daemon to come up.
    void invoke("restart_daemon", {
      oikbMainPath: daemon.oikbMainPath,
      yamlPath: daemon.yamlPath,
      apiKey: daemon.apiKey,
    })?.catch(() => {});
  }
}

async function reloadApp(): Promise<void> {
  // Chat and quick chat windows still show the previous server.
  await invoke("close_secondary_windows");
  window.location.reload();
}

export async function switchServer(id: string): Promise<void> {
  await seedForCurrentServer();
  await applyOikbForServer(id);
  await setActiveServer(id);
  // Signed out there: the sign-in screen goes straight to its password field.
  if (!(await getServerConnection(id))?.apiKey) sessionStorage.setItem(SIGN_IN_KEY, id);
  await reloadApp();
}

// Removes a server and its saved sign-in. Removing the active one moves on to
// the next, or to the sign-in screen when it was the last.
export async function removeServerAndReload(id: string): Promise<void> {
  if (!(await listServers()).find((s) => s.id === id)?.active) {
    await removeServer(id);
    return;
  }
  await seedForCurrentServer();
  await applyOikbForServer(undefined);
  await removeServer(id);
  await reloadApp();
}

// Back to the profile picker; the profile itself stays.
export async function signOutAndReload(): Promise<void> {
  await seedForCurrentServer();
  await applyOikbForServer(undefined);
  await signOut();
  await reloadApp();
}

// The profile a switch wants signed in to, once.
export function takeSignInRequest(): string | null {
  const id = sessionStorage.getItem(SIGN_IN_KEY);
  sessionStorage.removeItem(SIGN_IN_KEY);
  return id;
}

export function isAddingServer(): boolean {
  return sessionStorage.getItem(ADDING_KEY) !== null;
}

// The sign-in screen for a further server is shown after a reload, so no sync
// of the current one is running while the new one gets saved.
export async function startAddServer(): Promise<void> {
  await seedForCurrentServer();
  await invoke("stop_daemon_for_update");
  sessionStorage.setItem(ADDING_KEY, "1");
  await reloadApp();
}

export function finishAddServer(): void {
  sessionStorage.removeItem(ADDING_KEY);
}

export async function cancelAddServer(): Promise<void> {
  finishAddServer();
  await applyOikbForServer((await listServers()).find((s) => s.active)?.id);
  window.location.reload();
}
