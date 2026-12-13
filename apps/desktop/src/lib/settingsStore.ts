// Persists connection settings (Open WebUI URL/API key, oikb daemon API
// key) via tauri-plugin-store.
//
// The two `apiKey` fields are secrets and are NOT stored in this plain JSON
// file — they're written/read through `secureStore.ts` (Stronghold-backed,
// encrypted). Everything else (baseUrl, accountId, yamlPath, prefs, sources)
// is genuinely fine as plain JSON: none of it is a credential. A record
// carrying a leftover plaintext `apiKey` from before this split is migrated
// into secure storage (and stripped from the plain file) the first time
// it's read — see the migration block in `getOpenWebUiConfig`/
// `getOikbDaemonConfig` below.
import { load, type Store } from "@tauri-apps/plugin-store";
import { deleteSecret, getSecret, setSecret } from "./secureStore";

const OPENWEBUI_APIKEY_SECRET = "openwebui.apiKey";
const OIKB_DAEMON_APIKEY_SECRET = "oikbDaemon.apiKey";

const STORE_FILE = "settings.json";

let storePromise: Promise<Store> | null = null;

function getStore(): Promise<Store> {
  if (!storePromise) {
    // Don't let a failed first load poison every later call: if `load()`
    // rejects, clear the cache so the next call retries instead of reusing
    // the same rejected promise forever.
    storePromise = load(STORE_FILE, { autoSave: true }).catch((err) => {
      storePromise = null;
      throw err;
    });
  }
  return storePromise;
}

export interface OpenWebUiConfig {
  baseUrl: string;
  apiKey: string;
  // Stable per-account key (`${baseUrl}|${openWebUiUserId}`), set at sign-in.
  // Used to scope local chat history/dashboard stats so switching accounts
  // never mixes data (Addendum 9).
  accountId?: string;
}

export interface OikbDaemonConfig {
  apiKey?: string;
  // Path to the `.oikb.yaml` the running daemon actually reads (its CWD's
  // `.oikb.yaml`, unless it was started with `--config <path>`). Needed so
  // the folder-picker in KB Sync knows which file to edit. This is a
  // dev-time convenience ahead of M3's proper sidecar-managed config path.
  yamlPath?: string;
  // Path to the `oikb-main/` checkout the app runs `uv run oikb daemon`
  // from (Addendum 10). Disappears once M4 ships a packaged sidecar binary
  // with no external project folder to locate.
  oikbMainPath?: string;
}

export interface AppPrefs {
  displayName?: string;
  theme?: "light" | "dark" | "system";
  // How the mic button records: "toggle" (click to start, click to stop) or
  // "push-to-talk" (hold to record, release to stop). Defaults to "toggle"
  // since that matches the interaction model users already had.
  micMode?: "toggle" | "push-to-talk";
  sidebarCollapsed?: boolean;
  // Model id new chats start with when set and still present in the
  // server's model list; falls back to the first listed model otherwise.
  defaultModelId?: string;
  // "enter": Enter sends, Shift+Enter newline (today's default behavior).
  // "ctrl-enter": Ctrl+Enter sends, plain Enter is a normal newline.
  sendKey?: "enter" | "ctrl-enter";
  // Desktop notification when an assistant reply finishes while the window
  // isn't focused. Defaults to off.
  notifyOnReply?: boolean;
  // Let the server write the title of a new chat after its first reply (as the
  // web UI does). Defaults to on; off keeps the start of the first message.
  aiTitles?: boolean;
  // System-wide shortcut that opens the quick chat window, as a global-shortcut
  // accelerator ("CommandOrControl+Alt+Space"). Unset = that default, "" = off.
  quickChatShortcut?: string;
  // Look for a new version once a day in the background. Defaults to on.
  autoUpdateCheck?: boolean;
  lastUpdateCheck?: number;
  // Sidebar sections the user folded away ("chats", "folders", a date group's key …).
  collapsedSections?: string[];
  // The newest version the user has already been told about.
  notifiedUpdateVersion?: string;
  // The newer version found by the last check ("" when up to date), so the hint
  // is there right at the next start without asking the server again.
  availableUpdateVersion?: string;
  // "Later" on the update banner.
  updateSnooze?: { version: string; until: number };
  chatTextSize?: "small" | "medium" | "large";
  // "auto": detected from Open WebUI's user info, falling back to English.
  language?: "auto" | "en" | "es" | "de";
  // Whether closing the window (X button) hides to tray and keeps the app
  // running (today's only behavior) or actually quits it. Defaults to true.
  keepRunningInTray?: boolean;
  // Custom profile picture as a small square data URL, stored locally only.
  // Falls back to the display-name initial when unset.
  avatar?: string;
  // The account's Open WebUI profile image, same format. Used when no custom
  // `avatar` is set; refreshed on sign-in and app start.
  serverAvatar?: string;
  // Show only the avatar in the sidebar profile block, not the name.
  hideUsername?: boolean;
}

