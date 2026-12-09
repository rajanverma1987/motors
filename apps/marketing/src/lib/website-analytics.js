/**
 * Public marketing site analytics (GA4 + Clarity).
 * Never collect on dashboard / admin (or other private app shells).
 */

export const GA_MEASUREMENT_ID = "G-RTSF7V6T7M";
export const CLARITY_PROJECT_ID = "wota3fv3hy";

/** Hosts that are our brand. Treat as self-referral, not a channel. */
const SELF_REFERRAL_ROOT_HOSTS = ["3phaseflow.com"];

/**
 * @param {string | null | undefined} pathname
 */
export function normalizePathname(pathname) {
  return String(pathname || "").split("?")[0].replace(/\/+$/, "") || "/";
}

/**
 * Private product UI: do not load or send analytics.
 * @param {string | null | undefined} pathname
 */
export function isPrivateAppPath(pathname) {
  const p = normalizePathname(pathname);
  if (p === "/dashboard" || p.startsWith("/dashboard/")) return true;
  if (p === "/dashboards" || p.startsWith("/dashboards/")) return true;
  if (p === "/admin" || p.startsWith("/admin/")) return true;
  return false;
}

/**
 * Marketing shell paths where Clarity should not run (auth entry).
 * GA may still run here for funnel measurement.
 * @param {string | null | undefined} pathname
 */
export function isClarityExcludedPath(pathname) {
  if (isPrivateAppPath(pathname)) return true;
  const p = normalizePathname(pathname);
  if (p === "/login" || p.startsWith("/login/")) return true;
  if (p === "/register" || p.startsWith("/register/")) return true;
  return false;
}

/**
 * @param {string | null | undefined} referrer
 */
export function isSelfReferrer(referrer) {
  const raw = String(referrer || "").trim();
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
    return SELF_REFERRAL_ROOT_HOSTS.some((root) => host === root || host.endsWith(`.${root}`));
  } catch {
    return false;
  }
}

/** GA disable flag key for this measurement ID. */
export function gaDisableKey() {
  return `ga-disable-${GA_MEASUREMENT_ID}`;
}

const BOT_UA =
  /bot|crawl|spider|slurp|headless|phantomjs|puppeteer|playwright|selenium|webdriver|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|statuscake|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|amazonbot|applebot|facebookexternal|embedly|wget|curl\/|python-requests|go-http-client|scrapy|node-fetch|postmanruntime|dataprovider|screaming frog|previewbot|libwww|okhttp|adsbot|mediapartners|bingpreview/i;

/** Platform the user-agent string claims, as a coarse family. */
function claimedPlatform(ua) {
  const s = String(ua || "").toLowerCase();
  if (/iphone|ipad|ipod/.test(s)) return "ios";
  if (/android/.test(s)) return "android";
  if (/cros/.test(s)) return "cros";
  if (/windows nt/.test(s)) return "windows";
  if (/mac os x|macintosh/.test(s)) return "macos";
  if (/linux|x11/.test(s)) return "linux";
  return "";
}

/** Same family, read from navigator.platform instead of the user-agent string. */
function reportedPlatform(platform) {
  const s = String(platform || "").toLowerCase();
  if (!s) return "";
  if (/iphone|ipad|ipod/.test(s)) return "ios";
  if (/android/.test(s)) return "android";
  if (/cros/.test(s)) return "cros";
  if (/win/.test(s)) return "windows";
  if (/mac/.test(s)) return "macos";
  if (/linux/.test(s)) return "linux";
  return "";
}

/**
 * True for crawlers and headless browsers that still run JavaScript.
 * Used only to skip Clarity. The page itself still loads.
 *
 * The user-agent list below catches the crawlers that identify themselves. The checks
 * after it catch the ones that do not: headless Chromium behind a proxy sends a stock
 * desktop Chrome user-agent, so the only tells left are places where the runtime
 * disagrees with that claim.
 */
