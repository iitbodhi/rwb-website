# RWB curated store (app/data/store.json)

The team's hand-picked MotoMart accessories (New tab) live in `app/data/store.json`, a static file on roninwb.in,
not in Supabase (no Supabase egress). The app (`storeItems` in app/js/api.js), the website (`loadMotomart` in
js/shared.js) and Pookie (ask-ronin) read it. Admins and coordinators can edit or delete items in the app (since Nov 29 2026, file 108): the changes live in the Supabase table `store_edits` (id `c<i>`, `data` = changed short keys, `hidden` = deleted) and are laid over this file. Before rebuilding, export `store_edits` and apply it to the build (edited fields, drop hidden ones), or keep every item's `i` the same; afterwards clear the folded rows (`delete from store_edits where true`).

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
- Visors (30 Nov 2026, Bodhi): category `Visors` with types Clear / Smoke / Iridium / Night vision / Antifog lens (pinlocks, anti-fog films, inserts, wipes). Picks in `visors_list.py` (Axor, LS2, NHK, SMK, MT, KYT, Korda, Tecza, Moto Solutions + aftermarket from visorwala.com and visorpro.in, one helmet model per item, in-stock only, max 6 per type per budget step); `visors.py` appends them to store.json (ids 619+). A rebuild with build.py must keep these items (or re-run visors.py).
- 30 Nov 2026 picks (Bodhi's list): `picks_nov30.py` + `picks_nov30_data.py` (ids 689–732). Category changes: 'Throttle locks and cruise control' removed (and its item); Socks moved from Base layers to Rain gear → 'Waterproof socks' (non-waterproof socks dropped); Crash guards → new type 'Fork covers'. Not found in Indian stores then: Klim Krios, Vantora Flux (Amazon only), HJG 12 LED, Raida waterproof socks, a Motocare windscreen for the Ronin.
