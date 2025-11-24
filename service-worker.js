// service-worker.js (MV3)

const FILES_JS  = ["content.js"];
const FILES_CSS = ["content.css"];

chrome.action.onClicked.addListener(() => sendToActive("CSS_GLASSES_TOGGLE"));

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-extension") {
    await sendToActive("CSS_GLASSES_TOGGLE");
  } else if (command === "toggle-pick-mode") {
    await sendToActive("CSS_GLASSES_TOGGLE_PICK");
  }
});

// ---- Helpers ----

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

function isScriptable(url = "") {
  try {
    const u = new URL(url);
    return ["http:", "https:", "file:"].includes(u.protocol);
  } catch {
    return false;
  }
}

// Ping the content script to see if it's there
async function hasReceiver(tabId) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: "CSS_GLASSES_PING", ts: Date.now() });
    return !!res;
  } catch {
    return false;
  }
}

async function ensureInjected(tabId) {
  if (await hasReceiver(tabId)) return true;

  // Try to inject CSS & JS as a fallback
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: FILES_CSS });
  } catch (e) {
    // CSS may already be present or host disallows; ignore
  }

  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: FILES_JS });
  } catch (e) {
    console.warn("[CSS-Glasses] injection failed:", e);
    return false;
  }

  return hasReceiver(tabId);
}

async function sendToActive(type) {
  const tab = await getActiveTab();
  if (!tab?.id || !isScriptable(tab.url)) {
    // Provide user feedback on non-scriptable pages
    try {
      await chrome.action.setBadgeText({ tabId: tab?.id, text: "ERR" });
      await chrome.action.setBadgeBackgroundColor({ tabId: tab?.id, color: "#c00" });
      setTimeout(() => chrome.action.setBadgeText({ tabId: tab?.id, text: "" }), 1500);
    } catch {}
    return;
  }

  const ok = await ensureInjected(tab.id);
  if (!ok) {
    try {
      await chrome.action.setBadgeText({ tabId: tab.id, text: "ERR" });
      await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#c00" });
      setTimeout(() => chrome.action.setBadgeText({ tabId: tab.id, text: "" }), 1500);
    } catch {}
    return;
  }

  // Finally, send the real command — and swallow errors to avoid "Uncaught (in promise)"
  try {
    await chrome.tabs.sendMessage(tab.id, { type });
  } catch (e) {
    // No-op: receiver disappeared (tab changed), ignore
  }
}
