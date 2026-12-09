/**
 * admin.3phaseflow.com serves the admin sign-in app and nothing a search engine
 * should ever hold. It previously allowed "/" and advertised the MAIN site's
 * sitemap, which both exposed the login surface to crawlers and made the admin
 * host look like a second copy of the marketing site.
 *
 * No `host:` directive: Google does not support it (it is a Yandex extension)
 * and the Search Console robots.txt report flags it as an unrecognised line.
 */

/** @type {import('next').MetadataRoute.Robots} */
export default function robots() {
  return {
    rules: [
      {
        userAgent: "*",
        disallow: "/",
      },
    ],
  };
}
