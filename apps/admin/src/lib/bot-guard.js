/**
 * Edge-safe bot filtering for listing data paths.
 *
 * Scope is deliberately narrow: this guards the directory's listing data, not the whole
 * site. Blanket user-agent blocking breaks more than it fixes, and the site WANTS to be
 * crawled — organic directory traffic is where nearly all the search demand is, and AI
 * search crawlers are a visibility channel we are trying to grow. So:
 *
 *   - Search and AI crawlers are allowed through first, before any deny check.
 *   - Commercial SEO / data-harvesting crawlers are blocked: they take the listing data
 *     and send no visitors back.
 *   - Scripted clients with no browser identity are blocked on listing data paths only,
 *     so curl against the rest of the site (health checks, our own monitoring) still works.
 *   - Clients whose headers contradict the browser they claim to be are blocked on
 *     listing data paths only. See "Browser impersonation" below.
 */

/** Crawlers we want: search engines, and the AI answer engines we want to be cited by. */
const ALLOWED_CRAWLERS = [
  "googlebot",
  "google-inspectiontool",
  "storebot-google",
  "bingbot",
  "bingpreview",
  "slurp",
  "duckduckbot",
  "baiduspider",
  "yandexbot",
  "applebot",
  "oai-searchbot",
  "chatgpt-user",
  "gptbot",
  "claudebot",
  "claude-web",
  "anthropic-ai",
  "perplexitybot",
  "perplexity-user",
  "google-extended",
  "facebookexternalhit",
  "twitterbot",
  "linkedinbot",
  "slackbot",
  "whatsapp",
  "telegrambot",
];

/** Commercial crawlers that harvest directory data and return no traffic. */
const BLOCKED_CRAWLERS = [
  "ahrefsbot",
  "semrushbot",
  "dotbot",
  "rogerbot",
  "mj12bot",
  "majestic",
  "blexbot",
  "dataforseobot",
  "serpstatbot",
  "zoominfobot",
  "petalbot",
  "seekportbot",
  "megaindex",
  "linkdexbot",
  "sistrix",
  "barkrowler",
  "webmeup",
  "netcraftsurveyagent",
  "scrapy",
  "httrack",
  "wget",
  "libwww-perl",
  "nutch",
  "zgrab",
  "masscan",
];

/** Scripted HTTP clients: blocked on listing data paths only (see isListingDataPath). */
const SCRIPTED_CLIENTS = [
  "python-requests",
  "python-urllib",
  "aiohttp",
  "httpx",
  "go-http-client",
  "java/",
  "okhttp",
  "apache-httpclient",
  "node-fetch",
  "axios/",
  "guzzle",
  "restsharp",
  "curl/",
  "powershell",
  "php/",
];

/** Automation runtimes that announce themselves in the user-agent. */
const HEADLESS_CLIENTS = ["headlesschrome", "phantomjs", "puppeteer", "playwright", "selenium"];

/** True for the directory data a scraper would be after. */
export function isListingDataPath(pathname) {
  const p = String(pathname || "");
  return (
    p.startsWith("/api/listings") ||
    p.startsWith("/electric-motor-repair-shops-listings") ||
    p.startsWith("/motor-repair-shop/") ||
    p.startsWith("/electric-motor-repair-near-me")
  );
}

function matchesAny(ua, list) {
  return list.some((needle) => ua.includes(needle));
}

/* ------------------------------------------------------------------------- *
 * Browser impersonation
 *
 * The scrapers that matter now are headless Chromium behind rotating proxies: they send
 * a stock desktop Chrome user-agent, execute JavaScript, and walk the facet space about
 * one URL per exit IP. Neither a user-agent list nor a per-IP rate limit can see them —
 * in the Dec 7-9 session sample, 62% of sessions were a single listing page, under three
 * seconds, zero clicks, no referrer, and 50 of them arrived as same-second pairs on the
 * same URL from two different countries.
 *
 * What they do get wrong is the rest of the header set. A real Chromium browser sends
 * user-agent client hints that agree with its own user-agent string; a spoofed one
 * contradicts itself. Every rule below fires only on a self-contradiction — never on a
 * header being absent in a way a real browser could also produce — and all of them are
 * scoped to listing data paths.
 * ------------------------------------------------------------------------- */

/** "off" skips the checks, "log" reports without blocking, "block" (default) enforces. */
export function fingerprintMode() {
  const raw = String(process.env.LISTING_FINGERPRINT_MODE || "block").toLowerCase().trim();
  return raw === "off" || raw === "log" ? raw : "block";
}

/** UA families that are Chromium and therefore always send Sec-CH-UA in a secure context. */
function isChromiumUa(ua) {
  if (/\b(?:crios|edgios|fxios)\//.test(ua)) return false; // iOS wrappers: different hints
  return /(?:chrome|chromium|edg)\//.test(ua);
}

/** Platform the user-agent string claims. Order matters: iOS UAs also say "mac os x". */
function uaPlatform(ua) {
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/android/.test(ua)) return "android";
  if (/cros/.test(ua)) return "chrome os";
  if (/windows nt/.test(ua)) return "windows";
  if (/mac os x|macintosh/.test(ua)) return "macos";
  if (/linux|x11/.test(ua)) return "linux";
  return "";
}

