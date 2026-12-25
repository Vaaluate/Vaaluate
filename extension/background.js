// Runs Vaaluate's trade searches here, in the browser, where the player is signed in. The browser adds the login to each request by itself.
// This extension has no permission to read cookies, so it never sees the login, and it sends Vaaluate only the trade site's answers.
const SITE = "https://www.pathofexile.com";
const HOST = "app.vaaluate"; // the small program that comes with Vaaluate and passes messages on
let port = null;

function connect() {
  if (port) return;
  const mine = port = chrome.runtime.connectNative(HOST);
  mine.onMessage.addListener(async (question) => {
    const answer = await ask(question);
    if (port === mine) mine.postMessage(answer);
  });
  mine.onDisconnect.addListener(() => { void chrome.runtime.lastError; if (port === mine) port = null; }); // not set up, turned off or closed
}

/** Only the three requests a price check is made of. Nothing else on the site can be reached, whatever asks for it. */
function allowed(path, body) {
  const url = new URL(path, SITE), post = typeof body === "string";
  const fits = post ? /^\/api\/trade2\/(search|exchange)\/[^/]+$/ : /^\/api\/trade2\/fetch\/[\w,-]+$/;
  return url.origin === SITE && fits.test(url.pathname) && !/%2f|%5c/i.test(url.pathname) ? url : null;
}

async function ask({ id, path, body }) {
  try {
    const url = allowed(path, body);
    if (!url) return { id, error: "not a trade search" };
    const reply = await fetch(url, {
      method: body == null ? "GET" : "POST", body: body ?? undefined, credentials: "include", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
      headers: { Accept: "application/json", ...(body != null && { "Content-Type": "application/json" }) },
    });
    const headers = Object.fromEntries([...reply.headers].filter(([name]) => name.startsWith("x-rate-limit") || name === "retry-after"));
    return { id, status: reply.status, headers, body: await reply.text() };
  } catch (e) { return { id, error: String(e?.message ?? e) }; }
}

// Vaaluate may be turned on or updated while the browser is open, so look again every minute. An open connection keeps this script running.
chrome.runtime.onInstalled.addListener(() => chrome.alarms.create("connect", { periodInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create("connect", { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener(connect);
connect();
