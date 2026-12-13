import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory stand-in for the plain (non-secret) tauri-plugin-store file —
// good enough to exercise settingsStore.ts's own merge/migration logic
// without a real Tauri backend.
const storeData = new Map<string, unknown>();

vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn(async () => ({
    get: vi.fn(async (key: string) => storeData.get(key)),
    set: vi.fn(async (key: string, value: unknown) => {
      storeData.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      storeData.delete(key);
    }),
    save: vi.fn(async () => {}),
  })),
}));

const secretData = new Map<string, string>();

vi.mock("./secureStore", () => ({
  getSecret: vi.fn(async (key: string) => secretData.get(key) ?? null),
  setSecret: vi.fn(async (key: string, value: string) => {
    secretData.set(key, value);
  }),
  deleteSecret: vi.fn(async (key: string) => {
    secretData.delete(key);
  }),
}));

beforeEach(() => {
  storeData.clear();
  secretData.clear();
  vi.resetModules(); // settingsStore.ts caches its store promise at module scope
});

describe("setAppPrefs", () => {
  it("merges into existing prefs rather than replacing them", async () => {
    const { setAppPrefs, getAppPrefs } = await import("./settingsStore");
    await setAppPrefs({ theme: "dark" });
    await setAppPrefs({ displayName: "Ada" });

    const prefs = await getAppPrefs();
    expect(prefs).toEqual({ theme: "dark", displayName: "Ada" });
  });
});

describe("signOut", () => {
  it("clears displayName and avatars but keeps the hideUsername preference", async () => {
    const { setAppPrefs, getAppPrefs, signOut } = await import("./settingsStore");
    await setAppPrefs({
      displayName: "Ada",
      avatar: "data:image/webp;base64,AAAA",
      serverAvatar: "data:image/webp;base64,BBBB",
      hideUsername: true,
    });
    await signOut();

    expect(await getAppPrefs()).toEqual({ hideUsername: true });
  });
});

describe("OpenWebUiConfig secret handling", () => {
  it("keeps apiKey out of the plain store and round-trips it via secureStore", async () => {
    const { setOpenWebUiConfig, getOpenWebUiConfig } = await import("./settingsStore");
    await setOpenWebUiConfig({ baseUrl: "http://localhost:3000", apiKey: "sk-secret" });

    expect(JSON.stringify([...storeData.values()])).not.toContain("sk-secret");

    const config = await getOpenWebUiConfig();
    expect(config?.apiKey).toBe("sk-secret");
    expect(config?.baseUrl).toBe("http://localhost:3000");
  });

  it("migrates a leftover plaintext apiKey into secure storage on read", async () => {
    // Simulate a pre-Stronghold record written directly to the plain store.
    storeData.set("openwebui", { baseUrl: "http://localhost:3000", apiKey: "legacy-plaintext" });

    const { getOpenWebUiConfig } = await import("./settingsStore");
    const config = await getOpenWebUiConfig();

    expect(config?.apiKey).toBe("legacy-plaintext");
    expect(secretData.get("openwebui.apiKey.default")).toBe("legacy-plaintext");
    expect(JSON.stringify([...storeData.values()])).not.toContain("legacy-plaintext");
  });
});

const A = { baseUrl: "http://a.local:3000", apiKey: "key-a", accountId: "http://a.local:3000|1" };
const B = { baseUrl: "http://b.local:3000", apiKey: "key-b", accountId: "http://b.local:3000|2" };

// A fresh module instance stands for a newly loaded window.
async function openWindow() {
  vi.resetModules();
  return import("./settingsStore");
}

describe("disconnected flag", () => {
  it("is off until set and survives a new window", async () => {
    let s = await openWindow();
    expect(await s.getDisconnected()).toBe(false);
    await s.setDisconnected(true);
    s = await openWindow();
    expect(await s.getDisconnected()).toBe(true);
    await s.setDisconnected(false);
    expect(await s.getDisconnected()).toBe(false);
  });
});

