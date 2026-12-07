# RWB on Android Auto: the next 4 parts (plan)

Written 2 Dec 2026 after Bodhi's first test on his bike screen (build 2.0.33, Internal testing): the map, his
location and the Riders button work. Bodhi starts **one new chat per part** and pastes the start line from
"How Bodhi starts each part" below. Read CLAUDE.md first (the "Android Auto" bullet explains what is already built),
then this file, then do ONLY the part asked for.

## Rules for every part (so nothing breaks)

- **Talk to Bodhi like a 10-year-old.** He isn't technical. One step per line, exact button names, what he will see.
  Give links he can click. Never say "just": say exactly where to click. Send him screenshots or videos to check.
- Work on a branch (`aa-part1`, `aa-part2` …). `.github/workflows/android-auto-check.yml` builds any branch named in
  its `on: push: branches` list: add the new branch name there first. Read its log on branch `android-auto-log`.
  Merge to `main` only when the check build passes AND the browser test (CLAUDE.md "Testing") shows no page errors.
- Merging anything under `android-app/**` makes a new Play build (2.0.N). Bodhi uploads it to **Internal testing**
  first (Play Console → Test and release → Testing → Internal testing → Create new release), tests on his bike, then
  promotes to Production with a **staged rollout (20%)**. Never tell him to go straight to Production at 100%.
- The phone's Track screen must keep working for everyone (most riders have no Android Auto). Test Share/Stop on the
  phone after every change to TrackService/TrackPlugin.
- **Android Auto closes the app after 5 screens ("templates") in one task.** The map (NavigationTemplate) resets the
  count. Never push more than 2 screens on top of the map. Lists keep their rows while open (see CarService.java).
- **Money:** every Google call that costs money goes through a monthly cap first (like `track_car` op `nav`,
  file 114: 6,000 trips/month, 25 per rider per day, `private.config car_nav = 'off'` kill switch). When a cap is
  hit, fall back to free (Google Maps app / plain map). Check Google's current India free amounts on
  developers.google.com before setting a cap and write them here.
- Google calls from the phone go **straight to Google** with the Android key (GitHub secret `MAPS_API_KEY`), not
  through Supabase (no Supabase egress). REST calls with an Android-restricted key need the headers
  `X-Goog-Api-Key`, `X-Android-Package: in.roninwb.twa` and `X-Android-Cert: <SHA-1 of the app's signing cert,
  read at runtime from PackageManager>`.
- Same rider rules as the phone: first names only on Track, no top speed anywhere, RWB FAM never sees speed.
- Update CLAUDE.md (Android Auto bullet), `pookie/src/app.md` (+ `python3 tools/pookie/build_kb.py`) and
  `privacy.html` when what riders see or what data goes where changes. Next SQL setup file number: see CLAUDE.md.
- At the end of each part: tick it in "Status" below, write what's left, commit, push.
- **Release notes only when there is a new build for Bodhi to upload to Internal testing** (Bodhi, 2 Dec 2026), ready to paste in the
  "Release notes" box: `<en-IN>` … `</en-IN>`, under 500 characters, plain rider words, what's new only.

## Already done (build 2.0.33)

- Car screen = Google navigation map (Navigation SDK 7.9.1) with every rider sharing on Track as pins; Riders list →
  rider → Navigate (turn-by-turn, motorcycle routing, voice, follows a moving rider) / Call (team) / Google Maps;
  Share (1/4/8 h, Until I stop) / Stop sharing; SOS alert; geo intents start navigation.
- Saved on main but not yet in a build (2 Dec): car share choices = the app's (1/4/8 h, Until I stop); the
  "show everyone" map button uses the riders icon.

## Part 1: Choose a destination (search, Share → RWB, links)

Goal: a rider can pick where to ride in 3 ways, on the phone or on the bike screen, and the bike screen is ready to go.