// A source the user has configured, whether or not it's currently active
// (Addendum 11). `.oikb.yaml` itself only ever contains the *enabled*
// subset — this list is the app's own superset, letting a source be
// disabled without losing its folder/KB configuration.
export interface OikbSource {
  id: string; // local id, stable across renames — never sent to oikb
  name: string;
  folder: string;
  kbId: string;
  kbName?: string;
  enabled: boolean;
  interval: string; // duration ("15m"/"30m"/"1h"/"6h"/"12h"/"1d") for oikb's daemon scheduler
  serverKey?: string; // which server's knowledge base this belongs to
}

const OPENWEBUI_KEY = "openwebui";
const OIKB_DAEMON_KEY = "oikbDaemon";
const APP_PREFS_KEY = "appPrefs";
const OIKB_SOURCES_KEY = "oikbSources";
const OIKB_SEEDED_KEY = "oikbSourcesSeeded";
const SERVERS_KEY = "servers";
const ACTIVE_SERVER_KEY = "activeServerId";
// Set by the tray's "Quit and disconnect" (lib.rs): start at the server choice.
const DISCONNECTED_KEY = "disconnected";

// One stored Open WebUI connection. Its token is in the vault, never here.
export interface ServerProfile {
  id: string;
  name: string;
  baseUrl: string;
  accountId?: string;
  email?: string; // prefilled when signing in again
  displayName?: string;
  serverAvatar?: string;
  defaultModelId?: string;
}

// The prefs that belong to a server's account rather than to this install.
const SERVER_PREF_KEYS = ["displayName", "serverAvatar", "defaultModelId"] as const;

const secretKeyFor = (id: string) => `${OPENWEBUI_APIKEY_SECRET}.${id}`;

// What knowledge sources are filed under. The account id survives removing and
// re-adding a server, the profile id would not.
const scopeOf = (profile: ServerProfile) => profile.accountId ?? profile.id;