export function isLikelyBot() {
  if (typeof navigator === "undefined") return false;
  try {
    if (navigator.webdriver) return true;

    const ua = String(navigator.userAgent || "");
    if (!ua) return false;
    if (/HeadlessChrome/i.test(ua)) return true;
    if (!/\bCubot\b/i.test(ua) && BOT_UA.test(ua)) return true;

    // Real browsers always report at least one preferred language.
    if (Array.isArray(navigator.languages) && navigator.languages.length === 0) return true;

    // A Windows user-agent served from a Linux container is the scraper signature.
    // navigator.platform is deprecated and may be absent; only judge when both are known.
    // "android" and "ios" are excluded: Chrome's desktop-site mode legitimately disagrees.
    const claimed = claimedPlatform(ua);
    const reported = reportedPlatform(navigator.platform);
    const comparable = new Set(["windows", "macos", "linux", "cros"]);
    if (comparable.has(claimed) && comparable.has(reported) && claimed !== reported) return true;

    return false;
  } catch {
    return false;
  }
}

/**
 * Pointer / keyboard / scroll events that only a present human produces.
 *
 * Clarity is started on the first of these rather than on page load. In the Dec 7-9
 * sample, 62% of sessions were a single page under three seconds with zero clicks and no
 * referrer — headless traffic that fires none of these, so it no longer consumes a
 * recording. The cost is that a genuine instant bounce is not recorded either, which is
 * a recording nobody watches.
 */
export const ENGAGEMENT_EVENTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "scroll",
  "touchstart",
];

/**
 * Run `callback` once, on the first sign of a real visitor.
 *
 * @param {() => void} callback
 * @returns {() => void} Cleanup that detaches the listeners.
 */
export function onFirstEngagement(callback) {
  if (typeof window === "undefined") return () => {};

  let done = false;
  const fire = () => {
    if (done) return;
    if (document.visibilityState === "hidden") return;
    done = true;
    detach();
    callback();
  };
  const detach = () => {
    for (const name of ENGAGEMENT_EVENTS) {
      window.removeEventListener(name, fire, { capture: true });
    }
  };

  for (const name of ENGAGEMENT_EVENTS) {
    window.addEventListener(name, fire, { capture: true, passive: true });
  }
  return detach;
}

/** Stop Clarity if a prior marketing page already loaded the script. */
export function stopClarityCollect() {
  if (typeof window === "undefined") return;
  try {
    if (typeof window.clarity === "function") {
      window.clarity("stop");
    }
  } catch {
    /* ignore */
  }
}

/** Disable GA4 collection (survives soft navigations into dashboard/admin). */
export function stopGoogleAnalytics() {
  if (typeof window === "undefined") return;
  try {
    window[gaDisableKey()] = true;
  } catch {
    /* ignore */
  }
}

/** Re-enable GA4 when returning to the public marketing site. */
export function enableGoogleAnalytics() {
  if (typeof window === "undefined") return;
  try {
    window[gaDisableKey()] = false;
  } catch {
    /* ignore */
  }
}

/** Stop all website analytics (dashboard / admin entry). */
export function stopWebsiteAnalytics() {
  stopClarityCollect();
  stopGoogleAnalytics();
}

/**
 * @param {string} pathname
 * @param {{ ignoreReferrer?: boolean }} [opts]
 */
export function sendGaPageView(pathname, opts = {}) {
  if (typeof window === "undefined") return;
  if (window[gaDisableKey()]) return;
  if (typeof window.gtag !== "function") return;
  if (isPrivateAppPath(pathname)) return;

  const ignoreReferrer = opts.ignoreReferrer === true || isSelfReferrer(document.referrer);
  const pagePath = `${normalizePathname(pathname)}${window.location.search || ""}`;

  window.gtag("event", "page_view", {
    page_path: pagePath,
    page_location: window.location.href,
    page_title: document.title,
    ...(ignoreReferrer ? { ignore_referrer: true } : {}),
  });
}