1. **Search in RWB.** Google Places API (New) Autocomplete:
   `POST https://places.googleapis.com/v1/places:autocomplete` (input text, `includedRegionCodes`: India + Nepal, Bhutan, Bangladesh, Sri Lanka, Myanmar, Thailand, Laos, Vietnam, Cambodia, Malaysia, Singapore, Indonesia (`NavPlaces.REGIONS`),
   location bias = the phone's position). Use session tokens. Navigate with the place id
   (`Waypoint.builder().setPlaceIdString(id)`), so no Place Details call is needed.
   - Phone: a "Ride to…" button on the Track screen opens a search sheet (web UI in app.js calling a new
     `RwbTrack.placeSearch({q})` plugin method that does the REST call natively).
   - Bike: a "Search" row on the car screen → `SearchTemplate` (typing only works when parked; Android Auto handles
     that) + "Recent" places (last 10, kept on the phone).
   - Cap: count searches per month in SQL (new op in `track_car` or a new small function), fall back to "Use Google
     Maps" when hit. Check the India free amount for Autocomplete first (was 70,000/month free in 2025-26).
2. **Share → RWB.** Add to MainActivity (patch-android.mjs): intent filters for `ACTION_SEND text/plain` and
   `ACTION_VIEW geo:`. Read the shared text and find a place in it:
   `geo:lat,lng`, `geo:0,0?q=lat,lng(name)`, Google Maps links with `?q=lat,lng`, `/@lat,lng,`, `/place/…`, and short
   links (`maps.app.goo.gl/…`, `goo.gl/maps/…`): follow the redirect natively (HttpURLConnection, no API key) to get
   the long link, then parse. WhatsApp location messages share as a Google Maps link. Open the app on a "Ride to
   <place>" sheet.
3. **The destination store.** `RwbTrack.navSet({name, lat, lng, placeId})` keeps the chosen destination on the phone
   (SharedPreferences `rwb_nav_dest`, with the time). The car screen reads it.
4. **What the bike screen shows when RWB opens:**
   - navigation already running → straight back to the directions;
   - a destination waiting (set in the last 6 h) → a "Ride to <place> · N km" card with a big **Start** (and ✕);
   - otherwise → the map with nearby riders and a **Ride to…** button (Search + Recent).
5. Test: search "Gangtok" on the phone → open the bike screen → Start → voice directions. Share a Google Maps
   place to RWB → the same. Share a WhatsApp location → the same.

Bodhi's job before Part 1 (tell him step by step, like a 10-year-old):
- Turn on **Places API (New)**: console.cloud.google.com/apis/library/places.googleapis.com?project=rwb-app-516510 → Enable.
- Turn on **Routes API** too (for Part 2): console.cloud.google.com/apis/library/routes.googleapis.com?project=rwb-app-516510 → Enable.
- Key: console.cloud.google.com/google/maps-apis/credentials?project=rwb-app-516510 → click the RWB key →
  API restrictions → also tick **Places API (New)** and **Routes API** (keep Navigation SDK ticked) → Save.

## Part 2: Pick a route

Goal: before starting, the rider sees 2–3 motorcycle routes (time, km, main road) and picks one; navigation follows it.

- Routes API `computeRoutes` (`POST https://routes.googleapis.com/directions/v2:computeRoutes`), `travelMode:
  TWO_WHEELER`, `routingPreference: TRAFFIC_AWARE`, `computeAlternativeRoutes: true`, field mask
  `routes.routeToken,routes.duration,routes.distanceMeters,routes.description,routes.polyline.encodedPolyline`.
  Route tokens: no "via" waypoints allowed. Pass the chosen token to the Navigation SDK with
  `CustomRoutesOptions.builder().setRouteToken(t).setTravelMode(CustomRoutesOptions.TravelMode.TWO_WHEELER)`.
  If conditions change Google may switch to the best route: that's expected.
- Phone: the "Ride to" sheet shows the routes on the map (polylines) as cards; the chosen one is saved with the
  destination (`navSet` gets `routeToken`, `routeText`). Tokens go stale: recompute if older than ~30 min or the
  rider moved > 2 km.
- Bike: Start → a route list (ListTemplate over the map, or MapWithContentTemplate if the host supports it) → pick →
  go. Count screens (5-template rule).
- Cap: count route searches per month (SQL), check the India free amount for Compute Routes (Pro/Advanced SKU,
  because of TRAFFIC_AWARE) first; over the cap → navigate without a chosen route (the SDK picks).
  (Done: two-wheeler routing is the Enterprise SKU, 7,000 free/month in India; file 116 caps 4,000.)

## Part 3: Group ride plan (the Sikkim ride)

Goal: the ride lead sets the destination and stops once; every rider on that RWB event gets them on the phone and
bike screen with one tap, and everyone keeps seeing everyone.

- SQL (next file number): `events.ride_plan jsonb` = `{dest:{name,lat,lng,place_id}, stops:[{name,lat,lng}], by, at}`,
  set only by admins/coordinators through a new `event_ride_plan(p_event, p_plan)`; included in the event reads the
  app already uses and in `track_car` view (`ride` = the plan of the live event I'm going to / sharing on).
- App: event page → team-only "Ride plan" editor (search from Part 1, add stops, reorder); members see "Ride to
  <dest> via <stops>" + **Navigate on bike** (sets `navSet` with the stops) + the plan on the Track map (pins).
  Share button text for WhatsApp includes the RWB event link (`https://roninwb.in/app/#…` event route; check
  app.js for the right hash) — that link already opens the app (App Links for roninwb.in/app).
- Bike: on a live event with a plan, the opening card is "RWB ride: <dest>" → Start. Stops are waypoints
  (`setVehicleStopover(true)`); each rider gets their own route through the same stops. Check whether Google counts
  each stop as a billed destination and adjust the cap.
- Everyone still sees everyone on the map during navigation (already works).

## Part 4: Google's map on the phone's Track screen

Goal: the phone's Track map looks like the bike screen (Google's map), free, with all current buttons/list/sheets.

- Google's map on phones is free with no limit (Maps SDK). The Navigation SDK already brings Google's map classes
  (never add `play-services-maps` too). Use the SDK's own map view (check its docs for a plain map view without
  guidance).