describe("several servers", () => {
  it("turns the old single connection into the profile 'default'", async () => {
    storeData.set("openwebui", { baseUrl: A.baseUrl, accountId: A.accountId });
    storeData.set("appPrefs", { theme: "dark", displayName: "Ada", defaultModelId: "m1" });
    storeData.set("oikbSources", [{ id: "s1" }]);
    secretData.set("openwebui.apiKey", "key-a");

    const s = await openWindow();

    expect(await s.getOpenWebUiConfig()).toEqual(A);
    expect(await s.listServers()).toMatchObject([{ id: "default", name: "a.local:3000", active: true }]);
    expect(secretData.get("openwebui.apiKey.default")).toBe("key-a");
    expect(secretData.has("openwebui.apiKey")).toBe(false);
    expect(await s.getAppPrefs()).toEqual({ theme: "dark", displayName: "Ada", defaultModelId: "m1" });
    expect(await s.getOikbSources()).toMatchObject([{ id: "s1", serverKey: A.accountId }]);
  });

  it("keeps keys and per-server prefs apart and switches between them", async () => {
    let s = await openWindow();
    const a = await s.addOrUpdateServer(A);
    await s.setAppPrefs({ displayName: "Ada", theme: "dark" });
    const b = await s.addOrUpdateServer(B);
    expect((await s.getAppPrefs())?.displayName).toBeUndefined();
    await s.setAppPrefs({ displayName: "Bob" });
    expect(secretData.get(`openwebui.apiKey.${a}`)).toBe("key-a");
    expect(secretData.get(`openwebui.apiKey.${b}`)).toBe("key-b");

    await s.setActiveServer(a);
    s = await openWindow();
    expect(await s.getOpenWebUiConfig()).toEqual(A);
    expect(await s.getAppPrefs()).toEqual({ displayName: "Ada", theme: "dark" });
  });

  it("keeps a running window on its server after another one is activated", async () => {
    const s = await openWindow();
    const a = await s.addOrUpdateServer(A);
    await s.addOrUpdateServer(B);
    await s.setActiveServer(a);
    const oldWindow = await openWindow();
    expect((await oldWindow.getOpenWebUiConfig())?.accountId).toBe(A.accountId);

    const other = await openWindow();
    await other.setActiveServer((await other.listServers())[1].id);

    expect((await oldWindow.getOpenWebUiConfig())?.accountId).toBe(A.accountId);
  });

  it("updates the profile when the same account signs in again", async () => {
    const s = await openWindow();
    const first = await s.addOrUpdateServer(A);
    const again = await s.addOrUpdateServer({ ...A, apiKey: "new" });
    expect(again).toBe(first);
    expect(await s.listServers()).toHaveLength(1);
  });

  it("gives a profile without account id its own history bucket", async () => {
    const s = await openWindow();
    await s.addOrUpdateServer(A);
    const id = await s.addOrUpdateServer({ baseUrl: B.baseUrl, apiKey: "k" });
    expect((await s.getOpenWebUiConfig())?.accountId).toBe(`unscoped|${id}`);
  });

  it("removing a server drops its key and moves on to the next one", async () => {
    let s = await openWindow();
    const a = await s.addOrUpdateServer(A);
    const b = await s.addOrUpdateServer(B);
    await s.removeServer(b);
    expect(secretData.has(`openwebui.apiKey.${b}`)).toBe(false);
    s = await openWindow();
    expect(await s.listServers()).toMatchObject([{ id: a, active: true }]);
  });

  it("keeps the profile on sign-out and only forgets its key", async () => {
    let s = await openWindow();
    const a = await s.addOrUpdateServer({ ...A, email: "ada@a.local" });
    await s.setAppPrefs({ displayName: "Ada", avatar: "data:x" });
    await s.signOut();
    s = await openWindow();
    expect(await s.listServers()).toMatchObject([
      { id: a, email: "ada@a.local", displayName: "Ada", active: true, signedIn: false },
    ]);
    expect(secretData.size).toBe(0);
    await s.removeServer(a);
    expect(await s.listServers()).toEqual([]);
    expect((await s.getAppPrefs())?.avatar).toBeUndefined();
  });

  it("signs a chosen profile in again even if the account lookup fails", async () => {
    const s = await openWindow();
    const a = await s.addOrUpdateServer({ ...A, email: "ada@a.local" });
    await s.addOrUpdateServer(B);
    const again = await s.addOrUpdateServer({ baseUrl: A.baseUrl, apiKey: "new", email: "ada@a.local" }, a);
    expect(again).toBe(a);
    expect((await s.getOpenWebUiConfig())?.accountId).toBe(A.accountId);
  });

  it("adds a profile rather than repointing one when another URL is entered", async () => {
    const s = await openWindow();
    await s.addOrUpdateServer(A);
    await s.signOut();
    await s.setOpenWebUiConfig({ baseUrl: B.baseUrl, apiKey: "k" });
    expect((await s.listServers()).map((p) => p.baseUrl)).toEqual([A.baseUrl, B.baseUrl]);
  });

  it("shows and saves only the active server's knowledge sources", async () => {
    const source = (id: string) => ({ id, name: id, folder: "f", kbId: "k", enabled: true, interval: "1h" });
    let s = await openWindow();
    const a = await s.addOrUpdateServer(A);
    await s.setOikbSources([source("on-a")]);
    await s.addOrUpdateServer(B);
    expect(await s.getOikbSources()).toEqual([]);
    await s.setOikbSources([source("on-b")]);
    await s.setActiveServer(a);
    s = await openWindow();
    expect((await s.getOikbSources()).map((x) => x.id)).toEqual(["on-a"]);
  });
});
