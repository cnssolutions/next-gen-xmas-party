/**
 * Device identity and presence helpers for guests.
 *
 * One key per browser, kept in localStorage, so a refresh or a second tap never
 * creates a second guest. The tab registry lets a device stay counted while any
 * of its tabs is still open, and the leave signal is best effort: the server's
 * heartbeat timeout covers the tabs that close without saying goodbye.
 */

const KEY_STORE = "ngx-ballot";
const TABS_STORE = "ngx-tabs";
const TAB_TTL = 120000;
const LEAVE_URL = "/api/public-routes/presence";

let memoKey = "";

function randomKey() {
  const id = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  return `ballot-${id}`;
}

/** The stable per-browser id. Falls back to a session-only id if storage is blocked. */
export function deviceKey() {
  if (memoKey) return memoKey;
  try {
    const saved = window.localStorage.getItem(KEY_STORE);
    if (saved && saved.length >= 6) {
      memoKey = saved;
      return memoKey;
    }
    memoKey = randomKey();
    window.localStorage.setItem(KEY_STORE, memoKey);
  } catch {
    memoKey = randomKey();
  }
  return memoKey;
}

function readTabs() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(TABS_STORE) || "[]");
    if (!Array.isArray(raw)) return [];
    const cutoff = Date.now() - TAB_TTL;
    return raw.filter((tab) => tab && typeof tab.id === "string" && Number(tab.at) >= cutoff);
  } catch {
    return [];
  }
}

function writeTabs(list) {
  try {
    window.localStorage.setItem(TABS_STORE, JSON.stringify(list));
  } catch {
    // storage can be blocked; presence then relies on the heartbeat timeout
  }
}

/** Registers this tab and returns its id. */
export function openTab() {
  const id = randomKey();
  const list = readTabs();
  list.push({ id, at: Date.now() });
  writeTabs(list);
  return id;
}

/** Removes this tab. Returns how many tabs of this device are still open. */
export function closeTab(id) {
  const list = readTabs().filter((tab) => tab.id !== id);
  writeTabs(list);
  return list.length;
}

/** The guest tapped Leave: drop this device from the count and wait for it. */
export async function leaveNow(browserKey, event = "live") {
  if (!browserKey) return;
  try {
    await fetch(LEAVE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "leave", browser_key: browserKey, event }),
    });
  } catch {
    // the heartbeat expiry covers it either way
  }
}

/** Best-effort "I am leaving" signal, sent while the page is closing. */
export function sendLeave(browserKey) {
  if (!browserKey) return;
  const body = JSON.stringify({ action: "leave", browser_key: browserKey });
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "application/json" });
      navigator.sendBeacon(LEAVE_URL, blob);
      return;
    }
  } catch {
    // fall through to fetch
  }
  try {
    fetch(LEAVE_URL, {
      method: "POST",
      body,
      headers: { "content-type": "application/json" },
      keepalive: true,
    }).catch(() => {});
  } catch {
    // nothing left to try
  }
}

const LEFT_STORE = "ngx-left";

/**
 * A departure the guest chose, remembered on the device.
 *
 * Leaving keeps the guest's row and every vote they cast — only the host can
 * remove a guest — so the server still reports this device as joined. This
 * marker is what stops a refresh, a poll or a slow reply from walking them back
 * into a party they walked out of. It is cleared the moment they join again.
 */
export function markLeft() {
  try {
    window.localStorage.setItem(LEFT_STORE, "1");
  } catch {
    // storage can be blocked; the in-memory flag still covers this session
  }
}

export function clearLeft() {
  try {
    window.localStorage.removeItem(LEFT_STORE);
  } catch {
    // nothing to clear
  }
}

export function wasLeft() {
  try {
    return window.localStorage.getItem(LEFT_STORE) === "1";
  } catch {
    return false;
  }
}