- Native map BEHIND the WebView in the Track map box: make the WebView background transparent, give the map box a
  transparent hole, and keep the native map's position/size in step with the box (JS sends its rect on layout,
  scroll, full screen; the plugin moves the native view). Pins, my dot, follow-me, show-everyone, rider tap → the
  existing rider sheet, map styles (Google normal/satellite; dark style at night). Rider data comes from the same
  `track_pos`/`track_view` calls (no new egress).
- Keep Leaflet as the fallback (browser copies, older builds, any native error) and for ride playback (move later).
- Test hard: scrolling, sheets over the map, phone Back, full screen, dark/light theme, low-end phones (battery rules
  in CLAUDE.md: no endless animations).

## How Bodhi starts each part

Paste one of these as the FIRST message of a new chat:

- `RWB app, repo iitbodhi/rwb-website. Read CLAUDE.md and docs/android-auto-plan.md, then do Part 1 (choose a destination). Explain my steps like I'm 10.`
- `RWB app, repo iitbodhi/rwb-website. Read CLAUDE.md and docs/android-auto-plan.md, then do Part 2 (pick a route). Explain my steps like I'm 10.`
- `RWB app, repo iitbodhi/rwb-website. Read CLAUDE.md and docs/android-auto-plan.md, then do Part 3 (group ride plan). Explain my steps like I'm 10.`
- `RWB app, repo iitbodhi/rwb-website. Read CLAUDE.md and docs/android-auto-plan.md, then do Part 4 (Google map on the phone). Explain my steps like I'm 10.`

Do them in order (1 → 2 → 3 → 4): each part uses the one before.

## Status

- [x] Part 1: Choose a destination (2 Dec 2026, branch aa-part1, file 115; see CLAUDE.md Android Auto "Ride to…"). Google's India free amounts checked 2 Dec 2026: Autocomplete Requests 70,000/month, Autocomplete Session Usage unlimited, Place Details Essentials 70,000/month, Text Search Essentials (IDs Only) unlimited, Compute Routes Essentials 70,000 / Pro 35,000, Navigation Request 7,000. Left to check on Bodhi's phone + bike: search, Share → RWB from Google Maps and WhatsApp, the Start card on the bike screen.
- [x] Part 2: Pick a route (2 Dec 2026, branch aa-part2, file 116; see CLAUDE.md Android Auto "Pick a route"). Google bills TWO_WHEELER routing as Compute Routes **Enterprise** (India: 7,000 free/month, checked 2 Dec 2026), not Pro: cap 4,000/month, 15 per rider per day. Left to check on Bodhi's phone + bike: routes on the Ride to card, Start on the bike follows the picked route, the bike screen's own route list when nothing was picked on the phone.
- [x] Part 3: Ride to an RWB event (2 Dec 2026, files 117 + 118). Bodhi dropped stops: one destination per event, read from the event's map link by itself. Also added after his first test: **Start ride on phone** (NavActivity, Google's NavigationView with RWB rider pins) for riders without Android Auto, and the fix for the car crash when a route was picked on the phone (route preview rows need a distance/time span). Left to check on Bodhi's phone + bike: Netarhat shows Ride to (Bodhi opening it saves the place), Start ride on phone, the bike Start card with a phone-picked route.
- [x] Part 4: Google map on the phone (2 Dec 2026, branch aa-part4; see CLAUDE.md Android Auto "Google map on the phone"). Google's map display on phones is free (Navigation SDK bills only navigation destinations, checked 2 Dec 2026), so no cap. Left to check on Bodhi's phone: the map shows in the Track box and moves with the page when scrolling, dragging/pinching the map, buttons on the map, tapping a rider pin, full screen + Back, sheets over the map, dark theme, Map style → Classic and back. Later: ride playback on Google's map too.
- [x] Polish + sync (5 Dec 2026, branch aa-sync, file 122; Bodhi's 7 points + speed circle): buttons always shown, centred arrow, speed circle, Share location? Yes/No, Google-Maps-style search (Nearby categories, full search), bike screen → phone directions in step. Left to check on Bodhi's bike: buttons stay after 10 s (his Android Auto must be car API 5+), arrow position, speed circle position next to the trip card, Nearby results.

## Production split (7 Dec 2026)
Google's Android Auto review on Production build 52 (submission 26) was holding back every phone feature since build 33
(Play riders were on 132). Build **53** = build 52 without the car screen (`android-app/android-auto.txt` = off) for
Production (no car review); build **54** = the same with Android Auto on, for Internal testing (higher versionCode, so
Bodhi's phone keeps the bike screen). `android-auto.txt` is `on` again, so every new build includes the car screen: the
next Production release from now on goes through the car review.
