# RWB curated store (app/data/store.json)

The team's hand-picked MotoMart accessories (New tab) live in `app/data/store.json`, a static file on roninwb.in,
not in Supabase (no Supabase egress). The app (`storeItems` in app/js/api.js), the website (`loadMotomart` in
js/shared.js) and Pookie (ask-ronin) read it. Items are read-only in the app; change them by rebuilding the file.

Format: `{v, items:[{i, n name, c category, s type, p price, d details, l link, m image, t published}]}`.

Built on 29 Nov 2026 (Claude, for Bodhi):
- Store catalogues (Shopify `/products.json`) fetched from Supabase SQL with `net.http_get` into `private.mm_all`,
  exported to `all.json` (not committed: rows `{h host, handle, t title, v vendor, p price}`).
- `cls.py` sorts a product title into a MotoMart category + type (same names as `SUBCATS` in app.js).
- `pick.py`: per type and budget step (<1k, 1-2k, 2-3k, 3-4k, 4-5k, 5-7.5k, 7.5-10k, 10-15k, 15-25k, 25k+) keeps up
  to 6 of the best: one colourway per model, max 2 per brand, reputable brands only (`BRANDS` tiers), well-reviewed
  models first (`MUST`, `TOP`).
- `fkpicks.py`: budget gear from Flipkart with real ratings (searched from SQL; products via jsonb path
  `lax $.pageDataV4.page.data.*[*].widget.data.products[*].productInfo.value`).
- `build.py` merges: the earlier curated Ronin parts and non-gear items (from Supabase) + gear picks + Flipkart picks.