/**
 * Platforms a mismatch is judged on.
 *
 * "android" and "ios" are deliberately absent: Chrome's "Request desktop site" sends a
 * desktop Linux user-agent while Sec-CH-UA-Platform stays "Android", which is a real
 * browser legitimately disagreeing with itself.
 */
const COMPARABLE_PLATFORMS = new Set(["windows", "macos", "linux", "chrome os"]);

function hintPlatform(value) {
  const v = String(value || "").toLowerCase().replace(/"/g, "").trim();
  return v === "chromium os" ? "chrome os" : v;
}

/** Chromium major version claimed by the user-agent string. */
function uaChromiumMajor(ua) {
  const m = /(?:chrome|chromium|edg)\/(\d+)/.exec(ua);
  return m ? Number(m[1]) : 0;
}

/** Every v="N" major advertised in Sec-CH-UA, across all brands. */
function hintMajors(secChUa) {
  const out = [];
  const re = /v="(\d+)/g;
  let m;
  while ((m = re.exec(String(secChUa || ""))) !== null) out.push(Number(m[1]));
  return out;
}

/**
 * Look for a header set that contradicts the browser it claims to be.
 *
 * @param {Headers} headers Request headers.
 * @param {string} ua Lower-cased user-agent.
 * @returns {string} Reason slug, or "" when nothing contradicts.
 */
function impersonationReason(headers, ua) {
  const get = (name) => String(headers?.get?.(name) || "");
  const secChUa = get("sec-ch-ua");

  // Client hints exist only in a secure context, so a request that genuinely arrived over
  // plain HTTP has none and no Sec-CH-UA rule can apply to it.
  const proto = get("x-forwarded-proto").split(",")[0].trim().toLowerCase();
  const secure = proto === "" || proto === "https";

  if (isChromiumUa(ua)) {
    if (secure && !secChUa) return "no-client-hints";

    if (secChUa) {
      const uaMajor = uaChromiumMajor(ua);
      const majors = hintMajors(secChUa);
      if (uaMajor && majors.length && !majors.includes(uaMajor)) return "version-mismatch";
    }

    // Chromium sends Accept-Language on every navigation it sends Sec-Fetch-Mode on.
    if (get("sec-fetch-mode").toLowerCase() === "navigate" && !get("accept-language")) {
      return "no-accept-language";
    }
  }

  const hinted = hintPlatform(get("sec-ch-ua-platform"));
  const claimed = uaPlatform(ua);
  if (
    COMPARABLE_PLATFORMS.has(hinted) &&
    COMPARABLE_PLATFORMS.has(claimed) &&
    hinted !== claimed
  ) {
    return "platform-mismatch";
  }

  return "";
}

/**
 * Decide whether to serve a request.
 *
 * @param {Headers} headers Request headers.
 * @param {string} pathname Request path.
 * @returns {{ blocked: boolean, reason: string }}
 */
export function evaluateBotRequest(headers, pathname) {
  const ua = String(headers?.get?.("user-agent") || "").toLowerCase().trim();

  // Wanted crawlers win over every deny rule below.
  if (ua && matchesAny(ua, ALLOWED_CRAWLERS)) return { blocked: false, reason: "" };

  if (ua && matchesAny(ua, BLOCKED_CRAWLERS)) {
    return { blocked: true, reason: "crawler" };
  }

  // Everything below applies only where the listing data lives.
  if (!isListingDataPath(pathname)) return { blocked: false, reason: "" };

  if (!ua) return { blocked: true, reason: "no-user-agent" };
  if (matchesAny(ua, SCRIPTED_CLIENTS)) return { blocked: true, reason: "scripted-client" };
  if (matchesAny(ua, HEADLESS_CLIENTS)) return { blocked: true, reason: "headless-client" };

  const mode = fingerprintMode();
  if (mode !== "off") {
    const reason = impersonationReason(headers, ua);
    if (reason) {
      if (mode === "log") {
        console.warn(
          `[bot-guard] would block ${pathname} — ${reason} — ua=${JSON.stringify(ua)}`
        );
        return { blocked: false, reason: "" };
      }
      return { blocked: true, reason };
    }
  }

  return { blocked: false, reason: "" };
}

/** Per-IP ceiling for listing data paths — tighter than the sitewide flood limit. */
export const LISTING_PATH_FLOOD_LIMIT = 90;

/**
 * Ceiling for wanted crawlers.
 *
 * Googlebot crawls a 3,000-URL sitemap far faster than a human browses, so the normal
 * listing ceiling throttles it with 429s and slows indexing — which is the opposite of
 * what this site needs. Allowed crawlers get a much higher ceiling instead of no limit
 * at all, because the user-agent is only a claim and cannot be verified at the edge.
 */
export const CRAWLER_FLOOD_LIMIT = 600;

/** True when the user-agent claims to be a crawler we want to serve. */
export function isAllowedCrawler(userAgent) {
  const ua = String(userAgent || "").toLowerCase().trim();
  return Boolean(ua) && matchesAny(ua, ALLOWED_CRAWLERS);
}