function defaultName(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

// The server this window works with, fixed at first use. Switching reloads the
// window; until then a running sync must not start resolving to the new server
// and file one server's chats under another's account.
let windowServerId: string | null = null;
let migration: Promise<void> | null = null;

// Turns the single connection of earlier versions into the profile "default".
async function migrateSingleServer(store: Store): Promise<void> {
  if (await store.get(SERVERS_KEY)) return;
  const legacy = await store.get<OpenWebUiConfig>(OPENWEBUI_KEY);
  if (!legacy) return;
  const apiKey = (await getSecret(OPENWEBUI_APIKEY_SECRET)) ?? legacy.apiKey;
  if (apiKey) await setSecret(secretKeyFor("default"), apiKey);
  const profile: ServerProfile = {
    id: "default",
    name: defaultName(legacy.baseUrl),
    baseUrl: legacy.baseUrl,
    accountId: legacy.accountId,
  };
  await adoptUnassigned(store, profile);
  await store.set(SERVERS_KEY, [profile]);
  await store.set(ACTIVE_SERVER_KEY, profile.id);
  await store.delete(OPENWEBUI_KEY);
  // On disk before the old key goes: a crash in between would cost the sign-in.
  await store.save();
  await deleteSecret(OPENWEBUI_APIKEY_SECRET);
}

// The first profile takes over what was saved while there was none.
async function adoptUnassigned(store: Store, profile: ServerProfile): Promise<void> {
  const prefs = (await store.get<AppPrefs>(APP_PREFS_KEY)) ?? {};
  const rest = { ...prefs };
  for (const key of SERVER_PREF_KEYS) {
    if (rest[key] !== undefined) profile[key] = rest[key];
    delete rest[key];
  }
  await store.set(APP_PREFS_KEY, rest);
  const sources = await store.get<OikbSource[]>(OIKB_SOURCES_KEY);
  if (sources?.length) {
    await store.set(
      OIKB_SOURCES_KEY,
      sources.map((source) => ({ ...source, serverKey: source.serverKey ?? scopeOf(profile) })),
    );
  }
}

async function loadServers() {
  const store = await getStore();
  migration ??= migrateSingleServer(store).catch((err) => {
    migration = null;
    throw err;
  });
  await migration;
  const servers = (await store.get<ServerProfile[]>(SERVERS_KEY)) ?? [];
  const activeId = (await store.get<string>(ACTIVE_SERVER_KEY)) ?? servers[0]?.id;
  windowServerId ??= activeId ?? null;
  // A removed server resolves to nothing, never to a different one.
  const current = servers.find((s) => s.id === windowServerId) ?? null;
  return { store, servers, activeId, current };
}

async function saveServers(store: Store, servers: ServerProfile[], activeId: string | undefined) {
  await store.set(SERVERS_KEY, servers);
  if (activeId) await store.set(ACTIVE_SERVER_KEY, activeId);
  else await store.delete(ACTIVE_SERVER_KEY);
  // Flushed at once: a reload usually follows.
  await store.save();
}

export async function listServers(): Promise<(ServerProfile & { active: boolean; signedIn: boolean })[]> {
  const { servers, current } = await loadServers();
  return Promise.all(
    servers.map(async (s) => ({
      ...s,
      active: s.id === current?.id,
      signedIn: !!(await getSecret(secretKeyFor(s.id))),
    })),
  );
}

// Everything needed to prepare a switch to a server that isn't active yet.
export async function getServerConnection(
  id: string,
): Promise<{ baseUrl: string; apiKey: string; scope: string } | null> {
  const profile = (await loadServers()).servers.find((s) => s.id === id);
  if (!profile) return null;
  const apiKey = (await getSecret(secretKeyFor(id))) ?? "";
  return { baseUrl: profile.baseUrl, apiKey, scope: scopeOf(profile) };
}

// Saves a sign-in and makes it this window's and the app's active server. The
// same account signing in again updates its profile. `chosenId` is the profile
// picked on the sign-in screen.
export async function addOrUpdateServer(
  config: OpenWebUiConfig & { email?: string },
  chosenId?: string,
): Promise<string> {
  const { store, servers, current } = await loadServers();
  const { apiKey, baseUrl, email } = config;
  const chosen = servers.find((s) => s.id === chosenId) ?? current;
  // Without an account id from the server, only the same sign-in as before
  // counts as the same account.
  const sameAsChosen =
    chosen?.baseUrl === baseUrl &&
    (!chosen.accountId || (!config.accountId && !!email && chosen.email === email))
      ? chosen
      : undefined;
  const known = (config.accountId ? servers.find((s) => s.accountId === config.accountId) : undefined) ?? sameAsChosen;
  const accountId = config.accountId ?? known?.accountId;
  const profile: ServerProfile = known ?? {
    id: servers.length === 0 ? "default" : crypto.randomUUID(),
    name: defaultName(baseUrl),
    baseUrl,
  };
  profile.baseUrl = baseUrl;
  profile.accountId = accountId;
  if (email) profile.email = email;
  if (servers.length === 0) await adoptUnassigned(store, profile);
  await setSecret(secretKeyFor(profile.id), apiKey);
  windowServerId = profile.id;
  await saveServers(store, known ? servers : [...servers, profile], profile.id);
  return profile.id;
}

// Takes effect for windows loaded from now on.
export async function setActiveServer(id: string): Promise<void> {
  const { store, servers } = await loadServers();
  if (!servers.some((s) => s.id === id)) throw new Error("Unknown server");
  await saveServers(store, servers, id);
}

export async function renameServer(id: string, name: string): Promise<void> {
  const { store, servers, activeId } = await loadServers();
  const profile = servers.find((s) => s.id === id);
  if (!profile || !name.trim()) return;
  profile.name = name.trim();
  await saveServers(store, servers, activeId);
}

// Forgets a server and its key. Its local chats and knowledge sources stay and
// come back when the same account is added again.
export async function removeServer(id: string): Promise<void> {
  const { store, servers, activeId } = await loadServers();
  const rest = servers.filter((s) => s.id !== id);
  await saveServers(store, rest, activeId === id ? rest[0]?.id : activeId);
  await deleteSecret(secretKeyFor(id));
  if (rest.length === 0) await forgetAccountPrefs(store);
}

// What came from an account goes with the last one (Addendum 7).
async function forgetAccountPrefs(store: Store): Promise<void> {
  const prefs = (await store.get<AppPrefs>(APP_PREFS_KEY)) ?? {};
  const { displayName: _drop, avatar: _dropAvatar, serverAvatar: _dropServerAvatar, ...rest } = prefs;
  await store.set(APP_PREFS_KEY, rest);
}

export async function getOpenWebUiConfig(): Promise<OpenWebUiConfig | null> {
  const { current } = await loadServers();
  if (!current) return null;
  const apiKey = (await getSecret(secretKeyFor(current.id))) ?? "";
  // A profile that never learned its account still needs a history of its own.
  const accountId = current.accountId ?? (current.id === "default" ? undefined : `unscoped|${current.id}`);
  return { baseUrl: current.baseUrl, apiKey, accountId };
}

// Edits this window's server, or creates the first one.
export async function setOpenWebUiConfig(config: OpenWebUiConfig): Promise<void> {
  const { store, servers, activeId, current } = await loadServers();
  // Another URL means another server: a known account keeps its profile.
  if (!current || (current.accountId && current.baseUrl !== config.baseUrl)) {
    await addOrUpdateServer(config);
    return;
  }
  current.baseUrl = config.baseUrl;
  current.accountId = config.accountId;
  await setSecret(secretKeyFor(current.id), config.apiKey);
  await saveServers(store, servers, activeId);
}

// Signs out of this window's server: only the key goes. The profile stays, to
// be picked again on the sign-in screen.
export async function signOut(): Promise<void> {
  const { store, current } = await loadServers();
  if (current) await deleteSecret(secretKeyFor(current.id));
  else await forgetAccountPrefs(store);
}

export async function getDisconnected(): Promise<boolean> {
  const store = await getStore();
  return (await store.get<boolean>(DISCONNECTED_KEY)) ?? false;
}

export async function setDisconnected(value: boolean): Promise<void> {
  const store = await getStore();
  await store.set(DISCONNECTED_KEY, value);
  await store.save(); // a reload usually follows
}

export async function getOikbDaemonConfig(): Promise<OikbDaemonConfig | null> {
  const store = await getStore();
  const raw = (await store.get<OikbDaemonConfig>(OIKB_DAEMON_KEY)) ?? null;
  if (!raw) return null;
  let apiKey = (await getSecret(OIKB_DAEMON_APIKEY_SECRET)) ?? undefined;
  if (!apiKey && raw.apiKey) {
    apiKey = raw.apiKey;
    await setSecret(OIKB_DAEMON_APIKEY_SECRET, apiKey);
    const { apiKey: _drop, ...rest } = raw;
    await store.set(OIKB_DAEMON_KEY, rest);
  }
  return { ...raw, apiKey };
}

export async function setOikbDaemonConfig(config: OikbDaemonConfig): Promise<void> {
  const store = await getStore();
  const { apiKey, ...rest } = config;
  await store.set(OIKB_DAEMON_KEY, rest);
  if (apiKey) {
    await setSecret(OIKB_DAEMON_APIKEY_SECRET, apiKey);
  } else {
    await deleteSecret(OIKB_DAEMON_APIKEY_SECRET);
  }
}

export async function getAppPrefs(): Promise<AppPrefs | null> {
  const { store, current } = await loadServers();
  const prefs = (await store.get<AppPrefs>(APP_PREFS_KEY)) ?? null;
  if (!current) return prefs;
  const merged: AppPrefs = { ...prefs };
  for (const key of SERVER_PREF_KEYS) {
    if (current[key] !== undefined) merged[key] = current[key];
    else delete merged[key];
  }
  return merged;
}

// Merges rather than replaces — every existing call site only ever passes
// the one or two fields it cares about (e.g. just `displayName`), so a
// plain replace would silently wipe out unrelated prefs (like `theme`)
// set elsewhere.
export async function setAppPrefs(prefs: Partial<AppPrefs>): Promise<void> {
  const { store, servers, activeId, current } = await loadServers();
  const global: Partial<AppPrefs> = { ...prefs };
  if (current) {
    let touched = false;
    for (const key of SERVER_PREF_KEYS) {
      if (!(key in global)) continue;
      current[key] = global[key];
      delete global[key];
      touched = true;
    }
    if (touched) await saveServers(store, servers, activeId);
  }
  const existing = (await store.get<AppPrefs>(APP_PREFS_KEY)) ?? {};
  await store.set(APP_PREFS_KEY, { ...existing, ...global });
}

// All sources of every server, for the one-time import check.
export async function hasAnyOikbSources(): Promise<boolean> {
  const store = await getStore();
  return ((await store.get<OikbSource[]>(OIKB_SOURCES_KEY)) ?? []).length > 0;
}

// The sources of one server (`scope` from `getServerConnection`; default: this
// window's).
export async function getOikbSources(scope?: string): Promise<OikbSource[]> {
  const { store, current } = await loadServers();
  const all = (await store.get<OikbSource[]>(OIKB_SOURCES_KEY)) ?? [];
  const key = scope ?? (current ? scopeOf(current) : undefined);
  return all.filter((s) => s.serverKey === key);
}

export async function setOikbSources(sources: OikbSource[]): Promise<void> {
  const { store, current } = await loadServers();
  const key = current ? scopeOf(current) : undefined;
  const all = (await store.get<OikbSource[]>(OIKB_SOURCES_KEY)) ?? [];
  await store.set(OIKB_SOURCES_KEY, [
    ...all.filter((s) => s.serverKey !== key),
    ...sources.map((s) => ({ ...s, serverKey: key })),
  ]);
}

export async function getOikbSourcesSeeded(): Promise<boolean> {
  const store = await getStore();
  return (await store.get<boolean>(OIKB_SEEDED_KEY)) ?? false;
}

export async function setOikbSourcesSeeded(): Promise<void> {
  const store = await getStore();
  await store.set(OIKB_SEEDED_KEY, true);
}
