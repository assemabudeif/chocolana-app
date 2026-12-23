# Chocolana search readiness

- Canonical public storefront: `https://chocolana.vercel.app/`. Homepage title, description and share cards are server-rendered, with a 1200×630 share image derived from the existing store banner. The bilingual UI has a single URL; no fabricated hreflang entries.
- The homepage contains crawlable brand/location copy and useful bilingual information/FAQ, using the actual store settings for order fulfillment. No claim that delivery is active without a configured fee and open ordering.
- JSON-LD describes the verified Organization and WebSite only, with the supplied official Facebook page and city/region/country. No unverified street address, telephone, hours, reviews, offers or other social accounts.
- The public catalog currently contains labeled nominal demo items. It stays browsable for the owner's tests, with a demo notice and `data-nosnippet` while demo items are present. No Product/Offer markup, catalog URLs or demo product sitemap entries. `data-nosnippet` controls eligible snippets, not crawling or indexing individual text: do not treat it as a privacy boundary.
- Account and admin pages have HTML noindex/nofollow, while the existing auth access controls remain enforced. Robots allows access to their noindex directives and excludes API routes; sitemap contains the homepage only.
- When real catalog data and domains are approved: implement stable localized product/detail URLs, server-rendered verified price/stock and product information, explicit canonical/locale alternate URLs, Product/Offer schema from real data, and expand sitemap. Connect Search Console and Merchant Center/Business Profile only with the owner's approval. A new domain requires updating canonical and sitemap before redirects.
- Google guidance: foundational SEO, useful and factual content, and crawlable pages are the basis for generative search readiness; there is no guaranteed rank/AI citation or requirement for llms.txt. See https://developers.google.com/search/docs/fundamentals/ai-optimization-guide and https://developers.google.com/search/docs/specialty/ecommerce/.

## Testing

Build with the isolated dummy demo config, then run `node scripts/test-store-seo.mjs` against the local production build for metadata, robots, schema, SSR content, sitemap and noindex. `scripts/test-footer-browser.mjs` requires local Firebase Auth and Firestore emulators and checks actual storefront/account footer behavior against changing synthetic store settings. Existing account/API/guest/admin regression suites remain mandatory before release.
