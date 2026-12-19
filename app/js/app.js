/* RWB App — screens and interactions */
import { createApi } from './api.js';
import { registerPlugin as capRegister } from '../vendor/capacitor/core.js';   /* Capacitor 7.6.9 (MIT): the Android app's plugins */

/* settings from config.js and the website's js/data.js (top-level consts, read by name) */
const C = typeof APP_CONFIG !== 'undefined' ? APP_CONFIG : {}, SITE = typeof CONFIG !== 'undefined' ? CONFIG : {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* links typed by people (product pages, call links): only web, mail, phone or in-app links, never javascript: */
const safeUrl = u => { const t = String(u ?? '').trim(); return /^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(t) ? t : '#'; };
const app = $('#app'), tabbar = $('#tabbar'), sheet = $('#sheet');

let api;
const state = { me: null, services: null, fuel: null, bdays: null, acc: null, accCat: 'all', accSort: 'default', adminTab: 'requests', adminMembers: null, adminSearch: '' };
const isAdmin = () => ['admin', 'superadmin'].includes(state.me?.role);
const isMod = () => ['coordinator', 'admin', 'superadmin'].includes(state.me?.role);   /* MotoMart moderators */
const ROLE = { superadmin: 'Admin', admin: 'Admin', coordinator: 'Coordinator', member: 'Member' };
const TEAM_ORDER = { superadmin: 0, admin: 1, coordinator: 2 };
const isTeam = m => m.role in TEAM_ORDER;
const roleBadge = m => isTeam(m) ? `<span class="badge ${m.role === 'coordinator' ? 'coord' : 'orange'}">${ROLE[m.role]}</span>` : '';
const teamFirst = list => [...list].sort((a, b) => (TEAM_ORDER[a.role] ?? 3) - (TEAM_ORDER[b.role] ?? 3) || a.full_name.localeCompare(b.full_name));
/* joined (through the form or approved in the app) in the last 7 days: shown to admins so they can add them to the WhatsApp group */
const isGone = m => m?.status === 'left' || m?.status === 'removed';
const GONE_TXT = { left: 'Left', removed: 'Removed' };
const isNewMember = m => { if (isGone(m)) return false; const t = Date.parse(m?.joined_at || ''); return t > 0 && Date.now() - t < 7 * 864e5; };
const vrnKey = v => (v || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/* ---------- formatting ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const parts = iso => { const [y, m, d] = String(iso).split('-').map(Number); return { y, m, d }; };
const fmtDate = iso => { if (!iso) return ''; const p = parts(iso); return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`; };
const fmtDayMonth = iso => { if (!iso) return ''; const p = parts(iso); return `${p.d} ${MONTHS[p.m - 1]}`; };
const km = n => n == null || n === '' ? '–' : Number(n).toLocaleString('en-IN') + ' km';
const rs = n => n == null || n === '' ? '–' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const num = v => v === '' || v == null ? null : Number(v);
/* the name shown everywhere: the member's nickname if they set one, else their first name (titles like Md / Sk / Mr skipped, ALL CAPS tidied) */
const NAME_SKIP = /^(md|mohd|mr|mrs|ms|dr|er|sk|sri|shri|smt)\.?$/i;
const firstOf = full => { const w = String(full || '').trim().split(/\s+/).filter(Boolean), f = (w.find(x => !NAME_SKIP.test(x)) || w[0] || '').replace(/[.,]+$/, '');
    return f && (f === f.toUpperCase() || f === f.toLowerCase()) ? f[0].toUpperCase() + f.slice(1).toLowerCase() : f; };
const firstName = m => String(m?.nickname ?? m?.nick ?? '').trim() || firstOf(m?.full_name ?? m?.name) || 'Rider';
/* Track (map, pins, list, ride replays) always shows the real first name, never the nickname (Bodhi) */
const rName = r => firstOf(r?.name) || 'Rider';
/* WhatsApp messages and share cards always use the rider's real first name, never the nickname (Bodhi, Nov 27 2026) */
const realFirst = m => firstOf(m?.full_name ?? m?.name) || 'Warrior';
/* Names for one group list: different riders often share a first name (5 Abhijits, 3 "Arnab Das"), which looked like
   repeats. Unique first names stay as they are; shared ones get the surname initial ("Abhijit C."), then the place
   ("Arnab D. (Chakdaha)"), then the last 4 of the VRN. The same member is listed once. Returns [{ m, label }] A–Z. */
const groupLabels = list => {
    const seen = new Set(), rows = azSort(list).filter(m => !seen.has(m.id) && seen.add(m.id));
    const tidy = s => s && (s === s.toUpperCase() || s === s.toLowerCase()) ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s;
    const words = m => String(m.full_name || '').trim().split(/\s+/).filter(w => w && !NAME_SKIP.test(w));
    const place = m => String(m.locality || '').split(/[,(\-–|/]/)[0].trim().replace(/\s+/g, ' ').slice(0, 22);
    const steps = [m => realFirst(m),
        m => { const w = words(m), last = w.length > 1 ? w[w.length - 1].replace(/[^A-Za-z]/g, '') : ''; return realFirst(m) + (last ? ` ${last[0].toUpperCase()}.` : ''); },
        m => { const p = place(m); return steps[1](m) + (p ? ` (${tidy(p)})` : ''); },
        m => { const v = String(m.vrn || '').replace(/\W/g, '').slice(-4); return steps[2](m) + (v ? ` · ${v}` : ''); }];
    const out = rows.map(m => ({ m, label: steps[0](m) }));
    for (let s = 1; s < steps.length; s++) {
        const count = {}; out.forEach(r => { const k = r.label.toLowerCase(); count[k] = (count[k] || 0) + 1; });
        out.forEach(r => { if (count[r.label.toLowerCase()] > 1) r.label = steps[s](r.m); });
    }
    return out;
};
const SERVICE_TYPES = { free: 'Free service', paid: 'Paid service', amc: 'AMC service', repair: 'Repair', self: 'Self / DIY' };

/* ---------- toast + sheet ---------- */
let toastTimer;
function toast(msg, err = false, actionLabel = '', action = null) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '') + (action ? ' has-act' : ''); t.hidden = false;
    if (action) { const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = actionLabel; b.onclick = () => { t.hidden = true; action(); }; t.append(' ', b); }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, err ? 5000 : action ? 4500 : 2600);
}
function openSheet(title, html, bind) {
    $('#sheet-title').textContent = title; $('#sheet-body').innerHTML = html;
    if (!sheet.open) sheet.showModal();
    $('#sheet-body').scrollTop = 0; sheet.scrollTop = 0;
    bind?.($('#sheet-body'));
}
const closeSheet = () => sheet.open && sheet.close();
$('#sheet-close').addEventListener('click', closeSheet);
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
let sheetClosedAt = 0;
sheet.addEventListener('close', () => { $('#sheet-body').innerHTML = ''; sheetClosedAt = Date.now();
    /* the browser gives focus back to the button that opened the sheet; after typing in the sheet it draws an orange
       focus box around it (Bodhi saw it on the Track tab, 2 Dec 2026). Touch app: just drop that focus. */
    setTimeout(() => { const a = document.activeElement; if (a && a !== document.body && !a.matches('input, textarea, select')) a.blur(); }, 0); });

/* Photos, videos and guide PDFs can't be saved: no long-press "Download image", no right-click, no dragging out,
   no download button on videos (Nov 2026). A member's OWN bills and documents (.bill-view, .doc-page) keep their
   long-press and "Open / download", since only they can see them. Screenshots still work: this stops casual saving only. */
const OWN_FILES = '.bill-view, .doc-page';
document.addEventListener('contextmenu', e => { const t = e.target; if (t.closest?.('img, video, canvas, picture, .pdfv') && !t.closest(OWN_FILES)) e.preventDefault(); });
document.addEventListener('dragstart', e => { if (/^(IMG|VIDEO)$/.test(e.target.tagName) && !e.target.closest(OWN_FILES)) e.preventDefault(); });
document.addEventListener('loadstart', e => { const v = e.target; if (v.tagName !== 'VIDEO') return;
    v.setAttribute('controlslist', 'nodownload noplaybackrate noremoteplayback'); v.disablePictureInPicture = true; v.setAttribute('disableremoteplayback', ''); }, true);

/* run an async action with a busy button and a friendly error */
async function busy(btn, fn) {
    const label = btn?.innerHTML; if (btn) { btn.disabled = true; btn.textContent = 'Please wait…'; }
    try { return await fn(); }
    catch (e) { toast(e.message || 'Something went wrong', true); }
    finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = label; } }
}
/* ---------- "Are you sure?" (Dec 2026): the app's own card instead of the phone's plain "roninwb.in says" box.
   confirmBox(message, {ok, no, danger}) → Promise<boolean>. The first line (or up to the first "?") is the title,
   the rest the small print; the main button is named from the message ("Delete", "Remove", "Save anyway"…) and is
   red for things that can't be undone. Back / tapping outside = No. ---------- */
const CFM_WORDS = ['Delete', 'Remove', 'Leave', 'Send', 'Publish', 'Approve', 'Promote', 'Demote', 'Change', 'Record', 'Reset', 'Move', 'Start', 'Undo', 'Keep', 'Set', 'Cancel'];
function confirmBox(msg, o = {}) {
    msg = String(msg || '');
    let title = msg, body = '';
    const nn = msg.indexOf('\n\n');
    if (nn > 0) { title = msg.slice(0, nn); body = msg.slice(nn + 2); }
    else { const q = msg.indexOf('? '); if (q > 0 && q < msg.length - 2) { title = msg.slice(0, q + 1); body = msg.slice(q + 2); } }
    const first = (title.match(/^[A-Za-z]+/) || [''])[0];
    let ok = o.ok || (/anyway\?\s*$/i.test(msg) ? (CFM_WORDS.includes(first) ? first : 'Save') + ' anyway' : CFM_WORDS.includes(first) ? first : 'Yes');
    if (ok === 'Cancel') ok = 'Yes, cancel';
    const danger = o.danger ?? /^(Delete|Remove|Leave|Cancel|Undo|Reset|Demote)\b|can.t be (undone|brought back)/i.test(msg);
    const no = o.no || (/^(Cancel|Leave)\b/.test(first) ? 'No, keep it' : 'Not now');
    const ico = /^(Delete|Remove)\b/.test(first) ? '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg>'
        : '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>';
    return new Promise(done => {
        const d = document.createElement('dialog');
        d.className = 'cfm' + (danger ? ' danger' : '');
        d.innerHTML = `<form method="dialog" class="cfm-card"><span class="cfm-ico">${ico}</span><h3>${esc(title)}</h3>${body ? `<p>${esc(body).replace(/\n/g, '<br>')}</p>` : ''}
            <div class="cfm-btns"><button value="no" class="btn ghost" type="submit">${esc(no)}</button><button value="ok" class="btn ${danger ? 'danger' : 'primary'}" type="submit">${esc(ok)}</button></div></form>`;
        document.body.append(d);
        let said = false;
        const end = v => { if (said) return; said = true; done(v); setTimeout(() => d.remove(), 200); };
        d.addEventListener('close', () => end(d.returnValue === 'ok'));
        d.addEventListener('click', e => { if (e.target === d) d.close('no'); });
        d.showModal();
        d.querySelector('[value=no]').focus();
        navigator.vibrate?.(10);
    });
}

/* ---------- WhatsApp ---------- */
const waShare = text => `https://wa.me/?text=${encodeURIComponent(text)}`;
/* Phones with both WhatsApp and WhatsApp Business: on Android we open the app the rider chose (regular
   WhatsApp by default) instead of letting the phone pick. If that app isn't installed, the normal link opens. */
const isAndroid = /Android/i.test(navigator.userAgent);
const WA_APPS = { wa: ['WhatsApp', 'com.whatsapp'], biz: ['WhatsApp Business', 'com.whatsapp.w4b'], ask: ['Let my phone decide', null] };
const waPref = () => { try { const v = localStorage.getItem('rwb-wa-app'); return WA_APPS[v] ? v : 'wa'; } catch { return 'wa'; } };
function waIntent(url) {
    const pkg = WA_APPS[waPref()][1];
    if (!isAndroid || !pkg) return url;
    const u = new URL(url);
    /* group invite link: open it in the chosen app as-is (never as a chat with a "phone number") */
    if (u.hostname === 'chat.whatsapp.com') return `intent://chat.whatsapp.com${u.pathname}#Intent;scheme=https;package=${pkg};S.browser_fallback_url=${encodeURIComponent(url)};end`;
    if (u.hostname !== 'wa.me' && u.hostname !== 'api.whatsapp.com') return url;
    const phone = u.pathname.replace(/\D/g, ''), text = u.searchParams.get('text') || '';
    const q = [phone && 'phone=' + phone, text && 'text=' + encodeURIComponent(text)].filter(Boolean).join('&');
    return `intent://send/?${q}#Intent;scheme=whatsapp;package=${pkg};S.browser_fallback_url=${encodeURIComponent(url)};end`;
}
function openWA(url) {
    /* the RWB Android app can't open intent:// links: hand the normal WhatsApp link to Android, which opens WhatsApp */
    if (window.Capacitor?.isNativePlatform?.()) { location.href = url; return; }
    const i = waIntent(url); if (i !== url) location.href = i; else window.open(url, '_blank', 'noopener');
}
/* every WhatsApp link in the app goes through the chosen app */
document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="https://wa.me/"]');
    if (!a || !isAndroid || waPref() === 'ask') return;
    e.preventDefault(); openWA(a.href);
}, true);
const waTo = (phone, text = '') => `https://wa.me/91${String(phone).replace(/\D/g, '').slice(-10)}${text ? '?text=' + encodeURIComponent(text) : ''}`;
const andList = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0] || '';
/* Birthday wishes: everyone writes their own. The RWB team (admins, coordinators) also get 3 ready-made
   messages for the official club wish; tapping one fills the box so it can still be edited. */
const TEAM_WISHES = [
    ['Club wish', '🎂 Happy Birthday {names}! 🏍️\n\nWishing you many more miles of open roads, safe rides and endless adventures. Have a great one!\n\n— Ronin Warriors of Bengal 🧡'],
    ['Brotherhood', 'Happy Birthday {names}! 🙌\nProud to ride with you. Wishing you health, happiness and a thousand more kilometres with the RWB family. 🧡🏍️'],
    ['Short', 'Happy Birthday {names}! 🎂 Have a fantastic day! 🧡']
];
function wishSheet(people) {
    if (!people.length) return;
    const names = andList(people.map(realFirst)), team = isMod();
    openSheet(`Wish ${people.length > 1 ? 'them' : firstName(people[0])}`, `
        <p class="small muted" style="margin-bottom:10px">Write a wish for <b>${esc(names)}</b>, then choose the RWB group in WhatsApp.</p>
        ${team ? `<p class="small muted" style="margin-bottom:6px">Team templates (tap to use, then edit if you like)</p><div class="chips" style="margin-bottom:10px">${TEAM_WISHES.map(([k], i) => `<button type="button" class="chip" data-tpl="${i}">${esc(k)}</button>`).join('')}</div>` : ''}
        <textarea id="wish-own" maxlength="1000" placeholder="Type your wish…" aria-label="Your birthday wish"></textarea>
        <button class="btn wa block" id="wish-go" style="margin-top:12px">Send on WhatsApp</button>`, body => {
        const own = body.querySelector('#wish-own');
        setTimeout(() => own.focus(), 60);
        body.querySelectorAll('[data-tpl]').forEach(c => c.onclick = () => {
            body.querySelectorAll('[data-tpl]').forEach(x => x.setAttribute('aria-pressed', x === c));
            own.value = TEAM_WISHES[Number(c.dataset.tpl)][1].replaceAll('{names}', names); own.focus();
        });
        body.querySelector('#wish-go').onclick = () => {
            const txt = own.value.trim();
            if (!txt) { toast('Type your wish first', true); own.focus(); return; }
            openWA(waShare(txt)); closeSheet();
        };
    });
}

/* ---------- data loaders (cached until changed) ---------- */
const load = {
    services: async (force) => { if (force) state.odoAuto = undefined; return (state.services = !force && state.services || await api.services()); },   /* a new reading restarts the Track km */
    fuel: async (force) => { if (force) state.odoAuto = undefined; return (state.fuel = !force && state.fuel || await api.fuel()); },
    bdays: async () => (state.bdays ??= isMod() ? await api.birthdays(isAdmin() ? 7 : 0).catch(() => []) : []),   /* birthdays: admins and coordinators only */
    listings: async (force) => { if (force) state.homeListings = null; return (state.listings = !force && state.listings || await api.listings()); },
    homeListings: async (force) => (state.homeListings = !force && state.homeListings || await api.homeListings()),   /* Home: a few posts, not the whole shop */
    news: async (force) => (state.news = !force && state.news || (await api.news().catch(() => [])).filter(n => !isFam() || n.kind === 'announcement')),   /* RWB FAM: admin announcements only */
    docs: async (force) => (state.docs = !force && state.docs || await api.docs().catch(() => [])),
    odoAuto: async () => state.odoAuto !== undefined ? state.odoAuto : (state.odoAuto = await api.odoAuto().catch(() => null)),   /* setup file 123 */
    reminders: async () => state.reminders !== undefined ? state.reminders : (state.reminders = await api.myReminders().catch(() => [])),   /* null: setup file 62 not run yet */
    bikes: async (force) => {
        if (force || !state.myBikes) {
            const [b, c] = await Promise.all([api.myBikes().catch(() => state.myBikes || []), api.myChanges().catch(() => [])]);
            state.myBikes = b || []; state.bikeWait = (c || []).filter(x => x.kind === 'bike' && x.status === 'pending');
        }
        return bikeList();
    },
    ride: async (force) => (state.ride = !force && state.ride || { parts: await api.rideParts().catch(() => null), name: await api.rideName().catch(() => '') })
};

/* ---------- bikes: the main bike is on the member record; bikes 2 and 3 in member_bikes (or waiting for approval) ----------
   Fill-ups belong to a bike (fuel_logs.bike_slot + bike_vrn). Bike 2/3 fill-ups count only while the plate is the same.
   Full-tank capacity: Ronins are 14 L (owner's manual) and never asked; other vehicles keep theirs in members.tanks,
   keyed by plate ('main' for a main bike without a plate). */
const RONIN_TANK = 14;
const isRonin = model => !model || /ronin|no bike/i.test(model);
const bikeKey = (slot, vrn) => vrnKey(vrn) || (slot === 1 ? 'main' : 'slot' + slot);
function bikeList() {
    const m = state.me || {}, raw = [{ slot: 1, vrn: m.vrn || '', model: m.bike || '' }];
    for (const b of state.myBikes || []) if (b.slot > 1) raw.push({ slot: b.slot, vrn: b.vrn, model: b.model || '' });
    for (const c of state.bikeWait || []) if (c.slot > 1 && !raw.some(x => x.slot === c.slot)) raw.push({ slot: c.slot, vrn: c.new_value, model: c.new_model || '', pending: true });
    return raw.map(b => { const r = isRonin(b.model), key = bikeKey(b.slot, b.vrn);
        return { ...b, key, ronin: r, tank: r ? RONIN_TANK : (Number(m.tanks?.[key]) || null), name: b.model || (b.slot === 1 ? 'Main bike' : 'Bike ' + b.slot) }; });
}
const mainBike = () => bikeList()[0];
const needTank = b => !b.ronin && !b.tank;
const bikeOf = (f, bikes = bikeList()) => bikes.find(b => b.slot === (f.bike_slot ?? 1)) || bikes[0];
const bikeLogs = (logs, b) => (logs || []).filter(f => (f.bike_slot ?? 1) === b.slot && (b.slot === 1 || !f.bike_vrn || vrnKey(f.bike_vrn) === vrnKey(b.vrn)));
const mainLogs = logs => (logs || []).filter(f => (f.bike_slot ?? 1) === 1);
const tankSpec = (b = mainBike()) => { const [lo, soft, hi] = KMPL_RANGE[b.ronin ? 'ronin' : 'other']; return { ronin: b.ronin, size: b.tank, lo, soft, hi }; };

/* ---------- mileage maths (Nov 28 2026) ----------
   The app follows the petrol in the tank. A reading at a fill-up = km since the last good reading ÷ petrol used.
   Petrol used, best first:
     • both ends measured: level after the last reading's fill-up + litres in between − level now.
       Level after: "Full tank" → tank size (Ronin 14 L); "DTE before filling" → level before + litres.
       Level before: Full tank → size − litres; DTE → empty level (Ronin ~2 L, TVS manual: no bars, DTE "--") + DTE ÷ k,
       k = km per litre the dash uses, learnt from fill-ups with both Full tank and DTE (median), else the rider's average.
     • otherwise fill to fill: the litres filled since (each fill-up refills what was used).
   So a part fill with DTE gets its own reading at once; one without waits ("Pending") and is joined with the next.
   A "Full tank" that can't be (expected level + litres < size − 2.5 L) counts as a part fill and shows "Check" until the
   rider says yes (fuel_logs.full_sure). Mistakes are caught by what a bike can really do (TVS Ronin 225: 25–55 km/l, but
   50–55 only in a run of 3+ readings in a row; other bikes 12–80 km/l):
     • too high → joined with the next fill-up(s), up to 3; still unrealistic → only the first after the last good reading
       is left out ("Check") and the rest are read again from it, so one missed fill-up costs one reading;
     • too low, or litres more than the tank holds → left out ("Check"); the same odometer twice joins with the next.
   Distance: the odometer, or Trip A when it matches the odometer (reset at that fill-up: 0.1 km). When the odometer since
   the last fill-up gives a mileage the bike can't do but Trip A does, Trip A wins (an odometer typo, or a fill-up not logged
   with Trip A reset there). Trip A gives distance only; Full tank / DTE give the petrol.
   Two passes: the first, km and litres only, gives the average used for k and the expected levels.
   Average = all good km ÷ all good petrol. Boards need 200+ km of good readings (MIN_BOARD_KM).
   Same maths on the server: private.fuel_readings (file 99): keep both the same. */
/* [lowest, highest normal, highest possible]: readings between the last two count only in a run of 3+ in a row (Bodhi, Nov 28 2026:
   owners online claim up to 55 km/l on gentle highway runs; one-off 50+ readings are usually a missed fill-up) */
const KMPL_RANGE = { ronin: [25, 50, 55], other: [12, 80, 80] }, MIN_BOARD_KM = 200, HIGH_RUN = 3, RONIN_EMPTY = 2, KLEARN_L = 3;
const fuelKey = f => `${f.bike_slot ?? 1}|${f.fill_date}|${f.odometer_km}|${Number(f.litres)}|${!!f.full_tank}`;
const dteOf = f => f.range_km == null || f.range_km === '' ? null : Number(f.range_km);
const tripOf = f => f.trip_a_km == null || f.trip_a_km === '' ? 0 : Number(f.trip_a_km);
function fuelReadings(logs, spec, lv = null) {
    const rows = [], seen = new Set(), out = [], bad = new Set(), sus = new Set(), expect = new Map(), tripFix = new Set();
    for (const f of logs) { const key = fuelKey(f); if (!seen.has(key)) { seen.add(key); rows.push(f); } }
    const cap = spec.size || 20, size = lv ? spec.size || null : null, empty = spec.ronin ? RONIN_EMPTY : 0;
    const O = j => Number(rows[j].odometer_km), L = j => Number(rows[j].litres);
    /* level after a fill-up that starts a stretch, from its own data only */
    const own = j => !lv ? null : size && rows[j].full_tank && !sus.has(rows[j].id) ? size : dteOf(rows[j]) != null ? Math.min(size || 99, empty + dteOf(rows[j]) / lv.k + L(j)) : null;
    let base = -1, A = null, Afull = false, i = 0;
    const setBase = j => { base = j; A = own(j); Afull = !!(lv && size && rows[j].full_tank && !sus.has(rows[j].id)); };
    while (i < rows.length) {
        if (L(i) > cap + 0.5) { for (let j = base + 1; j <= i; j++) bad.add(rows[j].id); setBase(i); i++; continue; }
        if (base < 0) { setBase(i); i++; continue; }
        const n = i - base, gap = O(i) - O(base), f = rows[i], t = tripOf(f);
        /* Trip A that matches the odometer (within 5 km / 3%) was reset at the stretch's start: its 0.1 km is the distance */
        let d = t > 0 && Math.abs(t - gap) <= Math.max(5, gap * 0.03) ? t : gap;
        let between = 0; for (let j = base + 1; j < i; j++) between += L(j);
        let ok = false, B = null;
        if (lv) {
            const exp = A != null ? A + between - d / lv.avg : null;
            if (exp != null) expect.set(f.id, exp);
            if (size && f.full_tank) {
                ok = !!f.full_sure || exp == null || exp + L(i) >= size - 2.5;
                if (!ok) sus.add(f.id);
            }
            B = ok ? Math.max(0, size - L(i)) : dteOf(f) != null ? empty + dteOf(f) / lv.k : null;
        }
        const lvl = B != null && A != null, used = lvl ? A + between - B : between + L(i);
        /* odometer typo or a fill-up not logged: the odometer says too much (or too little) since the last fill-up, but Trip A,
           reset there, gives a mileage the bike can do → Trip A is the distance */
        if (n === 1 && t > 0 && d === gap && used > 0.3 && !(gap > 0 && gap / used >= spec.lo && gap / used <= spec.hi) && t / used >= spec.lo && t / used <= spec.hi) { d = t; tripFix.add(f.id); }
        const k = d / used;
        if (d > 0 && used > 0.3 && k >= spec.lo && k <= spec.hi) {
            out.push({ end: f, dist: d, litres: used, kmpl: k, exact: !lvl || (Afull && ok) });
            base = i; A = !lv ? null : ok ? size : B != null ? Math.min(size || 99, B + L(i)) : A; Afull = ok; i++; continue;
        }
        if (d > 0 ? k < spec.lo || used <= 0.3 || n >= 3 || between + L(i) > cap * 2 : n >= 3) { bad.add(rows[base + 1].id); setBase(base + 1); i = base + 1; continue; }
        i++;
    }
    /* over the normal top (Ronin 50): keep only runs of HIGH_RUN+ such readings in a row */
    const keep = out.map(() => true);
    for (let a = 0; a < out.length;) {
        if (out[a].kmpl <= spec.soft) { a++; continue; }
        let b = a; while (b < out.length && out[b].kmpl > spec.soft) b++;
        if (b - a < HIGH_RUN) for (let j = a; j < b; j++) { keep[j] = false; bad.add(out[j].end.id); }
        a = b;
    }
    sus.forEach(id => bad.add(id));
    return { out: out.filter((_, j) => keep[j]), bad, sus, expect, tripFix, open: rows.slice(base + 1).map(f => f.id) };
}
const sumKmpl = t => { const d = t.reduce((a, x) => a + x.dist, 0), l = t.reduce((a, x) => a + x.litres, 0); return l ? d / l : null; };
/* logs: ONE bike's fill-ups, sorted by odometer */
function tanks(logs, spec = tankSpec()) {
    const avg = sumKmpl(fuelReadings(logs, spec).out) || 40, empty = spec.ronin ? RONIN_EMPTY : 0, size = spec.size;
    /* learn k only from Full tank fill-ups with 3+ L above empty: near empty the dash's DTE is a rough guess and a few km
       over a fraction of a litre gave silly k values (Bodhi, 1 Dec 2026: DTE 8 at 0.6 L → k 13 → 30.7 km/l instead of 37.6) */
    const ks = size ? logs.filter(f => f.full_tank && dteOf(f) > 0 && size - Number(f.litres) - empty >= KLEARN_L)
        .map(f => dteOf(f) / (size - Number(f.litres) - empty)).filter(k => k >= 10 && k <= 90).sort((x, y) => x - y) : [];
    const k = Math.min(90, Math.max(10, ks.length ? (ks.length % 2 ? ks[ks.length >> 1] : (ks[ks.length / 2 - 1] + ks[ks.length / 2]) / 2) : avg));
    const r = fuelReadings(logs, spec, { k, avg });
    return Object.assign(r.out, { bad: r.bad, sus: r.sus, expect: r.expect, tripFix: r.tripFix, open: r.open, k, avg });
}
/* ---------- Fuel left now (Dec 2026, Home ride card; always shown since 2 Dec, Bodhi) ----------
   Each rider's own tank, run forward to today with the same model as the mileage readings above:
     • petrol used on a stretch = km ÷ that stretch's real km/l when the app has a good reading for it, else ÷ the rider's
       RECENT average (good readings back to ~800 km / 6 readings, so a change in riding shows quickly), else their overall
       average, else their rough fill-to-fill average, else a typical figure for the bike (Ronin 38 km/l);
     • the level is KNOWN after a real Full tank (tank size) or a DTE fill-up (empty level + DTE ÷ k + litres);
     • before any such fill-up the app assumes the first logged fill-up was made near reserve (riders top up when low)
       and shows the result as an estimate (≈) until a Full tank or DTE reading pins it down;
     • a part fill adds its litres (capped at the tank size); today's odometer takes off the km ridden since the last fill-up.
   States: 'ok' (litres + km left), 'none' (no fill-up yet), 'missed' (more km since the last fill-up than the tank could
   hold: a fill-up wasn't logged). Range = km left before the dash shows "--" (Ronin: ~2 L reserve kept aside). */
const TYPICAL_KMPL = { ronin: 38, other: 35 };
function fuelNow(allLogs, odoNow, b = mainBike()) {
    const spec = tankSpec(b), size = spec.size || 20, empty = spec.ronin ? RONIN_EMPTY : 0;
    const logs = bikeLogs(allLogs, b).slice().sort((x, y) => Number(x.odometer_km) - Number(y.odometer_km) || x.fill_date.localeCompare(y.fill_date));
    if (!logs.length) return { state: 'none' };
    const t = tanks(logs, spec), by = new Map(t.map(x => [x.end.id, x.kmpl]));
    let rd = 0, rl = 0; for (let j = t.length - 1, n = 0; j >= 0 && (rd < 800 || n < 2) && n < 6; j--, n++) { rd += t[j].dist; rl += t[j].litres; }
    /* rough: all km since the first fill-up ÷ all litres after it (fill-ups that don't add up as readings) */
    const rk = Number(logs.at(-1).odometer_km) - Number(logs[0].odometer_km), rlit = logs.slice(1).reduce((x, f) => x + Number(f.litres), 0);
    const rough = rk >= 300 && rlit > 0 && rk / rlit >= spec.lo && rk / rlit <= spec.hi ? rk / rlit : null;
    const avg = (rl ? rd / rl : null) || sumKmpl(t) || rough || TYPICAL_KMPL[spec.ronin ? 'ronin' : 'other'];
    let level = empty + Math.min(1, size * 0.05), prev = null, known = null, guess = true;
    for (const f of logs) {
        const o = Number(f.odometer_km), L = Number(f.litres);
        if (prev != null) level = Math.max(0, level - Math.max(0, o - prev) / (by.get(f.id) || avg));
        if (f.full_tank && !t.sus.has(f.id)) { level = size; known = f; guess = false; }
        else if (dteOf(f) != null) { level = Math.min(size, empty + dteOf(f) / t.k + L); known = f; guess = false; }
        else level = Math.min(size, level + L);
        prev = o;
    }
    const last = logs.at(-1), since = Math.max(0, (Number(odoNow) || 0) - Number(last.odometer_km));
    if (since / avg > (level + 1) * 1.1) return { state: 'missed', last, avg };
    level = Math.max(0, Math.min(size, level - since / avg));
    return { state: 'ok', litres: level, size, pct: level / size, range: Math.max(0, level - empty) * avg, low: level - empty < 1.5,
        exact: !guess && known === last && since === 0 && !!last.full_tank, guess, since, avg };
}
/* stats for one bike (default: the main bike, which also feeds the Warriorboards) */
function mileageStats(allLogs, b = mainBike()) {
    const spec = tankSpec(b), logs = bikeLogs(allLogs, b), t = tanks(logs, spec), avg = sumKmpl(t);
    const priced = logs.filter(f => f.amount != null && Number(f.litres) > 0), pl = priced.reduce((a, f) => a + Number(f.litres), 0), pa = priced.reduce((a, f) => a + Number(f.amount), 0);
    const per = new Map(t.map(x => [x.end.id, { kmpl: x.kmpl, exact: x.exact }]));
    return { tanks: t, logs, avg, per, last: t.at(-1)?.kmpl ?? null, lastExact: t.at(-1)?.exact ?? true, best: t.length ? Math.max(...t.map(x => x.kmpl)) : null, cpk: avg && pl ? pa / pl / avg : null, km: t.reduce((a, x) => a + x.dist, 0) };
}

/* ---------- router ---------- */
const ROUTES = { calendar: viewCalendar, docs: viewDocs, home: viewHome, service: viewService, mileage: viewMileage, motomart: viewMotoMart, guides: viewGuides, gallery: viewGallery, me: viewMe, admin: viewAdmin, news: viewNews, chat: viewChat, teach: viewTeach, ride: viewRide, crew: viewCrew, members: viewMembers, events: viewEvents, terms: viewTerms, track: viewTrack, parts: viewParts };
/* roninwb.in/app/#terms: Me screen with the Terms & Conditions open, ready to agree */
function viewTerms() {
    history.replaceState(history.state, '', '#me'); document.body.dataset.route = 'me';
    tabbar.querySelectorAll('a').forEach(a => a.dataset.tab === 'me' ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    viewMe(); actions.rules?.();
}
/* screens render one after another, so the screen the rider tapped last always wins */
let renderChain = Promise.resolve(), renderQueued = false;
function render() {
    if (renderQueued) return renderChain;          /* one queued render is enough: it shows the latest screen */
    renderQueued = true;
    const run = () => { renderQueued = false; return doRender(); };
    renderChain = renderChain.then(run, run);
    return renderChain;
}
/* A screen that is still loading when the rider moves on never paints over the new one:
   its next write to the page stops it (navN changes on every navigation). */
let navN = 0, paintN = -1, lastRoute = '', topFor = -1;
let navReturn = false;   /* this screen change is Back/Forward to a screen seen before (keeps MotoMart's tab and filters) */
/* Screen changes: if the next screen takes a moment, the old one gently dims (and can't be tapped) and a thin
   line at the top shows progress. Fast screens (most, they're cache-first) show neither: they just glide in. */
/* pictures fade in once loaded (CSS hides the listed thumbnails until then; already-cached ones show at once) */
/* pictures already shown once this session are drawn at once on the next screen (no lazy wait), so faces don't blink */
const seenImg = new Set();
document.addEventListener('load', e => { const t = e.target; if (t.tagName === 'IMG') { t.classList.add('in'); seenImg.add(t.getAttribute('src')); } }, true);   /* on document: a picture's load never reaches window */
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.querySelectorAll) n.querySelectorAll('img').forEach(i => { if ((i.complete && i.naturalWidth) || seenImg.has(i.getAttribute('src'))) i.classList.add('in'); }); })
    .observe(document.getElementById('app'), { childList: true, subtree: true });
const navUI = (() => {
    const root = document.documentElement, bar = document.createElement('div'); bar.id = 'nav-bar'; bar.setAttribute('aria-hidden', 'true');
    document.body.append(bar);
    let dimT = 0, barT = 0, on = false;
    return {
        start(change) { clearTimeout(dimT); clearTimeout(barT);
            if (change) dimT = setTimeout(() => root.classList.add('nav-wait'), 90);
            barT = setTimeout(() => { on = true; bar.className = ''; void bar.offsetWidth; bar.className = 'go'; }, 160); },
        painted() { clearTimeout(dimT); root.classList.remove('nav-wait'); },
        done() { clearTimeout(dimT); clearTimeout(barT); root.classList.remove('nav-wait');
            if (on) { on = false; bar.className = 'done'; setTimeout(() => { if (bar.className === 'done') bar.className = ''; }, 450); } }
    };
})();
const STALE = new Error('stale screen');
(() => {
    const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(app, 'innerHTML', { configurable: true, get() { return d.get.call(this); },
        set(v) { if (paintN >= 0 && paintN !== navN) throw STALE; d.set.call(this, v); navUI.painted();
            /* a new screen starts at its scroll spot in the same frame it's drawn (scrolling a frame later made it jump) */
            if (topFor === navN) { topFor = -1; if (navScroll != null) window.scrollTo(0, navScroll); } } });
})();
/* still on the screen that started loading? (for parts filled in after the first paint) */
const stillHere = n => n === navN;
/* smoothness: while the screen is being scrolled, the decorative animations (drifting background glows, Pookie's float,
   the spinning tab ring) pause, so the phone spends every frame on the scroll itself */
(() => {
    let t = 0; const root = document.documentElement;
    const on = () => { if (!t) root.classList.add('scrolling'); clearTimeout(t); t = setTimeout(() => { t = 0; root.classList.remove('scrolling'); }, 220); };
    addEventListener('scroll', on, { passive: true, capture: true });
    addEventListener('touchmove', on, { passive: true });
    addEventListener('wheel', on, { passive: true });
    addEventListener('pointerdown', on, { passive: true });
    /* battery (Nov 26 2026): ~10 s after the last touch, key or screen change the decorations rest (html.calm, CSS at the end of
       app.css) and the gallery strip stops rolling, so a phone left on a screen stops redrawing it; any touch wakes them */
    let c = 0;
    const wake = () => { if (root.classList.contains('calm')) root.classList.remove('calm'); clearTimeout(c); c = setTimeout(() => root.classList.add('calm'), 10000); };
    ['pointerdown', 'keydown', 'hashchange', 'focus'].forEach(ev => addEventListener(ev, wake, { passive: true }));
    addEventListener('scroll', wake, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    wake();
    /* lighter phones (4 GB memory or less, or few cores): keep the decorations still all the time */
    const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
    if ((mem && mem <= 4) || (cores && cores <= 4)) root.classList.add('lite');
})();
async function doRender() {
    if (!state.me) return;          /* signed out / not loaded yet: boot() shows the right screen */
    const gate = isFam() ? null : await gateFor(state.me);
    if (gate) { tabbar.hidden = true; document.body.dataset.route = 'gate'; return gate === 'tnc' ? tncGate() : profileGate(); }
    const [name, param] = (location.hash.slice(1) || 'home').split('?')[0].split('/');
    state.param = param || null;
    if (name === 'videos') { history.replaceState(history.state, '', '#guides/app'); return void render(); }   /* old How-to videos link */
    if (isFam() && !FAM_ROUTES.includes(name)) { location.hash = '#home'; return; }
    const view = isFam() ? famView(name) : ROUTES[name] || viewHome;
    if (name === 'admin' && !isMod()) { location.hash = '#home'; return; }   /* coordinators get their own smaller panel */
    if (name === 'admin' && param) state.adminTab = param;
    tabbar.hidden = false;
    if (name !== 'chat') state.cameFrom = name;
    if (name === 'motomart' && document.body.dataset.route !== 'motomart' && !navReturn) Object.assign(mmState, { branch: 'used', cat: 'all', sub: '', sort: 'newest', q: '', mine: false, review: false, f: mmF0() });   /* MotoMart always opens on Pre-owned, newest first (Bodhi, Nov 26 2026) */
    if (name === 'guides' && document.body.dataset.route !== 'guides') Object.assign(gState, { cat: isFam() ? 'app' : 'maint', type: 'all', q: '' });   /* Guides always opens on Maintenance */
    document.body.dataset.route = name;
    tabbar.querySelectorAll('a').forEach(a => a.toggleAttribute('aria-current', a.dataset.tab === ({ members: 'crew', parts: 'guides' }[name] || name)));
    tabbar.querySelectorAll('a[aria-current]').forEach(a => a.setAttribute('aria-current', 'page'));
    /* the entrance animation plays when the screen changes, not when the same screen refreshes */
    const route = name + '/' + (param || '');
    app.classList.toggle('same', route === lastRoute); lastRoute = route;
    liveCheck();   /* Track button ring: throttled to once per ~2 min */
    if (route !== app.dataset.shown) { app.classList.add('enter'); clearTimeout(app._enterT); app._enterT = setTimeout(() => app.classList.remove('enter'), 420); }
    paintN = navN; topFor = navN;
    navUI.start(route !== app.dataset.shown); app.dataset.shown = route;
    pingCopy().catch(() => {});
    try { await view(); } catch (e) { if (e === STALE) return; paintN = -1; app.innerHTML = top('Oops') + `<div class="card empty"><b>Could not load</b>${esc(e.message)}<p style="margin-top:12px"><button class="btn sm" onclick="location.reload()">Try again</button></p></div>`; }
    finally { paintN = -1; navUI.done(); }
    const y = navScroll; navScroll = null;
    if (y != null) requestAnimationFrame(() => window.scrollTo(0, y));
}
/* Scroll: a new screen starts at the top; going back returns to where the rider was on that screen */
let navIdx = 0, navMax = 0, navScroll = null;
const navPos = {};
try { history.replaceState({ ...(history.state || {}), rwbNav: 0 }, ''); } catch { /* ignore */ }
window.addEventListener('hashchange', () => {
    navPos[navIdx] = window.scrollY;
    navN++;
    const idx = history.state?.rwbNav;
    navReturn = idx != null;
    if (idx != null) { navIdx = idx; navScroll = navPos[idx] || 0; }       /* back / forward to a screen seen before */
    else { navIdx = ++navMax; try { history.replaceState({ ...(history.state || {}), rwbNav: navIdx }, ''); } catch { /* ignore */ } navScroll = 0; }
    closeSheet(); closeMmSearch(); gdClose(true); render();
});

const demoBar = () => api?.demo ? `<div class="demo-bar">Demo mode: sample data, saved only on this device. <button data-act="reset-demo">Reset</button></div>` : '';
const BELL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>';
const seenNews = () => { try { return Number(localStorage.getItem('rwb-news-seen') || 0); } catch { return 0; } };
const unread = () => (state.news || []).some(n => n.id > seenNews());
const initials = m => (m?.full_name || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
/* profile photo if the member added one, otherwise their initials */
const face = (m, cls = 'avatar') => `<span class="${cls}">${m?.avatar_url ? `<img src="${esc(m.avatar_url)}" alt=""${seenImg.has(m.avatar_url) ? ' decoding="sync"' : ' loading="lazy"'} onerror="this.remove()">` : ''}<i>${esc(initials(m))}</i></span>`;
/* ---------- Warrior Levels (riders) and Ride Levels (events), file 100 (Nov 29 2026, Bodhi) ----------
   Level 1 bronze, 2 silver, 3 gold, 4 RWB ember. A coloured ring + "Level N" tag in the members list, Going lists,
   Me and the admin member sheet (never on Track). Everyone sees everyone's level; riders can't hide it. */
const LEVELS = { 1: 'Bronze', 2: 'Silver', 3: 'Gold', 4: 'Ember' }, LEVEL_STEPS = [5, 15, 25];
const lvOf = m => Math.min(4, Math.max(1, Number(m?.warrior_level) || (['coordinator', 'admin', 'superadmin'].includes(m?.role) ? 4 : 1)));
const lvFace = (m, cls = 'avatar') => `<span class="lv-ring lv${lvOf(m)}">${face(m, cls)}</span>`;
const lvTag = (m, long = false) => `<span class="lv-tag lv${lvOf(m)}">${long ? 'Warrior ' : ''}Level ${lvOf(m)}</span>`;
const rlOf = e => Math.min(4, Math.max(1, Number(e?.ride_level) || 1));
const INFO_I = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v6M12 7.5v.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const lvDots = n => `<span class="lv-dots">${[1, 2, 3, 4].map(k => `<i class="lv${k}${k <= n ? ' on' : ''}"></i>`).join('')}</span>`;
function levelInfo(mine = null) {
    const L = lvOf(state.me), rows = [1, 2, 3, 4].map(k => `<div class="lvi-row"><span class="lv-ring lv${k}"><span class="avatar sm"><i>${k}</i></span></span><span class="grow"><b>Warrior Level ${k}</b><span class="small muted">${k === 1 ? 'Everyone starts here' : `${LEVEL_STEPS.slice(0, k - 1).reduce((a, b) => a + b, 0)} RWB rides in all (${LEVEL_STEPS[k - 2]} at Level ${k - 1})`}</span></span>${k === L ? '<span class="badge orange">You</span>' : ''}</div>`).join('');
    openSheet('Warrior Levels', `<div class="lvi">${rows}</div>
        ${mine && mine.need && L < 4 ? `<div class="lvi-prog"><b>${mine.rides} of ${mine.need} rides</b> to Warrior Level ${L + 1}<span class="lvi-bar"><i style="width:${Math.min(100, mine.rides / mine.need * 100)}%"></i></span></div>` : ''}
        <ul class="lvi-list"><li>Ride with RWB: every ride event the RWB team marks you as <b>attended</b> counts.</li>
        <li>Higher levels open harder rides: you can join any ride up to your level.</li>
        <li>Admins can move riders up or down. The RWB team is Level 4.</li>
        <li>Everyone can see each rider's level.</li></ul>`);
}
function rideLevelInfo(e) {
    const rl = rlOf(e), L = lvOf(state.me), ok = L >= rl || isMod();
    openSheet(`Ride Level ${rl}`, `<div class="lvi">${[1, 2, 3, 4].map(k => `<div class="lvi-row${k === rl ? ' on' : ''}"><span class="rl-chip rl${k}">Ride Level ${k}</span><span class="grow small muted">${k === 1 ? 'Open to every warrior' : `Warrior Level ${k} and above`}</span></div>`).join('')}</div>
        <p class="small" style="margin:12px 0">${ok ? `You're <b>Warrior Level ${L}</b>, so you can join this ride.` : `This ride is for <b>Warrior Level ${rl}</b> and above. You're <b>Warrior Level ${L}</b>.`}</p>
        ${ok ? '' : '<button class="btn block" data-x="ask">Message admin to join</button>'}`, body => { const b = body.querySelector('[data-x=ask]'); if (b) b.onclick = () => askToJoin(e, b); });
}
/* "Message admin to join": WhatsApp to the founder (level_contact), with the ride and the rider's level */
async function askToJoin(e, btn) {
    busy(btn, async () => {
        const c = state.lvContact ??= await api.levelContact().catch(() => null);
        if (!c?.phone) { toast('Couldn\'t find the admin\'s number. Ask on the RWB WhatsApp group.', true); return; }
        const when = tfmt(e.starts_at, { weekday: 'short', day: 'numeric', month: 'short' });
        openWA(waTo(c.phone, `Hi ${c.name || 'Sayantan'}, I'm ${realFirst(state.me)} (Warrior Level ${lvOf(state.me)}). I'd like to join "${e.title}" on ${when} (Ride Level ${rlOf(e)}). Could you please add me? 🙏`));
    });
}
const CREW_F = all => { const n = all.filter(m => m.on_app).length; return { all: 'Everyone', app: `On app (${n})`, noapp: `Not on app (${all.length - n})` }; };
const CREW_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.4.2 4 1.7 4.5 4.4"/></svg>';
const CAL_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M7.8 14h.01M12 14h.01M16.2 14h.01M7.8 17.2h.01M12 17.2h.01" stroke-width="2.4"/></svg>';
const docsAlert = () => (state.docs || []).some(d => docStatus(d).level !== 'ok' && docStatus(d).level !== 'none');
/* Android in the browser (not the RWB Android app): a small pulsing "Get app" button; never shown on iPhone */
const getAppBtn = () => !NATIVE && /android/i.test(navigator.userAgent) ? `<a class="get-app" href="${PLAY_URL}" aria-label="Get the RWB app on Google Play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg><span>App</span></a>` : '';
/* quiet shimmer bars instead of a "Loading…" line */
const SKEL = (n = 3) => `<div class="skel" aria-hidden="true">${'<i></i>'.repeat(n)}</div><span class="sr-only">Loading</span>`;
const top = (title, right = '') => `${demoBar()}<header class="top">${isFam() && famOn() ? `<button type="button" class="fam-logo" data-act="fam-menu" aria-label="RWB menu: updates, VRN check, guides"><img class="logo" src="icons/logo-128.webp" alt="" decoding="sync"><i aria-hidden="true">${FAM_MENU_ICO}</i></button>` : '<img class="logo" src="icons/logo-128.webp" alt="RWB" decoding="sync">'}<h1>${esc(title)}</h1>${right}${getAppBtn()}
    ${isFam() ? '' : `<a class="icon-btn bell cal-btn" href="#calendar" aria-label="Calendar${calAlert() ? ' (something due soon)' : ''}">${CAL_ICON}${calAlert() ? '<i class="dot"></i>' : ''}</a>`}
    ${isFam() ? `<a class="icon-btn bell guide-btn" href="#guides" aria-label="Guides and how-to videos">${HELP_ICON}</a>` : `<a class="icon-btn bell crew-btn" href="#crew" aria-label="Warriorboards">${TROPHY_ICON}</a>`}
    <a class="icon-btn bell" href="#news" aria-label="Announcements${unread() ? ' (new)' : ''}">${BELL}${unread() ? '<i class="dot"></i>' : ''}</a>
    <a href="#me" aria-label="My profile" class="avatar-link">${face(state.me)}</a></header>`;

/* delegated clicks: each screen sets its own actions */
let actions = {};
app.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const fn = actions[el.dataset.act] || globalActions[el.dataset.act]; if (fn) { e.preventDefault(); fn(el); }
});
const globalActions = {
    'fam-menu': () => famMenu(),
    'reset-demo': async () => { if (await confirmBox('Reset the demo data?')) { api.resetDemo(); Object.assign(state, { services: null, fuel: null, bdays: null, adminMembers: null, listings: null, homeListings: null, news: null, board: null, dir: null }); boot(); } },
    'add-service': () => serviceForm(),
    'add-fuel': () => fuelForm(),
    'licenses': () => window.Capacitor?.Plugins?.RwbTrack?.licenses?.().catch(() => toast('Couldn\'t open the licences. Update the RWB app from Google Play.', true)),
    'vrn-sheet': () => openSheet('VRN check', vrnCheckCard(), () => bindVrnCheck()),
    'challan': () => challanSheet(),
    'chat-close': () => { if (history.length > 1 && state.cameFrom) history.back(); else location.hash = '#home'; },
    'odo': () => odoSheet(),
    'wish': () => wishSheet(state.bdays.filter(b => b.day === todayISO())),
    'hello': el => helloSheet(el.dataset.name),
    'news-open': el => { const n = NEWS_MAP.get(el.dataset.nid); if (n) newsSheet(n); },
    fam: () => famSheet(),
    'fam-all': () => famAdminSheet()
};
/* Welcome a new Ronin in the RWB WhatsApp group */
function helloSheet(name) {
    const first = String(name || '').trim().split(/\s+/)[0] || 'Warrior';
    const T = [`Welcome to RWB, ${name}! 🏍️🎉`, `Welcome to the RWB family, ${first}! 🧡 Glad to have you with us. Explore. Evolve. Inspire. 🏍️`, `Hey ${first}, welcome aboard! 🙌 See you on the next ride! 🏍️`];
    openSheet(`Welcome ${first}`, `<p class="small muted" style="margin-bottom:8px">Say hello in the RWB WhatsApp group. Pick a message or write your own.</p>
        <div class="list" id="hello-t" style="margin-bottom:10px">${T.map((t, i) => `<button type="button" class="chip" style="text-align:left;white-space:normal" aria-pressed="${i === 0}" data-i="${i}">${esc(t)}</button>`).join('')}</div>
        <textarea id="wa-text" rows="4">${esc(T[0])}</textarea>
        <button class="btn wa block" data-x="send" style="margin-top:10px">${state.settings?.wa_group_link ? 'Copy & open the RWB group' : 'Send in the RWB group'}</button>`, body => {
        body.querySelectorAll('#hello-t .chip').forEach(c => c.onclick = () => { body.querySelectorAll('#hello-t .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); body.querySelector('#wa-text').value = T[Number(c.dataset.i)]; });
        body.querySelector('[data-x=send]').onclick = () => { const t = body.querySelector('#wa-text').value.trim(); closeSheet(); toGroup(t); };
    });
}

/* =================== Sign in / access =================== */
/* =================== Member details: the same questions as the RWB join form =================== */
/* Titles, order and required answers match the Google join form, so the app, the form and the contact sheet stay uniform. */
const JOIN_REQUIRED = ['full_name', 'dob', 'phone', 'bike', 'vrn', 'blood_group', 'locality', 'emergency_phone', 'hideout'];
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const RONIN = [['TVS Ronin 225', 'Yes'], ['No Ronin yet', 'Not yet']];
const normBlood = s => {
    const t = String(s || '').toUpperCase().replace(/\s/g, ''), g = t.match(/^(AB|A|B|O)/);
    const sign = /NEG|-|−/.test(t) ? '-' : /POS|\+/.test(t) ? '+' : '';
    return g && sign ? g[1] + sign : String(s || '');
};
/* mode: 'join' (app join request), 'me' (Me → Edit), 'admin' (admin edits a member: only name and number required) */
function joinFields(v = {}, mode = 'join') {
    v = v || {};
    const need = k => mode === 'admin' ? k === 'full_name' || k === 'phone' : JOIN_REQUIRED.includes(k);
    const rq = k => need(k) ? ' required' : '';
    const L = (k, title, input, hint = '') => `<label><span>${esc(formTitle(k, title))}${need(k) ? ' <span class="req">*</span>' : ''}</span>${input}${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
    const APPROVE = mode === 'me' ? '<span class="needs-ok">Changes need an admin\'s approval</span>' : '';
    const val = k => esc(v[k] || '');
    const tel = (k, ph) => `<input name="${k}" inputmode="tel" autocomplete="off" placeholder="${ph}"${rq(k)} value="${val(k)}">`;
    const sel = (k, opts, cur) => {
        const list = cur && !opts.some(o => o[0] === cur) ? [[cur, cur], ...opts] : opts;
        return `<select name="${k}"${rq(k)}><option value="">Choose…</option>${list.map(o => `<option value="${esc(o[0])}"${o[0] === cur ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
    };
    const dob = v.dob && !String(v.dob).startsWith('1904') ? String(v.dob).slice(0, 10) : '';
    return [
        L('full_name', 'Full Name', `<input name="full_name" autocomplete="name"${rq('full_name')} value="${val('full_name')}">`, APPROVE),
        mode === 'admin' ? L('nickname', 'Nickname', `<input name="nickname" maxlength="20" value="${val('nickname')}">`, 'Shown instead of their first name. Leave empty to show the first name') : '',
        L('dob', 'Date of Birth', `<input type="date" name="dob" max="${todayISO()}"${rq('dob')} value="${esc(dob)}">`, v.dob && !dob && mode === 'me' ? 'Only your birthday was saved so far. Please add the year too.' : ''),
        L('phone', 'WhatsApp No.', tel('phone', '10-digit number'), mode === 'join' ? 'The number you\'re in the RWB WhatsApp group with' : APPROVE),
        L('alt_phone', 'Mobile No. (alternative)', tel('alt_phone', 'Optional')),
        mode === 'admin' ? L('email', 'Email', `<input type="email" name="email" inputmode="email" autocomplete="off" autocapitalize="none" spellcheck="false" value="${val('email')}">`,
            v.user_id ? 'The Google account they sign in to the app with. If you change it, they\'re signed out of the app at once and must sign in with the new email. Their records and role come along.' : v.move_from ? 'Waiting for them to sign in with this email. Their records come along when they do.' : 'They sign in to the app with this Google account')  : mode === 'me' ? L('email', 'Email', `<input type="email" name="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" value="${val('email')}">`,
            APPROVE + '<br>The Google account you sign in with. Once it\'s approved you\'re signed out; sign in again with the new email. Your records come along.'): '',
        L('bike', 'Do you own a Ronin bike?', sel('bike', RONIN, v.bike || (mode === 'join' ? 'TVS Ronin 225' : ''))),
        L('vrn', 'VRN please', `<input name="vrn" autocapitalize="characters" placeholder="WB 02 AB 1234"${rq('vrn')} value="${val('vrn')}">`, mode === 'me' ? 'Your main bike. ' + APPROVE : 'Your Ronin\'s registration number'),
        L('blood_group', 'Blood group', sel('blood_group', BLOOD.map(b => [b, b]), normBlood(v.blood_group))),
        L('locality', 'Current Locality', `<input name="locality" placeholder="Area, city"${rq('locality')} value="${val('locality')}">`),
        L('hideout', 'Permanent Hideout', `<input name="hideout" placeholder="Home town"${rq('hideout')} value="${val('hideout')}">`),
        L('emergency_phone', 'In case of emergency, contact (number)', tel('emergency_phone', '10-digit number'), 'A family member or friend we can call')
    ].join('');
}
/* RWB Terms & Conditions: what every member agrees to (the join form's "Please read carefully" section, in full) */
const TNC_UPDATED = window.RWB_TNC?.updated || '';
const TNC_URL = 'https://roninwb.in/terms.html';
const TNC = window.RWB_TNC?.sections || [['RWB Terms & Conditions', ['Please read them at roninwb.in/terms.html']]];
const RWB_RULES = TNC.flatMap(([, pts]) => pts);   /* plain list, used where only text fits */
const tncDoc = () => `<article class="tnc-doc"><p class="tnc-meta">Ronin Warriors of Bengal · Last updated ${TNC_UPDATED} · <a href="${TNC_URL}" target="_blank" rel="noopener">roninwb.in/terms</a></p>
    ${TNC.map(([h, pts], i) => `<section><h3>${i + 1}. ${esc(h)}</h3>${pts.length > 1 ? `<ol>${pts.map((t, j) => `<li><span>${i + 1}.${j + 1}</span>${esc(t)}</li>`).join('')}</ol>` : `<p>${esc(pts[0])}</p>`}</section>`).join('')}</article>`;
const showTnc = () => openSheet('RWB Terms & Conditions', tncDoc());
const rulesBlock = () => `<details class="rules"><summary>Read the RWB Terms & Conditions</summary>${tncDoc()}</details>
    <label class="check-row"><input type="checkbox" name="tnc" required> <span>I have read and agree to the RWB Terms & Conditions <span class="req">*</span></span></label>`;

/* Form → clean values (trimmed; VRN in capitals) */
function joinData(form) {
    const d = Object.fromEntries(new FormData(form));
    Object.keys(d).forEach(k => d[k] = String(d[k]).replace(/\s+/g, ' ').trim());
    if ('tnc' in d) d.tnc = d.tnc === 'on';
    if (d.vrn) d.vrn = d.vrn.toUpperCase();
    return d;
}
/* Returns a message for the first problem, or '' when everything is fine */
function joinCheck(d, mode, ownPhone) {
    const n = x => String(x || '').replace(/\D/g, '');
    const need = k => mode === 'admin' ? k === 'full_name' || k === 'phone' : JOIN_REQUIRED.includes(k);
    const names = { full_name: 'Full Name', dob: 'Date of Birth', phone: 'WhatsApp No.', bike: 'Do you own a Ronin bike?', vrn: 'VRN', blood_group: 'Blood group', locality: 'Current Locality', emergency_phone: 'the emergency contact number' };
    for (const k of Object.keys(names)) if (k in d && need(k) && !d[k]) return `Please fill in ${names[k]}`;
    if ('full_name' in d && d.full_name.length < 3) return 'Please enter your full name';
    if ('phone' in d && n(d.phone).length < 10) return 'WhatsApp No. needs a 10-digit number';
    if (d.alt_phone && n(d.alt_phone).length < 10) return 'Mobile No. (alternative) needs a 10-digit number';
    if (d.emergency_phone && n(d.emergency_phone).length < 10) return 'The emergency contact needs a 10-digit number';
    const own = n(d.phone || ownPhone).slice(-10);
    if (d.emergency_phone && own && n(d.emergency_phone).slice(-10) === own) return 'The emergency contact should be someone else\'s number';
    if (d.vrn && d.vrn.replace(/[^A-Z0-9]/g, '').length < 6) return 'Please check the VRN (for example WB 02 AB 1234)';
    if (d.dob && (d.dob > todayISO() || d.dob < '1930-01-01')) return 'Please check the Date of Birth';
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return 'Please check the email';
    return '';
}

const G_ICON = '<svg viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
function viewSignIn() {
    tabbar.hidden = true;
    app.innerHTML = `${demoBar()}<section class="signin">
        <img class="si-icon" src="icons/app-icon-256.webp" alt="RWB App">
        ${JOIN_MODE ? `<div><h1>Join RWB</h1><p class="lead">Ronin owner or not, every rider is welcome. Continue with Google to fill the RWB join form: your Google email becomes your RWB email.</p></div>
        <button class="btn gbtn block" data-act="google">${G_ICON} Continue with Google</button>
        <p class="small muted">Already a member? Continue with the Google account you use for RWB.</p>`
        : `<div><h1>RWB App</h1><p class="lead">For members of Ronin Warriors of Bengal. Sign in with the Google account you use for RWB.</p></div>
        <button class="btn gbtn block" data-act="google">${G_ICON} Continue with Google</button>
        <p class="small muted">New to RWB? Tap <b>Continue with Google</b>, then <b>Join RWB</b>. Every rider is welcome.</p>`}
        ${(() => { try { const e = localStorage.getItem('rwb-gsheet-err'); return e ? `<p class="small muted" style="opacity:.6;font-size:11px;word-break:break-all">Google sheet: ${esc(e)}</p>` : ''; } catch { return ''; } })()}
    </section>`;
    actions = { google: b => busy(b, () => api.signIn()) };
}

/* =================== The join form, exactly as the RWB Google Form =================== */
/* The sheet's script publishes the form's questions; the app shows the same pages, titles, help text, choices and
   required answers. Answers to the questions the app knows also fill the member record; every answer is kept. */
const FORM_KEYS = [['full_name', /^full name/i], ['dob', /^date of birth/i], ['phone', /^whatsapp no/i], ['vrn', /^vrn/i], ['blood_group', /^blood group/i],
    ['locality', /^current locality/i], ['hideout', /^permanent hideout/i], ['emergency_phone', /^in case of emergency/i], ['alt_phone', /^mobile no\.? ?\(alternative\)/i],
    ['bike', /^do you own a ronin/i], ['tnc', /read carefully|agree|terms|t\s*&\s*c|tnc|rules|declar|consent/i]];
/* RWB on social media; join-form questions that mention one get a "Visit" button */
/* RWB on social media; join-form questions that mention one get a "Visit" button (no link yet = no button) */
const SOCIAL = [
    ['Facebook group', null, /(fb|facebook) group/i, '👥'],
    ['Facebook', 'https://www.facebook.com/profile.php?id=61556220173720', /facebook|\bfb\b/i, 'img/social-facebook.png'],
    ['Instagram', 'https://www.instagram.com/ronin_warriors_bengal', /insta|\big\b/i, 'img/social-instagram.png'],
    ['WhatsApp channel', 'https://whatsapp.com/channel/0029VaiK6QHEgGfTItym9t2H', /channel/i, 'img/social-whatsapp.png']];
const FOLLOW = SOCIAL.filter(x => x[1]);
const SKIP_Q = /^(timestamp|email( address)?|score|which bike do you ride now\?|where are you with a ronin\?|anything you'd like to tell us\?)$/i;
const isExtraQ = q => q !== WHY_Q && !SKIP_Q.test(String(q).trim()) && !/^\s*[0-9.]*\s*$/.test(String(q)) && !formKey(q);
const ansText = a => Array.isArray(a) ? a.join(', ') : String(a ?? '').trim();
/* the join-form answers that don't have their own field in the profile (sticker, social media and so on) */
const extraAnswers = m => Object.entries(m?.form_answers || {}).filter(([q, a]) => isExtraQ(q) && ansText(a));
/* every such question: from the live join form (even if unanswered) plus anything already on the record */
/* a member's answers, with the Ronin answer worked out from their bike when the join form didn't ask (sticker questions are for Ronin owners) */
const memberAns = m => { const k = roninKind(m); return { [RONIN_Q]: k === 'yes' ? R_YES : k === 'booked' ? R_BOOKED : R_NOT, ...(m?.form_answers || {}) }; };
const moreQs = m => [...new Set([...(joinFormDef?.items || []).filter(i => i.title && !['PAGE_BREAK', 'SECTION_HEADER', 'IMAGE', 'VIDEO'].includes(i.type) && isExtraQ(i.title) && (!i.show || i.show(memberAns(m)))).map(i => i.title),
    ...extraAnswers(m).map(([q]) => q)])];
const answerRows = (m, mine) => (mine ? moreQs(m).map(q => [q, m.form_answers?.[q]]) : extraAnswers(m)).map(([q, a]) => { const so = SOCIAL.find(x => x[2].test(q)); return `<div class="ans-row"><span class="grow"><small>${esc(q)}</small><b class="${ansText(a) ? '' : 'muted'}">${esc(ansText(a) || 'Not answered yet')}</b></span>${so?.[1] && mine ? `<a class="btn sm ghost" href="${so[1]}" target="_blank" rel="noopener">Visit ↗</a>` : ''}</div>`; }).join('');
const followRwb = () => `<div class="follow-rwb">${FOLLOW.map(([n, u, , ic]) => `<a href="${u}" target="_blank" rel="noopener"><img class="fi" src="${ic}" alt="" width="40" height="40" loading="lazy">${esc(n)}</a>`).join('')}</div>`;
/* "More from RWB" questions as form fields; choice questions (sticker, social media) are required, text ones only if the form says so */
const moreItem = q => (joinFormDef?.items || []).find(i => i.title === q);
const moreRequired = q => { const it = moreItem(q); return !!it && (it.required || (it.choices || []).length > 0); };
function moreFieldsHtml(m, qs, strict) {
    return qs.map((q, i) => { const it = moreItem(q), cur = ansText(m.form_answers?.[q]), ch = (it?.choices || []).map(c => c.value).filter(Boolean), req = strict && moreRequired(q);
        return `<label><span>${esc(q)}${req ? ' <span class="req">*</span>' : ''}</span>${ch.length ? `<select name="mq${i}"${req ? ' required' : ''}><option value="">Choose…</option>${[...new Set([...ch, ...(cur && !ch.includes(cur) ? [cur] : [])])].map(c => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`
            : `<input name="mq${i}" maxlength="300" value="${esc(cur)}"${req ? ' required' : ''}>`}</label>`; }).join('');
}
const readMore = (form, m, qs) => { const out = {}; qs.forEach((q, i) => { const el = form.elements[`mq${i}`]; if (!el) return; const v = el.value.trim(); if (v !== ansText(m.form_answers?.[q])) out[q] = v; }); return out; };
const moreMissing = m => moreQs(m).filter(q => moreRequired(q) && !ansText(m.form_answers?.[q]));
function moreSheet(m, done) {
    const qs = moreQs(m);
    openSheet('More from RWB', `<form id="more">${moreFieldsHtml(m, qs, false)}
        <p class="small muted" style="margin:-4px 0 12px">Saved straight away, no approval needed.</p><button class="btn block">Save</button></form>`, body => {
        body.querySelector('#more').onsubmit = e => { e.preventDefault(); const out = readMore(e.target, m, qs);
            if (!Object.keys(out).length) { closeSheet(); return; }
            busy(e.submitter, async () => { const saved = await api.updateMyAnswers(out); m.form_answers = { ...(m.form_answers || {}), ...saved }; closeSheet(); toast('Saved'); done(); }); };
    });
}
const formKey = title => (FORM_KEYS.find(([, re]) => re.test(String(title || '').trim())) || [])[0] || null;
const PHONE_KEYS = ['phone', 'emergency_phone', 'alt_phone'];
const isAgree = v => /(agree|understood|accept|yes|i do)/i.test(v || '') && !/(don'?t|do not|not agree|disagree|^no\b)/i.test(v || '');
const roninAnswer = v => /^(yes|yeah|yep)/i.test(String(v || '').trim()) ? 'TVS Ronin 225' : String(v || '').trim();
/* =================== The RWB join form (setup file 75: RWB's own form, the Google Form is retired) ===================
   The question titles are the same as on the old Google Form, so answers land in the same sheet columns and in
   Me → More from RWB. Every rider is welcome: Ronin owners, Ronin booked, and riders without a Ronin. */
const RONIN_Q = 'Do you own a Ronin bike?', R_YES = 'Yeah!', R_BOOKED = 'Booked, waiting for delivery', R_NOT = 'Not yet';
const OTHER_BIKE_Q = 'Which bike do you ride now?', STICKER_Q = 'Have you received RWB sticker?';
const PLAN_Q = 'Where are you with a Ronin?', P_BUY = 'Planning to buy one', P_OTHER = 'I ride another bike', P_NONE = 'No bike yet';
const NOTE_Q = 'Anything you\'d like to tell us?';
/* Nov 26 2026 (Bodhi): riders without a Ronin also say why they'd like to join, and riders on another bike give its VRN (the admins still check it) */
const WHY_Q = 'No Ronin yet? Tell us why you\'d like to join RWB';
const ridesOther = a => ronin(a) === R_NOT && a[PLAN_Q] === P_OTHER;
const TNC_Q = 'Please read carefully before proceeding\nRWB Terms & Conditions\nBy choosing “Understood & agreed”, you confirm that:\n• You are 18 or older and hold a valid motorcycle driving licence. Membership is free and mainly for TVS Ronin owners; admins may approve or decline any registration.\n• Your details are true and complete, and the VRN you give is your own. Admins may verify it. One membership per person.\n• You take part in rides and events voluntarily and at your own risk. You will obey traffic laws, wear an ISI-certified helmet and proper gear, keep your papers valid, and never ride drunk, race or perform stunts. RWB, its admins, coordinators and volunteers are not liable for any accident, injury, loss or damage.\n• You will respect every member and the public, and follow ride leads. No harassment, hate, spam, scams or unapproved promotions in RWB groups, the app or at events.\n• RWB is a free, non-profit, volunteer community and is not affiliated with TVS Motor Company.\n• Photos and videos from RWB rides and events may be shared on RWB’s website and social media.\n• Your details are used only to run the community. Other members see only your name, nickname and photo unless you choose to share more. RWB never sells your data.\n• Admins may remove members who break these rules. You can leave any time, and your app data is then deleted. \nFull Terms & Conditions: https://roninwb.in/terms.html\nPrivacy Policy: https://roninwb.in/privacy.html';
const ronin = a => a[RONIN_Q] || '';
const DONE = ['Done!', 'Maybe later'];
const JOIN_DEF = { title: '', description: '', items: [
    { type: 'SECTION_HEADER', title: 'Warm welcome!', help: 'A few details so the RWB team knows you, and can act fast in an emergency on a ride. Every rider is welcome, with or without a Ronin.' },
    { type: 'MULTIPLE_CHOICE', title: RONIN_Q, required: true, choices: [{ value: R_YES }, { value: R_BOOKED }, { value: R_NOT }] },
    { type: 'MULTIPLE_CHOICE', title: PLAN_Q, required: true, choices: [{ value: P_BUY }, { value: P_OTHER }, { value: P_NONE }], show: a => ronin(a) === R_NOT },
    { type: 'TEXT', title: OTHER_BIKE_Q, required: true, help: 'For example, Royal Enfield Hunter 350.', show: a => ronin(a) === R_NOT && a[PLAN_Q] === P_OTHER },
    { type: 'TEXT', title: 'VRN please', required: true, help: 'Your bike\'s registration number, for example WB02AB1234. Not the engine or chassis number. An admin may verify it.', show: a => ronin(a) === R_YES || ridesOther(a) },
    { type: 'PARAGRAPH_TEXT', title: WHY_Q, required: true, help: 'RWB is mainly a family of Ronin riders. Do you know someone in RWB, or is this a special request? Let us know.', max: 500, show: a => ronin(a) === R_NOT },
    { type: 'PAGE_BREAK', title: 'About you' },
    { type: 'TEXT', title: 'Full Name', required: true },
    { type: 'DATE', title: 'Date of Birth', required: true, help: 'RWB is for riders aged 18 and over.' },
    { type: 'TEXT', title: 'WhatsApp No.', required: true, help: 'Your 10-digit WhatsApp number. Only this number is added to the RWB group.' },
    { type: 'TEXT', title: 'Mobile No. (alternative)', help: 'Optional, if different from your WhatsApp number.' },
    { type: 'TEXT', title: 'In case of emergency, contact (number)', required: true, help: 'Someone close to you we can call in an emergency.' },
    { type: 'LIST', title: 'Blood group', required: true, choices: ['A +ve', 'B +ve', 'AB +ve', 'O +ve', 'A -ve', 'B -ve', 'AB -ve', 'O -ve', 'Other'].map(value => ({ value })) },
    { type: 'PAGE_BREAK', title: 'Where you ride from' },
    { type: 'PARAGRAPH_TEXT', title: 'Current Locality', required: true, help: 'Nearest city, town, area or landmark. Not your full address.' },
    { type: 'PARAGRAPH_TEXT', title: 'Permanent Hideout', required: true, help: 'Your hometown: nearest city, town or district. Not your full address.' },
    { type: 'PAGE_BREAK', title: 'A few more things' },
    { type: 'MULTIPLE_CHOICE', title: STICKER_Q, required: true, choices: [{ value: 'Yeah!' }, { value: 'Not yet...' }], show: a => ronin(a) === R_YES },
    { type: 'MULTIPLE_CHOICE', title: 'Have you fixed the sticker to your bike?', required: true, choices: [{ value: 'Of course!' }, { value: 'Not yet...' }], show: a => ronin(a) === R_YES && a[STICKER_Q] === 'Yeah!' },
    { type: 'MULTIPLE_CHOICE', title: 'Are you willing to collect sticker?', required: true, choices: [{ value: 'Hell yeah!' }, { value: 'Maybe later' }], show: a => ronin(a) === R_YES && a[STICKER_Q] === 'Not yet...' },
    { type: 'MULTIPLE_CHOICE', title: 'Are you following us on our FB page (link below)?', required: true, choices: DONE.map(value => ({ value })) },
    { type: 'MULTIPLE_CHOICE', title: 'Have you joined our FB group (link below)?', required: true, choices: DONE.map(value => ({ value })) },
    { type: 'MULTIPLE_CHOICE', title: 'Are you following us on our Instagram page (link below)?', required: true, choices: DONE.map(value => ({ value })) },
    { type: 'MULTIPLE_CHOICE', title: 'Are you following us on our WhatsApp channel (link below)?', required: true, choices: DONE.map(value => ({ value })) },
    { type: 'PARAGRAPH_TEXT', title: NOTE_Q, help: 'Optional. For example: thinking of booking a Ronin next month, or how you heard about RWB.', max: 500 },
    { type: 'PAGE_BREAK', title: 'Terms & Conditions' },
    { type: 'MULTIPLE_CHOICE', title: TNC_Q, label: 'RWB Terms & Conditions', help: TNC_Q.split('\n').slice(3, -2).join('\n'), required: true, choices: [{ value: 'Understood & agreed' }] }
] };
/* the Ronin answer → the member's bike: a Ronin, a booked Ronin, or the bike they ride now */
function bikeFromJoin(a) {
    const r = ronin(a);
    if (r === R_YES || /^(yes|yeah|yep)/i.test(r)) return 'TVS Ronin 225';
    if (r === R_BOOKED) return 'TVS Ronin 225 (booked)';
    if (a[PLAN_Q] && a[PLAN_Q] !== P_OTHER) return 'No bike yet';
    return String(a[OTHER_BIKE_Q] || '').trim() || 'No bike yet';
}
/* Ronin owner, Ronin booked, or a Non-Ronin rider: from the join answer, else from the bike */
const roninKind = x => { const r = ronin(x?.answers || x?.form_answers || {}), b = String(x?.bike || '');
    if (r === R_BOOKED || /booked/i.test(b)) return 'booked';
    if (r === R_NOT || /^nope/i.test(r)) return 'no';
    if (r === R_YES || /ronin/i.test(b) || /^\s*(yes|yeah|yep)\b/i.test(b)) return 'yes';
    return b ? 'no' : 'yes'; };
/* what a Non-Ronin request still lacks under the Nov 26 2026 rules (requests sent before them, or from the old Google Form) */
const notBikeAns = v => !v || /^\s*(nope|no|nah|not yet|none|n\/?a|yes|yeah|-+)\b|^no bike/i.test(v);
const joinRides = r => { const a = r?.answers || {}; return a[PLAN_Q] === P_OTHER || (!a[PLAN_Q] && !notBikeAns(a[OTHER_BIKE_Q] || (roninKind(r) === 'no' ? r?.bike : ''))); };
const joinNeeds = r => { if (roninKind(r) !== 'no') return [];
    return [joinRides(r) && String(r?.vrn || '').replace(/[^A-Za-z0-9]/g, '').length < 6 && 'vrn', !String(r?.answers?.[WHY_Q] || '').trim() && 'why'].filter(Boolean); };
const NEED_TXT = { vrn: 'Your bike\'s VRN (registration number)', why: 'Why you\'d like to join RWB' };
const RONIN_TAG = { booked: '<span class="badge ronin-tag booked">Ronin booked</span>', no: '<span class="badge ronin-tag">Non-Ronin</span>', yes: '' };
let joinFormDef;   // loaded once
async function loadJoinForm() { joinFormDef = JOIN_DEF; return joinFormDef; }
const formTitle = (key, fallback) => (joinFormDef?.items || []).find(i => i.type !== 'PAGE_BREAK' && i.type !== 'SECTION_HEADER' && formKey(i.title) === key)?.title || fallback;

/* the value to show for a question, from what RWB already knows about this person */
function prefillFor(item, known) {
    const k = formKey(item.title), ans = known?.answers || {};
    if (ans[item.title] != null) return String(ans[item.title]);
    if (!k || k === 'tnc' || !known) return '';
    let v = known[k]; if (v == null) return '';
    v = String(v);
    if (k === 'dob') return v.startsWith('1904') ? '' : v.slice(0, 10);
    if (item.choices) {
        const norm = x => String(x).toLowerCase().replace(/[^a-z0-9+-]/g, '');
        if (k === 'bike' && /ronin/i.test(v)) return (item.choices.find(c => /^(yes|yeah|yep)/i.test(c.value)) || {}).value || v;
        return (item.choices.find(c => norm(c.value) === norm(v)) || {}).value || '';
    }
    return v;
}
function formItemHtml(item, i, val) {
    const k = formKey(item.title), name = `q${i}`, req = item.required ? ' required' : '';
    const head = `<span class="fq-title">${esc(item.label || item.title)}${item.required ? ' <span class="req">*</span>' : ''}</span>${item.help ? `<span class="fq-help">${esc(item.help)}</span>` : ''}`;
    if (k === 'tnc' && item.choices) item = { ...item, choices: item.choices.filter(c => !/(don'?t|do not|not agree|disagree)/i.test(c.value)) };   /* joining means agreeing */
    if (item.type === 'MULTIPLE_CHOICE' || item.type === 'CHECKBOX') {
        const multi = item.type === 'CHECKBOX', vals = multi ? String(val || '').split(/,\s*/) : [val];
        return `<fieldset class="fq${k === 'tnc' ? ' fq-tnc' : ''}" data-i="${i}"${item.required ? ' data-req="1"' : ''}${item.show ? ' hidden' : ''}><legend>${head}</legend>${k === 'tnc' ? '<button type="button" class="link-btn tnc-link" data-act="tnc-read">Read the full RWB Terms & Conditions ›</button>' : ''}${item.choices.map(c => `<label class="fq-choice"><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${esc(c.value)}"${vals.includes(c.value) ? ' checked' : ''}${c.ends ? ' data-ends="1"' : ''}><span>${esc(c.value)}</span></label>`).join('')}</fieldset>`;
    }
    if (item.type === 'LIST') return `<label class="fq" data-i="${i}"${item.show ? ' hidden' : ''}>${head}<select name="${name}"${req}><option value="">Choose</option>${item.choices.map(c => `<option${c.value === val ? ' selected' : ''}>${esc(c.value)}</option>`).join('')}</select></label>`;
    if (item.type === 'DATE') return `<label class="fq" data-i="${i}"${item.show ? ' hidden' : ''}>${head}<input type="date" name="${name}" max="${todayISO()}"${req} value="${esc(val)}"></label>`;
    if (item.type === 'PARAGRAPH_TEXT') return `<label class="fq" data-i="${i}"${item.show ? ' hidden' : ''}>${head}<textarea name="${name}" rows="3"${req}${item.max ? ` maxlength="${item.max}"` : ''}>${esc(val)}</textarea></label>`;
    if (item.type === 'SCALE') return `<label class="fq" data-i="${i}"${item.show ? ' hidden' : ''}>${head}<select name="${name}"${req}><option value="">Choose</option>${Array.from({ length: (item.high || 5) - (item.low || 1) + 1 }, (_, j) => (item.low || 1) + j).map(n => `<option${String(n) === val ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
    const extra = PHONE_KEYS.includes(k) ? ' inputmode="tel" autocomplete="off"' : k === 'vrn' ? ' autocapitalize="characters"' : k === 'full_name' ? ' autocomplete="name"' : '';
    return `<label class="fq" data-i="${i}"${item.show ? ' hidden' : ''}>${head}<input name="${name}"${extra}${req} value="${esc(val)}"></label>`;
}
/* the form split into pages at each page break (like Google Forms) */
function formPages(def) {
    const pages = [{ title: def.title, help: def.description, items: [] }];
    def.items.forEach((it, i) => {
        if (it.type === 'PAGE_BREAK') pages.push({ title: it.title, help: it.help, items: [] });
        else pages.at(-1).items.push({ ...it, i });
    });
    return pages.filter((p, n) => n === 0 || p.items.length);
}
/* the answers so far, for questions shown only after a certain answer (it.show) */
function formAnswers(def, form) {
    const fd = new FormData(form), a = {};
    def.items.forEach((it, i) => { if (it.type !== 'PAGE_BREAK' && it.type !== 'SECTION_HEADER') a[it.title] = String(fd.get(`q${i}`) ?? '').trim(); });
    return a;
}
const itemShown = (it, a) => !it.show || it.show(a);
function readForm(def, form) {
    const fd = new FormData(form), out = { answers: {} }, now = formAnswers(def, form);
    def.items.forEach((it, i) => {
        if (it.type === 'PAGE_BREAK' || it.type === 'SECTION_HEADER' || !itemShown(it, now)) return;
        const v = (it.type === 'CHECKBOX' ? fd.getAll(`q${i}`).join(', ') : String(fd.get(`q${i}`) ?? '')).replace(/\s+/g, ' ').trim();
        if (v) out.answers[it.title] = v;
        const k = formKey(it.title); if (!k) return;
        if (k === 'tnc') out.tnc = isAgree(v);
        else if (k === 'bike') out.bike = def === JOIN_DEF ? bikeFromJoin(now) : roninAnswer(v);
        else if (k === 'vrn') out.vrn = v.toUpperCase();
        else out[k] = v;
    });
    if (!def.items.some(it => formKey(it.title) === 'tnc')) out.tnc = !!form.querySelector('[name=tnc]')?.checked;
    return out;
}
function checkPage(pg, form, def) {
    const now = def ? formAnswers(def, form) : {};
    for (const it of pg.items) {
        if (it.type === 'SECTION_HEADER' || (it.show && !it.show(now))) continue;
        const k = formKey(it.title), name = `q${it.i}`;
        const v = it.type === 'CHECKBOX' || it.type === 'MULTIPLE_CHOICE' ? [...form.querySelectorAll(`[name=${name}]:checked`)].map(x => x.value).join(', ') : String(form.elements[name]?.value || '').trim();
        if (it.required && !v) return `Please answer: ${it.title}`;
        if (k === 'tnc' && v && !isAgree(v)) return 'You need to agree to the RWB Terms & Conditions to join.';
        if (it.type === 'MULTIPLE_CHOICE' && form.querySelector(`[name=${name}]:checked`)?.dataset.ends) return 'You need to agree to the RWB Terms & Conditions to join.';
        if (v && PHONE_KEYS.includes(k) && v.replace(/\D/g, '').length < 10) return `${it.title} needs a 10-digit number`;
        if (v && k === 'vrn' && v.replace(/[^A-Za-z0-9]/g, '').length < 6) return 'Please check the VRN (for example WB 02 AB 1234)';
        if (v && k === 'dob' && (v > todayISO() || v < '1930-01-01')) return 'Please check the Date of Birth';
    }
    return '';
}
/* As soon as a VRN is typed: is it already registered to someone else? (only a few characters of their email and number are shown) */
function vrnWatch(vrnInput, phoneInput) {
    if (!vrnInput) return;
    const box = document.createElement('small'); box.className = 'vrn-taken'; box.hidden = true; vrnInput.after(box);
    let last = '';
    const check = async () => {
        const key = vrnInput.value.replace(/[^a-z0-9]/gi, '').toUpperCase(); if (key.length < 6 || key === last) return; last = key;
        const h = await api.vrnHint(vrnInput.value, phoneInput?.value || '').catch(() => null);
        box.textContent = h ? '⚠ ' + h : ''; box.hidden = !h;
    };
    vrnInput.addEventListener('change', check); vrnInput.addEventListener('blur', check);
}
const vrnTaken = form => form.querySelector('.vrn-taken:not([hidden])')?.textContent.replace(/^⚠ /, '') || '';
function liveJoinForm(def, known, sess, filled = false, back = null) {
    const pages = formPages(def);
    let at = 0;
    const stepName = n => pages[n].title || (n ? '' : 'Welcome');
    app.innerHTML = `${demoBar()}<header class="top"><img class="logo" src="icons/logo-128.webp" alt="RWB" decoding="sync"><h1>${filled ? 'Update my answers' : 'Join RWB'}</h1></header>
        <div class="jf-prog" aria-live="polite"><div class="jf-bar"><i id="jf-fill"></i></div><span class="jf-step" id="jf-step"></span></div>
        <p class="jx-acct"><span class="jx-dot" aria-hidden="true"></span>${esc(sess.email)}</p>
        <form id="req" class="gform jf" novalidate>${pages.map((pg, n) => `<section class="gpage" data-p="${n}"${n ? ' hidden' : ''}>
            ${pg.title ? `<h2 class="gp-title">${esc(pg.title)}</h2>` : ''}${pg.help ? `<p class="gp-help">${esc(pg.help)}</p>` : ''}
            ${pg.items.map(it => it.type === 'SECTION_HEADER' ? `<div class="fq-section"><b>${esc(it.title)}</b>${it.help ? `<span class="fq-help">${esc(it.help)}</span>` : ''}</div>` : formItemHtml(it, it.i, prefillFor(it, known))).join('')}
            ${n === pages.length - 1 && !def.items.some(it => formKey(it.title) === 'tnc') ? rulesBlock() : ''}
            <div class="gnav">${n ? '<button type="button" class="btn ghost" data-act="gback">Back</button>' : ''}${n < pages.length - 1 ? '<button type="button" class="btn" data-act="gnext">Continue</button>' : `<button class="btn">${filled ? 'Send again' : 'Send to the admins'}</button>`}</div></section>`).join('')}
        </form>
        <p class="jx-links">${back ? '<button type="button" class="link-btn" data-act="jback">Cancel</button><span aria-hidden="true">·</span>' : ''}<button type="button" class="link-btn" data-act="out">Use a different Google account</button></p>`;
    const form = $('#req');
    const qIdx = key => def.items.findIndex(it => formKey(it.title) === key);
    vrnWatch(form.querySelector(`[name=q${qIdx('vrn')}]`), form.querySelector(`[name=q${qIdx('phone')}]`));
    /* "Visit" links next to the social media questions */
    def.items.forEach((it, i) => { const so = SOCIAL.find(x => x[1] && x[2].test(it.title) && /follow|join/i.test(it.title)); const el = form.querySelector(`.fq[data-i="${i}"] legend`);
        if (so && el) el.insertAdjacentHTML('beforeend', ` <a class="fq-visit" href="${so[1]}" target="_blank" rel="noopener">Open ${esc(so[0])} ↗</a>`); });
    /* questions that depend on an earlier answer (VRN only for Ronin owners, and so on) */
    const relayout = () => { const a = formAnswers(def, form); def.items.forEach((it, i) => { if (!it.show) return; const el = form.querySelector(`.fq[data-i="${i}"]`); if (el) el.hidden = !it.show(a); }); };
    form.addEventListener('change', relayout); relayout();
    const show = n => { at = n; form.querySelectorAll('.gpage').forEach(p => p.hidden = Number(p.dataset.p) !== n); window.scrollTo(0, 0);
        $('#jf-fill').style.width = `${Math.round((n + 1) / pages.length * 100)}%`; $('#jf-step').textContent = `Step ${n + 1} of ${pages.length}${stepName(n) ? ' · ' + stepName(n) : ''}`; };
    show(0);
    actions = {
        out: () => api.signOut(),
        jback: () => back?.(),
        'tnc-read': () => showTnc(),
        gnext: () => { const err = checkPage(pages[at], form, def) || (form.querySelector(`.gpage[data-p="${at}"] .vrn-taken:not([hidden])`) ? vrnTaken(form) : ''); if (err) return toast(err, true); show(at + 1); },
        gback: () => show(at - 1)
    };
    form.addEventListener('submit', e => {
        e.preventDefault();
        for (let n = 0; n < pages.length; n++) { const err = checkPage(pages[n], form, def); if (err) { show(n); return toast(err, true); } }
        const f = readForm(def, form);
        if (!f.full_name || !f.phone) return toast('Full Name and WhatsApp No. are needed', true);
        if (f.emergency_phone && f.phone && f.emergency_phone.replace(/\D/g, '').slice(-10) === f.phone.replace(/\D/g, '').slice(-10)) return toast('The emergency contact should be someone else\'s number', true);
        if (isMinor(f.dob)) return toast('RWB is for riders aged 18 and over. Please check your date of birth.', true);
        if (!f.tnc) return toast('You need to agree to the RWB Terms & Conditions to join.', true);
        if (vrnTaken(form)) return toast(vrnTaken(form), true);
        busy(e.submitter, async () => { await api.requestAccess(f); toast(filled ? 'Sent again to the admins 👍' : 'Sent to the RWB admins 👍'); boot(); });
    });
}

/* Not a member (yet). New riders join right here (or on roninwb.in/join, which opens this): sign in with Google, fill
   the RWB join form, an admin approves, and they're in. Riders waiting, on hold or not approved see where they stand. */
const JOIN_URL = 'https://roninwb.in/join/';
/* riders who aren't members yet reach RWB on Instagram (admins' numbers and the RWB WhatsApp group stay private) */
const RWB_IG_DM = SITE.INSTAGRAM_DM_URL || 'https://ig.me/m/ronin_warriors_bengal';
const JOIN_MODE = (() => { try { if (/[?&]join\b/.test(location.search) || location.hash === '#join') sessionStorage.setItem('rwb-join', '1'); return sessionStorage.getItem('rwb-join') === '1'; } catch { return false; } })();
async function startJoin(sess, mine = null) {
    await loadJoinForm();
    const back = () => viewAccess(mine?.status || 'not_found', sess, true);
    liveJoinForm(JOIN_DEF, mine ? { ...mine, answers: mine.answers || {} } : { full_name: sess.name || '' }, sess, !!mine, back);
}
const ago = t => t ? timeAgo(t) : '';
async function viewAccess(status, sess, noJump = false) {
    tabbar.hidden = true;
    actions = { recheck: b => busy(b, boot), out: () => api.signOut(), 'fam-join': () => famJoinScreen(sess) };
    if (status === 'pending' || status === 'hold' || status === 'rejected') {
        const mine = await api.myJoin().catch(() => null) || { status };
        const canApply = mine.can_apply !== false;
        const needs = status === 'rejected' ? [] : joinNeeds(mine);
        const famRej = status === 'rejected' && isFamReject(mine.reason);
        actions.famvid = () => famVideo();
        actions.edit = b => busy(b, () => startJoin(sess, mine));
        /* Google Play: anyone who can make an account in the app can delete it there too */
        actions.delreq = () => openSheet('Delete my request', `<p style="margin-bottom:10px">This deletes your RWB join request and your sign-in (<b>${esc(sess.email)}</b>) from RWB. The admins won't see your request any more.</p>
            <p class="small muted" style="margin-bottom:14px">You can always apply again later at roninwb.in/join.</p>
            <button class="btn danger block" data-x="del">Delete my request</button><button class="btn ghost block" data-x="no" style="margin-top:8px">Keep it</button>`, body => {
            body.querySelector('[data-x=no]').onclick = () => closeSheet();
            body.querySelector('[data-x=del]').onclick = e => busy(e.currentTarget, async () => {
                await api.deleteMyAccount('Deleted their join request'); closeSheet();
                await api.signOut().catch(() => {}); try { sessionStorage.removeItem('rwb-join'); } catch { /* ignore */ }
                toast('Your request and sign-in are deleted'); boot();
            });
        });
        const I = { pending: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
            hold: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/></svg>',
            rejected: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/></svg>' };
        const S = {
            pending: { h: 'Request sent', lead: 'Your request is with the RWB admins. They usually check within a day.' },
            hold: { h: 'On hold', lead: 'The RWB admins have paused your request for now.' },
            rejected: { h: 'Not approved', lead: canApply ? 'The RWB admins couldn\'t approve your request this time.' : 'The RWB admins couldn\'t approve your request.' }
        }[status];
        const steps = status === 'rejected' ? '' : `<ol class="jx-steps">
            <li class="done"><i aria-hidden="true"></i><span><b>Request sent</b><small>${ago(mine.created_at) || 'Done'}</small></span></li>
            <li class="${status === 'hold' ? 'paused' : 'now'}"><i aria-hidden="true"></i><span><b>Admin check</b><small>${status === 'hold' ? 'On hold' + (mine.decided_at ? ' · ' + ago(mine.decided_at) : '') : 'Usually within a day'}</small></span></li>
            <li><i aria-hidden="true"></i><span><b>Welcome to RWB</b><small>The app opens with ${esc(sess.email)}</small></span></li></ol>`;
        const note = needs.length ? ['One more step', needs.map(n => NEED_TXT[n]).join(' · ')] : status === 'hold' && mine.hold_note ? ['Note from the admins', mine.hold_note] : status === 'rejected' && mine.reason ? ['Reason', mine.reason] : null;
        const tip = needs.length ? (status === 'hold' && mine.hold_note ? `Note from the admins: ${esc(mine.hold_note)}` : 'The admins need this before they can approve you.') : { pending: 'You\'ll get a notification and a WhatsApp message once you\'re approved.', hold: 'Changed something, or got your Ronin? Update your answers and the request goes back to the admins.',
            rejected: famRej ? 'Ask your rider for their RWB FAM invite code (Home → FAM in their app).' : canApply ? 'If things have changed, or you think this was a mistake, you can apply again.' : 'You can\'t send a new request. If you think this is a mistake, contact RWB.' }[status];
        const btns = needs.length ? `<button class="btn block" data-act="edit">Add ${needs.length > 1 ? 'them' : 'it'} now</button><a class="btn ghost block" href="${RWB_IG_DM}" target="_blank" rel="noopener">Contact RWB</a>` : { pending: '<button class="btn block" data-act="recheck">Check again</button><button class="btn ghost block" data-act="edit">Edit my answers</button>',
            hold: `<button class="btn block" data-act="edit">Update my answers</button><a class="btn ghost block" href="${RWB_IG_DM}" target="_blank" rel="noopener">Contact RWB</a>`,
            rejected: famRej ? `<button class="btn block" data-act="fam-join">Join RWB FAM</button><button class="btn ghost block" data-act="famvid">▶ Watch how</button>` : (canApply ? '<button class="btn block" data-act="edit">Apply again</button>' : '') + `<a class="btn ${canApply ? 'ghost ' : ''}block" href="${RWB_IG_DM}" target="_blank" rel="noopener">Contact RWB</a>` }[status];
        const links = { pending: `<a class="link-btn" href="${RWB_IG_DM}" target="_blank" rel="noopener">Contact RWB</a><span aria-hidden="true">·</span><button class="link-btn" data-act="out">Sign out</button>`,
            hold: '<button class="link-btn" data-act="recheck">Check again</button><span aria-hidden="true">·</span><button class="link-btn" data-act="out">Sign out</button>',
            rejected: '<button class="link-btn" data-act="out">Sign out</button>' }[status];
        app.innerHTML = `${demoBar()}<section class="jx ${status}">
            <div class="jx-hero"><div class="jx-ico" aria-hidden="true">${I[status]}</div><h1>${S.h}</h1><p class="jx-lead">${S.lead}</p></div>
            ${steps}
            ${note ? `<div class="jx-note"><span>${note[0]}</span><b>${esc(note[1])}</b></div>` : ''}
            <p class="jx-tip">${tip}</p>
            <div class="jx-actions">${btns}</div>
            <p class="jx-links">${links}</p>
            <p class="jx-links jx-del"><button class="link-btn" data-act="delreq">Delete my request</button></p>
            <p class="jx-acct"><span class="jx-dot" aria-hidden="true"></span>${esc(sess.email)}</p></section>`;
        return;
    }
    /* came from roninwb.in/join: straight to the form */
    if (JOIN_MODE && !noJump) return startJoin(sess);
    actions.join = b => busy(b, () => startJoin(sess));
    app.innerHTML = `${demoBar()}<section class="signin no-acct"><img src="icons/app-icon-256.webp" alt="">
        <div><h1>No Account Found!</h1><p class="lead">There's no RWB membership for <b>${esc(sess.email)}</b>.</p></div>
        <div class="card na-card na-join"><b class="na-h">New to RWB?</b><p class="small muted">Every rider is welcome, with or without a Ronin. It takes about 3 minutes.</p>
            <button type="button" class="btn block" data-act="join">Join RWB</button></div>
        <div class="card na-card na-join"><b class="na-h">Family of an RWB member?</b><p class="small muted">Use the invite code your rider sent you.</p>
            <button type="button" class="btn block" data-act="fam-join">Join RWB FAM</button></div>
        <form class="card na-card na-find" id="naf" novalidate>
            <b class="na-h">Already in RWB? Find your account</b>
            <p class="small muted">Enter the WhatsApp number and VRN you joined RWB with.</p>
            <label>WhatsApp No.<input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="98300 11111" required></label>
            <label>VRN<input name="vrn" autocapitalize="characters" autocomplete="off" placeholder="WB02AB1234" required></label>
            <button class="btn block" data-x="find">Find my email</button>
            <div id="na-out" hidden></div>
        </form>
        <div class="card na-card"><p>Still stuck? <a class="linkish" href="${RWB_IG_DM}" target="_blank" rel="noopener">Contact RWB</a> on Instagram to know your registered email.</p></div>
        <button class="btn ghost block" data-act="out">Use a different Google account</button></section>`;
    bindFindAccount(sess);
}
/* "No Account Found!": find the email you joined with (a hint), or verify with your date of birth and use this Google account */
function bindFindAccount(sess) {
    const f = $('#naf'), out = $('#na-out');
    const read = () => ({ phone: f.phone.value.replace(/\D/g, '').slice(-10), vrn: f.vrn.value.toUpperCase().replace(/[^A-Z0-9]/g, '') });
    const check = v => v.phone.length !== 10 ? 'Enter your 10-digit WhatsApp number' : v.vrn.length < 6 ? 'Enter your full VRN, e.g. WB02AB1234' : '';
    const verifyForm = (lead = '', moving = false) => `${lead}<div class="na-verify"><b class="na-h">Can't use that email?</b>
        <p class="small muted">Verify with your date of birth and continue with the Google account you're signed in with (<b>${esc(sess.email)}</b>). It becomes your RWB email.${moving ? ' Your other Google account will no longer open the RWB App, and the admins are told.' : ''}</p>
        <label>Date of birth<input type="date" name="dob" max="${todayISO()}"></label>
        <button type="button" class="btn ghost block" data-x="claim">Verify &amp; continue</button></div>`;
    f.onsubmit = e => {
        e.preventDefault(); const v = read(), err = check(v); if (err) return toast(err, true);
        busy(f.querySelector('[data-x=find]'), async () => {
            const r = await api.findMyEmail(v.phone, v.vrn); out.hidden = false;
            if (!r?.found) { out.innerHTML = '<p class="warn small">No RWB member found with that WhatsApp number and VRN. Check both and try again, or contact RWB on Instagram.</p>'; return; }
            if (r.on_app) { out.innerHTML = `<div class="na-hint"><span class="small muted">This membership is already on the app with</span><b>${esc(r.hint || 'another email')}</b></div>
                <button type="button" class="btn block" data-x="switch">Sign in with that account</button>` + verifyForm('', true); }
            else out.innerHTML = (r.hint ? `<div class="na-hint"><span class="small muted">You joined RWB with</span><b>${esc(r.hint)}</b></div>
                <button type="button" class="btn block" data-x="switch">Sign in with that account</button>` : '') + verifyForm(r.hint ? '' : '<p class="small muted">There\'s no email on your RWB record.</p>');
            const sw = out.querySelector('[data-x=switch]'); if (sw) sw.onclick = () => busy(sw, async () => { await api.signOut(); await api.signIn(); });
            const cl = out.querySelector('[data-x=claim]');
            if (cl) cl.onclick = () => { const dob = out.querySelector('[name=dob]').value, v2 = read(), err2 = check(v2);
                if (err2) return toast(err2, true); if (!dob) return toast('Enter your date of birth', true);
                busy(cl, async () => { const res = await api.claimMembership(v2.phone, v2.vrn, dob);
                    if (!res?.ok) return toast('Those details don\'t match your RWB record. Check your date of birth, or contact RWB on Instagram.', true);
                    toast(`Welcome${res.name ? ', ' + res.name : ''}! You're in. 🏍️`); boot(); }); };
        });
    };
}
async function joinHelpSheet(sess, status = '') {
    const list = await api.joinHelpAdmins().catch(() => []);
    const msg = a => status === 'pending' || status === 'hold' || status === 'rejected'
        ? `Hi ${a.first_name}, I'm ${sess.name || 'a rider'}. I sent an RWB join request in the RWB App with ${sess.email}${status === 'hold' ? ' and it\'s on hold' : status === 'rejected' ? ' and it wasn\'t approved' : ''}. Could you help me with it?`
        : `Hi ${a.first_name}, I'm ${sess.name || 'an RWB member'}. I signed in to the RWB App with ${sess.email}, but it says No Account Found. Could you tell me which email I registered with?`;
    openSheet('WhatsApp the Admins', `<p class="small muted" style="margin-bottom:10px">Choose an admin. ${status && status !== 'not_found' ? 'They\'ll help you with your join request.' : 'They\'ll tell you the email you joined with, so you can sign in with it.'}</p>
        <div class="group">${list.length ? list.map(a => `<div class="bike-row"><span class="g-ico">🛡️</span><span class="grow"><b>${esc(a.first_name)}</b><span class="small muted">RWB admin</span></span>
            <a class="btn sm wa" target="_blank" rel="noopener" href="${waTo(a.phone, msg(a))}">WhatsApp</a></div>`).join('') : '<p class="small muted" style="padding:12px">Could not load the admins. Please try again, or message RWB on Instagram.</p>'}</div>`);
}

/* =================== Home =================== */
const ICON = {
    fuel: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="ac" x="7" y="6.5" width="5" height="4" rx=".8"/><path d="M5 20.5V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5v15M3.5 20.5h12M14 9h2a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8.5L18 6"/><rect x="7" y="6.5" width="5" height="4" rx=".8"/></svg>',
    wrench: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
    tag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M3.5 4.5a1 1 0 0 1 1-1h7.1l3.2 3.2L3.5 15.6z"/><path d="M3.5 11.6V4.5a1 1 0 0 1 1-1h7.1l8.9 8.9-8.1 8.1z"/><circle cx="8" cy="8" r="1.5"/></svg>',
    chat: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/></svg>',
    /* Pookie, the helmet buddy (same shape as the floating Pookie button), as a line icon for icon tiles */
    pookie: '<svg viewBox="0 0 24 24"><path d="M3.6 15.2A8.4 8.4 0 0 1 20.4 14v3.2a2.3 2.3 0 0 1-2.3 2.3H5.9a2.3 2.3 0 0 1-2.3-2.3z"/><rect x="6.4" y="11.4" width="11.2" height="4.6" rx="2.3"/><path d="M9.8 13.7h.01M14.2 13.7h.01" stroke-width="2.6"/></svg>',
    book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M6.5 3H9v15H6.5A1.5 1.5 0 0 0 5 19.5v-15A1.5 1.5 0 0 1 6.5 3z"/><path d="M5 19.5v-15A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zm0 0A1.5 1.5 0 0 0 6.5 21H19M12 7.5h4M12 10.5h3"/></svg>',
    helmet: '<svg viewBox="0 0 24 24"><path d="M3 15a9 9 0 0 1 18 0v2H3zM12 6v5h9M3 17l1 3h8"/></svg>',
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
    dl: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
    chev: '<svg viewBox="0 0 24 24" class="chev"><path d="M9 6l6 6-6 6"/></svg>',
    out: '<svg viewBox="0 0 24 24" class="chev"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>',
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M9.5 14.5h5v6h-5z"/><path d="M3.5 10.5 12 4l8.5 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-4.5v-6h-5v6H5A1.5 1.5 0 0 1 3.5 19z"/></svg>',
    cart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M6.3 8h14.2l-1.8 6.7a1.6 1.6 0 0 1-1.6 1.2h-8a1.6 1.6 0 0 1-1.6-1.3z"/><path d="M3 4h2.2l2.3 10.6a1.6 1.6 0 0 0 1.6 1.3h8a1.6 1.6 0 0 0 1.6-1.2L20.5 8H6.3"/><circle cx="10" cy="19.8" r="1.3"/><circle cx="17" cy="19.8" r="1.3"/></svg>',
    cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M5.5 5h13a2 2 0 0 1 2 2v3h-17V7a2 2 0 0 1 2-2z"/><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><rect x="7.5" y="13.5" width="3" height="3" rx=".7"/></svg>',
    folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5V10H3z"/><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M8 14h8M8 17h5"/></svg>',
    approve: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M12 3l7.5 2.8v5.7c0 4.6-3.2 7.7-7.5 9-4.3-1.3-7.5-4.4-7.5-9V5.8z"/><path d="M12 3l7.5 2.8v5.7c0 4.6-3.2 7.7-7.5 9-4.3-1.3-7.5-4.4-7.5-9V5.8z"/><path d="m8.8 12.2 2.2 2.2 4.4-4.6"/></svg>',
    members: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="ac" cx="9" cy="8" r="3"/><circle cx="9" cy="8" r="3"/><path d="M3.5 19.5c.5-3.5 2.6-5.7 5.5-5.7s5 2.2 5.5 5.7M15 5.3a3 3 0 0 1 0 5.4M17 14.2c1.9.6 3.2 2.5 3.5 5.3"/></svg>',
    cake: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M5 14a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1.5c-1.2 1-2.3 1-3.5 0s-2.3-1-3.5 0-2.3 1-3.5 0-2.3-1-3.5 0z"/><path d="M4 20.5h16M5 20.5V14a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6.5M5 15.5c1.2-1 2.3-1 3.5 0s2.3 1 3.5 0 2.3-1 3.5 0 2.3 1 3.5 0M8 12V9.5M12 12V9.5M16 12V9.5M8 7.2c-.7-.6-.7-1.5 0-2.2.7.7.7 1.6 0 2.2zM12 7.2c-.7-.6-.7-1.5 0-2.2.7.7.7 1.6 0 2.2zM16 7.2c-.7-.6-.7-1.5 0-2.2.7.7.7 1.6 0 2.2z"/></svg>',
    mega: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M4 10v4h3l7 4V6L7 10z"/><path d="M4 10v4h3l7 4V6L7 10zM17.5 9a4 4 0 0 1 0 6M8 14.5l1.2 4.5"/></svg>',
    bike: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="ac" cx="6" cy="16" r="3.4"/><circle cx="6" cy="16" r="3.4"/><circle cx="18" cy="16" r="3.4"/><path d="m6 16 4-6h4.5l3.5 6M10 10 8.6 7H6.5M14.5 10l1.6-3H19"/></svg>',
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
    alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M12 3.8 2.8 19.5h18.4z"/><path d="M12 3.8 2.8 19.5h18.4zM12 10v4.2M12 16.9v.1"/></svg>',
    bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M6 16.5V11a6 6 0 0 1 12 0v5.5z"/><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/></svg>',
    file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M13.5 3v4.5H18z"/><path d="M6.5 3h7L18 7.5V20a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM13.5 3v4.5H18M8.5 12.5h7M8.5 16h5"/></svg>',
    terms: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M13.5 3v4.5H18z"/><path d="M6.5 3h7L18 7.5V20a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM13.5 3v4.5H18M8.8 14.2l2 2 4-4.2"/></svg>',
    help: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="ac" cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.9M12 17.2v.1"/></svg>',
    profile: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="ac" cx="9" cy="8" r="3.2"/><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.5-3.6 2.6-5.8 5.5-5.8 1.3 0 2.4.4 3.3 1.2M14.5 20l.4-2.4 4.6-4.6a1.3 1.3 0 0 1 1.9 1.9l-4.6 4.6z"/></svg>'
};
const DOC_ICON = ICON.folder;

/* the newest odometer reading: from whichever entry (service or fill-up) has the latest date.
   Auto odometer (file 123, Dec 7 2026, Bodhi): km ridden on Track since that reading are added (`auto`, `real` = the
   typed number) when the server's reading is the same one (a reading still waiting offline gets no auto km yet).
   `real` = true gives only the typed number (form prefills, so an estimate never becomes a fill-up's odometer). */
function latestOdo(services = [], fuel = [], real = false) {
    const me = state.me || {}, manual = me.odo_km != null && me.odo_date ? [{ km: me.odo_km, d: me.odo_date, src: 'update', manual: true }] : [];
    const all = [...manual, ...services.map(s => ({ km: s.odometer_km, d: s.service_date, src: 'service' })), ...mainLogs(fuel).map(f => ({ km: f.odometer_km, d: f.fill_date, src: 'fill-up' }))]
        .filter(x => x.km > 0).sort((a, b) => b.d.localeCompare(a.d) || b.km - a.km);
    const r = all[0] || null, a = state.odoAuto;
    if (!r || real || !a || !(a.auto >= 1) || Number(a.km) !== Number(r.km) || String(a.d).slice(0, 10) !== r.d) return r;
    return { ...r, real: r.km, km: Number(r.km) + a.auto, auto: a.auto };
}

function odoSheet() {
    const cur = latestOdo(state.services || [], state.fuel || []);
    openSheet('Update odometer', `<form id="of">
        ${scanBtn('Scan the dashboard')}
        <p class="small muted">Enter the km shown on your bike's odometer right now. It shows on Home and the leaderboard, and fills in by itself next time you add fuel or a service.</p>
        <label>Odometer (km)<input type="number" name="km" required min="0" max="2000000" inputmode="numeric" value="${cur?.km ?? ''}" autofocus></label>
        ${cur ? `<p class="small muted">Last reading: ${km(cur.real ?? cur.km)} on ${fmtDayMonth(cur.d)}${cur.auto ? ` · +${km(cur.auto)} on Track since` : ''}</p>` : ''}
        <button class="btn block">Save</button></form>`, body => {
        const f = body.querySelector('#of'); setTimeout(() => f.km.select(), 50);
        bindScan(body, 'odo', d => setField(f.km, d.odometer_km));
        f.onsubmit = async e => {
            e.preventDefault(); const v = Math.round(Number(f.km.value));
            const was = cur ? cur.real ?? cur.km : 0;
            if (cur && v < was && !await confirmBox(`${km(v)} is lower than your last reading (${km(was)}). Save anyway?`)) return;
            busy(e.submitter, async () => { const m = await api.updateMe({ odo_km: v, odo_date: todayISO() }); Object.assign(state.me, m || { odo_km: v, odo_date: todayISO() }); state.board = null; state.odoAuto = undefined; closeSheet(); render(); toast('Odometer updated'); });
        };
    });
}
function syncKmpl(fuel) {
    if (!state.me || !fuel) return;
    const ms = mileageStats(fuel), v = ms.avg && ms.km >= MIN_BOARD_KM ? Math.round(ms.avg * 100) / 100 : null, t = ms.tanks.length;
    const cur = state.me.avg_kmpl == null ? null : Number(state.me.avg_kmpl);
    if (cur === v && (state.me.kmpl_tanks ?? 0) === t) return;
    Object.assign(state.me, { avg_kmpl: v, kmpl_tanks: t }); state.board = null; state.dir = null;
    api.updateMe({ avg_kmpl: v, kmpl_tanks: t }).catch(() => { /* boards catch up next time */ });
}
const currentOdo = () => latestOdo(state.services || [], state.fuel || [], true)?.km ?? '';   /* the typed reading, never the Track estimate */

/* ---------- next service, from the TVS Ronin service chart (owner's manual) ----------
   1st free: 750–1,000 km or 30–45 days · 2nd free: 5,500–6,000 km or 6 months · 3rd free: 11,500–12,000 km or 12 months
   then every 6,000 km or 6 months, whichever comes first. Worked out automatically; riders can't edit it. */
const addMonths = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const t = (m - 1) + n, Y = y + Math.floor(t / 12), M = ((t % 12) + 12) % 12; const last = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate(); return `${Y}-${String(M + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; };   /* pure date maths: no time-zone slips */
const ORD = ['1st', '2nd', '3rd'];
function nextService(services = [], odo = 0) {
    const last = [...services].filter(s => s.odometer_km > 0).sort((a, b) => b.service_date.localeCompare(a.service_date) || b.odometer_km - a.odometer_km)[0];
    let r;
    if (!last) {
        r = odo < 1000 ? { km: 1000, base: 0, label: '1st free service', date: null }
            : { km: Math.ceil((odo + 1) / 6000) * 6000, base: Math.floor(odo / 6000) * 6000, label: 'Next service', date: null, guess: true };
    } else {
        const b = last.odometer_km, n = last.service_type === 'free' && last.service_no ? last.service_no : b < 3000 ? 1 : b < 9000 ? 2 : b < 15000 ? 3 : 4;
        if (n === 1) r = { km: 6000, date: addMonths(last.service_date, 5), label: '2nd free service' };
        else if (n === 2) r = { km: Math.max(b + 6000, 11500), date: addMonths(last.service_date, 6), label: '3rd free service' };
        else r = { km: b + 6000, date: addMonths(last.service_date, 6), label: 'Regular service' };
        r.base = b; r.from = last.service_date;
    }
    r.kmLeft = r.km - odo;
    r.daysLeft = r.date ? Math.round((new Date(r.date) - new Date(todayISO())) / 864e5) : null;
    const pk = r.km > r.base ? (odo - r.base) / (r.km - r.base) : 1;
    const pd = r.date && r.from ? 1 - r.daysLeft / Math.max(1, Math.round((new Date(r.date) - new Date(r.from)) / 864e5)) : 0;
    r.p = Math.min(1, Math.max(0, pk, pd));
    r.status = r.kmLeft <= 0 || (r.daysLeft != null && r.daysLeft <= 0) ? 'due' : r.kmLeft <= 500 || (r.daysLeft != null && r.daysLeft <= 15) ? 'soon' : '';
    return r;
}
function dueText(n) {
    if (n.status === 'due') return n.kmLeft <= 0 ? `Service due. It was due at ${km(n.km)}` : `Service due. It was due on ${fmtDayMonth(n.date)}`;
    const byKm = `<b>${km(n.kmLeft)}</b>`, byDate = n.date ? `<b>${n.daysLeft} day${n.daysLeft === 1 ? '' : 's'}</b>` : '';
    return `${n.label} in ${byKm}${byDate ? ` or ${byDate}` : ''}`;
}

/* the instrument-cluster card: odometer in the middle (tap to update), the ring fills up as the next service comes closer */
function cluster(services, fuel) {
    const last = latestOdo(services, fuel), odo = last?.km || 0;
    const ms = mileageStats(fuel), yr = String(new Date().getFullYear());
    const spent = services.filter(s => s.service_date.startsWith(yr)).reduce((a, s) => a + Number(s.cost || 0), 0);
    const n = nextService(services, odo), p = odo ? n.p : 0, state_ = odo ? n.status : '';
    const cap = !odo ? 'Tap the dial and enter the km on your bike' : dueText(n);
    const alert = state_ ? `<div class="svc-alert ${state_}"><span class="svc-dot"></span><span class="grow"><b>${state_ === 'due' ? 'Service due' : 'Service due soon'}</b><span>${n.label} · at ${km(n.km)}${n.date ? ` or by ${fmtDayMonth(n.date)}` : ''}, whichever comes first</span></span><button class="btn sm" data-act="add-service">Log it</button></div>` : '';
    const R = 52, C = 2 * Math.PI * R, ARC = C * 0.75;      /* a 270° dial, like a tachometer */
    return `<section class="cluster ${state_}">
        <div class="cl-bike"><span>${esc(state.me.bike || 'My bike')}</span>${state.me.vrn ? `<span class="cl-vrn">${esc(state.me.vrn)}</span>` : ''}</div>
        <button class="dial" data-act="odo" aria-label="Odometer ${odo ? odo.toLocaleString('en-IN') + ' km' : 'not recorded yet'}. Tap to update">
            <svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="${R}" stroke-dasharray="${ARC} ${C}"/>
                <circle class="fill" cx="60" cy="60" r="${R}" stroke-dasharray="${(ARC * p).toFixed(1)} ${C}"/></svg>
            <div class="dial-read"><b>${odo ? odo.toLocaleString('en-IN') : '–'}</b><span>${last?.auto ? `km, +${km(last.auto)} on Track` : last ? `km, ${last.manual ? 'updated' : `from your`} ${fmtDayMonth(last.d)}${last.manual ? '' : ' ' + last.src}` : 'tap to enter km'}</span><i class="dial-edit">Tap to update</i></div>
        </button>
        ${alert || `<p class="cl-cap">${cap}</p>`}
        <div class="cl-row">
            <div><b>${ms.avg ? ms.avg.toFixed(1) : '–'}</b><span>km/l average</span></div>
            <div><b>${ms.cpk ? '₹' + ms.cpk.toFixed(2) : '–'}</b><span>fuel per km</span></div>
            <div><b>${rs(spent)}</b><span>service in ${yr}</span></div>
        </div>
    </section>`;
}

/* =================== My Ride: parts and accessories tracker ===================
   Wear parts: life from the TVS Ronin owner's manual where it gives one (oil and oil filter 6,000 km / 6 months, air filter
   and spark plug 12,000 km, brake fluid 21,000 km / 2 years, chain lube about every 500 km, fork oil 36,000 km), otherwise
   typical figures for this class of bike. Every figure can be changed per part. */
const PI = {   /* part icons */
    tyre: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>',
    drop: '<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/>',
    chain: '<rect x="2.5" y="9" width="9" height="6" rx="3"/><rect x="12.5" y="9" width="9" height="6" rx="3"/><path d="M9 12h6"/>',
    disc: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2"/><path d="M12 5.5v.1M18.5 12h-.1M12 18.5v-.1M5.5 12h.1M16.6 7.4l-.1.1M7.4 16.6l.1-.1"/>',
    air: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7"/>',
    plug: '<path d="M10 2.5h4v4h-4zM9 6.5h6l-1 5h-4zM12 11.5v4M10.5 15.5h3l-1.5 6z"/>',
    batt: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M7 7V5h3v2M14 7V5h3v2M7.5 13h3M15 11.5v3M13.5 13h3"/>',
    cable: '<path d="M4 20c4-1 4-7 8-8s4-7 8-8"/><circle cx="4" cy="20" r="1.5"/><circle cx="20" cy="4" r="1.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.2 6.5l2.6 1.5M17.2 16l2.6 1.5M4.2 17.5l2.6-1.5M17.2 8l2.6-1.5"/><circle cx="12" cy="12" r="6.5"/>',
    fork: '<path d="M8 3v11a4 4 0 0 0 8 0V3M8 8h8"/><path d="M12 18v3"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z"/>'
};
const pIco = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${PI[k] || PI.star}</svg>`;
/* brand and product lists (pick from these, or "Other" to type your own) */
const OIL_BRANDS = ['TVS TRU4 Fully Synthetic', 'TVS TRU4 Semi Synthetic', 'Motul 7100 4T', 'Motul 5100 4T', 'Motul 3100 Gold 4T', 'Motul 300V Factory Line', 'Motul H-Tech 100 4T',
    'Idemitsu IRG7', 'Idemitsu IRG5', 'Idemitsu IRG3', 'Castrol Power1 Ultimate', 'Castrol Power1 4T', 'Castrol Activ 4T', 'Liqui Moly Motorbike 4T Synth Street Race', 'Liqui Moly Motorbike 4T Street',
    'Shell Advance Ultra', 'Shell Advance AX7', 'Mobil 1 Racing 4T', 'Mobil Super Moto', 'Gulf Syntrac 4T', 'Gulf Pride 4T Plus', 'Eneos Racing', 'Repsol Moto Racing 4T', 'Ipone Stroke 4',
    'Valvoline Champ 4T', 'Amsoil Metric Motorcycle Oil', 'IndianOil Servo 4T Synth', 'HP Racer4', 'Petronas Sprinta F900'],
    TYRE_BRANDS = ['TVS Eurogrip Remora (stock)', 'TVS Eurogrip Protorq Extreme', 'TVS Eurogrip Roadhound', 'TVS Eurogrip Trailhound', 'MRF Revz', 'MRF Zapper', 'CEAT Zoom Rad X1', 'CEAT Zoom Cruz',
    'Apollo Tramplr XR', 'Apollo Tramplr ST', 'Apollo Alpha H1', 'Reise TourR', 'Reise TrailR', 'Reise TorqR', 'Michelin Road 6', 'Michelin Pilot Street 2', 'Michelin Anakee Street',
    'Pirelli Diablo Rosso III', 'Pirelli Angel GT II', 'Pirelli Scorpion Trail II', 'Metzeler Sportec M9 RR', 'Metzeler Tourance Next 2', 'Metzeler Roadtec 02', 'Bridgestone Battlax BT46',
    'Continental ContiRoadAttack 4', 'Dunlop Sportmax Roadsmart IV', 'Maxxis Victra'],
    PAD_BRANDS = ['Company/Stock', 'Brembo', 'EBC (organic)', 'EBC Sintered HH', 'Vesrah', 'Rolon', 'Ferodo Platinum', 'Ferodo Sinter Grip', 'SBS', 'Galfer', 'Bendix', 'Endurance'],
    CHAIN_BRANDS = ['Company/Stock', 'Rolon O-ring', 'Rolon Gold', 'DID 520 VX3', 'DID 520 ERV3', 'RK 520 XSO', 'EK 520 SRX2', 'Regina', 'JT Sprockets'],
    LUBE_BRANDS = ['Motul C2 Chain Lube Road', 'Motul C4 Factory Line', 'Motul C3 Off Road', 'Liqui Moly Chain Lube', 'Liqui Moly Chain Spray White', 'Castrol Chain Spray O-R', 'Muc-Off Chain Lube',
    'WD-40 Specialist Motorbike Chain Lube', 'Ipone X-Trem Chain Road', 'Shell Advance Chain Lube', 'Gear oil (DIY)'],
    ACC_BRANDS = ['Zana', 'Rynox', 'ViaTerra', 'Autofy', 'Moto Torque', 'Bobo', 'GRS', 'HJG', 'Maddog', 'Hella', 'Philips', 'Osram', 'Givi', 'SW-Motech', 'Barkbusters', 'Quad Lock',
    'Ultimateaddons', 'Raida', 'DSG', 'Carbon Racing', 'Oxford', 'Company/Stock accessory'];
const WEAR = [   /* key, name, icon, typical km, typical days, where the figure comes from, spec hint, brands, service-log words */
    ['engine_oil', 'Engine oil', 'drop', 6000, 180, 'TVS manual: every service', '10W-30', OIL_BRANDS, /engine oil|oil change/i],
    ['oil_filter', 'Oil filter', 'drop', 6000, 180, 'TVS manual: every service', 'Paper element', ['Company/Stock', 'K&N', 'Uno Minda', 'Bosch', 'Hiflofiltro'], /oil filter/i],
    ['chain_lube', 'Chain lube', 'chain', 500, null, 'TVS manual: about every 500 km', 'Spray', LUBE_BRANDS, /chain (clean|lube|lubric)/i],
    ['rear_tyre', 'Rear tyre', 'tyre', 18000, null, 'Typical; depends on riding and load', '130/70-17', TYRE_BRANDS, /rear tyre|rear tire|tyre change|new tyre/i],
    ['front_tyre', 'Front tyre', 'tyre', 25000, null, 'Typical; depends on riding', '110/70-17', TYRE_BRANDS, /front tyre|front tire/i],
    ['front_pads', 'Front brake pads', 'disc', 15000, null, 'Typical; check pad thickness at service', 'Sintered / organic', PAD_BRANDS, /front (brake )?pad|^brake pads?$/i],
    ['rear_pads', 'Rear brake pads', 'disc', 20000, null, 'Typical; check pad thickness at service', 'Sintered / organic', PAD_BRANDS, /rear (brake )?pad/i],
    ['chain_kit', 'Chain & sprockets', 'chain', 20000, null, 'Typical with regular lube', 'O-ring 520', CHAIN_BRANDS, /chain (kit|set|sprocket)|sprocket/i],
    ['air_filter', 'Air filter', 'air', 12000, 365, 'TVS manual: replace every 12,000 km; sooner if dusty', 'Paper element', ['Company/Stock', 'BMC', 'K&N', 'Schorl', 'Ferrox', 'DNA', 'Uno Minda', 'Pipercross'], /air filter(?! clean)/i],
    ['af_clean', 'Air filter cleaning', 'air', 6000, null, 'Blown clean at every 6,000 km service', '', [], /air filter clean/i],
    ['spark_plug', 'Spark plug', 'plug', 12000, 365, 'TVS manual: replace every 12,000 km or 1 year', '', ['Company/Stock', 'NGK Iridium IX', 'Denso Iridium Power', 'NGK', 'Bosch'], /spark plug(?! clean)/i],
    ['plug_clean', 'Spark plug cleaning', 'plug', 6000, null, 'Cleaned and gap checked at every 6,000 km service', '', [], /spark plug clean/i],
    ['tb_clean', 'Throttle body cleaning', 'wrench', 8000, null, 'Not in the TVS manual; RWB rule: every 8,000 km', '', [], /throttle body/i],
    ['brake_fluid', 'Brake fluid', 'drop', 21000, 730, 'TVS manual: 21,000 km or 2 years', 'DOT 4', ['Company/Stock DOT 4', 'Motul DOT 4', 'Motul RBF 600', 'Castrol React Performance DOT 4', 'Liqui Moly DOT 4', 'Bosch DOT 4'], /brake fluid|brake oil/i],
    ['battery', 'Battery', 'batt', null, 1095, 'Typical: about 3 years', '12 V 6 Ah', ['Company/Stock', 'Exide Xplore', 'Amaron Pro Bike Rider', 'Bosch', 'Livguard', 'Yuasa', 'SF Sonic'], /battery/i],
    ['clutch_cable', 'Clutch cable', 'cable', 20000, null, 'Typical; replace if frayed or stiff', '', ['Company/Stock', 'Uno Minda', 'Rolon', 'Local'], /clutch cable/i],
    ['throttle_cable', 'Accelerator cable', 'cable', 25000, null, 'Typical; replace if frayed or sticky', '', ['Company/Stock', 'Uno Minda', 'Rolon', 'Local'], /(accelerator|throttle) cable/i],
    ['clutch_plates', 'Clutch plates', 'gear', 30000, null, 'Typical; replace if the clutch slips', '', ['Company/Stock', 'Rolon', 'EBC', 'FCC'], /clutch plate/i],
    ['fork_oil', 'Front fork oil', 'fork', 36000, null, 'TVS manual: 36,000 km, if needed', '', ['Company/Stock', 'Motul Fork Oil Expert 10W', 'Motul Fork Oil Factory Line', 'Liqui Moly Fork Oil 10W', 'Castrol Fork Oil'], /fork oil/i]
].map(([key, name, ico, km, days, src, spec, brands, re]) => ({ key, name, ico, km, days, src, spec, brands, re, task: /_clean$|^chain_lube$/.test(key) }));
/* ---------- Ride health: the basics every rider keeps up to date (Dec 2 2026, Bodhi) ----------
   Health counts these whether they're filled in or not, so a new rider starts below 100% until they add them:
   a basic that isn't tracked yet (or has no km/date) counts as not OK. Extra parts they track count too.
   Spark plug cleaning only counts for a standard plug (iridium plugs aren't cleaned). */
const BASICS = ['engine_oil', 'oil_filter', 'front_tyre', 'rear_tyre', 'chain_lube', 'chain_kit', 'front_pads', 'rear_pads', 'air_filter', 'af_clean', 'spark_plug', 'plug_clean', 'tb_clean', 'brake_fluid'];
/* aftermarket filters and plugs last longer (sources: TVS Ronin owner's manual; BMC: wash + oil every 20,000–25,000 km,
   never replaced; K&N: clean every 8,000–16,000 km; washable filters in general: clean by 10,000 km, replace ~80,000 km;
   iridium plugs last at least twice a standard plug) */
const AF_WASH = /bmc|k\s*&\s*n|\bkn\b|dna|ferrox|pipercross|sprint|scho?rl|schl?orr?|cotton|washable|reusable/i, IRIDIUM = /iridium|\bix\b|eix|platinum/i;
const afKind = b => !b ? 'paper' : /bmc/i.test(b) ? 'bmc' : /k\s*&\s*n|\bkn\b/i.test(b) ? 'kn' : AF_WASH.test(b) ? 'wash' : 'paper';
function lifeFor(key, brand, rel = {}) {
    if (key === 'air_filter') return afKind(brand) === 'paper' ? { km: 12000, days: 365, src: 'TVS manual: replace every 12,000 km; sooner if dusty' } : { km: 80000, days: null, src: 'Washable filter: lasts years, only needs cleaning' };
    if (key === 'spark_plug') return IRIDIUM.test(brand || '') ? { km: 24000, days: 730, src: 'Iridium plug: lasts about twice a standard one' } : { km: 12000, days: 365, src: 'TVS manual: replace every 12,000 km or 1 year' };
    if (key === 'af_clean') { const k = afKind(rel.air_filter); return k === 'bmc' ? { km: 20000, src: 'BMC: wash and re-oil every 20,000–25,000 km' } : k === 'kn' ? { km: 12000, src: 'K&N: clean every 8,000–16,000 km' } : k === 'wash' ? { km: 10000, src: 'Washable filter: clean by 10,000 km, sooner if dusty' } : { km: 6000, src: 'Blown clean at every 6,000 km service; replaced at 12,000' }; }
    if (key === 'plug_clean') return IRIDIUM.test(rel.spark_plug || '') ? { km: null, src: 'Iridium plugs aren\'t cleaned', skip: true } : { km: 6000, src: 'Cleaned and gap checked at every 6,000 km service' };
    const w = wearOf(key); return w ? { km: w.km, days: w.days, src: w.src } : { km: null, days: null };
}
/* every wear part / cleaning job with its effective life, wear and whether it counts for health */
function rideState(parts, odo) {
    const cur = curParts(parts).filter(p => p.kind === 'wear'), by = k => cur.find(p => p.part === k);
    const rel = { air_filter: by('air_filter')?.brand || '', spark_plug: by('spark_plug')?.brand || '' };
    const items = WEAR.map(w => {
        let p = by(w.key) || null;
        const base = w.task && by(w.key === 'af_clean' ? 'air_filter' : w.key === 'plug_clean' ? 'spark_plug' : '');
        /* a new filter / plug is a clean one: its fitting counts as the last cleaning */
        const implied = base && base.installed_km != null && (!p || p.installed_km == null || Number(base.installed_km) > Number(p.installed_km));
        if (implied) p = { ...(p || {}), kind: 'wear', part: w.key, installed_km: base.installed_km, installed_on: base.installed_on, implied: true };
        const def = lifeFor(w.key, p?.brand, rel);
        const generic = !p || p.life_km == null || Number(p.life_km) === w.km;
        const e = p && { ...p, life_km: w.task ? (p.implied || generic ? def.km : p.life_km) : generic && def.km ? def.km : p.life_km, life_days: w.task ? null : generic && def.km ? def.days : p.life_days };
        const s = e ? partWear(e, odo) : null;
        const need = BASICS.includes(w.key) && !def.skip;
        return { w, p, e, s, need, def, skip: !!def.skip };
    });
    const counted = items.filter(x => !x.skip && (x.need || x.s?.known));
    const ok = counted.filter(x => x.s?.known && x.s.lvl !== 'bad').length;
    return { items, pct: counted.length ? Math.round(100 * ok / counted.length) : null, missing: items.filter(x => x.need && !x.s?.known),
        tracked: items.filter(x => !x.skip && x.s?.known), bad: items.filter(x => !x.skip && x.s?.lvl === 'bad'), warn: items.filter(x => !x.skip && x.s?.lvl === 'warn') };
}
const dueWord = w => w?.task ? 'due' : 'replace';
const ACCS = [['nav', 'Navigation screen / phone mount'], ['crash_guard', 'Crash guard'], ['bash_plate', 'Bash plate'], ['saddle_stay', 'Saddle stay'], ['top_rack', 'Top rack'],
    ['top_box', 'Top box'], ['saddle_bags', 'Saddle bags'], ['tank_bag', 'Tank bag'], ['knuckle_guards', 'Knuckle guards'], ['handlebar', 'Handlebar'], ['exhaust', 'Exhaust'],
    ['aux_lights', 'Aux / fog lights'], ['windscreen', 'Windscreen / visor'], ['seat', 'Seat / seat cover'], ['tank_pad', 'Tank pad'], ['usb_charger', 'USB charger'],
    ['mirrors', 'Mirrors'], ['grips', 'Handlebar grips'], ['levers', 'Brake & clutch levers'], ['frame_sliders', 'Frame sliders'], ['tail_tidy', 'Tail tidy'], ['horn', 'Horn'], ['dashcam', 'Dash cam']]
    .map(([key, name]) => ({ key, name }));
const wearOf = k => WEAR.find(w => w.key === k), accName = p => p.name || ACCS.find(a => a.key === p.part)?.name || 'Accessory';
const partName = p => p.kind === 'acc' ? accName(p) : (wearOf(p.part)?.name || p.name || 'Part');
/* how much of its life a part has used: the larger of distance and time */
function partWear(p, odo) {
    const usedKm = p.installed_km != null && odo ? Math.max(0, odo - p.installed_km) : null;
    const usedDays = p.installed_on ? Math.max(0, Math.round((Date.parse(todayISO()) - Date.parse(p.installed_on)) / 864e5)) : null;
    const pk = p.life_km && usedKm != null ? usedKm / p.life_km : null, pd = p.life_days && usedDays != null ? usedDays / p.life_days : null;
    const pc = Math.max(pk ?? 0, pd ?? 0), known = pk != null || pd != null;
    const lvl = !known ? '' : pc >= 1 ? 'bad' : pc >= .8 ? 'warn' : 'ok';
    const txt = pk != null ? `${km(usedKm).replace(' km', '')} / ${km(p.life_km)}` : pd != null ? `${Math.round(usedDays / 30)} of ${Math.round(p.life_days / 30)} months` : '';
    const left = pk != null ? p.life_km - usedKm : null;
    return { pc, known, lvl, txt, usedKm, usedDays, left };
}
/* the newest service record that mentions this part (to suggest it when it isn't tracked yet) */
const fromLog = (w, services) => services.filter(s => (s.items || []).some(i => w.re.test(i)) || w.re.test(s.notes || '')).sort((a, b) => b.odometer_km - a.odometer_km)[0];
const curParts = parts => (parts || []).filter(p => !p.retired_on);

/* ---------- Service log ↔ My Ride (Dec 2026, Bodhi: "make them talk to each other") ----------
   A service item that is a My Ride wear part (engine oil, filters, tyres, pads, chain…) asks for the brand and grade in the
   service form. Saving the service retires the part that was on the bike and starts a new one at the service's date and km
   (same life figures). A part started by a service is recognised by its fitted date + km matching that service, so editing
   the service updates it, and un-ticking the item or deleting the service removes it and puts the old part back. */
const SVC_PART = { 'Engine oil change': 'engine_oil', 'Oil filter': 'oil_filter', 'Air filter': 'air_filter', 'Spark plug': 'spark_plug',
    'Front brake pads': 'front_pads', 'Rear brake pads': 'rear_pads', 'Brake fluid': 'brake_fluid', 'Chain clean & lube': 'chain_lube',
    'Chain sprocket kit': 'chain_kit', 'Air filter cleaning': 'af_clean', 'Spark plug cleaning': 'plug_clean', 'Throttle body cleaning': 'tb_clean', 'Clutch plates': 'clutch_plates', 'Clutch cable': 'clutch_cable', 'Accelerator cable': 'throttle_cable',
    'Battery': 'battery', 'Front tyre': 'front_tyre', 'Rear tyre': 'rear_tyre', 'Fork oil': 'fork_oil' };
const svcPartOf = item => SVC_PART[item] || WEAR.find(w => w.re.test(item))?.key || null;
const svcParts = s => [...new Set((s?.items || []).map(svcPartOf).filter(Boolean))];
const fromSvc = (p, s) => !!s && p.installed_on === s.service_date && Number(p.installed_km) === Number(s.odometer_km);
const retiredAt = (p, s) => !!s && p.retired_on === s.service_date && Number(p.retired_km) === Number(s.odometer_km);
/* the newest service that changed this part after it was fitted (an older record logged before this link existed) */
const svcAfter = (p, services) => services.filter(s => svcParts(s).includes(p.part) && Number(s.odometer_km) > Number(p.installed_km ?? -1) + 50 && (!p.installed_on || s.service_date >= p.installed_on))
    .sort((a, b) => b.odometer_km - a.odometer_km)[0];
/* picks: { key: { brand, spec } } for the parts ticked in the service; old: the record before this edit (null when new) */
async function syncServiceParts(rec, picks, old = null) {
    const all = (await load.ride(true)).parts; if (!all) return;
    const cur = curParts(all);
    /* parts this service had started but are no longer ticked (or the service is gone): remove, bring back the old one */
    for (const p of cur.filter(p => p.kind === 'wear' && fromSvc(p, old) && !(p.part in picks))) {
        await api.deleteRidePart(p.id);
        const prev = all.filter(x => x.part === p.part && x.kind === 'wear' && retiredAt(x, old)).sort((a, b) => b.id - a.id)[0];
        if (prev) await api.saveRidePart({ id: prev.id, retired_on: null, retired_km: null });
    }
    for (const [key, v] of Object.entries(picks)) {
        const w = wearOf(key), p = cur.find(x => x.kind === 'wear' && x.part === key), brand = v.brand || null, spec = v.spec || null;
        const at = { installed_on: rec.service_date, installed_km: rec.odometer_km };
        if (p && (fromSvc(p, old) || fromSvc(p, rec))) {
            await api.saveRidePart({ id: p.id, brand, spec, ...at });
            const prev = old && all.find(x => x.part === key && x.kind === 'wear' && retiredAt(x, old));
            if (prev && !retiredAt(prev, rec)) await api.saveRidePart({ id: prev.id, retired_on: rec.service_date, retired_km: rec.odometer_km });
            continue; }
        if (p && p.installed_km != null && Number(p.installed_km) > Number(rec.odometer_km)) continue;   /* an older service: the bike has a newer one */
        if (p) await api.saveRidePart({ id: p.id, retired_on: rec.service_date, retired_km: rec.odometer_km });
        await api.saveRidePart({ kind: 'wear', part: key, brand, spec, ...at, life_km: p ? p.life_km : w.task ? null : w.km, life_days: p ? p.life_days : w.task ? null : w.days });
    }
    state.ride = null;
}
const rideTitle = r => (r?.name || '').trim() || 'My Ride';

/* Home: mileage of the rider's other bikes (the main bike is in My Ride) */
function otherBikes(fuel) {
    const bikes = bikeList().slice(1);
    if (!bikes.length) return '';
    return `<section class="ob-list">${bikes.map(b => { const ms = mileageStats(fuel, b);
        return `<a class="card tap ob-row" href="#mileage/${b.slot}"><span class="ob-ico">${ICON.fuel}</span><span class="grow"><b>${esc(b.name)}</b><span class="small muted">${esc(b.vrn || '')}${b.pending ? ' · waiting for approval' : ''}</span></span>
            <span class="ob-k">${ms.avg ? `<b>${ms.avg.toFixed(1)}</b><em>km/l</em>` : '<em>Add fuel</em>'}</span>${ICON.chev}</a>`; }).join('')}</section>`;
}
function rideWidget(services, fuel, ride) {
    const last = latestOdo(services, fuel), odo = last?.km || 0, ms = mileageStats(fuel);
    const n = nextService(services, odo), state_ = odo ? n.status : '';
    const fl = fuelNow(fuel, odo);
    const lastFill = mainLogs(fuel).sort((a, b) => b.fill_date.localeCompare(a.fill_date) || b.odometer_km - a.odometer_km)[0];
    const lastSvc = services[0];
    const odoOld = last ? Math.floor((Date.parse(todayISO()) - Date.parse(last.d)) / 864e5) : 0, odoOldN = odoOld >= 2 ? odoOld : 0;
    const rst = rideState(ride?.parts, odo), tracked = rst.tracked.map(x => ({ p: x.e, w: x.s, task: x.w.task, name: x.w.name })).sort((a, b) => b.w.pc - a.w.pc);
    /* odometer: mechanical-style digit wheels that roll into place */
    const digits = String(Math.max(0, Math.round(odo))).padStart(6, '0').split('');
    const firstReal = digits.findIndex(d => d !== '0');
    const wheels = digits.map((d, i) => `<span class="od-w${odo && i < firstReal ? ' lead' : ''}${i === 5 ? ' unit' : ''}"><span class="od-r" style="--d:${d};--i:${i}">${'0123456789'.split('').map(x => `<i>${x}</i>`).join('')}</span></span>`).join('');
    /* small alert pills: service due, then worn parts */
    const pills = [];
    if (state_) pills.push(`<button class="rw-pill ${state_ === 'due' ? 'bad' : 'warn'}" data-act="add-service">${state_ === 'due' ? 'Service due' : 'Service soon'} · ${km(n.km)}</button>`);
    curParts(ride?.parts).filter(p => p.kind === 'wear' && svcAfter(p, services)).forEach(p => pills.push(`<a class="rw-pill warn" href="#ride">${esc(partName(p))}: update</a>`));
    tracked.filter(x => x.w.lvl === 'bad').forEach(x => pills.push(`<a class="rw-pill bad" href="#ride">${esc(x.name)}: ${x.task ? 'due' : 'replace'}</a>`));
    if (ride?.parts !== null && rst.missing.length) pills.push(`<a class="rw-pill warn" href="#ride">Add ${rst.missing.length} basic${rst.missing.length === 1 ? '' : 's'} for 100%</a>`);
    tracked.filter(x => x.w.lvl === 'warn').forEach(x => pills.push(`<a class="rw-pill warn" href="#ride">${esc(x.name)}: ${x.w.left != null ? km(x.w.left) + ' left' : 'nearly due'}</a>`));
    if (!pills.length && odo) pills.push(`<span class="rw-pill ok">${tracked.length ? 'All tracked parts OK' : 'Next: ' + dueText(n).replace(/^[A-Z]/, c => c.toLowerCase())}</span>`);
    const stat = (ico, b, t, href, lab) => `<a class="rw-st tap" href="${href}" aria-label="${lab}">${ico}<b>${b}</b>${t ? `<em>${t}</em>` : ''}</a>`;
    return `<section class="cluster ride-w ${state_}">
        <div class="rw-mid"><div class="rw-left"><div class="rw-top"><div class="grow"><b class="rw-name">${esc(rideTitle(ride))}</b><span class="rw-bike">${esc(state.me.bike || 'My bike')}${state.me.vrn ? ` · ${esc(state.me.vrn)}` : ''}</span></div></div>
            <button class="rw-odo" data-act="odo" aria-label="Odometer ${odo ? odo.toLocaleString('en-IN') + ' km' : 'not recorded yet'}. Tap to update">
            <span class="od-box">${wheels}<span class="od-km">km</span></span>
            <span class="od-sub">${last?.auto ? `<b class="od-auto">+${km(last.auto)} on Track</b>` : odoOldN ? `<b class="od-old">${odoOldN} days old</b>` : last ? `${last.manual ? 'Updated' : 'From ' + last.src} ${fmtDayMonth(last.d)}` : 'Tap to enter your km'}<i>Update ›</i></span></button>
            ${fl ? fuelGauge(fl) : ''}</div>
            ${ride?.parts === null ? '' : healthTacho(rst, 'rw-tacho')}</div>
        <div class="rw-pills">${pills.slice(0, 3).join('')}${pills.length > 3 ? `<a class="rw-pill more" href="#ride">+${pills.length - 3}</a>` : ''}</div>
        <div class="rw-line">${stat(pIco('drop'), ms.avg ? ms.avg.toFixed(1) : '–', 'km/l', '#mileage', 'Mileage and fill-ups')}${stat(ICON.fuel, lastFill ? fmtDayMonth(lastFill.fill_date) : '–', lastFill ? Number(lastFill.litres).toFixed(1) + ' L' : '', '#mileage', 'Fill-ups')}${stat(ICON.wrench, lastSvc ? fmtDayMonth(lastSvc.service_date) : '–', lastSvc && odo ? km(Math.max(0, odo - lastSvc.odometer_km)).replace(' km', '') + ' km ago' : '', '#service', 'Service history')}</div>
    </section>`;
}
/* fuel left: 7 bars like the Ronin's dash, litres and range; tap to update the odometer for a fresher estimate.
   No fill-up yet / a fill-up not logged: empty bars and a tap that opens Add fuel. */
function fuelGauge(fl) {
    const bars = 7;
    if (fl.state !== 'ok') return `<button class="rw-fuel none" data-act="add-fuel" aria-label="${fl.state === 'none' ? 'Add your first fill-up to see fuel left' : 'Add the fill-up you missed to see fuel left'}">
        <span class="fg-ico">${ICON.fuel}</span><span class="fg-bars" aria-hidden="true">${'<i></i>'.repeat(bars)}</span>
        <span class="fg-txt"><b>Fuel left</b><em>${fl.state === 'none' ? 'Add a fill-up' : 'Log your last fill-up'}</em></span></button>`;
    const on = fl.litres <= 0.05 ? 0 : Math.max(1, Math.round(fl.pct * bars));
    return `<button class="rw-fuel${fl.low ? ' low' : ''}" data-act="odo" aria-label="Fuel left about ${fl.litres.toFixed(1)} litres, about ${Math.round(fl.range)} km. Tap to update the odometer">
        <span class="fg-ico">${ICON.fuel}</span>
        <span class="fg-bars" aria-hidden="true">${Array.from({ length: bars }, (_, i) => `<i${i < on ? ' class="on"' : ''}></i>`).join('')}</span>
        <span class="fg-txt"><b>${fl.exact ? '' : '≈ '}${fl.litres.toFixed(1)} L</b><em>${fl.low ? 'Low fuel' : `${Math.round(fl.range / 5) * 5} km left`}</em></span></button>`;
}
/* Ride health as a rev-counter (Dec 2 2026, Bodhi picked "Tacho" with the ember ring's colours): 24 ticks on a 270° arc,
   lit ticks flow from RWB orange into the health colour (green ≥80%, amber ≥50%, red below), a soft glow, the % in the
   middle and one line saying what's up. On Home it's a link to My Ride. */
function healthTacho(rs, cls) {
    const pct = rs.pct, n = 24, on = pct == null ? 0 : Math.round(pct / 100 * n), end = pct == null ? '#7a6f68' : pct >= 80 ? '#7ad3a0' : pct >= 50 ? '#f2a33a' : '#ef5b4c';
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = rgb('#f0712f'), B = rgb(end);
    const mix = t => `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
    let ticks = '';
    for (let i = 0; i < n; i++) {
        const a = (-225 + i * 270 / (n - 1)) * Math.PI / 180, big = i % 6 === 0, r1 = 54, r2 = big ? 45 : 48;
        const c = i < on ? mix(on > 1 ? i / (on - 1) : 1) : null;
        ticks += `<line data-i="${i}" x1="${(59 + r1 * Math.cos(a)).toFixed(1)}" y1="${(59 + r1 * Math.sin(a)).toFixed(1)}" x2="${(59 + r2 * Math.cos(a)).toFixed(1)}" y2="${(59 + r2 * Math.sin(a)).toFixed(1)}"${c ? ` class="on" style="stroke:${c};color:${c}"` : ''} stroke-width="${big ? 3.4 : 2.6}"/>`;
    }
    const bad = rs.bad, warn = rs.warn, miss = rs.missing.length;
    const msg = pct == null ? 'Add parts' : bad.length === 1 ? (bad[0].w.task ? (bad[0].w.key === 'chain_lube' ? 'Lube the chain' : 'Clean ' + bad[0].w.name.replace(/ cleaning$/, '').toLowerCase()) : 'Replace ' + bad[0].w.name.toLowerCase()) : bad.length ? `${bad.length} due` : miss ? `${miss} to add` : warn.length ? `${warn.length} nearly due` : 'All good';
    const tag = cls === 'rw-tacho' ? 'a' : 'div';
    return `<${tag} class="tacho ${cls}"${tag === 'a' ? ' href="#ride"' : ''} style="--glow:${end}33" data-pct="${pct ?? 0}" data-on="${on}" aria-label="${pct == null ? 'Add parts to see ride health' : `Ride health ${pct}%. ${esc(msg)}`}">
        <svg viewBox="0 0 118 118" aria-hidden="true">${ticks}</svg>
        <span class="tc-v"><b>${pct == null ? '–' : `${pct}<small>%</small>`}</b><span>health</span></span><em style="color:${end}">${esc(msg)}</em></${tag}>`;
}
/* Home tacho revs once each time the rider comes to Home: ticks sweep up to the red line, fall back to the
   health value, the number counts up. One-shot (~1 s), so it's fine with the battery rules; skipped for reduced motion. */
let tachoRevved = false;
addEventListener('hashchange', () => { tachoRevved = false; });
function revTacho(el) {
    if (!el || tachoRevved) return; tachoRevved = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lines = [...el.querySelectorAll('line')], n = lines.length, on = Number(el.dataset.on), pct = Number(el.dataset.pct), b = el.querySelector('.tc-v b');
    const orig = lines.map(l => l.getAttribute('style')), num = b?.innerHTML, HOT = '#ff8a3d', DIM = 'rgba(255,255,255,.12)';
    /* two revs: up to the top, drop back, up again, then settle on the health value */
    const low = Math.round(n * .35), K = [[0, 0], [360, n], [600, low], [900, n], [1420, on]], END = K[K.length - 1][0];
    const ease = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    const at = t => { for (let j = 1; j < K.length; j++) if (t <= K[j][0]) { const [t1, a1] = K[j - 1], [t2, a2] = K[j]; return a1 + (a2 - a1) * ease((t - t1) / (t2 - t1)); } return on; };
    const go = () => { const t0 = performance.now(), UP = END, DOWN = 0;
        const step = now => { if (!el.isConnected) return; const t = now - t0;
            const c = at(t);
            lines.forEach((l, i) => { if (i < Math.round(c)) { const col = i < on ? orig[i]?.match(/stroke:([^;]+)/)?.[1] || HOT : HOT; l.setAttribute('style', `stroke:${col};color:${col}`); l.classList.add('on'); } else { l.setAttribute('style', `stroke:${DIM}`); l.classList.remove('on'); } });
            if (b && num && pct) b.innerHTML = `${Math.round(pct * Math.min(1, t / (UP + DOWN)))}<small>%</small>`;
            if (t < UP + DOWN) requestAnimationFrame(step);
            else { lines.forEach((l, i) => { if (orig[i]) { l.setAttribute('style', orig[i]); l.classList.add('on'); } else { l.removeAttribute('style'); l.classList.remove('on'); } }); if (b && num) b.innerHTML = num; } };
        requestAnimationFrame(step); };
    /* wait for the intro to finish so the rev is seen */
    const wait = (k = 0) => { const bt = document.getElementById('boot'); if (bt && !bt.dataset.out && k < 40) return setTimeout(() => wait(k + 1), 100); setTimeout(go, bt ? 350 : 120); };
    wait();
}
/* Home dial: swipe pages of parts; the dots follow */
function bindRideWidget() {
    revTacho($('.rw-tacho'));
    const car = $('#rw-car'), dots = app.querySelectorAll('.rw-dots i'); if (!car || !dots.length) return;
    car.addEventListener('scroll', () => { const k = Math.round(car.scrollLeft / car.clientWidth); dots.forEach((d, i) => d.classList.toggle('on', i === k)); }, { passive: true });
}

/* --- My Ride screen --- */
async function viewRide() {
    const [services, fuel, ride] = await Promise.all([load.services(), load.fuel(), load.ride(true), load.odoAuto()]);
    if (ride.parts === null) { app.innerHTML = top('My Ride') + `<div class="card empty"><b>My Ride isn't set up yet</b>An admin needs to run setup file 57 (my-ride.sql) in Supabase.</div>`; return; }
    const odo = latestOdo(services, fuel)?.km || 0, cur = curParts(ride.parts);
    const wear = WEAR.map(w => ({ w, p: cur.find(p => p.kind === 'wear' && p.part === w.key) }));
    const rst = rideState(ride.parts, odo), tracked = rst.tracked;
    const accs = cur.filter(p => p.kind === 'acc');
    const spent = (ride.parts || []).reduce((a, p) => a + Number(p.cost || 0), 0);
    const due = tracked.filter(x => x.s.lvl === 'bad' || x.s.lvl === 'warn').length;
    app.innerHTML = top('My Ride') + `
        <section class="cluster ride-hero">
            <div class="rw-top"><div class="grow"><b class="rw-name">${esc(rideTitle(ride))}</b><span class="rw-bike">${esc(state.me.bike || 'My bike')}${state.me.vrn ? ` · ${esc(state.me.vrn)}` : ''}</span></div>
                <button class="rw-btn" data-act="ride-name">Rename</button></div>
            <div class="rh-row">
                ${healthTacho(rst, 'rh-tacho')}
                <div class="rh-facts"><div><b class="num">${odo ? odo.toLocaleString('en-IN') : '–'}</b><span>km on the odometer</span></div>
                    <div><b>${tracked.length}</b><span>part${tracked.length === 1 ? '' : 's'} tracked${due ? ` · <em>${due} need${due === 1 ? 's' : ''} attention</em>` : ''}${rst.missing.length ? ` · <em>${rst.missing.length} basic${rst.missing.length === 1 ? '' : 's'} to add</em>` : ''}</span></div>
                    <div><b>${rs(spent)}</b><span>spent on parts and mods</span></div></div>
            </div>
        </section>
        ${rst.missing.length ? `<section class="section"><h2>Add these for 100% health</h2>
            <div class="group ride-list">${rst.missing.map(x => rlAdd(x.w, x.p, services)).join('')}</div></section>` : ''}
        <section class="section"><h2>Parts and cleaning</h2><p class="small muted" style="margin:-4px 0 10px">Life figures come from the TVS Ronin manual where it gives one, otherwise the brand's figures. Tap a part to set its brand, km and life.</p>
            <div class="group ride-list">${rst.items.filter(x => !x.skip && !rst.missing.includes(x)).sort((a, b) => (b.s?.known ? b.s.pc : -1) - (a.s?.known ? a.s.pc : -1)).map(({ w, p: p0, e, s: st }) => { const p = p0 || e;
                const sv = p && svcAfter(p, services);
                if (sv) return `<button class="rl-row warn rl-stale" data-part="${w.key}"><span class="rw-ico">${pIco(w.ico)}</span><span class="grow"><span class="rw-pn"><b>${w.name}</b><em>${esc([p.brand, p.spec].filter(Boolean).join(' · ') || 'Brand not set')}</em></span>
                    <span class="rl-sub"><b>Changed at your service on ${esc(fmtDayMonth(sv.service_date))} (${km(sv.odometer_km)})</b> · tap to update</span></span>${ICON.chev}</button>`;
                if (p) { return `<button class="rl-row ${st.lvl}" data-part="${w.key}"><span class="rw-ico">${pIco(w.ico)}</span><span class="grow"><span class="rw-pn"><b>${w.name}</b><em>${esc([p.brand, p.spec].filter(Boolean).join(' · ') || 'Brand not set')}</em></span>
                    ${st.known ? `<span class="rw-bar"><i style="--w:${Math.min(100, Math.round(st.pc * 100))}%;--p:${Math.max(.02, Math.min(1, st.pc)).toFixed(3)}"></i></span><span class="rl-sub">${st.lvl === 'bad' ? (w.task ? '<b>Due now</b> · ' : '<b>Past its life: replace soon</b> · ') : st.lvl === 'warn' ? '<b>Nearly due</b> · ' : ''}${esc(st.txt)}${st.left != null && st.left > 0 ? ` · ${km(st.left)} left` : ''}</span>` : '<span class="rl-sub">Add the km or date it was fitted to track it</span>'}</span>${ICON.chev}</button>`; }
                return rlAdd(w, null, services); }).join('')}</div></section>
        <section class="section"><h2>Accessories & mods</h2>
            <div class="group ride-list">${accs.map(p => `<button class="rl-row" data-acc="${p.id}"><span class="rw-ico">${pIco('star')}</span><span class="grow"><span class="rw-pn"><b>${esc(accName(p))}</b><em>${esc([p.brand, p.spec].filter(Boolean).join(' · '))}</em></span>
                <span class="rl-sub">${[p.installed_on ? 'Fitted ' + fmtDate(p.installed_on) : '', p.cost ? rs(p.cost) : ''].filter(Boolean).join(' · ') || 'Tap to add details'}</span></span>${ICON.chev}</button>`).join('')}
                <button class="rl-row add" data-act="acc-add"><span class="rw-ico">${pIco('wrench')}</span><span class="grow"><b>Add an accessory or mod</b><span class="rl-sub">Crash guard, top rack, exhaust, aux lights…</span></span><span class="rl-plus">+</span></button></div></section>`;
    actions = {};
    actions['ride-name'] = () => openSheet('Name your ride', `<form id="rnf"><label>Ride name<input name="n" maxlength="40" value="${esc(ride.name || '')}" placeholder="e.g. Black Pearl"></label><p class="small muted">Shows on your Home screen. Only you see it.</p><button class="btn block">Save</button></form>`, b => {
        b.querySelector('#rnf').onsubmit = e => { e.preventDefault(); busy(e.submitter, async () => { await api.saveRideName(e.target.n.value.trim()); state.ride = null; closeSheet(); toast('Saved'); render(); }); }; });
    actions['acc-add'] = () => openSheet('Add an accessory', `<div class="acc-pick">${ACCS.map(a => `<button class="chip" data-k="${a.key}">${esc(a.name)}</button>`).join('')}<button class="chip" data-k="custom">Something else…</button></div>`, b =>
        b.querySelectorAll('[data-k]').forEach(c => c.onclick = () => partSheet({ kind: 'acc', part: c.dataset.k, name: c.dataset.k === 'custom' ? '' : null }, odo, ride)));
    app.querySelectorAll('[data-part]').forEach(b => b.onclick = () => { const w = wearOf(b.dataset.part), p = cur.find(x => x.kind === 'wear' && x.part === w.key);
        const sv = p && svcAfter(p, services);
        if (sv) return partSheet({ kind: 'wear', part: w.key, brand: p.brand, spec: p.spec, installed_on: sv.service_date, installed_km: sv.odometer_km, life_km: p.life_km, life_days: p.life_days, cost: null }, odo, ride, sv, p);
        const hint = !p && fromLog(w, services);
        const im = !p && rst.items.find(x => x.w.key === w.key && x.e?.implied);
        if (im) return partSheet({ kind: 'wear', part: w.key, installed_on: im.e.installed_on, installed_km: im.e.installed_km, life_km: im.e.life_km, life_days: null, cost: null }, odo, ride);
        const lf = lifeFor(w.key, null, { air_filter: cur.find(x => x.kind === 'wear' && x.part === 'air_filter')?.brand, spark_plug: cur.find(x => x.kind === 'wear' && x.part === 'spark_plug')?.brand });
        partSheet(p || { kind: 'wear', part: w.key, life_km: lf.km, life_days: w.task ? null : lf.days, installed_km: hint ? hint.odometer_km : odo || null, installed_on: hint ? hint.service_date : todayISO(), cost: null }, odo, ride, !p && hint); });
    app.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => partSheet(cur.find(x => x.id === Number(b.dataset.acc)), odo, ride));
}
function rlAdd(w, p, services) {
    const hint = fromLog(w, services);
    const sub = p ? (w.task ? 'Add when it was last done' : 'Add the km or date it was fitted') : hint ? `In your service log at ${km(hint.odometer_km)} · tap to track` : w.task ? 'When was it last done? Tap to add' : 'Not tracked · tap to add';
    return `<button class="rl-row add" data-part="${w.key}"><span class="rw-ico">${pIco(w.ico)}</span><span class="grow"><span class="rw-pn"><b>${w.name}</b></span><span class="rl-sub">${sub}</span></span><span class="rl-plus">+</span></button>`;
}
/* add / edit one part; "Replaced it" keeps the old one as history and starts a fresh one */
/* swap: the part on the bike before fromHint's service (it's retired there when this one is saved) */
function partSheet(p, odo, ride, fromHint = null, swap = null) {
    const w = p.kind === 'wear' ? wearOf(p.part) : null, isNew = !p.id;
    const hist = (ride.parts || []).filter(x => x.retired_on && x.part === p.part && x.kind === p.kind).sort((a, b) => (b.retired_on || '').localeCompare(a.retired_on || ''));
    const title = w ? w.name : p.part === 'custom' ? (p.name || 'Accessory') : accName(p);
    openSheet(title, `<form id="ptf">
        ${fromHint ? `<p class="small banner-lite">Filled in from your service log (${fmtDate(fromHint.service_date)}, ${km(fromHint.odometer_km)}). Check and save.</p>` : ''}
        ${p.kind === 'acc' && p.part === 'custom' ? `<label>What is it?<input name="name" maxlength="60" required value="${esc(p.name || '')}" placeholder="e.g. Fog lamp switch"></label>` : ''}
        ${w?.task && !w.brands.length ? '' : (() => { const list = w?.brands || ACC_BRANDS, cur = p.brand || '', known = !cur || list.includes(cur);
            return `<label>Brand<select name="brand_pick"><option value="">Choose…</option>${list.map(b => `<option${b === cur ? ' selected' : ''}>${esc(b)}</option>`).join('')}<option value="__other"${known ? '' : ' selected'}>Other (type the name)</option></select></label>
            <label class="pt-other"${known ? ' hidden' : ''}>Brand name<input name="brand_other" maxlength="60" value="${known ? '' : esc(cur)}" placeholder="Type the brand and model"></label>`; })()}
        ${w?.task && !w.brands.length ? '' : `<label>${w ? 'Grade / size / type' : 'Model'}<input name="spec" maxlength="60" value="${esc(p.spec || '')}" placeholder="${w ? esc(w.spec || '') : 'Model or variant'}"></label>`}
        <div class="row2"><label>${w?.task ? 'Last done on' : 'Fitted on'}<input type="date" name="installed_on" value="${esc(p.installed_on || '')}" max="${todayISO()}"></label>
            <label>At odometer (km)<input type="number" inputmode="numeric" name="installed_km" min="0" value="${p.installed_km ?? ''}" placeholder="${odo || ''}"></label></div>
        <label>Cost (₹)<input type="number" inputmode="decimal" name="cost" min="0" value="${p.cost ?? ''}" placeholder="optional"></label>
        ${w ? `<div class="row2"><label>${w.task ? 'Every (km)' : 'Expected life (km)'}<input type="number" inputmode="numeric" name="life_km" min="0" value="${p.life_km ?? ''}" placeholder="${w.km ?? ''}"></label>
            <label>or months<input type="number" inputmode="numeric" name="life_m" min="0" value="${p.life_days ? Math.round(p.life_days / 30) : ''}" placeholder="${w.days ? Math.round(w.days / 30) : ''}"></label></div>
            <p class="small muted" style="margin-top:-6px">${esc(w.src)}${w.km ? ` (${km(w.km)}${w.days ? ` or ${Math.round(w.days / 30)} months` : ''})` : w.days ? ` (${Math.round(w.days / 30)} months)` : ''}. Whichever comes first counts.</p>` : ''}
        <label>Notes<textarea name="notes" maxlength="1000" rows="2" placeholder="Where you bought it, warranty, anything useful">${esc(p.notes || '')}</textarea></label>
        <button class="btn block">${isNew ? 'Save' : 'Save changes'}</button>
        ${!isNew && w ? `<button type="button" class="btn ghost block" data-x="replaced" style="margin-top:8px">${w.task ? 'I did it today' : 'I replaced it: start a new one'}</button>` : ''}
        ${!isNew ? `<button type="button" class="btn ghost block danger" data-x="del" style="margin-top:8px">Remove</button>` : ''}
        ${hist.length ? `<details class="pt-hist"><summary class="small">Earlier ${w ? w.name.toLowerCase() : 'ones'} (${hist.length})</summary>${hist.map(h => `<p class="small"><b>${esc([h.brand, h.spec].filter(Boolean).join(' · ') || title)}</b> · ${h.installed_km != null && h.retired_km != null ? km(h.retired_km - h.installed_km) + ' ridden' : ''}${h.retired_on ? ` · replaced ${fmtDate(h.retired_on)}` : ''}${h.cost ? ` · ${rs(h.cost)}` : ''}</p>`).join('')}</details>` : ''}
    </form>`, b => {
        const f = b.querySelector('#ptf');
        if (f.brand_pick) f.brand_pick.onchange = () => { const o = f.querySelector('.pt-other'); o.hidden = f.brand_pick.value !== '__other'; if (!o.hidden) f.brand_other.focus(); };
        const read = () => { const d = Object.fromEntries(new FormData(f)); const num = v => v === '' || v == null ? null : Number(v);
            const brand = d.brand_pick === '__other' ? (d.brand_other || '').trim() : d.brand_pick || '';
            return { ...(p.id ? { id: p.id } : {}), kind: p.kind, part: p.part, name: p.part === 'custom' ? (d.name || '').trim() || null : null, brand: brand || null, spec: (d.spec || '').trim() || null,
                installed_on: d.installed_on || null, installed_km: num(d.installed_km), cost: num(d.cost), notes: (d.notes || '').trim() || null,
                ...(() => { if (!w) return { life_km: null, life_days: null }; const lk = num(d.life_km), lm = num(d.life_m);
                    return lk == null && lm == null ? (w.task ? { life_km: null, life_days: null } : { life_km: w.km, life_days: w.days }) : { life_km: lk, life_days: lm != null ? lm * 30 : null }; })() }; };
        const done = msg => { state.ride = null; closeSheet(); toast(msg); render(); };
        f.onsubmit = e => { e.preventDefault(); const r = read(); if (r.installed_km != null && odo && r.installed_km > odo + 50) return toast(`That's more than your odometer (${km(odo)}). Update the odometer on Home first.`, true);
            busy(e.submitter, async () => {
                if (swap) await api.saveRidePart({ id: swap.id, retired_on: fromHint.service_date, retired_km: fromHint.odometer_km });
                await api.saveRidePart(r); done('Saved'); }); };
        f.querySelector('[data-x=replaced]')?.addEventListener('click', e => busy(e.target, async () => {
            await api.saveRidePart({ id: p.id, retired_on: todayISO(), retired_km: odo || null });
            await api.saveRidePart({ kind: p.kind, part: p.part, brand: p.brand, spec: p.spec, installed_on: todayISO(), installed_km: odo || null, life_km: p.life_km, life_days: p.life_days });
            state.ride = null; closeSheet(); toast(`New ${title.toLowerCase()} started at ${km(odo)}. Edit it to add the brand and cost.`); render(); }));
        f.querySelector('[data-x=del]')?.addEventListener('click', async e => { if (await confirmBox(`Remove ${title}?`)) busy(e.target, async () => { await api.deleteRidePart(p.id); done('Removed'); }); });
    });
}

/* posts without a page of their own (announcements, blood requests…) open in a window with the full message */
const NEWS_MAP = new Map();
/* Alerts hidden on this phone (swipe left, or Clear). Important ones ask first. */
const IMPORTANT = n => n.kind === 'announcement' || n.kind === 'event';   /* admin announcements and events */
const hiddenNews = () => { try { return new Set(JSON.parse(localStorage.getItem('rwb-news-hidden') || '[]')); } catch { return new Set(); } };
const hideNews = ids => { const h = hiddenNews(); ids.forEach(id => h.add(Number(id))); try { localStorage.setItem('rwb-news-hidden', JSON.stringify([...h].slice(-400))); } catch { /* ignore */ } };
const unhideNews = id => { const h = hiddenNews(); h.delete(Number(id)); try { localStorage.setItem('rwb-news-hidden', JSON.stringify([...h])); } catch { /* ignore */ } };
/* what this phone shows: not hidden, and (important, or newer than the last Clear) */
function visibleNews(list) {
    let clearedAt = 0; try { clearedAt = Number(localStorage.getItem('rwb-feed-cleared') || 0); } catch { /* ignore */ }
    const h = hiddenNews();
    return list.filter(n => !h.has(Number(n.id)) && (IMPORTANT(n) || n.id > clearedAt));
}
function onlyTeamSheet(n) {
    openSheet('Important alert', `<p style="margin-bottom:6px"><b>${esc(n.title)}</b></p><p class="small muted" style="margin-bottom:14px">Only RWB admins and coordinators can remove important alerts (announcements and events). It will go away once an admin removes it or the event is over.</p>
        <button class="btn block" data-x="ok">OK</button>`, body => { body.querySelector('[data-x=ok]').onclick = () => closeSheet(); });
}
function askHideImportant(n, yes0, no0) {
    let done = false; const yes = () => { if (!done) { done = true; yes0(); } }, no = () => { if (!done) { done = true; no0(); } };
    openSheet('Hide this alert?', `<p style="margin-bottom:6px"><b>${esc(n.title)}</b></p><p class="small muted" style="margin-bottom:14px">This is an important ${n.kind === 'event' ? 'event' : 'announcement from the RWB admins'}. It will be hidden on this phone only; it stays for other members.</p>
        <button class="btn danger block" data-x="hide">Yes, hide it</button><button class="btn ghost block" data-x="keep" style="margin-top:8px">Keep it</button>`, body => {
        body.querySelector('[data-x=hide]').onclick = () => { closeSheet(); yes(); };
        body.querySelector('[data-x=keep]').onclick = () => { closeSheet(); no(); };
    });
    /* closing the sheet any other way keeps it */
    const sh = $('#sheet'); if (sh) sh.addEventListener('close', () => no(), { once: true });
}
/* swipe a row to the left to hide it */
function swipeToDismiss(root, after) {
    root.querySelectorAll('[data-swipe]').forEach(el => {
        let x0 = 0, y0 = 0, dx = 0, drag = false, locked = false, pid = null;
        const reset = () => { el.style.transition = 'transform .2s, opacity .2s'; el.style.transform = ''; el.style.opacity = ''; };
        const gone = () => {
            const id = el.dataset.swipe, h = el.offsetHeight;
            el.style.transition = 'transform .2s, opacity .2s'; el.style.transform = `translateX(${dx > 0 ? 110 : -110}%)`; el.style.opacity = '0';
            setTimeout(() => { el.style.transition = 'height .2s, padding .2s, margin .2s'; el.style.height = h + 'px'; el.style.overflow = 'hidden';
                requestAnimationFrame(() => { el.style.height = '0px'; el.style.paddingTop = '0'; el.style.paddingBottom = '0'; el.style.marginTop = '0'; el.style.marginBottom = '0'; }); }, 180);
            setTimeout(() => { hideNews([id]); el.remove(); after?.(); toast('Hidden', false, 'Undo', () => { unhideNews(id); render(); }); }, 420);
        };
        el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button !== 0) return; x0 = e.clientX; y0 = e.clientY; dx = 0; drag = true; locked = false; pid = e.pointerId; el.style.transition = ''; });
        el.addEventListener('pointermove', e => {
            if (!drag) return;
            const mx = e.clientX - x0, my = e.clientY - y0;
            if (!locked) { if (Math.abs(mx) < 10 && Math.abs(my) < 10) return; if (Math.abs(my) > Math.abs(mx)) { drag = false; return; } locked = true; try { el.setPointerCapture(pid); } catch { /* ignore */ } el.classList.add('swiping'); }
            dx = mx; el.style.transform = `translateX(${dx}px)`; el.style.opacity = String(1 - Math.min(.55, Math.abs(dx) / el.offsetWidth));
        });
        const end = () => {
            if (!drag) return; drag = false; if (!locked) return;
            el.classList.remove('swiping'); el.dataset.swiped = '1'; setTimeout(() => delete el.dataset.swiped, 400);
            if (Math.abs(dx) < el.offsetWidth * 0.33) return reset();
            const n = NEWS_MAP.get(String(el.dataset.swipe));
            if (n && IMPORTANT(n) && !isMod() && !isFam()) { reset(); onlyTeamSheet(n); }   /* members can't remove announcements or events */
            else if (n && IMPORTANT(n)) { el.style.transform = `translateX(${Math.sign(dx) * el.offsetWidth * 0.33}px)`; askHideImportant(n, gone, reset); } else gone();
        };
        el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
        el.addEventListener('click', e => { if (el.dataset.swiped) { e.preventDefault(); e.stopPropagation(); } }, true);
    });
}
/* "Clear": routine updates only; admin announcements and events stay (swipe them away one by one) */
function clearNews(list) {
    if (isFam()) {
        const all = visibleNews(list); if (!all.length) return;
        openSheet('Clear notifications?', `<p class="small muted" style="margin-bottom:14px">All ${all.length} notification${all.length > 1 ? 's' : ''} will be hidden on this phone. You can't bring them back.</p>
            <button class="btn danger block" data-x="yes">Yes, clear all</button><button class="btn ghost block" data-x="no" style="margin-top:8px">Cancel</button>`, body => {
            body.querySelector('[data-x=no]').onclick = () => closeSheet();
            body.querySelector('[data-x=yes]').onclick = () => { hideNews(all.map(n => n.id)); closeSheet(); render(); toast('Cleared'); };
        });
        return;
    }
    const routine = visibleNews(list).filter(n => !IMPORTANT(n));
    try { localStorage.setItem('rwb-feed-cleared', String(Math.max(0, ...list.map(n => n.id)))); } catch { /* ignore */ }
    hideNews(routine.map(n => n.id));
    render(); toast(routine.length ? 'Cleared. Announcements and events stay.' : (isMod() ? 'Only announcements and events left. Swipe one to hide it.' : 'Only announcements and events left. Admins remove these.'));
}
const linkifyNews = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    .replace(/(?<![\w/])((?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5})(?!\d)/g, m => { const d = m.replace(/\D/g, '').slice(-10); return `<a href="tel:+91${d}">${m}</a> <a class="wa-mini" href="${waTo(d)}" target="_blank" rel="noopener" aria-label="WhatsApp ${d}">WhatsApp</a>`; });
/* tapping a notification always opens it in full first (Bodhi, Nov 29 2026: long ones were cut off, and some screens, like an email
   change, don't show the details anywhere else); "Open" then goes to its screen */
function newsSheet(n) {
    const go = n.url && n.url.startsWith('#') && !/^#(news|home)?$/.test(n.url);
    openSheet(n.title, `<p class="small muted" style="margin-bottom:12px"><span class="inl-ico">${KIND_ICON[n.kind] || ICON.mega}</span> ${timeAgo(n.created_at)}${n.audience === 'admins' ? ' · admins only' : n.audience === 'moderators' ? ' · team only' : ''}</p>
        <div class="news-full">${n.body ? linkifyNews(n.body) : '<span class="muted">No details.</span>'}</div>
        ${go ? '<button class="btn primary block" data-x="go" style="margin-top:16px">Open</button>' : ''}<button class="btn ghost block" data-x="share" style="margin-top:${go ? 10 : 16}px">Share on WhatsApp</button>`, body => {
        const g = body.querySelector('[data-x=go]'); if (g) g.onclick = () => { closeSheet(); location.hash = n.url; };
        body.querySelector('[data-x=share]').onclick = () => openWA(waShare(`📣 *${n.title}*${n.body ? '\n\n' + n.body : ''}\n\n– RWB App: ${getLink()}`));
    });
}
function newsRow(n, del = false, compact = false) {
    NEWS_MAP.set(String(n.id), n);
    const sw = ` data-swipe="${n.id}"`;
    const href = n.url && n.url.startsWith('#') ? n.url : '#news';
    const hello = n.kind === 'member' && /say hello to (.+?)!?$/i.exec(n.body || '');
    if (hello && !del) return newsRow({ ...n, kind: 'member' }, true, compact).replace('<a class="news-row', `<a data-act="hello" data-name="${esc(hello[1])}" class="news-row`).replace(/<button class="icon-btn del"[^]*?<\/button>/, ICON.chev);
    const openAttr = ` data-act="news-open" data-nid="${n.id}"`;
    if (compact) return `<a class="news-row mini ${n.kind}" href="${esc(href)}"${openAttr}${sw}><span class="news-ico" aria-hidden="true">${KIND_ICON[n.kind] || ICON.mega}</span>
        <span class="grow"><b>${esc(n.title)}</b><span class="news-line">${n.body ? esc(n.body) + ' · ' : ''}${shortAgo(n.created_at)}${n.audience === 'admins' ? ' · admins' : n.audience === 'moderators' ? ' · team' : ''}</span></span>${ICON.chev}</a>`;
    return `<a class="news-row ${n.kind}" href="${esc(href)}"${openAttr}${sw}><span class="news-ico" aria-hidden="true">${KIND_ICON[n.kind] || ICON.mega}</span>
        <span class="grow"><b>${esc(n.title)}</b>${n.body ? `<span class="news-body">${esc(n.body)}</span>` : ''}<span class="small muted">${timeAgo(n.created_at)}${n.audience === 'admins' ? ', admins only' : n.audience === 'moderators' ? ', team only' : ''}</span></span>
        ${del ? `<button class="icon-btn del" data-act="del-news" data-id="${n.id}" aria-label="Delete">✕</button>` : ICON.chev}</a>`;
}

/* What a member still needs to fill in (shown on Home until done) */
/* agreed to the current version of the Terms? (the version is known once setup file 36 is run) */
const TNC_VERSION = window.RWB_TNC?.version || '';
const tncOk = m => m.tnc_agreed === true && (!('tnc_version' in m) || !TNC_VERSION || m.tnc_version === TNC_VERSION);
function missingOf(m) {
    const out = [];
    if ('tnc_agreed' in m && !tncOk(m)) out.push('rules');   /* known once setup file 30 is run */
    if (!m.emergency_phone) out.push('emergency contact');
    if (!m.blood_group) out.push('blood group');
    if (!m.dob) out.push('date of birth');
    if (!m.vrn) out.push('VRN');
    if (!m.locality) out.push('locality');
    if (!m.hideout) out.push('permanent hideout');
    return out;
}
function profileTodo(m) {
    const miss = missingOf(m || {}); if (!miss.length) return '';
    const rules = miss.includes('rules'), rest = miss.filter(x => x !== 'rules');
    return `<a class="banner todo" href="#me"><span class="b-ico">${rules ? ICON.terms : ICON.profile}</span><span class="grow"><b>${rules ? 'Please agree to the RWB Terms & Conditions' : 'Complete your profile'}</b><span class="small muted">${rules && rest.length ? 'And add your ' + rest.join(', ') : rules ? 'Me → Terms & Conditions → Read & agree' : 'Add your ' + rest.join(', ')}</span></span>${ICON.chev}</a>`;
}
async function viewHome() {
    const [services, fuel, , listings, docs, evd, ride] = await Promise.all([load.services(), load.fuel(), load.news().catch(() => []) /* for the bell's dot */, load.homeListings().catch(() => []), load.docs(), loadEvents().catch(() => null), load.ride().catch(() => ({ parts: null, name: '' })), load.odoAuto()]);
    const nextEvt = evd ? evd.events.filter(e => e.status === 'live' && !evtPast(e) && new Date(e.starts_at) - Date.now() < 14 * 864e5)[0] : null;
    const docWarn = docs.map(d => ({ d, st: docStatus(d) })).filter(x => x.st.level === 'bad' || x.st.level === 'warn').sort((a, b) => a.st.days - b.st.days)[0];
    syncKmpl(fuel); whenIdle(() => syncReminders(services, fuel, ride));
    /* Fresh on MotoMart: the 4 latest Pre-owned posts first, then RWB Merch, then the other Pre-owned posts,
       then new accessories (the list already comes newest first) */
    const live = listings.filter(l => l.status === 'live'), ofKind = k => live.filter(l => kindOf(l) === k);
    const pre = ofKind('used');
    const fresh = [...pre.slice(0, 4), ...ofKind('merch'), ...pre.slice(4), ...ofKind('new')].slice(0, 10);
    firstNotifAsk();
    let pushAsk = false; try { pushAsk = NATIVE ? !localStorage.getItem(FCM_KEY) && !localStorage.getItem('rwb-push-dismissed') : pushSupported() && Notification.permission === 'default' && !localStorage.getItem('rwb-push-dismissed'); } catch { /* ignore */ }
    app.innerHTML = top(`Hi, ${firstName(state.me)}`) + `
        ${rideWidget(services, fuel, ride)}
        ${otherBikes(fuel)}
        <nav class="quick" aria-label="Quick actions">
            <button data-act="add-fuel"><span>${ICON.fuel}</span>Add fuel</button>
            <button data-act="add-service"><span>${ICON.wrench}</span>Log service</button>
            <button data-act="fam" class="fam-q" aria-label="RWB FAM: invite your family"><span>${FAM_ICON}</span>FAM</button>
            <button data-act="sell"><span>${ICON.cart}</span>Sell gear</button>
            <a href="#docs" aria-label="Documents${docsAlert() ? ' (something needs renewing)' : ''}"><span>${DOC_ICON}${docsAlert() ? '<i class="dot dot-red"></i>' : ''}</span>Documents</a>
        </nav>
        ${homeChecks()}
        ${isAdmin() ? `<section class="admin-dock" aria-label="Admin">
            <div class="ad-head"><b>${ICON.shield} Admin</b><span class="small muted" id="ad-sum"></span><a href="#admin" data-adtab="requests" class="ad-all">Open ›</a></div>
            <div class="ad-grid">
                <a href="#admin" data-adtab="requests"><span class="ad-ico">${ICON.approve}</span>Approvals<i class="ad-n" id="ad-req" hidden></i></a>
                <a href="#admin" data-adtab="members"><span class="ad-ico">${ICON.members}</span>Members</a>
                <a href="#admin" data-adtab="motomart"><span class="ad-ico">${ICON.cart}</span>MotoMart<i class="ad-n" id="ad-mm" hidden></i></a>
                <a href="#admin" data-adtab="ai"><span class="ad-ico">${ICON.pookie}</span>Pookie<i class="ad-n" id="ad-ai" hidden></i></a>
                <a href="#admin" data-adtab="bdays"><span class="ad-ico">${ICON.cake}</span>Birthdays</a>
            </div><a class="ad-dupes" href="#admin" data-adtab="dupes" id="ad-dupes" hidden></a></section>` : isMod() ? `<section class="admin-dock coord-dock" aria-label="Coordinator">
            <div class="ad-head"><b>${ICON.shield} Coordinator</b><span class="small muted" id="ad-sum"></span><a href="#admin" data-adtab="motomart" class="ad-all">Open ›</a></div>
            <div class="ad-grid">
                <a href="#admin" data-adtab="motomart"><span class="ad-ico">${ICON.cart}</span>MotoMart<i class="ad-n" id="ad-mm" hidden></i></a>
                <a href="#admin" data-adtab="ai"><span class="ad-ico">${ICON.pookie}</span>Pookie<i class="ad-n" id="ad-ai" hidden></i></a>
                <a href="#admin" data-adtab="reports"><span class="ad-ico">${ICON.alert}</span>Reports<i class="ad-n" id="ad-rep" hidden></i></a>
                <a href="#admin" data-adtab="guides"><span class="ad-ico">${ICON.help}</span>Guides</a>
            </div></section>` : ''}
        ${profileTodo(state.me)}
        ${docWarn ? `<a class="banner doc-warn ${docWarn.st.level}" href="#docs"><span class="b-ico">${ICON.file}</span><span class="grow"><b>${esc(docName(docWarn.d))}</b> ${docWarn.st.days < 0 ? `expired on ${fmtDate(docWarn.d.expiry_date)}` : docWarn.st.days === 0 ? 'expires today' : `expires in ${docWarn.st.days} day${docWarn.st.days === 1 ? '' : 's'}`}. Renew it and update My documents.</span>${ICON.chev}</a>` : ''}
        ${nextEvt ? `<div class="home-evt">${eventCard(nextEvt, evd)}</div>` : ''}
        ${pushAsk ? `<div class="banner"><span class="b-ico">${ICON.bell}</span><span class="grow">${isMod() ? 'Get birthdays, MotoMart posts and ride news as notifications' : 'Get ride news, events and MotoMart posts as notifications'}</span><button class="btn sm" data-act="push-on">Turn on</button><button class="icon-btn" data-act="push-later" aria-label="Not now">✕</button></div>` : ''}
        <section class="section"><h2>Fresh on MotoMart <a href="#motomart">See all</a></h2>
            ${fresh.length ? `<div class="strip">${fresh.map(listingCard).join('')}</div>` : `<a class="group-row-card" href="#motomart"><span class="g-ico">${ICON.tag}</span><span class="grow"><b>Nothing for sale yet</b><span class="small muted">Selling old gear? Post it here for fellow riders.</span></span>${ICON.chev}</a>`}</section>
        ${galSection()}
        <section class="section"><h2>Explore</h2><div class="group">
            <a href="#teach"><span class="g-ico">${ICON.book}</span><span class="grow"><b>Teach Pookie</b><span class="small muted" id="teach-sub">Answer Pookie's Ronin questions, earn XP and help every rider</span></span>${ICON.chev}</a>
            <a href="#guides/maint"><span class="g-ico">${ICON.book}</span><span class="grow"><b>Maintenance guides</b><span class="small muted">Short videos, PDFs and pictures from the RWB team</span></span>${ICON.chev}</a>
            <a href="#motomart/new"><span class="g-ico">${ICON.helmet}</span><span class="grow"><b>Accessories</b><span class="small muted">Picked by the RWB team, in MotoMart</span></span>${ICON.chev}</a>
            <a href="https://roninwb.in" target="_blank" rel="noopener"><span class="g-ico">${ICON.globe}</span><span class="grow"><b>roninwb.in</b><span class="small muted">Rides, events, gallery and the team</span></span>${ICON.out}</a>
        </div></section>`;
    bindRideWidget(); teachUrgent('#teach-sub'); watchPreviews(app); bindHomeGallery(navN);
    actions = {
        evt: el => location.hash = '#events/' + el.dataset.id,
        'push-on': b => busy(b, async () => { await enablePush(); toast('Notifications are on'); render(); }),
        'push-later': () => { try { localStorage.setItem('rwb-push-dismissed', '1'); } catch { /* ignore */ } render(); },
        sell: () => listingForm(),
        listing: el => location.hash = '#motomart/' + el.dataset.id
    };
    if (isMod() && !isAdmin()) coordDock(listings);
    if (isAdmin()) {
        app.querySelectorAll('[data-adtab]').forEach(a => a.addEventListener('click', () => { state.adminTab = a.dataset.adtab; }));
        api.admin.dupes().then(g => { state.dupes = g; const a = $('#ad-dupes'); if (!a || !g.length) return;
            a.innerHTML = `<span class="b-ico">${ICON.alert}</span><span class="grow"><b>${g.length} possible duplicate${g.length > 1 ? 's' : ''}</b> in the sheet · you choose which entry stays</span>${ICON.chev}`; a.hidden = false;
            app.querySelector('.admin-dock')?.classList.add('busy'); }).catch(() => {});
        api.admin.waTodo().then(l => { const c = $('#wa-count'); if (c && l.length) c.textContent = ` (${l.length})`; }).catch(() => {});
        /* Pookie answers waiting for approval: a count on the Pookie tile, part of "N waiting for you" */
        Promise.all([api.admin.stats(), (api.admin.pookiePending?.() || Promise.resolve(0)).catch(() => 0)]).then(([s, ai]) => {
            const mm = listings.filter(l => l.status === 'pending').length, set = (id, n) => { const el = $('#' + id); if (el) { el.textContent = n; el.hidden = !n; } };
            set('ad-req', s.pending); set('ad-mm', mm); set('ad-ai', ai);
            const all = (s.pending || 0) + mm + (ai || 0), sum = $('#ad-sum'); if (sum) sum.textContent = all ? `${all} waiting for you` : `${s.members} members · all clear`;
            const dock = app.querySelector('.admin-dock'); if (dock) dock.classList.toggle('busy', !!(all || state.dupes?.length));
        }).catch(() => {});
    }
}

/* =================== RWB Gallery (Nov 2026): the same photos as roninwb.in's gallery ===================
   Only members and RWB FAM get the full list (a "view" pass, file 81); the website and everyone else get 30 a day.
   The list comes from the RWB Gallery Apps Script (SITE.GALLERY_SCRIPT_URL in js/data.js, source tools/gallery.gs) and the
   photos from Google (lh3.googleusercontent.com), so the gallery never touches Supabase (no egress, no storage).
   The list is kept on the phone (GAL_KEY) and shown at once; a fresh copy is asked for at most every 12 hours.
   Photos are asked for as small WebP copies: ~420 px tall in the strip, 400 px wide in the grid, 1080 px (phones) or 1600 px in the viewer;
   sw.js keeps them on the phone (rwb-gal-img-v1 / rwb-gal-big-v1), so the second look is instant and works offline.
   Admins and coordinators add and delete photos (when SITE.GALLERY_EDIT is on): the app gets a one-time pass from
   Supabase (gallery_ticket, file 80, a few bytes) and sends the photo straight to the script, which saves it in Drive.
   No saving: photos can't be long-pressed, dragged or right-clicked, and in the Android app (build 25+) screenshots and
   screen recording are blocked while gallery photos are on screen (RwbTrack.secure → FLAG_SECURE). */
const GAL_KEY = 'rwb-app-gal-v2', GAL_TTL = 12 * 36e5, GAL_STRIP = 16, GAL_PAGE = 60;
/* the sharp viewer copy: 1080 px wide is pin-sharp on any phone (~250 KB, half of 1600 px); tablets/computers get 1600 */
const GAL_BIG = (innerWidth * (devicePixelRatio || 1)) <= 1240 ? 'w1080-rw' : 'w1600-rw';
const galSized = (u, spec) => /^https:\/\/lh3\.googleusercontent\.com\/d\/[\w-]+$/.test(u) ? `${u}=${spec}` : u;
const galId = it => it.id || (it.url.match(/\/d\/([\w-]{10,})/) || [])[1] || '';
const galCanEdit = () => isMod() && !isFam() && (!!SITE.GALLERY_EDIT || api.demo);
const galSaved = () => { try { const s = JSON.parse(localStorage.getItem(GAL_KEY)); return s?.list?.length ? s : null; } catch { return null; } };
const galKeep = () => { try { localStorage.setItem(GAL_KEY, JSON.stringify({ t: Date.now(), list: state.gal.filter(x => !x.local) })); } catch { /* full */ } };
let galJob = null;
function galFetch() {
    if (!SITE.GALLERY_SCRIPT_URL) return Promise.resolve(galSaved()?.list || []);
    /* the full list needs a one-time "view" pass (members and RWB FAM, file 81); without one the script gives only
       the public pick of 30, which never replaces a bigger saved list */
    return galJob ??= (api.demo ? Promise.resolve('') : api.galleryTicket('view').catch(() => ''))
        .then(pass => fetch(SITE.GALLERY_SCRIPT_URL + (pass ? '?pass=' + encodeURIComponent(pass) : '')))
        .then(r => r.json()).then(a => {
        const full = !!a?.full, raw = full ? a.list : a;
        const list = (Array.isArray(raw) ? raw : []).filter(im => /^https:\/\//.test(im?.url || '')).map(({ url, label, id }) => ({ url, label: label || '', ...(id ? { id } : {}) }));
        if (!list.length) throw 0;   /* an empty answer never replaces a saved list */
        const had = state.gal?.length || galSaved()?.list?.length || 0;
        if (!full && list.length < had) throw 0;
        state.gal = list; galKeep(); return list;
    }).catch(() => state.gal || galSaved()?.list || []).finally(() => { galJob = null; });
}
/* cache-first: the saved list now (refreshed quietly in the background when it's old), else wait for the first download */
function loadGal() {
    if (state.gal?.length) return Promise.resolve(state.gal);
    const s = galSaved();
    if (s) { state.gal = s.list; if (Date.now() - (s.t || 0) > GAL_TTL) whenIdle(galFetch); return Promise.resolve(s.list); }
    return galFetch();
}
const galShuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* screenshots: Android blocks them while any gallery photo is on screen (the strip in view, the Gallery screen, the viewer) */
const galSec = new Set(); let galSecOn = false;
function galSecure(key, on) {
    if (on) galSec.add(key); else galSec.delete(key);
    const want = galSec.size > 0; if (want === galSecOn) return; galSecOn = want;
    RwbTrack()?.secure?.({ on: want }).catch(() => {});   /* older app builds don't have it: nothing happens */
}
addEventListener('hashchange', () => { if (!location.hash.startsWith('#gallery')) galSecure('screen', false); });
addEventListener('hashchange', () => { if (!location.hash.startsWith('#crew')) delete state.boardPer; });   /* Warriorboards open on Month every visit */

/* Home (members and RWB FAM): one slow rolling strip of 16 random photos (a fresh pick each time the app opens).
   It can be swiped, sleeps when off screen or when the app is in the background, and pauses while the page scrolls. */
const galSection = () => `<section class="section gal-home" id="home-gal"><h2>RWB Gallery <a href="#gallery">See all</a></h2><div class="gal-mq" aria-label="RWB ride photos"><div class="gal-strip"><div class="gal-skel" aria-hidden="true"><i></i><i></i><i></i></div></div></div></section>`;
async function bindHomeGallery(n) {
    const list = await loadGal().catch(() => []);
    const box = $('#home-gal'); if (!stillHere(n) || !box) return;
    if (!list.length) { box.remove(); return; }
    if (!state.galPick || state.galPick.some(i => !list[i])) state.galPick = galShuffle(list.map((_, i) => i)).slice(0, GAL_STRIP);
    const view = box.querySelector('.gal-mq');
    view.querySelector('.gal-strip').innerHTML = state.galPick.map((i, k) => `<button class="gal-tile" data-gi="${i}" aria-label="Open photo ${k + 1}"><img src="${esc(galSized(list[i].url, 'h420-rw'))}" alt="" ${k < 3 ? '' : 'loading="lazy"'} decoding="async" draggable="false" referrerpolicy="no-referrer" onload="this.classList.add('in')"></button>`).join('');
    galRoll(view, i => galViewer(list, i));
}
function galRoll(view, onOpen) {
    const strip = view.querySelector('.gal-strip'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const n = strip.children.length;
    [...strip.children].forEach(k => { const d = k.cloneNode(true); d.setAttribute('aria-hidden', 'true'); d.tabIndex = -1; strip.append(d); });   /* a second copy so it loops without a gap */
    const m = { x: 0, cur: 0, v: 0, period: 0, held: false, seen: false, raf: 0, last: 0, dragged: false };
    const SPEED = -20, root = document.documentElement;
    const measure = () => { m.period = strip.children[n] ? strip.children[n].offsetLeft - strip.children[0].offsetLeft : 0; };
    const wrap = () => { if (m.period) { m.x %= m.period; if (m.x > 0) m.x -= m.period; } };
    const place = () => { strip.style.transform = `translate3d(${m.x.toFixed(1)}px,0,0)`; };
    /* battery: ~30 steps a second (not the screen's 60–120), and it rolls to a stop when the rider is idle (html.calm) */
    function frame(now) {
        if (!view.isConnected) { m.raf = 0; return; }
        if (!m.held && !m.v && now - m.last < 30) { m.raf = m.seen && !document.hidden ? requestAnimationFrame(frame) : 0; return; }
        const dt = Math.min(now - m.last, 64) / 1000; m.last = now;
        const calm = root.classList.contains('calm');
        const target = m.held || still || calm || root.classList.contains('scrolling') || gdLayer ? 0 : SPEED;
        m.cur += (target - m.cur) * (1 - Math.exp(-dt * 2.6));
        if (!m.held) { m.x += (m.cur + m.v) * dt; m.v *= Math.exp(-dt * 3.2); if (Math.abs(m.v) < 2) m.v = 0; }
        if (!m.period) measure();
        wrap(); place();
        if (calm && !m.held && !m.v && Math.abs(m.cur) < 0.5) { m.cur = 0; m.raf = 0; return; }   /* stopped: sleep until a touch */
        m.raf = m.seen && !document.hidden ? requestAnimationFrame(frame) : 0;
    }
    const wake = () => { if (!m.raf && m.seen && !document.hidden && view.isConnected) { m.last = performance.now(); m.raf = requestAnimationFrame(frame); } };
    const calmObs = new MutationObserver(() => { if (!root.classList.contains('calm')) wake(); }); calmObs.observe(root, { attributes: true, attributeFilter: ['class'] });
    const io = new IntersectionObserver(e => { m.seen = e[0].isIntersecting; galSecure('strip', m.seen); wake(); }, { rootMargin: '80px 0px' }); io.observe(view);
    document.addEventListener('visibilitychange', wake);
    new MutationObserver((_, o) => { if (!view.isConnected) { io.disconnect(); calmObs.disconnect(); galSecure('strip', false); document.removeEventListener('visibilitychange', wake); o.disconnect(); } }).observe(app, { childList: true });
    let sx = 0, sy = 0, lx = 0, lt = 0, vel = 0, id = null, decided = false;
    view.addEventListener('pointerdown', e => { if (e.button > 0) return; id = e.pointerId; sx = lx = e.clientX; sy = e.clientY; lt = performance.now(); vel = 0; decided = false; m.dragged = false; m.held = true; m.v = 0; wake(); });
    view.addEventListener('pointermove', e => {
        if (e.pointerId !== id) return;
        if (!decided) { const dx = Math.abs(e.clientX - sx), dy = Math.abs(e.clientY - sy); if (dx < 6 && dy < 6) return; decided = true;
            if (dy > dx) { id = null; m.held = false; return; } m.dragged = true; view.setPointerCapture(id); }
        const now = performance.now(), dx = e.clientX - lx; m.x += dx; if (!m.period) measure(); wrap(); place();
        vel = .8 * (dx / Math.max(now - lt, 1) * 1000) + .2 * vel; lx = e.clientX; lt = now;
    });
    const up = e => { if (e.pointerId !== id) return; id = null; m.held = false; if (m.dragged) { m.v = Math.max(-2400, Math.min(2400, vel)); m.cur = 0; } wake(); };
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    view.addEventListener('click', e => {
        if (m.dragged) { e.preventDefault(); e.stopPropagation(); m.dragged = false; return; }
        const t = e.target.closest('.gal-tile'); if (t) onOpen(+t.dataset.gi);
    });
    measure(); m.cur = still ? 0 : SPEED; wake();
}

/* Gallery screen (#gallery): every photo, newest first, in a mosaic (a big tile every 12 photos), 60 at a time:
   more load as you scroll down, so the screen opens fast however many photos there are */
async function viewGallery() {
    const n = navN, edit = galCanEdit();
    galSecure('screen', true);
    app.innerHTML = top('RWB Gallery') + `<section class="gal-head"><div class="grow"><p class="gal-sub" id="gal-sub">Moments from RWB rides and meets</p></div>
            ${edit ? `<button class="btn sm gal-add" data-act="gal-add"><span aria-hidden="true">＋</span> Add photos</button>` : ''}</section>
        <div id="gal-body">${SKEL(4)}</div>`;
    actions = { 'gal-add': () => galAddPicker() };
    const list = await loadGal().catch(() => []);
    if (!stillHere(n)) return;
    galDrawGrid(list);
}
function galDrawGrid(list) {
    const body = $('#gal-body'); if (!body) return;
    const sub = $('#gal-sub'); if (sub && list.length) sub.textContent = `${list.length.toLocaleString('en-IN')} photos from RWB rides and meets`;
    if (!list.length) { body.innerHTML = `<div class="card empty gal-empty"><span class="gal-empty-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="3"/><circle cx="12" cy="13" r="3.5"/><path d="M8.5 6l1.5-2.5h4L15.5 6"/></svg></span><b>Photos will be here soon</b>Ride photos from RWB rides and meets show up here.</div>`; return; }
    body.innerHTML = `<div class="gal-grid"></div><div class="gal-more" aria-hidden="true"></div><p class="gal-end" hidden>That's every photo · ride more, there'll be more 🏍️</p>`;
    const grid = body.querySelector('.gal-grid'), more = body.querySelector('.gal-more');
    let shown = 0;
    const cell = (im, i) => `<button class="gal-cell${i % 12 === 0 ? ' big' : ''}${i % 24 === 12 ? ' r' : ''}" data-gi="${i}" aria-label="Open photo ${i + 1}"><img src="${esc(galSized(im.url, i % 12 === 0 ? 'w800-rw' : 'w400-rw'))}" alt="" ${i < 9 ? '' : 'loading="lazy"'} decoding="async" draggable="false" referrerpolicy="no-referrer" onload="this.classList.add('in')"></button>`;
    const io = new IntersectionObserver(e => { if (e[0].isIntersecting) page(); }, { rootMargin: '800px 0px' });
    function page() {
        const end = Math.min(shown + GAL_PAGE, list.length);
        grid.insertAdjacentHTML('beforeend', list.slice(shown, end).map((im, k) => cell(im, shown + k)).join(''));
        shown = end; if (shown >= list.length) { io.disconnect(); more.remove(); body.querySelector('.gal-end').hidden = false; }
    }
    page(); if (more.isConnected) io.observe(more);
    grid.onclick = e => { const c = e.target.closest('.gal-cell'); if (c) galViewer(list, +c.dataset.gi); };
}

/* full-screen viewer: swipe left or right forever (after the last photo comes the first again), double-tap to zoom,
   the phone's Back button closes it. Only three slides exist; they are reused as you swipe, so even thousands of
   photos open instantly. The small grid copy shows at once while the sharp one loads. */
function galViewer(list, start = 0) {
    if (!list.length) return;
    const L = gdOverlay('gd-player gd-viewer gal-viewer', 'Photo');
    galSecure('viewer', true); L.cleanup.push(() => galSecure('viewer', false));
    const many = () => list.length > 1, at = i => ((i % list.length) + list.length) % list.length;
    const slide = () => `<figure class="gd-ph-slide"><div class="gd-zoom"><img alt="" draggable="false" decoding="async" referrerpolicy="no-referrer"></div></figure>`;
    L.el.innerHTML = `<div class="gd-hreel gal-reel">${slide() + slide() + slide()}</div>
        <div class="gd-ptop"><button class="gd-glass" data-x="close" aria-label="Close">${GD_ICO.close}</button>
            <span class="gd-count"><b></b> / <i></i></span>
            <span class="gd-pr">${galCanEdit() ? `<button class="gd-glass" data-x="more" aria-label="Photo options">${GD_ICO.more}</button>` : ''}</span></div>`;
    const reel = L.el.querySelector('.gal-reel');
    let cur = at(start);
    const fill = (fig, i) => {
        const it = list[at(i)], img = fig.querySelector('img'), z = fig.querySelector('.gd-zoom'), u = galSized(it.url, GAL_BIG);
        fig.dataset.i = at(i); z.classList.remove('zoomed');
        if (img.dataset.u === u) return;
        img.dataset.u = u; img.classList.remove('in'); img.onload = () => img.classList.add('in'); img.src = u;
        z.style.backgroundImage = `url("${galSized(it.url, 'w400-rw').replace(/"/g, '%22')}")`;
    };
    const draw = () => {
        const [a, b, c] = reel.children; fill(a, cur - 1); fill(b, cur); fill(c, cur + 1);
        reel.classList.toggle('one', !many());
        L.el.querySelector('.gd-count b').textContent = cur + 1; L.el.querySelector('.gd-count i').textContent = list.length;
        L.el.querySelector('.gd-count').hidden = !many();
        [cur + 2, cur - 2].forEach(k => { const p = new Image(); p.referrerPolicy = 'no-referrer'; p.src = galSized(list[at(k)].url, GAL_BIG); });   /* the next ones are ready before the swipe */
    };
    const middle = () => { reel.scrollLeft = many() ? reel.clientWidth : 0; };
    draw(); requestAnimationFrame(middle);
    /* after each swipe settles: keep the photo in the middle slide and move the spare slide to the other side */
    const settle = () => {
        if (!many() || reel.style.overflowX === 'hidden') return;
        const k = Math.round(reel.scrollLeft / reel.clientWidth); if (k === 1) return;
        if (k === 2) { cur = at(cur + 1); reel.append(reel.firstElementChild); fill(reel.lastElementChild, cur + 1); }
        else { cur = at(cur - 1); reel.prepend(reel.lastElementChild); fill(reel.firstElementChild, cur - 1); }
        middle(); draw();
    };
    let st = 0; const onScroll = () => { clearTimeout(st); st = setTimeout(settle, 140); };
    if ('onscrollend' in window) reel.addEventListener('scrollend', () => { clearTimeout(st); settle(); }); else reel.addEventListener('scroll', onScroll, { passive: true });
    const onResize = () => middle(); addEventListener('resize', onResize); L.cleanup.push(() => removeEventListener('resize', onResize));
    /* double-tap zooms into that spot; again zooms out. A single tap hides the buttons */
    let lastTap = 0;
    reel.addEventListener('click', e => {
        const z = e.target.closest('.gd-zoom'); if (!z) return;
        const now = Date.now(); if (now - lastTap > 320) { lastTap = now; L.el.classList.toggle('chrome-off'); return; }
        lastTap = 0; L.el.classList.remove('chrome-off');
        const on = !z.classList.contains('zoomed'), img = z.querySelector('img'), r = img.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
        z.classList.toggle('zoomed', on); reel.style.overflowX = on ? 'hidden' : '';
        if (on) requestAnimationFrame(() => { z.scrollLeft = fx * z.scrollWidth - z.clientWidth / 2; z.scrollTop = fy * z.scrollHeight - z.clientHeight / 2; });
    });
    L.el.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') reel.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * reel.clientWidth, behavior: 'smooth' }); });
    L.el.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return; e.stopPropagation();
        if (x.dataset.x === 'close') gdClose();
        if (x.dataset.x === 'more') galPhotoMenu(list[cur], () => {
            if (!list.length) return gdClose();
            cur = at(cur); [...reel.children].forEach(f => { f.querySelector('img').dataset.u = ''; }); draw(); middle();
        });
    });
}

/* ---------- admins and coordinators: add and delete photos ---------- */
function galPhotoMenu(it, after) {
    openSheet('Photo', `<div class="gal-menu"><span class="gal-menu-th" style="background-image:url('${esc(galSized(it.url, 'w400-rw'))}')"></span>
            <p class="small muted">This photo is in the RWB Gallery on the app and on roninwb.in.</p></div>
        <button class="btn danger block" data-x="del">Delete from the gallery</button>
        <p class="small muted gal-note">It moves to the bin of the RWB Gallery Google Drive folder, where the RWB super admin can restore it for 30 days.</p>`, body => {
        body.querySelector('[data-x=del]').onclick = async e => {
            if (!await confirmBox('Delete this photo from the RWB Gallery?\n\nIt disappears from the app and roninwb.in.')) return;
            busy(e.target, async () => { await galDelete(it); closeSheet(); toast('Photo deleted'); after?.(); galRefreshScreens(); });
        };
    });
}
async function galSend(token, payload) {
    if (api.demo) return { ok: true, item: payload.data ? { url: 'data:' + payload.type + ';base64,' + payload.data, label: '', id: 'demo' + Date.now() + Math.random().toString(36).slice(2, 8) } : null };
    let r;
    try { r = await fetch(SITE.GALLERY_SCRIPT_URL, { method: 'POST', body: JSON.stringify({ token, ...payload }) }); }   /* plain text body: no CORS preflight */
    catch { throw new Error(navigator.onLine === false ? 'You\'re offline. Connect to the internet and try again.' : 'Couldn\'t reach the RWB Gallery. Please try again.'); }
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.error || 'Couldn\'t update the RWB Gallery. Please try again.');
    return j;
}
async function galDelete(it) {
    const id = galId(it); if (!id) throw new Error('This photo can\'t be deleted from the app');
    await galSend(await api.galleryTicket('delete', id), {});
    const list = state.gal || [], i = list.indexOf(it); if (i >= 0) list.splice(i, 1);
    state.galPick = null; galKeep();
}
const galB64 = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
async function galAddOne(f) {
    const okType = /^image\/(jpe?g|png|webp|heic|heif)$/i.test(f.type) || (!f.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (!okType) throw new Error('Not a photo');
    if (f.size > 25 * 1024 * 1024) throw new Error('Over 25 MB');
    const ph = await compressImage(f, 2048, 900e3);   /* sharp on any phone screen, ~0.5–0.9 MB */
    const j = await galSend(await api.galleryTicket('add'), { type: 'image/jpeg', data: await galB64(ph) });
    if (j.item) { (state.gal ??= []).unshift(api.demo ? { ...j.item, local: true } : j.item); state.galPick = null; galKeep(); }
}
function galAddPicker() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    inp.onchange = () => { const files = [...inp.files].slice(0, 20); if (files.length) galAddSheet(files); };
    inp.click();
}
function galAddSheet(files) {
    const urls = files.map(f => URL.createObjectURL(f));
    openSheet(`Add ${files.length} photo${files.length > 1 ? 's' : ''}`, `<div class="gal-pick">${urls.map((u, i) => `<span class="gal-pick-t" data-i="${i}" style="background-image:url('${u}')"><i></i></span>`).join('')}</div>
        <div class="gal-rules"><b>Before you add</b><ul>
            <li>Photos from RWB rides, meets and events only</li>
            <li>Everyone in them is happy to be on the app and roninwb.in</li>
            <li>No phone numbers, documents or anything private in the picture</li></ul></div>
        <button class="btn block" data-x="go">Add to the RWB Gallery</button>
        <p class="small muted gal-note">They show on the app and roninwb.in for everyone. Photos are made lighter on your phone first (up to 20 at a time).</p>`, body => {
        const go = body.querySelector('[data-x=go]');
        go.onclick = async () => {
            go.disabled = true; let done = 0, bad = 0;
            for (let i = 0; i < files.length; i++) {
                const t = body.querySelector(`.gal-pick-t[data-i="${i}"]`); t?.classList.add('busy');
                go.textContent = `Adding ${i + 1} of ${files.length}…`;
                try { await galAddOne(files[i]); done++; t?.classList.replace('busy', 'ok'); }
                catch (e) { bad++; t?.classList.replace('busy', 'bad'); if (/pass|admins|offline|lot of photos/i.test(e.message)) { toast(e.message, true); break; } }
            }
            urls.forEach(u => URL.revokeObjectURL(u));
            if (done) toast(`${done} photo${done > 1 ? 's' : ''} added to the RWB Gallery${bad ? ` · ${bad} couldn't be added` : ''}`, !!bad);
            else if (!bad) toast('Nothing was added', true);
            setTimeout(closeSheet, done && !bad ? 400 : 1600); galRefreshScreens();
        };
    });
    sheet.addEventListener('close', () => urls.forEach(u => URL.revokeObjectURL(u)), { once: true });
}
/* redraw what's on screen after an add or delete (the phone's list is already updated) */
function galRefreshScreens() {
    if (document.body.dataset.route === 'gallery') galDrawGrid(state.gal || []);
    else if ($('#home-gal')) render();
}

/* =================== Service records =================== */
async function viewService() {
    const list = await load.services();
    const total = list.reduce((a, s) => a + Number(s.cost || 0), 0);
    const odo = latestOdo(list, state.fuel || await load.fuel())?.km || 0, n = nextService(list, odo);
    app.innerHTML = top('Service') + `
        <div class="stats">
            <div class="stat"><b>${list.length}</b><span>Services logged</span></div>
            <div class="stat"><b>${rs(total)}</b><span>Total spent</span></div>
        </div>
        ${odo ? `<div class="card next-svc ${n.status}"><div class="row"><span class="grow"><span class="small muted">${esc(n.label)}${n.guess ? ' (log your last service for exact dates)' : ''}</span><b>${km(n.km)}${n.date ? ` <span class="muted" style="font-weight:500">or by</span> ${fmtDate(n.date)}` : ''}</b><span class="small muted">${n.status === 'due' ? 'Due now' : `${km(Math.max(0, n.kmLeft))} to go${n.daysLeft != null ? ` · ${n.daysLeft} days left` : ''}`}, whichever comes first</span></span><span class="svc-chip ${n.status}">${n.status === 'due' ? 'Due' : n.status === 'soon' ? 'Soon' : 'On track'}</span></div>
            <p class="small muted" style="margin-top:8px">Worked out from the TVS Ronin service chart: every 6,000 km or 6 months after the free services.</p></div>` : ''}
        <section class="section">${list.length ? `<div class="list">${list.map(serviceCard).join('')}</div>` :
            `<div class="card empty"><b>No services yet</b>Add your last service: date, km, what was done and the bill. It's your bike's history in one place.</div>`}</section>
        <button class="btn fab" data-act="add-service">＋ Add service</button>`;
    actions = { open: el => serviceDetail(list.find(s => String(s.id) === el.dataset.id)) };
}
function serviceCard(s) {
    const p = parts(s.service_date), n = s.items?.length || 0;
    const label = SERVICE_TYPES[s.service_type] + (s.service_no && ['free', 'amc'].includes(s.service_type) ? ` #${s.service_no}` : '');
    return `<button class="card tap item" data-act="open" data-id="${s.id}">
        <div class="date"><b>${p.d}</b><span>${MONTHS[p.m - 1]} ${String(p.y).slice(2)}</span></div>
        <div style="min-width:0"><div class="row" style="gap:6px;flex-wrap:wrap"><span class="badge ${s.service_type === 'amc' ? 'orange' : s.service_type === 'free' ? 'ok' : ''}">${esc(label)}</span>${s.bill_path ? '<span class="badge">🧾 Bill</span>' : ''}</div>
            <p style="margin-top:6px;font-weight:600">${km(s.odometer_km)}${s.service_center ? ` · <span class="muted" style="font-weight:400">${esc(s.service_center)}</span>` : ''}</p>
            <p class="small muted" style="margin-top:2px">${n ? esc(s.items.slice(0, 3).join(', ')) + (n > 3 ? ` +${n - 3} more` : '') : 'No items listed'}</p></div>
        <div class="right">${rs(s.cost)}</div></button>`;
}
function serviceDetail(s) {
    const label = SERVICE_TYPES[s.service_type] + (s.service_no && ['free', 'amc'].includes(s.service_type) ? ` #${s.service_no}` : '');
    openSheet(fmtDate(s.service_date), `
        <dl class="facts">
            <dt>Type</dt><dd>${esc(label)}</dd>
            <dt>Odometer</dt><dd>${km(s.odometer_km)}</dd>
            ${s.service_center ? `<dt>Where</dt><dd>${esc(s.service_center)}</dd>` : ''}
            <dt>Cost</dt><dd>${rs(s.cost)}</dd>
            ${s.notes ? `<dt>Notes</dt><dd>${esc(s.notes)}</dd>` : ''}
        </dl>
        ${s.items?.length ? `<p class="small muted">Work done</p><div class="tags" style="margin-bottom:16px">${s.items.map(i => `<span class="badge">${esc(i)}</span>`).join('')}</div>` : ''}
        <div class="btns" style="margin-bottom:10px">${s.bill_path ? '<button class="btn ghost" data-x="bill">🧾 View bill</button>' : ''}<button class="btn" data-x="edit">Edit</button></div>
        <button class="btn danger block" data-x="del">Delete this record</button>`, body => {
        body.querySelector('[data-x=edit]').onclick = () => serviceForm(s);
        body.querySelector('[data-x=del]').onclick = async e => { if (await confirmBox('Delete this service record and its bill?')) busy(e.target, async () => { await api.deleteService(s); await syncServiceParts(s, {}, s).catch(() => {}); await load.services(true); state.board = null; closeSheet(); render(); toast('Deleted'); }); };
        const b = body.querySelector('[data-x=bill]'); if (b) b.onclick = () => showBill(s);
    });
}
async function showBill(s) {
    const url = await api.billUrl(s.bill_path).catch(e => toast(e.message, true)); if (!url) return;
    const k = pathKind(s.bill_path.startsWith('demo:') ? s.bill_path : s.bill_path);
    openSheet('Bill', `<div class="bill-view">${k === 'pdf' ? `<iframe class="pdf" src="${esc(url)}" title="Bill"></iframe>` : k === 'word' ? wordCard(url, 'Bill') : `<img src="${esc(url)}" alt="Bill for service on ${esc(fmtDate(s.service_date))}">`}</div>
        <div class="btns" style="margin-top:14px"><a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener" download>Open / download</a><button class="btn ghost" data-x="back">Back</button></div>`,
        body => body.querySelector('[data-x=back]').onclick = () => serviceDetail(s));
}

/* Any phone photo works: JPG, PNG, WebP, AVIF, and HEIC/HEIF from iPhones and OnePlus/Samsung phones.
   Browsers can't show HEIC directly, so those are converted on the phone first (the converter loads only when needed). */
const isHeic = f => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name || '');
const isImageFile = f => f.type.startsWith('image/') || isHeic(f) || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.name || '');
let heicLib;
async function loadImage(file) {
    if (!isImageFile(file)) throw new Error('Please choose a photo.');
    const open = blob => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(blob); });
    try { return await open(file); }
    catch {
        if (!isHeic(file)) throw new Error('Could not read that photo. Please try another one.');
        toast('Converting iPhone photo…');
        heicLib ??= new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js'; sc.onload = () => res(window.heic2any); sc.onerror = () => rej(new Error('Could not load the photo converter. Check your internet.')); document.head.appendChild(sc); });
        const conv = await (await heicLib)({ blob: file, toType: 'image/jpeg', quality: 0.9 });
        return open(Array.isArray(conv) ? conv[0] : conv).catch(() => { throw new Error('Could not read that photo. Please try another one.'); });
    }
}

/* Two separate pickers: some Android phones open only the gallery when one button accepts photos AND files,
   so "Photo" opens gallery/camera and "PDF / Word" opens the phone's file manager. */
const PHOTO_ACCEPT = 'image/*,.heic,.heif';
const DOC_ACCEPT = '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MIME = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const fileKind = f => { const n = (f.name || '').toLowerCase(), t = f.type || ''; return t === MIME.pdf || n.endsWith('.pdf') ? 'pdf' : t === MIME.docx || n.endsWith('.docx') ? 'docx' : t === MIME.doc || n.endsWith('.doc') ? 'doc' : 'image'; };
const pathKind = p => /\.pdf($|\?)/i.test(p) || String(p).startsWith('demo:data:application/pdf') ? 'pdf' : /\.docx?($|\?)/i.test(p) || /^demo:data:application\/(msword|vnd\.openxml)/.test(p) ? 'word' : 'image';
/* PDFs and Word files are kept as they are (phones sometimes leave the type blank, so set it from the name) */
function asDocFile(f, maxMB) {
    const k = fileKind(f);
    if (f.size > maxMB * 1e6) throw new Error(`That ${k === 'pdf' ? 'PDF' : 'Word file'} is over ${maxMB} MB. Add photos of the pages instead.`);
    return f.type === MIME[k] ? f : new File([f], f.name, { type: MIME[k] });
}
const pickers = (id, multiple = false) => `<div class="pick-pair" id="${id}">
    <label class="file-pick"><input type="file" accept="${PHOTO_ACCEPT}"${multiple ? ' multiple' : ''}><span>📷 Photo</span></label>
    <label class="file-pick"><input type="file" accept="${DOC_ACCEPT}"${multiple ? ' multiple' : ''}><span>📄 PDF / Word</span></label></div>`;
const wordCard = (url, name) => `<div class="word-card"><span class="word-ico">W</span><span class="grow"><b>${esc(name)}</b><span class="small muted">Word document. Opens in your phone's document app.</span></span><a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener" download>Open</a></div>`;

/* shrink photos so free storage lasts: about 150–250 KB each */
async function compressBill(file) {
    if (fileKind(file) !== 'image') return asDocFile(file, 2);
    if (!isImageFile(file)) throw new Error('Please choose a photo, a PDF or a Word file.');
    return compressImage(file, 1600, 250e3);
}
async function compressImage(file, maxSide = 1400, target = 220e3) {
    const img = await loadImage(file);
    let max = maxSide, q = 0.72, blob;
    for (let tries = 0; tries < 6; tries++) {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * scale); cv.height = Math.round(img.naturalHeight * scale);
        const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
        blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q));
        if (blob.size <= target) break;
        max = Math.round(max * 0.82); q = Math.max(0.5, q - 0.05);
    }
    URL.revokeObjectURL(img.src);
    return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}

/* ---------- Scan a photo (Dec 2026, file 112): petrol bill / pump screen / dashboard / service bill → the form fills itself.
   rwb-scan asks Google Gemini (Pookie's free key) to read it; the photo is never stored. 30 scans a rider a day. ---------- */
const CAM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.3-2h6l1.3 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.4"/></svg>';
/* Scan opens the camera straight away (capture: the Android app's file chooser only offers the camera when it's set);
   the small gallery button next to it picks a photo already on the phone (a UPI bill screenshot, an older photo) */
const GAL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8 9"/></svg>';
const scanBtn = label => `<div class="scan-row"><label class="scan-btn"><input type="file" accept="image/*" capture="environment" hidden><span class="scan-ico">${CAM_ICON}</span><span class="scan-t">${esc(label)}</span></label><label class="scan-gal" aria-label="Choose a photo from the gallery"><input type="file" accept="${PHOTO_ACCEPT}" hidden>${GAL_ICON}</label></div>`;
const setField = (inp, v) => { if (v == null || v === '' || !inp) return 0; inp.value = v; inp.classList.remove('scanned'); void inp.offsetWidth; inp.classList.add('scanned'); return 1; };
function bindScan(body, kind, apply) {
    const lab = body.querySelector('.scan-btn'), inps = [...(body.querySelector('.scan-row')?.querySelectorAll('input') || [])]; if (!lab || !inps.length) return;
    const t = lab.querySelector('.scan-t'), label = t.textContent;
    inps.forEach(inp => inp.onchange = async () => {
        const file = inp.files[0]; inp.value = ''; if (!file || lab.classList.contains('busy')) return;
        if (!navigator.onLine) return toast('Scanning needs internet. Type the details for now.', true);
        lab.classList.add('busy'); t.textContent = 'Reading the photo…';
        try {
            const img = await compressImage(file, 1600, 350e3);
            const r = await api.scanPhoto(kind, await blobB64(img), kind === 'service' ? [...(C.SERVICE_ITEMS || [])] : []);
            const n = await apply(r.fields || {});
            toast(n ? 'Filled from the photo. Check and save' : 'Couldn\'t find the details in that photo. Try a clearer one', !n);
        } catch (e) { toast(e.message || 'Couldn\'t read that photo', true); }
        finally { lab.classList.remove('busy'); t.textContent = label; }
    });
}

function serviceForm(s = null) {
    const r = s ? { ...s } : { service_date: todayISO(), service_type: 'paid', items: [], odometer_km: currentOdo() };
    const known = new Set(C.SERVICE_ITEMS || []);
    const extra = (r.items || []).filter(i => !known.has(i));
    let file = null;
    openSheet(s ? 'Edit service' : 'Add service', `<form id="sf">
        ${scanBtn('Scan the service bill')}
        <div class="grid2">
            <label>Date<input type="date" name="service_date" required max="${todayISO()}" value="${esc(r.service_date)}"></label>
            <label>Odometer (km)<input type="number" name="odometer_km" required min="0" inputmode="numeric" value="${esc(r.odometer_km ?? '')}"></label>
        </div>
        <div class="grid2">
            <label>Service type<select name="service_type">${Object.entries(SERVICE_TYPES).map(([k, v]) => `<option value="${k}"${k === r.service_type ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
            <label id="sno-wrap"><span id="sno-label">Which one?</span><select name="service_no"><option value="">–</option>${Array.from({ length: 12 }, (_, i) => `<option${r.service_no === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>
        </div>
        <div class="field"><span class="flabel">Service centre</span>${centrePicker(r.service_center)}</div>
        <fieldset><legend>Work done <span class="hint muted small">(tap all that apply)</span></legend>
            <div class="chips" id="items">${[...known, ...extra].map(i => `<button type="button" class="chip" aria-pressed="${r.items.includes(i)}">${esc(i)}</button>`).join('')}</div>
            <div class="row"><input id="other-item" placeholder="Something else? Type and add" class="grow"><button type="button" class="btn sm ghost" id="add-item">Add</button></div>
        </fieldset>
        <div class="svc-pp" id="svc-pp" hidden></div>
        <label>Total cost (₹)<input type="number" name="cost" min="0" step="1" inputmode="numeric" value="${esc(r.cost ?? '')}"></label>
        <label>Notes<textarea name="notes" maxlength="2000" placeholder="Anything worth remembering">${esc(r.notes || '')}</textarea></label>
        <div>
            <p class="flabel" id="pick-text" style="margin-bottom:6px">${r.bill_path ? '🧾 Bill attached. Pick a new one to replace it' : 'Bill / invoice (optional)'}</p>${pickers('pick')}
            ${r.bill_path ? '<button type="button" class="btn sm ghost" id="rm-bill" style="margin-top:8px">Remove attached bill</button>' : ''}
        </div>
        <button class="btn block">${s ? 'Save changes' : 'Save service'}</button>
    </form>`, body => {
        const f = body.querySelector('#sf'), type = f.service_type, sno = body.querySelector('#sno-wrap');
        const syncType = () => { sno.hidden = !['free', 'amc'].includes(type.value); body.querySelector('#sno-label').textContent = type.value === 'amc' ? 'Which AMC service?' : 'Which free service?'; };
        type.onchange = syncType; syncType();
        const centre = bindCentrePicker(body);
        const chips = body.querySelector('#items'), pp = body.querySelector('#svc-pp');
        /* parts fitted: brand + grade for each ticked My Ride part, filled from what this service fitted, else what's on the bike now */
        const picks = {};
        const ticked = () => [...new Set([...chips.querySelectorAll('.chip[aria-pressed=true]')].map(c => svcPartOf(c.textContent)).filter(Boolean))];
        const keep = () => pp.querySelectorAll('[data-pk]').forEach(row => { const k = row.dataset.pk, sel = row.querySelector('select').value;
            picks[k] = { brand: sel === '__other' ? row.querySelector('.pp-other').value.trim() : sel, spec: row.querySelector('.pp-spec').value.trim(), other: sel === '__other' }; });
        const drawPP = () => {
            keep();
            const keys = ticked(), parts = curParts(state.ride?.parts);
            pp.hidden = !keys.length;
            pp.innerHTML = keys.length ? `<p class="flabel">Parts fitted</p>` + keys.map(k => {
                const w = wearOf(k), p = parts.find(x => x.kind === 'wear' && x.part === k);
                picks[k] ??= { brand: p?.brand || '', spec: p?.spec || '' };
                const v = picks[k], known = !v.other && (!v.brand || w.brands.includes(v.brand));
                return `<div class="pp-row" data-pk="${k}"><span class="rw-ico">${pIco(w.ico)}</span><div class="grow"><b>${esc(w.name)}</b>
                    <div class="pp-f"><select aria-label="${esc(w.name)} brand"><option value="">Brand…</option>${w.brands.map(b => `<option${b === v.brand ? ' selected' : ''}>${esc(b)}</option>`).join('')}<option value="__other"${known ? '' : ' selected'}>Other…</option></select>
                    <input class="pp-spec" maxlength="60" value="${esc(v.spec || '')}" placeholder="${esc(w.spec || 'Grade / size')}" aria-label="${esc(w.name)} grade or size"></div>
                    <input class="pp-other" maxlength="60" value="${known ? '' : esc(v.brand || '')}" placeholder="Brand and model"${known ? ' hidden' : ''}></div></div>`; }).join('') : '';
            pp.querySelectorAll('select').forEach(sel => sel.onchange = () => { const o = sel.closest('.pp-row').querySelector('.pp-other'); o.hidden = sel.value !== '__other'; if (!o.hidden) o.focus(); });
        };
        load.ride().then(() => { if (s) { const mine = curParts(state.ride?.parts).filter(p => p.kind === 'wear' && fromSvc(p, s)); mine.forEach(p => { picks[p.part] = { brand: p.brand || '', spec: p.spec || '' }; }); } drawPP(); }).catch(() => {});
        chips.onclick = e => { const c = e.target.closest('.chip'); if (c) { c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true'); drawPP(); } };
        const addOther = () => { const v = body.querySelector('#other-item').value.trim(); if (!v) return; chips.insertAdjacentHTML('beforeend', `<button type="button" class="chip" aria-pressed="true">${esc(v)}</button>`); body.querySelector('#other-item').value = ''; drawPP(); };
        body.querySelector('#add-item').onclick = addOther;
        bindScan(body, 'service', async d => {
            let n = setField(f.service_date, d.date) + setField(f.odometer_km, d.odometer_km) + setField(f.cost, d.total_cost);
            if (d.service_center) { await centre.fill(d.service_center); n++; }
            (d.items || []).forEach(i => { const c = [...chips.querySelectorAll('.chip')].find(x => x.textContent === i); if (c && c.getAttribute('aria-pressed') !== 'true') { c.setAttribute('aria-pressed', 'true'); n++; } });
            drawPP();
            (d.parts || []).forEach(p => { const k = svcPartOf(p.item), row = k && pp.querySelector(`[data-pk="${k}"]`); if (!row) return;
                const w = wearOf(k), sel = row.querySelector('select'), hit = p.brand && w.brands.find(b => b.toLowerCase() === p.brand.toLowerCase());
                if (hit) sel.value = hit; else if (p.brand) { sel.value = '__other'; const o = row.querySelector('.pp-other'); o.hidden = false; o.value = p.brand; }
                setField(row.querySelector('.pp-spec'), p.spec); n++; });
            return n;
        });
        body.querySelector('#other-item').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addOther(); } };
        body.querySelectorAll('#pick input').forEach(inp => inp.onchange = async e => {
            const fl = e.target.files[0]; if (!fl) return;
            body.querySelector('#pick-text').textContent = 'Preparing…';
            try { file = await compressBill(fl); body.querySelector('#pick-text').textContent = `🧾 ${fl.name} (${Math.round(file.size / 1024)} KB) ready`; }
            catch (err) { file = null; body.querySelector('#pick-text').textContent = 'Bill / invoice (optional)'; toast(err.message, true); }
            e.target.value = '';
        });
        const rm = body.querySelector('#rm-bill');
        if (rm) rm.onclick = async () => { if (await confirmBox('Remove the attached bill?')) busy(rm, async () => { const u = await api.removeBill(s); r.bill_path = null; Object.assign(s, u); await load.services(true); rm.remove(); body.querySelector('#pick-text').textContent = 'Bill / invoice (optional)'; toast('Bill removed'); }); };
        f.onsubmit = e => {
            e.preventDefault();
            const d = Object.fromEntries(new FormData(f));
            const rec = {
                id: s?.id, bill_path: r.bill_path || null,
                service_date: d.service_date, odometer_km: num(d.odometer_km), service_type: d.service_type,
                service_no: ['free', 'amc'].includes(d.service_type) ? num(d.service_no) : null,
                service_center: centre.value(),
                items: [...chips.querySelectorAll('.chip[aria-pressed=true]')].map(c => c.textContent),
                cost: num(d.cost), next_due_km: null, next_due_date: null, notes: d.notes.trim() || null
            };
            if (centre.isOther() && !rec.service_center) { toast('Type the service centre name, or pick one from the list', true); return; }
            keep();
            const fitted = Object.fromEntries(ticked().map(k => [k, { brand: picks[k]?.brand || null, spec: picks[k]?.spec || null }]));
            busy(e.submitter, async () => { await centre.remember(); await api.saveService(rec, file);
                let synced = true; try { await syncServiceParts(rec, fitted, s); } catch { synced = false; }
                await load.services(true); state.board = null; closeSheet(); location.hash === '#service' ? render() : (location.hash = '#service');
                toast(!synced ? 'Service saved. Update My Ride when you\'re online' : Object.keys(fitted).length ? (s ? 'Saved · My Ride updated' : 'Service added · My Ride updated') : (s ? 'Saved' : 'Service added')); });
        };
    });
}

/* ---------- service centre picker: searchable TVS list + "Other" ---------- */
const CHEV_DOWN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const centreLabel = c => c.name + (c.area ? ', ' + c.area : '');
function centrePicker(current) {
    return `<div class="cp" id="cp">
        <button type="button" class="cp-btn" id="cp-btn" aria-expanded="false"><span id="cp-val" class="${current ? '' : 'muted'}">${esc(current || 'Choose a TVS service centre')}</span>${CHEV_DOWN}</button>
        <div class="cp-panel" id="cp-panel" hidden>
            <input type="search" id="cp-q" placeholder="Search name, area or pincode" autocomplete="off" aria-label="Search service centres">
            <div class="cp-list" id="cp-list" role="listbox"><p class="small muted" style="padding:10px">Loading…</p></div>
        </div>
        <div class="cp-other" id="cp-other" hidden>
            <input id="cp-name" maxlength="120" placeholder="Service centre name">
            <div class="grid2"><input id="cp-area" maxlength="120" placeholder="Area / city"><input id="cp-pin" maxlength="6" inputmode="numeric" placeholder="Pincode"></div>
            <p class="small muted">It'll be added to the list so other members can pick it too.</p>
        </div></div>`;
}
function bindCentrePicker(body) {
    const $b = q => body.querySelector(q);
    const btn = $b('#cp-btn'), panel = $b('#cp-panel'), list = $b('#cp-list'), q = $b('#cp-q'), other = $b('#cp-other'), val = $b('#cp-val');
    let chosen = val.classList.contains('muted') ? null : val.textContent, isOther = false, all = [];
    const show = open => { panel.hidden = !open; btn.setAttribute('aria-expanded', open); if (open) { draw(); setTimeout(() => q.focus(), 30); } };
    const setVal = (text, otherMode = false) => { isOther = otherMode; chosen = otherMode ? null : text; val.textContent = text; val.classList.toggle('muted', !text || otherMode && false); other.hidden = !otherMode; show(false); if (otherMode) setTimeout(() => $b('#cp-name').focus(), 30); };
    const draw = () => {
        const t = q.value.trim().toLowerCase(), digits = t.replace(/\D/g, '');
        const hits = all.filter(c => !t || [c.name, c.area].some(v => (v || '').toLowerCase().includes(t)) || (digits.length >= 2 && (c.pincode || '').startsWith(digits)));
        list.innerHTML = hits.slice(0, 80).map(c => `<div class="cp-item" role="option" data-id="${c.id}"><span class="grow"><b>${esc(c.name)}</b><span class="small muted">${esc([c.area, c.pincode].filter(Boolean).join(' · '))}</span></span>${isAdmin() ? `<button type="button" class="icon-btn cp-del" data-del="${c.id}" aria-label="Remove ${esc(c.name)} from the list">✕</button>` : ''}</div>`).join('')
            + (hits.length ? '' : `<p class="small muted" style="padding:10px 12px">No centre matches “${esc(q.value)}”.</p>`)
            + `<div class="cp-item cp-new" role="option" data-other="1"><span class="grow"><b>Other</b><span class="small muted">Not in the list? Type the name</span></span>＋</div>`;
    };
    btn.onclick = async () => {
        if (!panel.hidden) return show(false);
        show(true);
        try { all = state.centres ??= await api.centres(); } catch { all = []; }
        draw();
    };
    q.oninput = draw;
    list.onclick = async e => {
        const del = e.target.closest('[data-del]');
        if (del) { const c = all.find(x => String(x.id) === del.dataset.del); if (c && await confirmBox(`Remove “${c.name}” from the list for everyone?`)) api.deleteCentre(c.id).then(() => { state.centres = all = all.filter(x => x !== c); draw(); toast('Removed'); }).catch(err => toast(err.message, true)); return; }
        const it = e.target.closest('.cp-item'); if (!it) return;
        if (it.dataset.other) { setVal('Other (type below)', true); return; }
        const c = all.find(x => String(x.id) === it.dataset.id); if (c) setVal(centreLabel(c));
    };
    return {
        /* from a scanned bill: pick the listed centre whose name matches, else Other with the printed name */
        fill: async name => {
            try { all = state.centres ??= await api.centres(); } catch { all = []; }
            const k = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''), n = k(name);
            const c = n.length >= 4 && (all.find(x => k(x.name) === n) || all.find(x => k(x.name).includes(n) || n.includes(k(x.name)) && k(x.name).length >= 5));
            if (c) setVal(centreLabel(c)); else { setVal('Other (type below)', true); $b('#cp-name').value = name; }
        },
        isOther: () => isOther,
        value: () => {
            if (!isOther) return chosen;
            const n = $b('#cp-name').value.trim(), a = $b('#cp-area').value.trim();
            return n ? n + (a ? ', ' + a : '') : null;
        },
        remember: async () => {
            const n = $b('#cp-name').value.trim(); if (!isOther || !n) return;
            try { await api.addCentre(n, $b('#cp-area').value.trim(), $b('#cp-pin').value.trim()); state.centres = null; } catch { /* the service still saves */ }
        }
    };
}

/* ---------- how my mileage compares with other warriors ---------- */
async function drawVs(el, mine) {
    if (!el) return;
    const rows = state.board ??= await api.boards().catch(() => []);
    const others = rows.filter(r => !r.is_me && r.kmpl > 0).map(r => Number(r.kmpl));
    if (!mine) { el.innerHTML = '<p class="small muted">Add a few fill-ups to see how your mileage compares with other warriors.</p>'; return; }
    if (others.length < 2) { el.innerHTML = `<p class="small muted">Your average is <b>${kmplTxt(mine)}</b>. Comparison appears once a few more warriors log fill-ups.</p>`; return; }
    const avg = others.reduce((a, b) => a + b, 0) / others.length, best = Math.max(mine, ...others), worst = Math.min(mine, ...others);
    const diff = (mine - avg) / avg * 100, all = [...others, mine].sort((a, b) => b - a), rank = all.indexOf(mine) + 1;
    const better = all.filter(v => v < mine).length / (all.length - 1) * 100;
    /* scale: a little room either side so end dots and their numbers stay inside the card */
    const pad = Math.max(.5, (best - worst) * .08), lo = worst - pad, hi = best + pad;
    const pos = v => Math.min(96, Math.max(4, (v - lo) / Math.max(.1, hi - lo) * 100)).toFixed(1);
    const good = diff >= 0, top = mine >= best;
    const tag = (cls, v, name, where) => `<span class="vs-tag ${cls} ${where}" style="left:${pos(v)}%"><b>${v.toFixed(1)}</b><i>${name}</i></span>`;
    el.innerHTML = `<div class="vs-head"><span class="vs-big ${good ? 'up' : 'down'}">${good ? '▲' : '▼'} ${Math.abs(diff).toFixed(0)}%</span>
            <span class="grow"><b>${top ? 'Best in RWB' : `${good ? 'Better' : 'Lower'} than the RWB average`}</b></span></div>
        <div class="vs-bar" aria-label="You ${mine.toFixed(1)} km/l, RWB average ${avg.toFixed(1)} km/l, best ${best.toFixed(1)} km/l">
            ${tag('you' + (top ? ' best' : ''), mine, top ? 'You · Best' : 'You', 'up')}
            <div class="vs-scale">${top ? '' : `<span class="vs-mark best" style="left:${pos(best)}%"></span>`}<span class="vs-mark avg" style="left:${pos(avg)}%"></span><span class="vs-mark you${top ? ' best' : ''}" style="left:${pos(mine)}%"></span></div>
            ${tag('avg', avg, 'RWB avg', 'down')}${top ? '' : tag('best', best, 'Best', Math.abs(pos(best) - pos(avg)) < 22 ? 'up' + (Math.abs(pos(best) - pos(mine)) < 22 ? ' far' : '') : 'down')}
        </div>
        <div class="vs-stats"><div><b>#${rank}</b><span>of ${all.length} Mileage Warriors</span></div><div><b>${better.toFixed(0)}%</b><span>of riders you beat</span></div><div><b>${kmplTxt(best)}</b><span>best in RWB</span></div></div>`;
}
const TIPS = `<details class="howto tips"><summary>Tips to get more km/l</summary>
    <div class="tips-grid">
        <div><h4 class="do">Do</h4><ul>
            <li>Keep tyre pressure at the value on your owner's manual or swingarm sticker. Check it cold, every week.</li>
            <li>Ride smooth: gentle throttle, early upshifts, steady cruising instead of sprint-and-brake.</li>
            <li>Cruise in top gear at a steady, moderate speed on highways.</li>
            <li>Clean and lube the chain every 500–700 km, and keep its slack right.</li>
            <li>Service on time: fresh oil, a clean air filter and a healthy spark plug all help.</li>
            <li>Read the road ahead and roll off early instead of braking hard.</li>
        </ul></div>
        <div><h4 class="dont">Don't</h4><ul>
            <li>Don't rev hard in low gears or hold the bike at high RPM.</li>
            <li>Don't ride with the clutch half-pressed or the brake dragging.</li>
            <li>Don't idle for long at signals or while waiting; switch off.</li>
            <li>Don't carry weight you don't need, and keep luggage tight and low.</li>
            <li>Don't judge mileage from one tank. Look at the average over a few fill-ups.</li>
        </ul></div>
    </div></details>`;

/* ---------- Spends + mileage over time: two panels on one shared time axis (no second y-scale) ---------- */
const PERIODS = { week: ['Weekly', 12], month: ['Monthly', 12], quarter: ['3 months', 8], half: ['6 months', 6], year: ['Yearly', 5] };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function bucketOf(iso, per) {
    const [y, m, d] = iso.split('-').map(Number);
    if (per === 'week') { const dt = new Date(Date.UTC(y, m - 1, d)); dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7)); return dt.toISOString().slice(0, 10); }
    const mm = per === 'month' ? m - 1 : per === 'quarter' ? Math.floor((m - 1) / 3) * 3 : per === 'half' ? (m > 6 ? 6 : 0) : 0;
    return `${y}-${String(mm + 1).padStart(2, '0')}-01`;
}
function stepBack(key, per) {
    if (per === 'week') { const dt = new Date(key + 'T00:00:00Z'); dt.setUTCDate(dt.getUTCDate() - 7); return dt.toISOString().slice(0, 10); }
    return addMonths(key, -({ month: 1, quarter: 3, half: 6, year: 12 }[per]));
}
function bucketLabel(key, per, long = false) {
    const [y, m, d] = key.split('-').map(Number), yy = String(y).slice(2);
    if (per === 'week') return long ? `Week of ${d} ${MON[m - 1]} ${y}` : `${d} ${MON[m - 1]}`;
    if (per === 'month') return long ? `${MON[m - 1]} ${y}` : `${MON[m - 1]}${m === 1 ? ' ' + yy : ''}`;
    if (per === 'quarter') return long ? `${MON[m - 1]}–${MON[m + 1]} ${y}` : `Q${(m + 2) / 3} '${yy}`;
    if (per === 'half') return long ? (m === 1 ? `Jan–Jun ${y}` : `Jul–Dec ${y}`) : `${m === 1 ? 'H1' : 'H2'} '${yy}`;
    return String(y);
}
function trendData(logs, svcs, tnks, per) {
    const n = PERIODS[per][1], keys = [bucketOf(todayISO(), per)];
    while (keys.length < n) keys.unshift(stepBack(keys[0], per));
    const B = new Map(keys.map(k => [k, { key: k, fuel: 0, service: 0, dist: 0, litres: 0, has: false }]));
    for (const f of logs) { const b = B.get(bucketOf(f.fill_date, per)); if (b && f.amount != null) { b.fuel += Number(f.amount); b.has = true; } }
    for (const s of svcs) { const b = B.get(bucketOf(s.service_date, per)); if (b && s.cost != null) { b.service += Number(s.cost); b.has = true; } }
    for (const t of tnks) { const b = B.get(bucketOf(t.end.fill_date, per)); if (b) { b.dist += t.dist; b.litres += t.litres; b.has = true; } }
    let rows = [...B.values()];
    const first = rows.findIndex(r => r.has);
    rows = first < 0 ? [] : rows.slice(Math.min(first, rows.length - 2 < 0 ? 0 : first));
    return rows.map(r => ({ ...r, spend: r.fuel + r.service, kmpl: r.litres ? r.dist / r.litres : null }));
}
const rsShort = v => v >= 1e5 ? '₹' + (v / 1e5).toFixed(v >= 1e6 ? 0 : 1) + 'L' : v >= 1000 ? '₹' + (v / 1000).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k' : '₹' + Math.round(v);
function drawTrend(el, logs, svcs, tnks) {
    let per = 'month'; try { per = localStorage.getItem('rwb-trend') || 'month'; } catch { /* ignore */ }
    if (!PERIODS[per]) per = 'month';
    const rows = trendData(logs, svcs, tnks, per);
    let active = rows.length - 1; while (active > 0 && !rows[active].has) active--;
    const W = 600, L = 46, Rp = 10, H1 = 116, GAP = 44, H2 = 92, TOP = 24, AX = 22, H = TOP + H1 + GAP + H2 + AX;
    const n = rows.length, slot = n ? (W - L - Rp) / n : 0, cx = i => L + slot * (i + .5);
    const maxS = Math.max(1, ...rows.map(r => r.spend)), niceS = (() => { const p = 10 ** Math.floor(Math.log10(maxS)); return Math.ceil(maxS / p / (maxS / p > 5 ? 2 : 1)) * p * (maxS / p > 5 ? 2 : 1); })();
    const ys = v => TOP + H1 - (v / niceS) * H1;
    const km = rows.filter(r => r.kmpl != null).map(r => r.kmpl);
    const lo = km.length ? Math.floor(Math.min(...km) - 2) : 0, hi = km.length ? Math.ceil(Math.max(...km) + 2) : 1;
    const top2 = TOP + H1 + GAP, ym = v => top2 + H2 - (v - lo) / (hi - lo) * H2;
    const bw = Math.min(28, slot * .56), every = Math.ceil(n / 6);
    const pts = rows.map((r, i) => r.kmpl == null ? null : [cx(i), ym(r.kmpl)]);
    const path = pts.filter(Boolean).map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
    const svg = n ? `<svg class="tchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spends and mileage, ${PERIODS[per][0].toLowerCase()}">
        <rect class="t-band" id="t-band" x="${cx(active) - Math.min(slot, 70) / 2}" y="${TOP - 6}" width="${Math.min(slot, 70)}" height="${H - AX - TOP + 8}" rx="8"/>
        <text class="t-title" x="0" y="11">Spent (₹)</text>
        ${[0, .5, 1].map(f => `<line class="t-grid" x1="${L}" x2="${W - Rp}" y1="${ys(niceS * f)}" y2="${ys(niceS * f)}"/><text class="t-tick" x="${L - 6}" y="${ys(niceS * f) + 4}" text-anchor="end">${f ? rsShort(niceS * f) : '0'}</text>`).join('')}
        ${rows.map((r, i) => r.spend ? `<path class="t-bar" d="M${cx(i) - bw / 2} ${ys(0)}V${ys(r.spend) + 4}q0 -4 4 -4h${bw - 8}q4 0 4 4V${ys(0)}z"/>` : '').join('')}
        <text class="t-title" x="0" y="${top2 - 18}">Mileage (km/l)</text>
        ${km.length ? [lo, (lo + hi) / 2, hi].map(v => `<line class="t-grid" x1="${L}" x2="${W - Rp}" y1="${ym(v)}" y2="${ym(v)}"/><text class="t-tick" x="${L - 6}" y="${ym(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('') : `<text class="t-tick" x="${(L + W) / 2}" y="${top2 + H2 / 2}" text-anchor="middle">No mileage readings in this range</text>`}
        <path class="t-line" d="${path}"/>
        ${pts.map(p => p ? `<circle class="t-dot" cx="${p[0]}" cy="${p[1]}" r="4.5"/>` : '').join('')}
        ${rows.map((r, i) => i % every === (n - 1) % every ? `<text class="t-x" x="${cx(i)}" y="${H - 6}" text-anchor="middle">${bucketLabel(r.key, per)}</text>` : '').join('')}
        ${rows.map((r, i) => `<rect class="t-hit" data-i="${i}" x="${cx(i) - slot / 2}" y="0" width="${slot}" height="${H}"/>`).join('')}
    </svg>` : '<p class="muted small" style="padding:8px 0">No spends or fill-ups yet.</p>';
    el.innerHTML = `<div class="seg scroll t-seg" role="tablist" aria-label="Period">${Object.entries(PERIODS).map(([k, [lab]]) => `<button role="tab" aria-selected="${k === per}" data-per="${k}">${lab}</button>`).join('')}</div>
        <div class="t-read" id="t-read" aria-live="polite"></div>${svg}
        <div class="t-key"><span><i class="k-bar"></i>Spent on fuel + service (₹)</span><span><i class="k-line"></i>Mileage (km/l)</span></div>
        ${n ? `<details class="t-table"><summary>Show as table</summary><table><thead><tr><th>Period</th><th>Fuel</th><th>Service</th><th>km/l</th></tr></thead><tbody>${[...rows].reverse().filter(r => r.has).map(r => `<tr><td>${bucketLabel(r.key, per, true)}</td><td>${rs(r.fuel)}</td><td>${rs(r.service)}</td><td>${r.kmpl ? r.kmpl.toFixed(1) : '–'}</td></tr>`).join('')}</tbody></table></details>` : ''}`;
    const read = () => {
        const r = rows[active]; if (!r) return;
        el.querySelector('#t-read').innerHTML = `<b>${bucketLabel(r.key, per, true)}</b><span><i class="k-bar"></i>${rs(r.spend)}${r.spend ? ` <span class="muted">(fuel ${rs(r.fuel)} · service ${rs(r.service)})</span>` : ''}</span><span><i class="k-line"></i>${r.kmpl ? r.kmpl.toFixed(1) + ' km/l' : '<span class="muted">no mileage reading</span>'}</span>`;
        const band = el.querySelector('#t-band'); if (band) band.setAttribute('x', cx(active) - Math.min(slot, 70) / 2);
    };
    read();
    const pick = e => { const t = e.target.closest('.t-hit'); if (t) { active = Number(t.dataset.i); read(); } };
    const sv = el.querySelector('svg'); if (sv) { sv.addEventListener('pointermove', pick); sv.addEventListener('click', pick); }
    el.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { try { localStorage.setItem('rwb-trend', b.dataset.per); } catch { /* ignore */ } drawTrend(el, logs, svcs, tnks); });
}

/* =================== Events (like WhatsApp events) + expense splitter =================== */
const RSVP_TXT = { going: 'Going' };
const REMINDERS = [[null, 'No reminder'], [0, 'At start time'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'], [1440, '1 day before']];
const evtPast = e => new Date(e.ends_at || new Date(new Date(e.starts_at).getTime() + 6 * 36e5)) < new Date();
const tfmt = (iso, o) => new Date(iso).toLocaleString('en-IN', o);
const evtTime = iso => tfmt(iso, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
/* an event over more than one calendar day (e.g. a weekend trip) */
const evtMulti = e => !!e.ends_at && new Date(e.starts_at).toDateString() !== new Date(e.ends_at).toDateString();
const evtDays = e => Math.round((new Date(new Date(e.ends_at).toDateString()) - new Date(new Date(e.starts_at).toDateString())) / 864e5) + 1;
function evtWhen(e, short = false) {
    const wd = iso => tfmt(iso, { weekday: 'short' });
    if (evtMulti(e)) return short ? `${wd(e.starts_at)} ${evtTime(e.starts_at)} → ${wd(e.ends_at)} ${evtTime(e.ends_at)}`
        : `${tfmt(e.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })}, ${evtTime(e.starts_at)} → ${tfmt(e.ends_at, { weekday: 'short', day: 'numeric', month: 'short' })}, ${evtTime(e.ends_at)}`;
    const day = short ? wd(e.starts_at) + ',' : tfmt(e.starts_at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return `${day}${short ? '' : ','} ${evtTime(e.starts_at)}${e.ends_at ? ' – ' + evtTime(e.ends_at) : ''}`;
}
const evtDay = iso => `<span class="evt-d"><i>${tfmt(iso, { month: 'short' }).toUpperCase()}</i><b>${tfmt(iso, { day: 'numeric' })}</b><em>${tfmt(iso, { weekday: 'short' }).toUpperCase()}</em></span>`;
/* the small line above an event's name, like the website: TAG · 2 DAYS */
const evtEyebrow = e => { const t = [e.tag, evtMulti(e) ? `${evtDays(e)} days` : ''].filter(Boolean); return t.length ? `<span class="evt-eyebrow">${esc(t.join(' · '))}</span>` : ''; };
const EVT_ICON = { clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>', pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>', edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.4M8.3 13.2l7.4 4.4"/></svg>' };
/* slots left (when the event has a limit) */
const evtSlots = (e, n) => { if (!e.capacity) return ''; const left = Math.max(e.capacity - n, 0), p = Math.min(n / e.capacity, 1);
    return `<span class="evt-slots ${p >= 1 ? 'full' : p >= .6 ? 'mid' : ''}"><span><b>${left}</b> of ${e.capacity} slots left</span><i><i style="width:${Math.round(p * 100)}%"></i></i></span>`; };
const evtTile = e => `<span class="evt-tile${e.status === 'cancelled' ? ' off' : ''}${evtMulti(e) ? ' multi' : ''}">${evtDay(e.starts_at)}${evtMulti(e) ? `<span class="evt-arr" aria-label="to">↓</span>${evtDay(e.ends_at)}` : ''}</span>`;
const mapsUrl = e => e.map_url || (e.location ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.location) : '');
const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
let evLoading = null;
async function loadEvents(force) {
    if (!force && state.evd && Date.now() - state.evd.at < 60e3) return state.evd;
    if (evLoading) return evLoading;                     /* one request at a time, shared by every screen */
    evLoading = Promise.all([api.events(), api.eventCounts().catch(() => []), api.myRsvps().catch(() => [])]).then(([events, counts, mine]) =>
        state.evd = { at: Date.now(), events, counts: Object.fromEntries(counts.map(c => [c.event_id, c])), mine: Object.fromEntries(mine.filter(r => r.status === 'going').map(r => [r.event_id, r])) });   /* Going only (file 86) */
    try { return await evLoading; } finally { evLoading = null; }
}
/* Events open straight away from what's already loaded; fresh data is fetched in the background and the
   screen only redraws (without the entrance animation) if something actually changed and the rider is still on it. */
const evSig = d => JSON.stringify([d.events, d.counts, d.mine]);
function eventsRefresh(n) {
    if (state.evd && Date.now() - state.evd.at < 15e3) return;
    const before = state.evd ? evSig(state.evd) : '';
    loadEvents(true).then(d => { if (stillHere(n) && evSig(d) !== before) render(); }).catch(() => {});
}
async function viewEvents() {
    const n = navN;
    let d = state.evd || await loadEvents(true);
    /* a link to an event that isn't loaded yet (just posted): fetch before saying it's gone */
    if (state.param && !d.events.some(x => String(x.id) === state.param) && Date.now() - d.at > 3e3) d = await loadEvents(true);
    eventsRefresh(n);
    if (state.param) { const e = d.events.find(x => String(x.id) === state.param); if (e) return eventPage(e); toast('That event is no longer available', true); }
    const tab = state.evtTab || 'up';
    const up = d.events.filter(e => !evtPast(e)), past = d.events.filter(evtPast).reverse();
    const list = tab === 'up' ? up : past;
    app.innerHTML = top('Events') + `
        ${isMod() ? '<button class="btn block evt-create" data-act="evt-new">＋ Create event</button>' : ''}
        <div class="seg" role="tablist" style="margin-top:${isMod() ? 14 : 0}px"><button role="tab" aria-selected="${tab === 'up'}" data-act="evt-tab" data-t="up">Upcoming${up.length ? ` (${up.length})` : ''}</button><button role="tab" aria-selected="${tab === 'past'}" data-act="evt-tab" data-t="past">Past</button></div>
        ${list.length ? `<div class="list">${list.map(e => eventCard(e, d)).join('')}</div>`
            : `<div class="card empty"><b>${tab === 'up' ? 'No upcoming events' : 'No past events yet'}</b>${tab === 'up' ? (isMod() ? 'Create a ride or meet-up and every member gets a notification.' : 'Rides and meet-ups posted by the RWB team show up here.') : ''}</div>`}`;
    actions = { evt: el => location.hash = '#events/' + el.dataset.id, 'evt-new': () => eventForm(), 'evt-tab': el => { state.evtTab = el.dataset.t; viewEvents(); } };
    if (isMod() && !isFam() && !state.needAttAt) { state.needAttAt = Date.now(); api.needAttendance?.().then(ids => { const was = JSON.stringify(state.needAtt || []); state.needAtt = ids || []; if (stillHere(n) && JSON.stringify(state.needAtt) !== was) viewEvents(); }).catch(() => { state.needAtt = []; }); }
}
function faceStack(faces = [], more = 0) {
    return `<span class="faces">${faces.map(f => face(f, 'avatar xs')).join('')}${more > 0 ? `<span class="avatar xs more">+${more}</span>` : ''}</span>`;
}
/* Events v2 (file 86): only "Going", a landscape cover photo (like WhatsApp events), team-only WhatsApp sharing */
const evtCover = (e, cls = '') => e.cover_url
    ? `<span class="evt-cover ${cls}"><img src="${esc(e.cover_url)}" alt="" loading="lazy" onload="this.classList.add('in')" onerror="this.parentNode.classList.add('none')"></span>`
    : `<span class="evt-cover blank ${cls}"><b>${esc(tfmt(e.starts_at, { day: 'numeric' }))}</b><em>${esc(tfmt(e.starts_at, { month: 'short' }))}</em></span>`;
function eventCard(e, d) {
    const c = d.counts[e.id] || { going: 0, guests: 0, faces: [] }, me = d.mine[e.id], fam = isFam();
    const n = c.going + c.guests, past = evtPast(e), off = e.status === 'cancelled';
    const need = isMod() && past && !off && (state.needAtt || []).includes(e.id);
    return `<button class="card tap evt-card v2 rl${rlOf(e)}${off ? ' cancelled' : ''}${past ? ' past' : ''}" data-act="evt" data-id="${e.id}">
        ${evtCover(e, 'sm')}
        <span class="evt-cbody">
            <span class="evt-crow">${evtTile(e)}<span class="grow"><span class="rl-chip rl${rlOf(e)}">Ride Level ${rlOf(e)}</span>${evtEyebrow(e)}<b>${esc(e.title)}</b><span class="evt-fact">${EVT_ICON.clock}${esc(evtWhen(e, true))}</span>${e.location ? `<span class="evt-fact">${EVT_ICON.pin}${esc(e.location)}</span>` : ''}${!off && !past ? evtSlots(e, n) : ''}</span></span>
            <span class="evt-meta">${off ? '<span class="badge">Cancelled</span>' : `${n ? faceStack(c.faces, c.going - c.faces.length) : ''}<span class="small muted">${n ? `${n} ${past ? 'went' : 'going'}` : past ? 'Past event' : 'Be the first to join'}</span>`}
                ${need ? '<span class="evt-me att">Mark attendance</span>' : me ? `<span class="evt-me going">${past ? 'You went' : "You're going"}</span>` : !off && !past && !fam ? (lvOf(state.me) >= rlOf(e) || isMod() ? '<span class="evt-me ask">Join</span>' : `<span class="evt-me lock">Level ${rlOf(e)}+</span>`) : ''}</span>
        </span></button>`;
}
state.evPeople = {};
async function eventPage(e) {
    const n = navN, d = state.evd, me = d.mine[e.id], mod = isMod(), myUid = state.myId ??= await api.myId(), fam = isFam();
    /* who's going: shown from the last visit straight away, then refreshed */
    const cached = state.evPeople[e.id], people = (cached || []).filter(p => p.status === 'going');
    api.eventPeople(e.id).then(p => {
        state.evPeople[e.id] = p;
        if (!stillHere(n)) return;
        if (!cached || JSON.stringify(p) !== JSON.stringify(cached)) render(); else if (!fam && (me || mod)) drawExpenses(e, p.filter(x => x.status === 'going'), myUid);
    }).catch(() => { if (!cached) { state.evPeople[e.id] = []; if (stillHere(n)) render(); } });
    const going = people, guests = going.reduce((a, p) => a + p.guests, 0), cnt = d.counts[e.id];
    const headcount = cached ? going.length + guests : cnt ? cnt.going + cnt.guests : 0;
    const live = e.status === 'live', past = evtPast(e), full = !!e.capacity && headcount >= e.capacity;
    const lvOk = mod || lvOf(state.me) >= rlOf(e), started = new Date(e.starts_at) <= new Date();
    /* the RWB team (admins + coordinators) can add or take anyone off the list (file 86), also after the event */
    const team = mod && !fam && live && !!cached && people.every(p => 'member_id' in p);
    const row = p => `<div class="row">${lvFace(p, 'avatar sm')}<span class="grow">${esc(firstName(p))} ${lvTag(p)}${p.user_id && p.user_id === myUid ? ' <span class="muted">(you)</span>' : ''}${p.set_by_name || (mod && p.on_app === false) ? `<span class="evt-by">${[mod && p.on_app === false ? 'Not on the app' : '', p.set_by_name ? 'Added by ' + esc(p.set_by_name) : ''].filter(Boolean).join(' · ')}</span>` : ''}</span>${p.guests ? '<span class="badge">+1 guest</span>' : ''}${team && p.member_id != null ? `<button class="evt-pm" data-act="evt-pm" data-m="${p.member_id}" aria-label="Change ${esc(firstName(p))}">${EVT_ICON.edit}</button>` : ''}</div>`;
    const when = evtMulti(e)
        ? `<div><span>Starts</span><b>${esc(tfmt(e.starts_at, { weekday: 'short', day: 'numeric', month: 'short' }))}</b><em>${esc(evtTime(e.starts_at))}</em></div><i class="evt-wto" aria-hidden="true">→</i><div><span>Ends</span><b>${esc(tfmt(e.ends_at, { weekday: 'short', day: 'numeric', month: 'short' }))}</b><em>${esc(evtTime(e.ends_at))}</em></div>`
        : `<div><span>When</span><b>${esc(tfmt(e.starts_at, { weekday: 'short', day: 'numeric', month: 'short' }))}</b><em>${esc(evtTime(e.starts_at))}${e.ends_at ? ' – ' + esc(evtTime(e.ends_at)) : ''}</em></div>`;
    const calBtn = live && !past ? `<a class="evt-calbtn" href="${esc(gcalUrl(e))}" target="_blank" rel="noopener" aria-label="Add to calendar">${ICON.cal}</a>` : '';
    const join = !live || past || fam ? (calBtn ? `<div class="evt-jrow">${calBtn}</div>` : '')
        : `<div class="evt-jrow">${me ? `<div class="evt-join on"><span class="evt-yes">✓ You're going</span><button class="link-btn" data-act="rsvp" data-s="no">Not going</button></div>`
            : full ? '<button class="btn evt-go" disabled>Event full</button>' : !lvOk ? `<button class="btn evt-go lock" data-act="rl-ask">Message admin to join</button>` : '<button class="btn evt-go" data-act="rsvp" data-s="going">I\'m going 🏍️</button>'}${calBtn}</div>
            ${!me && !lvOk && live && !past ? `<p class="small muted rl-note">Ride Level ${rlOf(e)} · you're Warrior Level ${lvOf(state.me)}</p>` : ''}
            ${me && e.allow_guests ? `<label class="switch evt-guestsw">Bringing a guest (+1)<input type="checkbox" id="evt-guest"${me.guests ? ' checked' : ''}></label>` : ''}`;
    app.innerHTML = top('Events') + `
        <a class="back-link" href="#events">‹ All events</a>
        <section class="card evt-hero v2 rl${rlOf(e)}${live ? '' : ' cancelled'}">
            <div class="evt-cwrap">${evtCover(e, 'big')}${mod && !fam ? `<button class="evt-sharebtn" data-act="evt-share" aria-label="Share event">${EVT_ICON.share}</button>` : ''}</div>
            <div class="evt-hbody">
                <span class="rl-row"><span class="rl-chip rl${rlOf(e)}">Ride Level ${rlOf(e)}</span><button class="rl-i" data-act="rl-info" aria-label="About Ride Levels">${INFO_I}</button></span>${evtEyebrow(e)}<h2 class="evt-title">${esc(e.title)}</h2>${!live ? '<span class="badge">Cancelled</span>' : past ? '<span class="badge">Ended</span>' : ''}
                <div class="evt-when">${when}</div>
                ${e.location ? `<div class="evt-place v2">${EVT_ICON.pin}<b>${esc(e.location)}</b>${mapsUrl(e) ? `<a href="${esc(mapsUrl(e))}" target="_blank" rel="noopener">Maps ↗</a>` : ''}</div>` : ''}
                ${live && !past && e.capacity ? evtSlots(e, headcount) : ''}
                ${e.call_link || (e.reminder_minutes != null && live && !past) ? `<div class="evt-chips">${e.call_link ? `<a href="${esc(safeUrl(e.call_link))}" target="_blank" rel="noopener">📞 Join the call</a>` : ''}${e.reminder_minutes != null && live && !past ? `<span>⏰ Reminder ${esc(REMINDERS.find(r => r[0] === e.reminder_minutes)?.[1].toLowerCase() || '')}</span>` : ''}</div>` : ''}
                ${join}
            </div>
        </section>
        ${e.description ? `<section class="section"><h2>About</h2><div class="card evt-about"><p class="evt-desc clamp" id="evt-desc">${linkify(e.description)}</p><button class="link-btn evt-more" id="evt-more" hidden>Show more</button></div></section>` : ''}
        ${ridePlanSec(e)}${rideLive(e)}
        <section class="section"><div class="evt-whohead"><h2>${past ? 'Who went' : "Who's going"}${cached && headcount ? ` <span class="muted">${headcount}</span>` : ''}</h2>${team ? `<span class="btns">${going.length ? '<button class="btn sm ghost" data-act="evt-copy">Share list</button>' : ''}<button class="btn sm" data-act="evt-add">＋ Add rider</button></span>` : ''}</div>
            <div class="card">${!cached ? SKEL(2) : going.length ? `<div class="evt-plist">${going.map(row).join('')}</div>${guests ? `<p class="small muted" style="margin-top:10px">${going.length} rider${going.length === 1 ? '' : 's'} + ${guests} guest${guests === 1 ? '' : 's'}</p>` : ''}` : `<p class="muted small">${past ? 'Nobody was on the list.' : fam ? 'Nobody yet.' : 'Nobody yet. Be the first!'}</p>`}</div></section>
        ${mod && !fam && live && started ? `<section class="section"><div class="evt-whohead"><h2>Attendance</h2><button class="btn sm" data-act="att">${(state.needAtt || []).includes(e.id) ? 'Mark attendance' : 'Edit'}</button></div><div class="card"><p class="small muted" id="att-sum">…</p></div></section>` : ''}
        ${fam ? '' : `<section class="section" id="exp-sec"><h2>Expenses</h2><div id="exp-body">${me || mod ? SKEL(2) : `<div class="card empty"><b>Split costs with the group</b>Join the event to see and add shared expenses.</div>`}</div></section>`}
        ${mod ? `<section class="section"><h2>Organiser</h2><div class="btns">${live ? '<button class="btn ghost" data-act="evt-edit">Edit</button><button class="btn ghost" data-act="evt-cancel">Cancel event</button>' : ''}<button class="btn danger" data-act="evt-del">Delete</button></div></section>` : ''}`;
    actions = {
        rsvp: b => busy(b, async () => { const go = b.dataset.s === 'going';
            if (!go && !await confirmBox(`Not going to “${e.title}” anymore?`)) return;
            await api.rsvp(e.id, go ? 'going' : 'no', 0); delete state.evPeople[e.id]; await loadEvents(true); toast(go ? "You're going 🏍️ Everyone can see you joined." : "You're off the list"); render(); }),
        'evt-share': b => { if (b.disabled) return; b.disabled = true; shareEvent(e, headcount).catch(er => toast(er.message || 'Could not share', true)).finally(() => { b.disabled = false; }); },
        'evt-edit': () => eventForm(e),
        'rl-info': () => rideLevelInfo(e),
        'rl-ask': b => askToJoin(e, b),
        att: () => attendanceSheet(e),
        'evt-add': () => evtTeamFind(e),
        'evt-pm': b => { const p = people.find(x => String(x.member_id) === b.dataset.m); if (p) evtTeamPick(e, { member_id: p.member_id, full_name: p.full_name, nickname: p.nickname, avatar_url: p.avatar_url, on_app: p.on_app, status: 'going', guests: p.guests }); },
        'evt-copy': () => evtShareList(e, going),
        'evt-track-share': () => shareSheet(e.id, e.title),
        'plan-edit': () => planEditor(e), 'plan-route': () => routeEditor(e), 'plan-rmap': () => routeMapSheet(e), 'plan-bike': b => busy(b, () => planBike(e)), 'plan-phone': b => busy(b, () => planPhone(e)), 'plan-gm': b => busy(b, () => planGm(e)), 'plan-share': () => planShare(e),
        'evt-cancel': async b => { if (await confirmBox(`Cancel “${e.title}”? Everyone gets a notification.`)) busy(b, async () => { await api.saveEvent({ id: e.id, status: 'cancelled' }); await loadEvents(true); toast('Event cancelled'); render(); }); },
        'evt-del': async b => { if (await confirmBox(`Delete “${e.title}” with its RSVPs and expenses? This can't be undone.`)) busy(b, async () => { if (e.cover_url) await api.eventCover(e.id, null).catch(() => {}); await api.deleteEvent(e.id); await loadEvents(true); location.hash = '#events'; toast('Deleted'); }); }
    };
    const g = $('#evt-guest'); if (g) g.onchange = () => busy(null, async () => { try { await api.rsvp(e.id, 'going', g.checked ? 1 : 0); } catch (er) { g.checked = false; throw er; } delete state.evPeople[e.id]; await loadEvents(true); toast(g.checked ? 'Guest added' : 'Guest removed'); render(); });
    if (!fam && cached && (me || mod)) drawExpenses(e, going, myUid);
    planFromLink(e);
    const attSum = $('#att-sum'); if (attSum) api.attendance(e.id).then(r => { if (!stillHere(n)) return; const a = r.filter(x => x.attended).length, g = r.filter(x => x.going).length; attSum.textContent = a ? `${a} attended${g ? ` · ${g} were going` : ''}` : `Not marked yet${g ? ` · ${g} were going` : ''}`; }).catch(() => { attSum.textContent = ''; });
    const dsc = $('#evt-desc'), more = $('#evt-more');   /* About: 3 lines, Show more / Show less */
    if (dsc && more) { if (dsc.scrollHeight > dsc.clientHeight + 4) { more.hidden = false; more.onclick = () => { const open = dsc.classList.toggle('clamp'); more.textContent = open ? 'Show more' : 'Show less'; }; } else dsc.classList.remove('clamp'); }
}
/* ---- WhatsApp sharing: only admins and coordinators (members open the event in the app) ---- */
function eventShareText(e, heads) {
    const pl = planOf(e);
    return `📅 *${e.title}*${e.tag ? ` · ${e.tag}` : ''}\n🗓 ${evtWhen(e)}${e.location ? `\n📍 ${e.location}${mapsUrl(e) ? '\n🗺 ' + mapsUrl(e) : ''}` : ''}${pl && !e.location ? `\n🧭 Ride to ${pl.dest.name}` : ''}${e.capacity ? `\n🎟 ${Math.max(e.capacity - heads, 0)} of ${e.capacity} slots left` : heads ? `\n🏍️ ${heads} going` : ''}${e.description ? `\n\n${e.description}` : ''}\n\n👉 Join in the RWB App: https://roninwb.in/app/#events/${e.id}`;
}
/* The event's share card: a 1080×1350 picture (fits WhatsApp, Instagram and Facebook) with the cover, title, date, place
   and slots, shared with the event text through the phone's share menu (admins and coordinators only). */
const cardImg = src => new Promise((res, rej) => { const i = new Image(); if (!src.startsWith('data:')) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
async function eventCard1080(e, heads) {
    const W = 1080, H = 1350, CH = 560, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), D = "'Barlow Condensed','Arial Narrow',sans-serif", B = "'Barlow',system-ui,sans-serif";
    await Promise.all(['800 100px "Barlow Condensed"', '600 40px "Barlow"', '700 40px "Barlow"'].map(f => document.fonts?.load(f).catch(() => {})));
    x.fillStyle = '#0f0b09'; x.fillRect(0, 0, W, H);
    /* cover, or the orange banner */
    let cover = null; if (e.cover_url) cover = await cardImg(e.cover_url).catch(() => null);
    if (cover) { const r = Math.max(W / cover.naturalWidth, CH / cover.naturalHeight), w = cover.naturalWidth * r, h = cover.naturalHeight * r; x.save(); x.beginPath(); x.rect(0, 0, W, CH); x.clip(); x.drawImage(cover, (W - w) / 2, (CH - h) / 2, w, h); x.restore(); }
    else { const g = x.createLinearGradient(0, 0, W, CH); g.addColorStop(0, '#3a1d0e'); g.addColorStop(.55, '#a8431a'); g.addColorStop(1, '#f0712f'); x.fillStyle = g; x.fillRect(0, 0, W, CH);
        x.fillStyle = 'rgba(255,255,255,.95)'; x.font = `800 260px ${D}`; x.textBaseline = 'alphabetic'; x.fillText(tfmt(e.starts_at, { day: 'numeric' }), 64, CH - 110);
        x.font = `700 64px ${B}`; x.fillText(tfmt(e.starts_at, { month: 'long' }).toUpperCase(), 72, CH - 40); }
    const fade = x.createLinearGradient(0, CH - 220, 0, CH + 2); fade.addColorStop(0, 'rgba(15,11,9,0)'); fade.addColorStop(1, '#0f0b09'); x.fillStyle = fade; x.fillRect(0, CH - 220, W, 222);
    /* text */
    let y = CH + 40; const L = 72, maxW = W - 2 * L;
    const pill = (t, px, py, bg, fg, f) => { x.font = f; const w = x.measureText(t).width + 56; x.fillStyle = bg; x.beginPath(); x.roundRect(px, py, w, 72, 36); x.fill(); x.fillStyle = fg; x.textBaseline = 'middle'; x.fillText(t, px + 28, py + 38); return w; };
    const when = `${tfmt(e.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })} · ${evtTime(e.starts_at)}`.toUpperCase();
    pill(when, L, y - 36, '#f0712f', '#fff', `700 34px ${B}`);
    y += 90;
    if (e.tag) { x.font = `700 30px ${B}`; x.fillStyle = '#f5a06d'; x.textBaseline = 'alphabetic'; x.fillText([...e.tag.toUpperCase()].join(String.fromCharCode(8202)), L, y); y += 22; }
    x.font = `800 104px ${D}`; x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
    const words = e.title.toUpperCase().split(/\s+/), lines = []; let ln = '';
    for (const w of words) { const t = ln ? ln + ' ' + w : w; if (x.measureText(t).width > maxW && ln) { lines.push(ln); ln = w; } else ln = t; }
    if (ln) lines.push(ln);
    if (lines.length > 3) { lines.length = 3; lines[2] = lines[2].replace(/\s*\S*$/, '') + '…'; }
    for (const t of lines) { y += 96; x.fillText(t, L, y); }
    y += 24;
    const fact = (icon, t) => { if (y > H - 230) return; y += 60; x.font = `600 40px ${B}`; x.fillStyle = '#f0712f'; x.fillText(icon, L, y); x.fillStyle = 'rgba(255,255,255,.88)';
        let s2 = t; while (x.measureText(s2).width > maxW - 64 && s2.length > 4) s2 = s2.slice(0, -2); x.fillText(s2 === t ? t : s2 + '…', L + 64, y); };
    if (evtMulti(e)) fact('⏱', `Till ${tfmt(e.ends_at, { weekday: 'short', day: 'numeric', month: 'short' })}, ${evtTime(e.ends_at)}`);
    else if (e.ends_at) fact('⏱', `${evtTime(e.starts_at)} – ${evtTime(e.ends_at)}`);
    if (e.location) fact('📍', e.location);
    if (e.capacity) fact('🎟', `${Math.max(e.capacity - heads, 0)} of ${e.capacity} slots left`);
    else if (heads) fact('🏍', `${heads} rider${heads === 1 ? '' : 's'} going`);
    await cardBrand(x, W, H, 'JOIN THE RIDE');
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .9));
    return new File([blob], `rwb-${(e.title || 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'event'}.jpg`, { type: 'image/jpeg' });
}
/* the RWB bar at the bottom of every share card: club logo, name, roninwb.in and a button */
async function cardBrand(x, W, H, cta) {
    const L = 72, D = "'Barlow Condensed','Arial Narrow',sans-serif", B = "'Barlow',system-ui,sans-serif", by = H - 150;
    x.textAlign = 'left'; x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(0, by - 2, W, 2);
    const logo = await cardImg('icons/logo-384.png').catch(() => null);
    if (logo) { x.save(); x.beginPath(); x.arc(L + 48, by + 74, 48, 0, Math.PI * 2); x.clip(); x.drawImage(logo, L, by + 26, 96, 96); x.restore(); }
    x.font = `700 32px ${B}`; const jw = x.measureText(cta).width + 64;
    const jg = x.createLinearGradient(W - L - jw, 0, W - L, 0); jg.addColorStop(0, '#ffa766'); jg.addColorStop(1, '#cf5119');
    x.fillStyle = jg; x.beginPath(); x.roundRect(W - L - jw, by + 40, jw, 72, 36); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(cta, W - L - jw + 32, by + 78);
    const fit = (t, mw) => { while (x.measureText(t).width > mw && t.length > 3) t = t.slice(0, -2).trimEnd() + '…'; return t; }, tw = W - L - jw - 28 - (L + 124);
    x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; x.font = `800 46px ${D}`; x.fillText('RWB', L + 124, by + 70);
    x.fillStyle = 'rgba(255,255,255,.62)'; x.font = `600 26px ${B}`; x.fillText(fit('Ronin Warriors of Bengal · roninwb.in', tw), L + 124, by + 108);
}
/* hand a share card to the phone: the Android app's share menu, the browser's, or a sheet to save it */
async function shareCard(file, text, title) {
    const T = RwbTrack();
    if (T?.shareImage) { try { await T.shareImage({ data: await blobB64(file), name: file.name, text, title }); return; } catch (er) { if (!/not implemented|unimplemented/i.test(er?.message || '')) throw er; } }
    try { if (navigator.canShare?.({ files: [file], text })) { await navigator.share({ files: [file], text }); return; } }
    catch (er) { if (er?.name === 'AbortError') return; }
    const url = URL.createObjectURL(file);
    openSheet('Share', `<img class="evt-cardprev" src="${url}" alt="">
        <div class="btns" style="margin-top:12px"><a class="btn" href="${url}" download="${esc(file.name)}">Save picture</a>${text ? '<button class="btn ghost" data-x="wa">WhatsApp text</button>' : ''}</div>`, body => {
        const wa = body.querySelector('[data-x=wa]'); if (wa) wa.onclick = () => openWA(waShare(text));
    });
}
const blobB64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(b); });
async function shareEvent(e, heads) {
    await shareCard(await eventCard1080(e, heads), eventShareText(e, heads), e.title);
}
function evtShareList(e, going) {
    const total = going.length + going.reduce((a, p) => a + p.guests, 0);
    const text = `📅 *${e.title}*\n🗓 ${evtWhen(e)}\n\n*${evtPast(e) ? 'Went' : 'Going'} (${total})*\n${going.map((p, i) => `${i + 1}. ${realFirst(p)}${p.guests ? ' +1 guest' : ''}`).join('\n')}${evtPast(e) ? '' : `\n\n👉 Not on the list? Join in the RWB App: https://roninwb.in/app/#events/${e.id}`}`;
    openWA(waShare(text));
}
/* ---- RWB team: manage who's going (file 86) ---- */
const teamErr = er => /event_(team_set|find_members)|schema cache|function/i.test(er?.message || '') ? new Error('This needs a quick update on the RWB server first. Please try again later.') : er;
async function evtTeamSaved(e, msg) {
    delete state.evPeople[e.id];
    const [p] = await Promise.all([api.eventPeople(e.id).catch(() => null), loadEvents(true)]);
    if (p) state.evPeople[e.id] = p;
    toast(msg);
    if (location.hash === '#events/' + e.id) render();
}
/* search members (name, nickname, bike number or last 4+ digits of the phone) */
/* the RWB team: who came on this ride (each marked ride counts towards the rider's Warrior Level, file 100) */
function attendanceSheet(e, list = null) {
    openSheet('Attendance', `<p class="small muted" style="margin:-4px 0 10px">${esc(e.title)} · ${esc(tfmt(e.starts_at, { weekday: 'short', day: 'numeric', month: 'short' }))}</p><div id="att-list">${list ? '' : SKEL(4)}</div>
        <button class="btn ghost block" data-x="add" style="margin-top:12px">＋ Add someone who came</button>
        <div id="att-find" hidden><input class="search" type="search" id="att-q" placeholder="Search name or bike number" aria-label="Search members" style="margin-top:10px"><div class="list" id="att-res"></div></div>`, async body => {
        const box = body.querySelector('#att-list');
        let rows = list || await api.attendance(e.id).catch(er => { toast(er.message, true); return []; });
        const draw = () => { box.innerHTML = rows.length ? `<div class="group">${rows.map((r, i) => `<label class="att-row">${lvFace(r, 'avatar sm')}<span class="grow"><b>${esc(firstName(r))}</b> ${lvTag(r)}<span class="small muted">${r.going ? 'Was going' : 'Added by the team'}</span></span><span class="switch-only"><input type="checkbox" data-i="${i}"${r.attended ? ' checked' : ''}></span></label>`).join('')}</div>` : '<div class="card empty">Nobody was on the Going list. Add who came.</div>'; };
        draw();
        box.onchange = ev => { const cb = ev.target.closest('input[data-i]'); if (!cb) return; const r = rows[Number(cb.dataset.i)], was = lvOf(r);
            busy(null, async () => { try { const lv = await api.attendSet(e.id, r.member_id, cb.checked); r.attended = cb.checked; r.warrior_level = lv;
                    state.needAtt = (state.needAtt || []).filter(x => x !== e.id); state.dir = null; delete state.evPeople[e.id];
                    if (lv > was) toast(`🏅 ${firstName(r)} is now Warrior Level ${lv}!`); draw(); }
                catch (er) { cb.checked = !cb.checked; throw er; } }); };
        const find = body.querySelector('#att-find'), q = body.querySelector('#att-q'), res = body.querySelector('#att-res');
        body.querySelector('[data-x=add]').onclick = () => { find.hidden = false; q.focus(); };
        let t, hits = [];
        q.oninput = () => { clearTimeout(t); t = setTimeout(async () => { hits = (await api.eventFind(e.id, q.value).catch(() => [])).filter(m => !rows.some(r => r.member_id === m.member_id));
            res.innerHTML = hits.map((m, i) => `<button class="bike-row" data-h="${i}">${face(m, 'avatar sm')}<span class="grow">${esc(m.full_name)}</span><span class="btn sm">Came</span></button>`).join('') || (q.value.trim().length >= 2 ? '<p class="small muted">No one found.</p>' : ''); }, 250); };
        res.onclick = ev => { const b = ev.target.closest('[data-h]'); if (!b) return; const m = hits[Number(b.dataset.h)];
            busy(b, async () => { const lv = await api.attendSet(e.id, m.member_id, true); rows.push({ member_id: m.member_id, full_name: m.full_name, nickname: m.nickname, avatar_url: m.avatar_url, warrior_level: lv, going: false, attended: true });
                state.needAtt = (state.needAtt || []).filter(x => x !== e.id); q.value = ''; res.innerHTML = ''; find.hidden = true; draw(); }); };
    });
}
function evtTeamFind(e) {
    openSheet('Add a rider', `<input type="search" id="evf-q" class="evt-find" placeholder="Name, nickname, bike number or phone" autocomplete="off" enterkeyhint="search" aria-label="Search members">
        <div id="evf-res" class="group evt-findres"></div>`, body => {
        const q = body.querySelector('#evf-q'), res = body.querySelector('#evf-res'); let t, seq = 0, rows = [];
        const draw = () => { res.innerHTML = rows.length ? rows.map((m, i) => `<button class="bike-row evt-fr" data-i="${i}">${face(m, 'avatar sm')}<span class="grow"><b>${esc(firstName(m))}</b><span class="small muted">${[m.full_name, m.vrn, m.on_app ? '' : 'Not on the app'].filter(Boolean).map(esc).join(' · ')}</span></span>${m.status === 'going' ? '<span class="evt-me going">Going</span>' : '<span class="evt-add-go">＋</span>'}</button>`).join('')
            : q.value.trim().length >= 2 ? '<p class="small muted" style="padding:12px">No member found. Try another spelling, the bike number or the phone number.</p>' : ''; };
        const run = async () => { const v = q.value.trim(), my = ++seq; if (v.length < 2) { rows = []; draw(); return; }
            try { const r = await api.eventFind(e.id, v); if (my === seq) { rows = r; draw(); } } catch (er) { if (my === seq) toast(teamErr(er).message, true); } };
        q.oninput = () => { clearTimeout(t); t = setTimeout(run, 300); };
        res.onclick = ev => { const b = ev.target.closest('.evt-fr'); if (!b) return; const m = rows[+b.dataset.i];
            if (m.status === 'going') return evtTeamPick(e, m, true);
            const nm = firstName(m);
            busy(b, async () => { try { await api.eventTeamSet(e.id, m.member_id, 'going', 0); } catch (er) { throw teamErr(er); }
                m.status = 'going'; draw(); toast(`${nm} is on the Going list`); evtTeamSaved(e, `${nm} is on the Going list`).catch(() => {}); }); };
        setTimeout(() => q.focus(), 60);
    });
}
/* one member on the list: +1 guest, or take them off */
function evtTeamPick(e, m, fromFind = false) {
    const name = firstName(m), past = evtPast(e);
    openSheet(name, `<div class="row" style="margin-bottom:12px">${face(m, 'avatar')}<span class="grow"><b>${esc(name)}</b><span class="small muted" style="display:block">${m.full_name && m.full_name !== name ? esc(m.full_name) + ' · ' : ''}On the ${past ? 'Went' : 'Going'} list${m.on_app ? '' : ' · not on the app yet'}</span></span></div>
        ${e.allow_guests ? `<label class="switch">Bringing a guest (+1)<input type="checkbox" id="evt-tg"${m.guests ? ' checked' : ''}></label>` : ''}
        <button class="btn ghost block evt-offbtn" data-x="off" style="margin-top:14px">Take ${esc(name)} off the list</button>
        ${fromFind ? '<button class="btn ghost block" data-x="back" style="margin-top:8px">‹ Back to search</button>' : ''}`, body => {
        const set = (b, st, guests = 0) => busy(b, async () => {
            try { await api.eventTeamSet(e.id, m.member_id, st, guests); } catch (er) { throw teamErr(er); }
            closeSheet();
            await evtTeamSaved(e, st === null ? `${name} taken off the list` : guests ? `+1 guest added for ${name}` : `Guest removed for ${name}`);
        });
        body.querySelector('[data-x=off]').onclick = ev => set(ev.currentTarget, null);
        const g = body.querySelector('#evt-tg'); if (g) g.onchange = () => set(null, 'going', g.checked ? 1 : 0);
        const bk = body.querySelector('[data-x=back]'); if (bk) bk.onclick = () => evtTeamFind(e);
    });
}
function gcalUrl(e) {
    const z = iso => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const end = e.ends_at || new Date(new Date(e.starts_at).getTime() + 2 * 36e5).toISOString();
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${z(e.starts_at)}/${z(end)}&details=${encodeURIComponent((e.description || '') + '\n\nhttps://roninwb.in/app/#events/' + e.id)}&location=${encodeURIComponent(e.location || '')}`;
}
/* event cover: crop to 16:9 (pos 0–1 slides the crop along the long side) and shrink to ≤ ~260 KB WebP (JPEG where WebP can't be made) */
async function makeCover(img, pos = .5) {
    const W0 = img.naturalWidth, H0 = img.naturalHeight, R = 16 / 9;
    let sw = W0, sh = W0 / R, sx = 0, sy = (H0 - sh) * pos;
    if (sh > H0) { sh = H0; sw = H0 * R; sy = 0; sx = (W0 - sw) * pos; }
    let blob;
    for (const [w0, q] of [[1280, .74], [1280, .62], [1024, .6], [880, .55]]) {
        const w = Math.min(w0, Math.round(sw)), h = Math.round(w / R);
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const cx = cv.getContext('2d'); cx.fillStyle = '#000'; cx.fillRect(0, 0, w, h); cx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
        blob = await new Promise(r => cv.toBlob(r, 'image/webp', q));
        if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q + .06));
        if (blob.size <= 260e3) break;
    }
    return new File([blob], blob.type === 'image/webp' ? 'cover.webp' : 'cover.jpg', { type: blob.type });
}
const EVT_TAGS = ['Small Ride', 'Sunday Highs Ride', 'Long Tour', 'Training Session', 'Service Camp', 'Event'];
function eventForm(e = null) {
    const r = e ? { ...e } : { reminder_minutes: 60, allow_guests: false };
    const tagPick = !r.tag ? '' : EVT_TAGS.includes(r.tag) ? r.tag : 'Custom';
    const start = toLocalInput(r.starts_at), end = toLocalInput(r.ends_at), sameDay = !end || end.slice(0, 10) === start.slice(0, 10);
    const cov = { url: r.cover_url || null, img: null, pos: .5, file: null, changed: false };
    openSheet(e ? 'Edit event' : 'Create event', `<form id="evf" class="evt-form">
        <div class="evt-cpick"><button type="button" class="evt-cprev" id="cv-prev" aria-label="Cover photo"></button>
            <input type="file" id="cv-file" accept="${PHOTO_ACCEPT}" hidden>
            <label id="cv-pos-wrap" hidden>Move the photo<input type="range" id="cv-pos" min="0" max="100" value="50"></label>
            <div class="btns" id="cv-btns"></div>
</div>
        <input name="title" class="evt-name" required maxlength="100" placeholder="Event name" value="${esc(r.title || '')}" aria-label="Event name">
        <textarea name="description" maxlength="2000" placeholder="Description (optional)" aria-label="Description">${esc(r.description || '')}</textarea>
        <div class="grid2"><label>Date<input type="date" name="d1" required value="${start.slice(0, 10)}"></label><label>Time<input type="time" name="t1" required value="${start.slice(11, 16)}"></label></div>
        <label class="switch"><span>Same day<span class="hint" style="display:block">Turn off for trips or rides that end on another day</span></span><input type="checkbox" id="same-day"${sameDay ? ' checked' : ''}></label>
        <div class="grid2" id="end-wrap"><label id="d2-wrap"${sameDay ? ' hidden' : ''}>End date<input type="date" name="d2" value="${end.slice(0, 10)}"></label><label>End time <span class="hint" id="t2-hint"${sameDay ? '' : ' hidden'}>(optional)</span><input type="time" name="t2" value="${end.slice(11, 16)}"></label></div>
        <label>Location<input name="location" maxlength="200" placeholder="e.g. Nicco Park gate, Salt Lake" value="${esc(r.location || '')}"></label>
        <label>Google Maps link <span class="hint">(optional; we'll search the location if empty)</span><input name="map_url" type="url" inputmode="url" placeholder="https://maps.app.goo.gl/…" value="${esc(r.map_url || '')}"></label>
        <label>Call link <span class="hint">(optional, WhatsApp or Meet)</span><input name="call_link" type="url" inputmode="url" placeholder="https://call.whatsapp.com/…" value="${esc(r.call_link || '')}"></label>
        <label>Reminder<select name="reminder">${REMINDERS.map(([v, t]) => `<option value="${v ?? ''}"${v === r.reminder_minutes ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <div class="grid2"><label>Tag <span class="hint">(optional)</span><select name="tag_pick">${['', ...EVT_TAGS, 'Custom'].map(t => `<option value="${esc(t)}"${t === tagPick ? ' selected' : ''}>${t ? esc(t) : 'No tag'}</option>`).join('')}</select></label>
            <label>Slots <span class="hint">(optional)</span><input name="capacity" type="number" inputmode="numeric" min="1" max="10000" placeholder="No limit" value="${r.capacity || ''}"></label></div>
        <div class="rl-pick"><span class="rl-plabel">Ride Level</span><div class="rl-opts" role="radiogroup" aria-label="Ride Level">${[1, 2, 3, 4].map(k => `<label class="rl-opt rl${k}"><input type="radio" name="ride_level" value="${k}"${k === rlOf(r) ? ' checked' : ''}><span>${k}</span></label>`).join('')}</div><span class="small muted" id="rl-hint">${rlOf(r) === 1 ? 'Open to every warrior' : `Warrior Level ${rlOf(r)} and above`}</span></div>
        <label id="tag-custom"${tagPick === 'Custom' ? '' : ' hidden'}>Custom tag<input name="tag" maxlength="40" placeholder="e.g. Night Ride" value="${esc(tagPick === 'Custom' ? r.tag || '' : '')}"></label>
        <label class="switch"><span>Show on roninwb.in<span class="hint" style="display:block">Title, date, place and slots left appear on the website's Events</span></span><input type="checkbox" name="on_website"${r.on_website !== false ? ' checked' : ''}></label>
        <label class="switch"><span>Allow guests<span class="hint" style="display:block">People can bring one additional guest</span></span><input type="checkbox" name="allow_guests"${r.allow_guests ? ' checked' : ''}></label>
        <button class="btn block">${e ? 'Save changes' : 'Publish event'}</button>
        ${e ? '' : '<p class="small muted" style="text-align:center">Every member gets a notification.</p>'}</form>`, body => {
        const f = body.querySelector('#evf'), sd = body.querySelector('#same-day');
        /* cover photo: picked, cropped to 16:9 and shrunk on the phone; saved after the event */
        const cvPrev = body.querySelector('#cv-prev'), cvFile = body.querySelector('#cv-file'), cvPos = body.querySelector('#cv-pos'), cvBtns = body.querySelector('#cv-btns');
        const cvDraw = () => {
            const src = cov.file ? URL.createObjectURL(cov.file) : cov.url;
            cvPrev.innerHTML = src ? `<img src="${esc(src)}" alt="">` : '<span class="evt-cadd"><b>＋</b>Add a cover photo</span>';
            cvPrev.classList.toggle('has', !!src);
            cvBtns.innerHTML = src ? '<button type="button" class="btn sm ghost" data-c="pick">Change photo</button><button type="button" class="btn sm ghost" data-c="del">Remove</button>' : '';
            const r0 = cov.img ? (cov.img.naturalWidth / cov.img.naturalHeight) : 16 / 9;
            body.querySelector('#cv-pos-wrap').hidden = !cov.img || Math.abs(r0 - 16 / 9) < .08;
        };
        const cvMake = async () => { cov.file = await makeCover(cov.img, cov.pos); cov.changed = true; cvDraw(); };
        cvPrev.onclick = () => cvFile.click();
        cvBtns.onclick = ev => { const c = ev.target.closest('[data-c]')?.dataset.c; if (c === 'pick') cvFile.click(); if (c === 'del') { cov.file = null; cov.img = null; cov.url = null; cov.changed = true; cvDraw(); } };
        cvFile.onchange = () => { const fl = cvFile.files[0]; cvFile.value = ''; if (fl) busy(null, async () => { cov.img = await loadImage(fl); cov.pos = .5; cvPos.value = 50; await cvMake(); }); };
        let cvT; cvPos.oninput = () => { cov.pos = cvPos.value / 100; clearTimeout(cvT); cvT = setTimeout(() => cvMake().catch(() => {}), 120); };
        cvDraw();
        const nextDay = d => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + 1); return x.toLocaleDateString('en-CA'); };
        const syncEnd = () => {
            const same = sd.checked;
            body.querySelector('#d2-wrap').hidden = same; body.querySelector('#t2-hint').hidden = !same;
            f.d2.required = f.t2.required = !same; f.d2.min = f.d1.value || '';
            if (!same && f.d1.value && (!f.d2.value || f.d2.value <= f.d1.value)) f.d2.value = nextDay(f.d1.value);
        };
        sd.onchange = syncEnd; f.d1.addEventListener('change', syncEnd); syncEnd();
        body.querySelector('.rl-opts').onchange = () => { const k = Number(f.ride_level.value) || 1; body.querySelector('#rl-hint').textContent = k === 1 ? 'Open to every warrior' : `Warrior Level ${k} and above`; };
        f.tag_pick.onchange = () => { const c = f.tag_pick.value === 'Custom'; body.querySelector('#tag-custom').hidden = !c; if (c) setTimeout(() => f.tag.focus(), 30); };
        if (!e) setTimeout(() => f.title.focus(), 60);
        f.onsubmit = async ev => {
            ev.preventDefault();
            const v = Object.fromEntries(new FormData(f)), same = sd.checked;
            const starts = new Date(`${v.d1}T${v.t1}`), ends = same ? (v.t2 ? new Date(`${v.d1}T${v.t2}`) : null) : new Date(`${v.d2}T${v.t2}`);
            if (isNaN(starts)) { toast('Pick a date and time', true); return; }
            if (!same && (isNaN(ends) || v.d2 <= v.d1)) { toast('Pick an end date after the start date, or turn on Same day', true); return; }
            if (same && ends && ends <= starts) { toast('The end time must be after the start. Ends after midnight? Turn off Same day.', true); return; }
            if (!e && starts < new Date(Date.now() - 36e5) && !await confirmBox('This event is in the past. Publish anyway?')) return;
            const rec = { id: e?.id, title: v.title.trim(), description: v.description.trim() || null, starts_at: starts.toISOString(), ends_at: ends ? ends.toISOString() : null,
                location: v.location.trim() || null, map_url: v.map_url.trim() || null, call_link: v.call_link.trim() || null,
                reminder_minutes: v.reminder === '' ? null : Number(v.reminder), allow_guests: !!f.allow_guests.checked,
                tag: (v.tag_pick === 'Custom' ? (v.tag || '').trim() : v.tag_pick) || null, ride_level: Number(v.ride_level) || 1, capacity: v.capacity ? Math.max(1, Math.round(Number(v.capacity))) : null, on_website: !!f.on_website.checked };
            busy(ev.submitter, async () => { const saved = await api.saveEvent(rec);
                if (cov.changed) { try { await api.eventCover(e?.id ?? saved.id, cov.file); } catch (er) { toast('The event is saved, but the photo wasn\'t: ' + er.message, true); } }
                await loadEvents(true); closeSheet(); toast(e ? 'Saved. Members are told if the time or place changed.' : 'Published. Members are notified.'); location.hash = '#events/' + (e?.id ?? saved?.id ?? ''); render(); });
        };
    });
}

/* ---------- expense splitter ---------- */
const paise = v => Math.round(Number(v) * 100);
const rsP = p => '₹' + (Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 });
function balancesOf(exps) {
    const bal = new Map(), add = (u, v) => bal.set(u, (bal.get(u) || 0) + v);
    for (const x of exps) {
        const amt = paise(x.amount), W = x.split.reduce((a, s) => a + s.w, 0);
        add(x.paid_by, amt);
        let given = 0; const parts = x.split.map(s => { const p = Math.floor(amt * s.w / W); given += p; return [s.u, p]; });
        for (let i = 0; given < amt; i = (i + 1) % parts.length) { parts[i][1]++; given++; }     /* leftover paise, one each */
        parts.forEach(([u, p]) => add(u, -p));
    }
    return bal;
}
/* fewest payments: repeatedly settle the biggest debtor with the biggest creditor (at most one fewer payment than people) */
function settleUp(bal) {
    const cr = [...bal].filter(([, v]) => v > 0).map(([u, v]) => ({ u, v })), dr = [...bal].filter(([, v]) => v < 0).map(([u, v]) => ({ u, v: -v })), out = [];
    while (cr.length && dr.length) {
        cr.sort((a, b) => b.v - a.v || String(a.u).localeCompare(String(b.u))); dr.sort((a, b) => b.v - a.v || String(a.u).localeCompare(String(b.u)));
        const c = cr[0], d = dr[0], amt = Math.min(c.v, d.v);
        if (amt > 0) out.push({ from: d.u, to: c.u, amt });
        c.v -= amt; d.v -= amt;
        if (!c.v) cr.shift(); if (!d.v) dr.shift();
    }
    return out;
}
/* a STEADY plan (Bodhi, 14 Dec 2026: names kept changing after every "Mark paid"): the plan is worked out from the expenses
   alone, and each recorded payment is ticked off the matching "A pays B" line, so the other lines never move.
   Only a payment that doesn't fit the plan (paid someone else / more than asked) adds a fix-up for what's left over. */
function settlePlan(exps, bal) {
    const plan = settleUp(balancesOf(exps.filter(x => x.kind !== 'settlement')));
    for (const s of exps.filter(x => x.kind === 'settlement')) {
        let left = paise(s.amount); const to = s.split[0]?.u;
        for (const t of plan) if (left > 0 && t.amt > 0 && t.from === s.paid_by && t.to === to) { const m = Math.min(left, t.amt); t.amt -= m; left -= m; }
    }
    const out = plan.filter(t => t.amt > 0);
    const after = new Map(bal);
    for (const t of out) { after.set(t.from, (after.get(t.from) || 0) + t.amt); after.set(t.to, (after.get(t.to) || 0) - t.amt); }
    if ([...after.values()].every(v => !v)) return out;
    const net = new Map();      /* "from|to" → paise, opposite directions cancel */
    for (const t of [...out, ...settleUp(after)]) {
        const back = t.to + '|' + t.from, k = t.from + '|' + t.to;
        if (net.has(back)) { const v = net.get(back) - t.amt; if (v > 0) net.set(back, v); else { net.delete(back); if (v < 0) net.set(k, -v); } }
        else net.set(k, (net.get(k) || 0) + t.amt);
    }
    return [...net].map(([k, amt]) => { const [from, to] = k.split('|'); return { from, to, amt }; });
}
async function drawExpenses(e, people, myUid) {
    const box = $('#exp-body'); if (!box) return;
    let exps; try { exps = await api.expenses(e.id); } catch (err) { if (box.isConnected) box.innerHTML = `<p class="muted small">${esc(err.message)}</p>`; return; }
    if (!box.isConnected) return;
    const names = Object.fromEntries(people.map(p => [p.user_id, p.user_id === myUid ? 'You' : firstName(p)]));
    const nm = u => names[u] || 'Someone';
    const crowd = people.filter(p => p.status === 'going' && p.user_id);   /* costs are split only between riders going who are on the app */
    const bal = balancesOf(exps), mine = bal.get(myUid) || 0;
    const spent = exps.filter(x => x.kind === 'expense').reduce((a, x) => a + paise(x.amount), 0);
    const myShare = exps.filter(x => x.kind === 'expense').reduce((a, x) => { const W = x.split.reduce((s, y) => s + y.w, 0), me = x.split.find(y => y.u === myUid); return a + (me ? paise(x.amount) * me.w / W : 0); }, 0);
    const transfers = settlePlan(exps, bal);
    box.innerHTML = `<div class="card exp-sum">
            <div class="exp-stats"><div><b>${rsP(spent)}</b><span>group spent</span></div><div><b>${rsP(Math.round(myShare))}</b><span>your share</span></div>
                <div><b class="${mine > 0 ? 'pos' : mine < 0 ? 'neg' : ''}">${mine ? rsP(mine) : '₹0'}</b><span>${mine > 0 ? 'you get back' : mine < 0 ? 'you owe' : 'all settled'}</span></div></div>
            <div class="btns"><button class="btn" data-act="exp-add">＋ Add expense</button><button class="btn ghost" data-act="exp-settle"${exps.length ? '' : ' disabled'}>Settle up</button></div></div>
        ${exps.length ? `<div class="group" style="margin-top:10px">${[...exps].reverse().map(x => x.kind === 'settlement'
            ? `<div class="exp-row settle"><span class="exp-ico">🤝</span><span class="grow"><b>${esc(nm(x.paid_by))} paid ${esc(nm(x.split[0].u))}</b><span class="small muted">Settlement · ${tfmt(x.created_at, { day: 'numeric', month: 'short' })}</span></span><span class="num">${rsP(paise(x.amount))}</span>${x.created_by === myUid || isMod() ? `<button class="icon-btn" data-act="exp-del" data-id="${x.id}" aria-label="Undo this payment">✕</button>` : ''}</div>`
            : `<button class="exp-row" data-act="exp-open" data-id="${x.id}"><span class="exp-ico">🧾</span><span class="grow"><b>${esc(x.title || 'Expense')}</b><span class="small muted">${esc(nm(x.paid_by))} paid · split ${x.split.length} way${x.split.length > 1 ? 's' : ''}${x.split.some(s => s.w > 1) ? ' (with guests)' : ''}</span></span><span class="num">${rsP(paise(x.amount))}</span></button>`).join('')}</div>`
            : '<p class="small muted" style="margin-top:10px">No expenses yet. Add fuel, food, hotel or anything the group shares, and choose who it’s split between.</p>'}`;
    actions['exp-add'] = () => expenseForm(e, crowd, myUid);
    actions['exp-open'] = el => { const x = exps.find(y => String(y.id) === el.dataset.id); if (x) expenseView(e, x, crowd, myUid, nm); };
    actions['exp-del'] = async el => { if (await confirmBox('Undo this payment?')) busy(el, async () => { await api.deleteExpense(Number(el.dataset.id)); drawExpenses(e, people, myUid); }); };
    actions['exp-settle'] = () => settleSheet(e, bal, transfers, people, myUid, nm, spent);
}
function expenseView(e, x, crowd, myUid, nm) {
    const W = x.split.reduce((a, s) => a + s.w, 0), canEdit = x.created_by === myUid || isMod();
    openSheet(x.title || 'Expense', `<p class="exp-amt">${rsP(paise(x.amount))}</p><p class="muted small" style="margin-bottom:12px">Paid by <b>${esc(nm(x.paid_by))}</b> · added ${tfmt(x.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
        <div class="group">${x.split.map(s => `<div><span class="grow">${esc(nm(s.u))}${s.w > 1 ? ` <span class="muted small">(+${s.w - 1} guest)</span>` : ''}</span><span class="num">${rsP(Math.round(paise(x.amount) * s.w / W))}</span></div>`).join('')}</div>
        ${canEdit ? '<div class="btns" style="margin-top:14px"><button class="btn ghost" data-x="edit">Edit</button><button class="btn danger" data-x="del">Delete</button></div>' : ''}`, body => {
        if (!canEdit) return;
        body.querySelector('[data-x=edit]').onclick = () => expenseForm(e, crowd, myUid, x);
        body.querySelector('[data-x=del]').onclick = async ev => { if (await confirmBox('Delete this expense?')) busy(ev.target, async () => { await api.deleteExpense(x.id); closeSheet(); render(); toast('Deleted'); }); };
    });
}
function expenseForm(e, crowd, myUid, x = null) {
    const w = p => 1 + (p.guests || 0);
    const inSplit = new Set(x ? x.split.map(s => s.u) : crowd.map(p => p.user_id));
    openSheet(x ? 'Edit expense' : 'Add expense', `<form id="exf">
        <label>What was it for?<input name="title" required maxlength="80" placeholder="e.g. Breakfast at Kolaghat" value="${esc(x?.title || '')}"></label>
        <div class="grid2"><label>Amount (₹)<input name="amount" type="number" required min="1" max="1000000" step="0.01" inputmode="decimal" value="${x ? x.amount : ''}"></label>
            <label>Paid by<select name="paid_by">${crowd.map(p => `<option value="${p.user_id}"${(x ? x.paid_by : myUid) === p.user_id ? ' selected' : ''}>${esc(p.user_id === myUid ? 'You' : firstName(p))}</option>`).join('')}</select></label></div>
        <fieldset><legend>Split between <button type="button" class="link-btn" id="all" style="margin-left:8px">All</button> <button type="button" class="link-btn" id="none" style="margin-left:8px">None</button></legend>
            <div class="split-list">${crowd.map(p => `<label class="split-row"><input type="checkbox" value="${p.user_id}"${inSplit.has(p.user_id) ? ' checked' : ''}>${face(p, 'avatar xs')}<span class="grow">${esc(p.user_id === myUid ? 'You' : firstName(p))}${p.guests ? ' <span class="muted small">+1 guest, 2 shares</span>' : ''}</span><span class="num small muted" data-share></span></label>`).join('')}</div></fieldset>
        <p class="calc" id="each"></p>
        <button class="btn block">${x ? 'Save changes' : 'Add expense'}</button></form>`, body => {
        const f = body.querySelector('#exf'), boxes = [...body.querySelectorAll('.split-row input')];
        const upd = () => {
            const amt = paise(f.amount.value || 0), chosen = crowd.filter(p => boxes.find(b => b.value === p.user_id).checked), W = chosen.reduce((a, p) => a + w(p), 0);
            boxes.forEach(b => { const p = crowd.find(q => q.user_id === b.value); b.closest('label').querySelector('[data-share]').textContent = b.checked && amt && W ? rsP(Math.round(amt * w(p) / W)) : ''; });
            body.querySelector('#each').textContent = chosen.length && amt ? `Split ${chosen.length} way${chosen.length > 1 ? 's' : ''}` : '';
        };
        f.oninput = upd; upd();
        body.querySelector('#all').onclick = () => { boxes.forEach(b => b.checked = true); upd(); };
        body.querySelector('#none').onclick = () => { boxes.forEach(b => b.checked = false); upd(); };
        f.onsubmit = ev => {
            ev.preventDefault();
            const chosen = crowd.filter(p => boxes.find(b => b.value === p.user_id).checked);
            if (!chosen.length) { toast('Pick at least one person', true); return; }
            const rec = { id: x?.id, event_id: e.id, kind: 'expense', title: f.title.value.trim(), amount: Math.round(Number(f.amount.value) * 100) / 100, paid_by: f.paid_by.value, split: chosen.map(p => ({ u: p.user_id, w: w(p) })) };
            busy(ev.submitter, async () => { await api.saveExpense(rec); closeSheet(); render(); toast(x ? 'Saved' : 'Expense added'); });
        };
    });
}
function settleSheet(e, bal, transfers, people, myUid, nm, spent) {
    const full = u => { const p = people.find(x => x.user_id === u); return p ? realFirst(p) : 'Someone'; };
    const lines = [...bal].filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
    const shareText = () => `💸 *${e.title}*: settle up\nGroup spent ${rsP(spent)}\n\n${transfers.length ? transfers.map(t => `• ${full(t.from)} → ${full(t.to)}: *${rsP(t.amt)}*`).join('\n') : 'Everyone is settled ✅'}\n\nDetails in the RWB App: https://roninwb.in/app/#events/${e.id}`;
    openSheet('Settle up', `
        <p class="small muted" style="margin-bottom:10px">The fewest payments that clear everyone's balance.</p>
        ${transfers.length ? `<div class="group">${transfers.map((t, i) => `<div class="xfer"><span class="grow"><b>${esc(nm(t.from))}</b> <span class="muted">pays</span> <b>${esc(nm(t.to))}</b></span><span class="num">${rsP(t.amt)}</span>${t.from === myUid || t.to === myUid || isMod() ? `<button class="btn sm ghost" data-paid="${i}">Mark paid</button>` : ''}</div>`).join('')}</div>`
            : '<div class="card empty"><b>All settled ✅</b>Nobody owes anything.</div>'}
        ${lines.length ? `<details class="tech" style="margin-top:12px"><summary>Everyone's balance</summary><div class="group" style="margin-top:8px">${lines.map(([u, v]) => `<div><span class="grow">${esc(full(u))}</span><span class="num ${v > 0 ? 'pos' : 'neg'}">${v > 0 ? 'gets ' : 'owes '}${rsP(v)}</span></div>`).join('')}</div></details>` : ''}
        <button class="btn wa block" id="xshare" style="margin-top:14px">Share on WhatsApp</button>`, body => {
        body.querySelector('#xshare').onclick = () => openWA(waShare(shareText()));
        body.querySelectorAll('[data-paid]').forEach(b => b.onclick = async () => {
            const t = transfers[Number(b.dataset.paid)];
            if (!await confirmBox(`Record that ${full(t.from)} paid ${full(t.to)} ${rsP(t.amt)}?`)) return;
            busy(b, async () => { await api.saveExpense({ event_id: e.id, kind: 'settlement', title: 'Settlement', amount: t.amt / 100, paid_by: t.from, split: [{ u: t.to, w: 1 }] }); closeSheet(); render(); toast('Payment recorded'); });
        });
    });
}

/* =================== My documents (private to each rider) =================== */
const DOC_KINDS = {
    dl: { name: 'Driving licence', short: 'DL', icon: '🪪', expiry: 'Valid till', number: 'DL number' },
    rc: { name: 'Registration (RC)', short: 'RC', icon: '📘', expiry: 'Registration valid till', number: 'Registration number' },
    puc: { name: 'Pollution (PUC)', short: 'PUC', icon: '🌫️', expiry: 'Valid till', number: 'Certificate number' },
    insurance: { name: 'Insurance', short: 'Insurance', icon: '🛡️', expiry: 'Policy end date', number: 'Policy number' },
    other: { name: 'Other document', short: 'Other', icon: '📄', expiry: 'Expiry date (if any)', number: 'Number (if any)' }
};
const docName = d => d.kind === 'other' ? (d.title || 'Document') : DOC_KINDS[d.kind].name;
function docStatus(d) {
    if (!d?.expiry_date) return { level: 'none', days: Infinity, text: '' };
    const days = Math.round((new Date(d.expiry_date) - new Date(todayISO())) / 864e5);
    if (days < 0) return { level: 'bad', days, text: 'Expired' };
    if (days <= 30) return { level: 'warn', days, text: days === 0 ? 'Expires today' : `${days} day${days === 1 ? '' : 's'} left` };
    return { level: 'ok', days, text: 'Valid' };
}
/* =================== Built-in how-to videos (app/videos, also posted as RWB Instagram stories): shown in Guides → App =================== */
const VIDEOS = [   /* [file, title, what it covers, seconds, who]; who: undefined = members, 'team' = coordinators + admins, 'fam' = RWB FAM */
    ['home', 'Home & My Ride', 'Update your km, check your parts, VRN check', 37],
    ['track', 'Track & SOS', 'Share your location on rides, see riders, SOS', 31],
    ['service', 'Service', 'Add a service and its bill', 37],
    ['mileage', 'Mileage', 'Your real km per litre', 34],
    ['motomart', 'MotoMart', 'Buy and sell bike gear', 37],
    ['guides', 'Guides & Pookie', 'Read guides and ask Pookie', 29],
    ['events', 'Events', 'Join rides and share costs', 32],
    ['warriorboards', 'Warriorboards', 'Top riders and finding members', 21],
    ['me', 'Me', 'Your photo, details, theme and privacy', 26],
    ['calendar', 'Calendar & Papers', 'Reminders, and your licence, RC, PUC and insurance', 36],
    ['coordinators-and-admins', 'Team tools', 'For coordinators and admins', 36, 'team'],
    ['fam-invite', 'Invite your family', 'Add family to RWB FAM, and how they join', 48],
    ['fam-app', 'RWB FAM', 'Where is my rider, rides and settings', 27, 'fam']
];

/* =================== Calendar: everything with a date in one place ===================
   RWB events (past and coming) plus vehicle dates: document renewals, next service, My Ride parts falling due,
   the member's own reminders, and logged services, parts and fill-ups. (No holidays or birthdays: Bodhi removed them.) Renewal, service and part dates also reach the phone as
   notifications (setup file 62: the database sends them every morning at 8:30). */
const CS = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CAL_CATS = {
    event: ['Events', CS('<path d="M5.5 21V4h11l-2 4 2 4h-11"/>'), 1],
    renew: ['Renewals', CS('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4"/>'), 1],
    service: ['Service', CS('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>'), 1],
    ride: ['My Ride', CS('<path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4z"/><circle cx="12" cy="12" r="3"/>'), 1],
    mine: ['Reminders', CS('<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.3 1.6M4.5 4 2.5 6M19.5 4l2 2"/>'), 1],
    fuel: ['Fill-ups', CS('<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/>'), 0]
};
const CAL_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const isoAdd = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysTo = iso => Math.round((Date.parse(iso) - Date.parse(todayISO())) / 864e5);
const localDay = ts => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const wdOf = iso => CAL_WD[new Date(iso + 'T00:00:00Z').getUTCDay()];
const longDay = iso => { const p = parts(iso); return `${wdOf(iso)}, ${p.d} ${MONTHS[p.m - 1]}${p.y !== parts(todayISO()).y ? ' ' + p.y : ''}`; };
const inDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`;
const calOff = () => { try { const v = JSON.parse(localStorage.getItem('rwb-cal-off') || 'null'); return new Set(v || Object.keys(CAL_CATS).filter(k => !CAL_CATS[k][2])); } catch { return new Set(['fuel']); } };


/* how many km a day this rider usually rides (from odometer readings over the last year): used to guess when a km-based due falls */
function kmPerDay(services = [], fuel = []) {
    const me = state.me || {};
    const pts = [...services.map(s => [s.service_date, s.odometer_km]), ...fuel.map(f => [f.fill_date, f.odometer_km]), ...(me.odo_km && me.odo_date ? [[me.odo_date, me.odo_km]] : [])]
        .filter(p => p[0] && p[1] > 0).sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
    if (pts.length < 2) return null;
    const last = pts.at(-1), first = pts.find(p => (Date.parse(last[0]) - Date.parse(p[0])) / 864e5 <= 365);
    const days = (Date.parse(last[0]) - Date.parse(first[0])) / 864e5, kms = last[1] - first[1];
    return days >= 14 && kms > 0 ? kms / days : null;
}
/* next service and My Ride parts with a date: by time (from the manual), or guessed from how much you ride */
function dueItems(services = [], fuel = [], rideParts = null) {
    const last = latestOdo(services, fuel), odo = last?.km || 0, rate = kmPerDay(services, fuel), out = [];
    const byKm = left => rate && last ? (left <= 0 ? todayISO() : isoAdd(last.d > todayISO() ? todayISO() : last.d, Math.ceil(left / rate))) : null;
    const pick = (a, b) => { const x = [a, b].filter(d => d && d < isoAdd(todayISO(), 1100)).sort(); return x[0] ? { date: x[0], est: x[0] === b && x[0] !== a } : null; };
    if (odo) {
        const n = nextService(services, odo), p = pick(n.date, byKm(n.kmLeft));
        if (p) out.push({ key: 'service', source: 'service', cat: 'service', title: `${n.label} due`, date: p.date, est: p.est, url: '#service',
            note: `At ${km(n.km)}${n.date ? ` or by ${fmtDate(n.date)}` : ''}, whichever comes first${p.est ? '. Date guessed from how much you ride' : ''}` });
    }
    for (const pt of curParts(rideParts).filter(x => x.kind === 'wear')) {
        const w = wearOf(pt.part); if (!w) continue;
        const dDate = pt.installed_on && pt.life_days ? isoAdd(pt.installed_on, pt.life_days) : null;
        const dKm = pt.life_km && pt.installed_km != null && odo ? byKm(pt.life_km - Math.max(0, odo - pt.installed_km)) : null;
        const p = pick(dDate, dKm); if (!p) continue;
        out.push({ key: 'part:' + pt.part, source: 'part', cat: 'ride', title: `${w.name} due`, date: p.date, est: p.est, url: '#ride',
            note: [pt.brand, pt.life_km ? `life ${km(pt.life_km)}` : '', pt.life_days ? `${Math.round(pt.life_days / 30)} months` : ''].filter(Boolean).join(' · ') + (p.est ? '. Date guessed from how much you ride' : '') });
    }
    return out;
}
/* the database sends the morning reminders, so it needs these dates; sent only when something changed */
function syncReminders(services, fuel, ride) {
    if (!api?.syncReminders || isFam() || ride?.parts === null || state.remSyncOff) return;
    const items = dueItems(services, fuel, ride?.parts).filter(i => i.date >= isoAdd(todayISO(), -1))
        .map(({ key, source, title, date, url, note }) => ({ key, source, title, due_date: date, url, note: note.slice(0, 300) }));
    const sig = JSON.stringify(items);
    try { if (localStorage.getItem('rwb-rem-sig') === sig) return; } catch { /* ignore */ }
    state.remSyncOff = true;   /* at most once per app open; the next open tries again if something changed */
    api.syncReminders(items).then(r => { if (r !== null) try { localStorage.setItem('rwb-rem-sig', sig); } catch { /* ignore */ } }).catch(() => { /* next time */ });
}
/* run non-urgent work when the phone is idle, so screens open without a hitch */
const whenIdle = f => (window.requestIdleCallback ? requestIdleCallback(() => f(), { timeout: 3000 }) : setTimeout(f, 400));

/* every dated thing between two days (inclusive), as calendar items */
function calItems(d, from, to) {
    const out = [], inR = iso => iso >= from && iso <= to;
    for (const e of d.events) {
        const s = localDay(e.starts_at), end = e.ends_at ? localDay(e.ends_at) : s, mine = d.rsvp[e.id], past = evtPast(e);
        for (let x = s; x <= end && x <= to; x = isoAdd(x, 1)) if (inR(x)) out.push({ id: 'e' + e.id, date: x, cat: 'event', title: e.title, first: x === s,
            sub: [x === s ? evtTime(e.starts_at) : 'Continues', e.location, e.status === 'cancelled' ? 'Cancelled' : mine ? RSVP_TXT[mine.status] : past ? 'Past event' : ''].filter(Boolean).join(' · '),
            off: e.status === 'cancelled', start: e.starts_at, end: e.ends_at, location: e.location, note: e.description, href: '#events/' + e.id, btn: 'Open event' });
    }
    for (const doc of d.docs) if (doc.expiry_date && inR(doc.expiry_date)) {
        const st = docStatus(doc);
        out.push({ id: 'd' + doc.id, date: doc.expiry_date, cat: 'renew', title: `${docName(doc)} ${st.days < 0 ? 'expired' : 'expires'}`, sub: st.days < 0 ? 'Renew it and update My documents' : 'Renew before this day',
            level: st.level === 'ok' ? '' : st.level, href: '#docs', btn: 'Open My documents', note: doc.doc_number ? `${DOC_KINDS[doc.kind].number.replace(' (if any)', '')}: ${doc.doc_number}` : '' });
    }
    for (const i of d.due) if (inR(i.date)) { const n = daysTo(i.date);
        out.push({ id: i.key, date: i.date, cat: i.cat, title: i.title, sub: (i.est ? 'Estimated date' : 'Due') + (n < 0 ? ' · overdue' : ''), note: i.note, level: n <= 0 ? 'bad' : n <= 15 ? 'warn' : '', href: i.url, btn: i.cat === 'service' ? 'Open Service' : 'Open My Ride' }); }
    for (const s of d.services) if (inR(s.service_date)) out.push({ id: 's' + s.id, date: s.service_date, cat: 'service', title: SERVICE_TYPES[s.service_type] || 'Service', sub: [km(s.odometer_km), s.cost ? rs(s.cost) : ''].filter(Boolean).join(' · '), href: '#service', btn: 'Open Service', done: 1 });
    for (const pt of d.parts || []) {
        if (pt.installed_on && inR(pt.installed_on)) out.push({ id: 'pf' + pt.id, date: pt.installed_on, cat: 'ride', title: `${partName(pt)} fitted`, sub: [pt.brand, pt.installed_km != null ? km(pt.installed_km) : ''].filter(Boolean).join(' · '), href: '#ride', btn: 'Open My Ride', done: 1 });
        if (pt.retired_on && inR(pt.retired_on)) out.push({ id: 'pr' + pt.id, date: pt.retired_on, cat: 'ride', title: `${partName(pt)} replaced`, sub: pt.brand || '', href: '#ride', btn: 'Open My Ride', done: 1 });
    }
    for (const f of d.fuel) if (inR(f.fill_date)) out.push({ id: 'f' + f.id, date: f.fill_date, cat: 'fuel', title: `Fuel: ${Number(f.litres).toFixed(1)} L`, sub: [km(f.odometer_km), f.amount != null ? rs(f.amount) : ''].filter(Boolean).join(' · '), href: '#mileage', btn: 'Open Mileage', done: 1 });
    for (const r of d.mine || []) {
        let x = r.due_date, k = 0;
        while (x <= to && k++ < 400) {
            if (inR(x)) out.push({ id: 'r' + r.id + x, date: x, cat: 'mine', title: r.title, sub: r.repeat === 'monthly' ? 'Every month' : r.repeat === 'yearly' ? 'Every year' : 'Reminder',
                note: r.note, rec: r, level: daysTo(x) < 0 ? '' : daysTo(x) <= 1 ? 'warn' : '', recur: r.repeat });
            if (r.repeat === 'none') break;
            x = addMonths(r.due_date, r.repeat === 'monthly' ? k : 12 * k);
        }
    }
    const order = { renew: 0, service: 1, ride: 2, mine: 3, event: 4, fuel: 5 };
    return out.filter(i => !d.off.has(i.cat)).sort((a, b) => a.date.localeCompare(b.date) || (a.done || 0) - (b.done || 0) || order[a.cat] - order[b.cat] || String(a.start || '').localeCompare(String(b.start || '')));
}
const calAlert = () => docsAlert() || !!state.calSoon;
/* Google Calendar "add this" link (opens the Google Calendar app or website) */
function calGcalUrl(it) {
    const p = new URLSearchParams({ action: 'TEMPLATE', text: it.title, details: [it.sub, it.note, 'From the RWB App: https://roninwb.in/app/'].filter(Boolean).join('\n') });
    const f = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    if (it.start) p.set('dates', `${f(it.start)}/${f(it.end || new Date(Date.parse(it.start) + 2 * 36e5).toISOString())}`);
    else p.set('dates', `${it.date.replace(/-/g, '')}/${isoAdd(it.date, 1).replace(/-/g, '')}`);
    if (it.location) p.set('location', it.location);
    if (it.recur === 'monthly' || it.recur === 'yearly') p.set('recur', `RRULE:FREQ=${it.recur.toUpperCase()}`);
    return 'https://calendar.google.com/calendar/render?' + p;
}

/* loads once when the Calendar opens; tapping days, months and filters only redraws (no network) */
async function viewCalendar() {
    const n = navN;
    const [services, fuel, docs, ride, evd, mine] = await Promise.all([load.services(), load.fuel(), load.docs(), load.ride().catch(() => ({ parts: null })),
        loadEvents().catch(() => ({ events: [], mine: {} })), load.reminders()]);
    if (!stillHere(n)) return;
    state.calData = { events: evd.events || [], rsvp: evd.mine || {}, docs, services, fuel, parts: ride.parts || [], due: dueItems(services, fuel, ride.parts), mine };
    drawCal();
    whenIdle(() => syncReminders(services, fuel, ride));
}
const CAL_CHEV = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const CAL_FILTER = CS('<path d="M4 6h16M7 12h10M10 18h4"/>');
function drawCal(turn = 0) {   /* turn: +1 / -1 = page to the next / previous month */
    const D = state.calData; if (!D) return;
    const today = todayISO(), off = calOff(), data = { ...D, off };
    const month = state.calMonth || today.slice(0, 7), sel = state.calDay || today;
    const [Y, M] = month.split('-').map(Number);
    const first = `${month}-01`, startPad = new Date(first + 'T00:00:00Z').getUTCDay(), gridFrom = isoAdd(first, -startPad);
    const daysIn = new Date(Date.UTC(Y, M, 0)).getUTCDate(), cells = 42, gridTo = isoAdd(gridFrom, cells - 1);
    const all = calItems(data, gridFrom < today ? gridFrom : today, isoAdd(gridTo > today ? gridTo : today, 45));
    const byDay = new Map(); all.forEach(i => (byDay.get(i.date) || byDay.set(i.date, []).get(i.date)).push(i));
    /* overdue renewals, service and parts first, then what's coming in the next 45 days */
    const overdue = calItems({ ...data, off: new Set(['event', 'fuel', 'mine']) }, isoAdd(today, -60), isoAdd(today, -1)).filter(i => !i.done && i.level);
    const soon = all.filter(i => i.date >= today && i.date <= isoAdd(today, 45) && !i.done && i.cat !== 'fuel' && (i.cat !== 'event' || i.first));
    state.calSoon = [...overdue, ...soon].some(i => ['renew', 'service', 'ride', 'mine'].includes(i.cat) && daysTo(i.date) <= 7);
    const upcoming = [...overdue, ...soon.filter(i => i.date > today || (sel !== today && i.cat !== 'event'))], showAll = state.calAll;
    const short = iso => { const n = daysTo(iso); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 0 ? `${-n}d late` : `${parts(iso).d} ${MONTHS[parts(iso).m - 1]}`; };
    const row = (i, when) => `<button class="cal-it c-${i.cat}${i.off ? ' off' : ''}${i.soft ? ' soft' : ''}${i.level ? ' ' + i.level : ''}" data-act="cal-it" data-id="${esc(i.id)}" data-d="${i.date}">
        <span class="cal-ico">${CAL_CATS[i.cat][1]}</span><span class="grow"><b>${esc(i.title)}</b>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span>${when ? `<span class="cal-when">${short(i.date)}</span>` : ''}</button>`;
    const dayHtml = x => { const its = byDay.get(x) || [];
        return `<h2>${x === today ? 'Today' : esc(longDay(x))}</h2>${its.length ? `<div class="cal-list">${its.map(i => row(i)).join('')}</div>` : `<p class="cal-none">${x < today ? 'Nothing on this day.' : 'Nothing planned. Tap ＋ to add a reminder.'}</p>`}`; };
    const cell = k => {
        const x = isoAdd(gridFrom, k), its = byDay.get(x) || [], p = parts(x);
        const cats = [...new Set(its.map(i => i.cat))], ic = cats.length > 3 ? [...cats.slice(0, 2), '+'] : cats;
        return `<button class="cd${p.m !== M ? ' other' : ''}${x === today ? ' today' : ''}${x === sel ? ' sel' : ''}" data-act="cal-day" data-d="${x}" aria-label="${esc(longDay(x))}${its.length ? `, ${its.length} item${its.length > 1 ? 's' : ''}` : ''}">
            <b>${p.d}</b><span class="cdi">${ic.map(c => c === '+' ? '<i class="more">+</i>' : `<i class="c-${c}">${CAL_CATS[c][1]}</i>`).join('')}</span></button>`;
    };
    const list = showAll ? upcoming.slice(0, 30) : upcoming.slice(0, 5);
    const headHtml = `<h2>${MONTHS_LONG[M - 1]} <span>${Y}</span></h2>
                ${month !== today.slice(0, 7) ? '<button class="cal-today" data-act="cal-today">Today</button>' : ''}
                <button class="cal-nav" data-act="cal-f-open" aria-label="Show or hide kinds" aria-expanded="${!!state.calFilt}">${CAL_FILTER}</button>
                <button class="cal-nav" data-act="cal-mv" data-n="-1" aria-label="Previous month">${CAL_CHEV('M15 6l-6 6 6 6')}</button>
                <button class="cal-nav" data-act="cal-mv" data-n="1" aria-label="Next month">${CAL_CHEV('M9 6l6 6-6 6')}</button>`;
    const filtHtml = state.calFilt ? `<div class="cal-filters" role="group" aria-label="Show on the calendar">${Object.entries(CAL_CATS).map(([k, [name, svg]]) => `<button class="c-${k}" data-act="cal-f" data-k="${k}" aria-pressed="${!off.has(k)}">${svg}${name}</button>`).join('')}</div>` : '';
    const gridHtml = CAL_WD.map(w => `<span class="cw">${w[0]}</span>`).join('') + Array.from({ length: cells }, (_, k) => cell(k)).join('');
    const upHtml = upcoming.length ? `<section class="section"><h2>Coming up</h2><div class="cal-list">${list.map(i => row(i, 1)).join('')}</div>
            ${upcoming.length > 5 ? `<button class="cal-more" data-act="cal-all">${showAll ? 'Show less' : `Show all ${Math.min(upcoming.length, 30)}`}</button>` : ''}</section>` : '';
    const belowHtml = `<section class="section cal-day" id="cal-day">${dayHtml(sel)}</section>${upHtml}
        ${data.mine === null && isAdmin() ? '<p class="cal-none">Own reminders need setup file 62 (calendar.sql).</p>' : ''}`;
    const fade = el => { el.classList.remove('cal-fade'); void el.offsetWidth; el.classList.add('cal-fade'); };
    const card = $('#cal-card');
    if (!card) {
        app.innerHTML = top('Calendar') + `
        <section class="cal-card" id="cal-card">
            <div class="cal-head" id="cal-head">${headHtml}</div>
            <div id="cal-filt">${filtHtml}</div>
            <div class="cal-pager" id="cal-pager"><div class="cal-grid" id="cal-grid">${gridHtml}</div></div>
        </section>
        <div id="cal-below">${belowHtml}</div>
        <button class="btn fab" data-act="cal-add" aria-label="Add a reminder">＋ Reminder</button>`;
        calSwipe();
    } else {
        /* already on screen: change only what changed, so nothing else blinks */
        const head = $('#cal-head'); if (turn) setTimeout(() => { if (head.isConnected) head.innerHTML = headHtml; }, 190); else head.innerHTML = headHtml;   /* the month name changes as the page flips over */
        if ($('#cal-filt').innerHTML !== filtHtml) $('#cal-filt').innerHTML = filtHtml;
        const pager = $('#cal-pager'), oldG = $('#cal-grid');
        pager.querySelectorAll('.cal-leaf').forEach(l => l.remove()); oldG.classList.remove('cal-under', 'next', 'prev');
        if (turn && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            /* the old month lifts off like a calendar page; the new month is underneath */
            const leaf = oldG; leaf.removeAttribute('id'); leaf.classList.add('cal-leaf', turn > 0 ? 'next' : 'prev');
            const g = document.createElement('div'); g.className = 'cal-grid cal-under ' + (turn > 0 ? 'next' : 'prev'); g.addEventListener('animationend', () => g.classList.remove('cal-under', 'next', 'prev'), { once: true }); g.id = 'cal-grid'; g.innerHTML = gridHtml;
            pager.prepend(g);
            const done = () => leaf.remove(); leaf.addEventListener('animationend', done, { once: true }); setTimeout(done, 400);
        } else oldG.innerHTML = gridHtml;
        const below = $('#cal-below');
        if (below.dataset.html !== belowHtml) { below.innerHTML = belowHtml; fade(below); }
    }
    $('#cal-below').dataset.html = belowHtml;
    const pool = [...all, ...overdue], find = el => pool.find(i => i.id === el.dataset.id && i.date === el.dataset.d);
    actions = {
        'cal-day': el => {
            const x = el.dataset.d; state.calDay = x;
            if (x.slice(0, 7) !== month || x === today || sel === today) { const t = x.slice(0, 7) > month ? 1 : x.slice(0, 7) < month ? -1 : 0; state.calMonth = x.slice(0, 7); return drawCal(t); }   /* today's items move between Today and Coming up */
            app.querySelector('.cd.sel')?.classList.remove('sel'); el.classList.add('sel');
            const dd = $('#cal-day'); dd.innerHTML = dayHtml(x); fade(dd);
        },
        'cal-mv': el => { const d = addMonths(first, Number(el.dataset.n)); state.calMonth = d.slice(0, 7); state.calDay = d.slice(0, 7) === today.slice(0, 7) ? today : d; drawCal(Number(el.dataset.n)); },
        'cal-today': () => { const back = month < today.slice(0, 7) ? 1 : month > today.slice(0, 7) ? -1 : 0; state.calMonth = null; state.calDay = null; drawCal(back); },
        'cal-f-open': () => { state.calFilt = !state.calFilt; drawCal(); },
        'cal-f': el => { off.has(el.dataset.k) ? off.delete(el.dataset.k) : off.add(el.dataset.k); try { localStorage.setItem('rwb-cal-off', JSON.stringify([...off])); } catch { /* ignore */ } drawCal(); },
        'cal-all': () => { state.calAll = !state.calAll; drawCal(); },
        'cal-it': el => { const i = find(el); if (i) calItemSheet(i); },
        'cal-add': () => data.mine === null ? toast('Reminders aren\'t set up yet. Ask an RWB admin.', true) : reminderForm({ due_date: sel >= today ? sel : today })
    };
}
/* swipe the month left or right (set once per visit, on the page holder, so it keeps working after page turns) */
function calSwipe() {
    const g = $('#cal-pager'); let x0 = null, y0 = 0, swiped = false;
    g.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; }, { passive: true });
    g.addEventListener('pointerup', e => { if (x0 == null) return; const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = true; setTimeout(() => swiped = false, 300); actions['cal-mv']?.({ dataset: { n: dx < 0 ? 1 : -1 } }); } }, { passive: true });
    g.addEventListener('pointercancel', () => { x0 = null; }, { passive: true });
    g.addEventListener('click', e => { if (swiped) { e.preventDefault(); e.stopPropagation(); } }, true);
}
function calItemSheet(i) {
    const n = daysTo(i.date), r = i.rec;
    openSheet(i.title, `<p class="cal-sh-when c-${i.cat}"><span class="cal-ico">${CAL_CATS[i.cat][1]}</span><span><b>${esc(i.start ? evtWhen({ starts_at: i.start, ends_at: i.end }) : longDay(i.date))}</b><small>${CAL_CATS[i.cat][0]} · ${inDays(n)}</small></span></p>
        ${i.sub ? `<p class="small" style="margin:12px 0 4px">${esc(i.sub)}</p>` : ''}
        ${i.note ? `<p class="small muted" style="white-space:pre-line;margin-bottom:6px">${esc(String(i.note).slice(0, 600))}</p>` : ''}
        <div class="list" style="margin-top:14px">
            ${i.href ? `<a class="btn block" href="${esc(i.href)}">${esc(i.btn || 'Open')}</a>` : ''}
            ${r ? '<button class="btn block" data-x="edit">Edit reminder</button>' : ''}
            ${!i.done && n >= -1 ? `<a class="btn ghost block" href="${esc(calGcalUrl(i))}" target="_blank" rel="noopener">Add to Google Calendar</a>` : ''}
            ${r ? '<button class="btn ghost block danger" data-x="del">Delete reminder</button>' : ''}</div>`, body => {
        body.querySelector('[data-x=edit]')?.addEventListener('click', () => reminderForm(r));
        body.querySelector('[data-x=del]')?.addEventListener('click', async e => { if (await confirmBox(`Delete “${r.title}”?`)) busy(e.target, async () => { await api.deleteReminder(r.id); state.reminders = undefined; closeSheet(); toast('Deleted'); viewCalendar(); }); });
    });
}
const REM_IDEAS = ['FASTag recharge', 'Chain clean & lube', 'Tyre pressure check', 'Bike loan EMI', 'Wash the bike', 'Helmet visor change', 'Road tax', 'Ride permit'];
function reminderForm(r = {}) {
    const editing = !!r.id;
    openSheet(editing ? 'Edit reminder' : 'New reminder', `<form id="remf">
        ${editing ? '' : `<div class="chips" style="margin-bottom:10px">${REM_IDEAS.map(t => `<button type="button" class="chip" data-idea="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}
        <label>What<input name="title" required maxlength="80" value="${esc(r.title || '')}" placeholder="e.g. FASTag recharge"></label>
        <div class="row2"><label>Date<input type="date" name="due_date" required value="${esc(r.due_date || todayISO())}" min="${editing ? '' : todayISO()}"></label>
            <label>Repeat<select name="repeat">${[['none', 'Does not repeat'], ['monthly', 'Every month'], ['yearly', 'Every year']].map(([v, t]) => `<option value="${v}"${(r.repeat || 'none') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <label>Notify me<select name="notify_days">${[[0, 'On the day'], [1, '1 day before and on the day'], [3, '3 days before and on the day'], [7, '1 week before and on the day'], [30, '1 month before and on the day']].map(([v, t]) => `<option value="${v}"${(r.notify_days ?? 1) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Note<input name="note" maxlength="300" value="${esc(r.note || '')}" placeholder="Optional"></label>
        <p class="small muted">Only you see your reminders. The notification comes at about 8:30 AM.</p>
        <button class="btn block">${editing ? 'Save changes' : 'Add reminder'}</button></form>`, body => {
        const f = body.querySelector('#remf');
        body.querySelectorAll('[data-idea]').forEach(c => c.onclick = () => { f.title.value = c.dataset.idea; if (/EMI|FASTag/.test(c.dataset.idea)) f.repeat.value = 'monthly'; if (/Road tax/.test(c.dataset.idea)) f.repeat.value = 'yearly'; f.title.focus(); });
        f.onsubmit = e => {
            e.preventDefault(); const v = Object.fromEntries(new FormData(f));
            const rec = { ...(r.id ? { id: r.id } : {}), title: v.title.trim(), due_date: v.due_date, repeat: v.repeat, notify_days: Number(v.notify_days), note: v.note.trim() || null };
            busy(e.submitter, async () => { await api.saveReminder(rec); state.reminders = undefined; state.calMonth = rec.due_date.slice(0, 7); state.calDay = rec.due_date; closeSheet(); toast(editing ? 'Saved' : 'Reminder added'); location.hash === '#calendar' ? viewCalendar() : (location.hash = '#calendar'); });
        };
    });
}

async function viewDocs() {
    const docs = await load.docs(true);
    const slot = k => docs.find(d => d.kind === k);
    const card = (d, k) => {
        const K = DOC_KINDS[k || d.kind], st = docStatus(d);
        return `<button class="doc-card ${d ? 'has' : 'empty'} ${st.level}" data-act="${d ? 'doc' : 'doc-new'}" data-id="${d?.id ?? ''}" data-kind="${k || d.kind}">
            <span class="doc-ico">${K.icon}</span>
            <span class="grow"><b>${esc(d ? docName(d) : K.name)}</b>
                <span class="small muted">${d ? esc([d.doc_number, d.expiry_date ? `${K.expiry.replace(' (if any)', '')} ${fmtDate(d.expiry_date)}` : ''].filter(Boolean).join(' · ') || `${d.files.length} page${d.files.length === 1 ? '' : 's'}`) : 'Tap to add'}</span></span>
            ${d ? (st.text ? `<span class="doc-chip ${st.level}">${st.text}</span>` : '') : '<span class="doc-add">＋</span>'}</button>`;
    };
    const others = docs.filter(d => d.kind === 'other');
    app.innerHTML = top('Documents') + `
        <p class="doc-lock"><span>🔒</span>Only you can see these. Not admins, not other members.</p>
        <section class="section"><h2>Your bike papers</h2><div class="doc-grid">${['dl', 'rc', 'puc', 'insurance'].map(k => card(slot(k), k)).join('')}</div></section>
        <section class="section"><h2>Other documents</h2>${others.length ? `<div class="doc-grid">${others.map(d => card(d)).join('')}</div>` : ''}
            <button class="btn ghost block" data-act="doc-new" data-kind="other" style="margin-top:${others.length ? 10 : 0}px">＋ Add another document</button>
            <p class="small muted" style="margin-top:10px">For example: Aadhaar, PAN, service warranty, extended warranty or a ride permit. Photos are kept sharp enough to read; PDF and Word files up to 3 MB.</p></section>`;
    actions = {
        doc: el => docView(docs.find(d => String(d.id) === el.dataset.id)),
        'doc-new': el => docForm({ kind: el.dataset.kind, files: [] })
    };
}
async function docView(d) {
    const K = DOC_KINDS[d.kind], st = docStatus(d);
    openSheet(docName(d), `
        ${st.text ? `<p class="doc-chip ${st.level}" style="display:inline-block;margin-bottom:10px">${st.level === 'bad' ? `Expired on ${fmtDate(d.expiry_date)}` : st.level === 'warn' ? `${st.text} · renew soon` : `Valid till ${fmtDate(d.expiry_date)}`}</p>` : ''}
        <dl class="facts">${d.doc_number ? `<dt>${K.number.replace(' (if any)', '')}</dt><dd>${esc(d.doc_number)}</dd>` : ''}${d.expiry_date ? `<dt>${K.expiry.replace(' (if any)', '')}</dt><dd>${fmtDate(d.expiry_date)}</dd>` : ''}${d.notes ? `<dt>Notes</dt><dd>${esc(d.notes)}</dd>` : ''}</dl>
        <div class="doc-pages" id="pages">${d.files.length ? d.files.map((_, i) => `<div class="doc-page" data-i="${i}"><p class="small muted">Loading page ${i + 1}…</p></div>`).join('') : '<p class="muted small">No pages attached.</p>'}</div>
        <div class="btns" style="margin-top:14px"><button class="btn ghost" data-x="edit">Edit</button><button class="btn danger" data-x="del">Delete</button></div>`, async body => {
        body.querySelector('[data-x=edit]').onclick = () => docForm(d);
        body.querySelector('[data-x=del]').onclick = async e => { if (await confirmBox(`Delete ${docName(d)} and its pages?`)) busy(e.target, async () => { await api.deleteDoc(d); await load.docs(true); closeSheet(); render(); toast('Deleted'); }); };
        for (const [i, path] of d.files.entries()) {
            const box = body.querySelector(`.doc-page[data-i="${i}"]`);
            try {
                const url = await api.docUrl(path), k = pathKind(path);
                if (box) box.innerHTML = (k === 'pdf' ? `<iframe class="pdf" src="${esc(url)}" title="Page ${i + 1}"></iframe>` : k === 'word' ? wordCard(url, `${docName(d)}, file ${i + 1}`) : `<img src="${esc(url)}" alt="${esc(docName(d))}, page ${i + 1}">`)
                    + `<a class="small link-btn" href="${esc(url)}" target="_blank" rel="noopener" download>Open full size</a>`;
            } catch { if (box) box.innerHTML = '<p class="small muted">Could not load this page. Check your internet.</p>'; }
        }
    });
}
function docForm(d) {
    const K = DOC_KINDS[d.kind], editing = !!d.id;
    let keep = [...(d.files || [])], add = [], drop = [];
    openSheet(editing ? `Edit ${docName(d)}` : `Add ${K.name.toLowerCase()}`, `<form id="docf">
        ${d.kind === 'other' ? `<label>Name<input name="title" required maxlength="80" placeholder="e.g. Aadhaar card" value="${esc(d.title || '')}"></label>` : ''}
        <label>${K.number}<input name="doc_number" maxlength="60" autocapitalize="characters" value="${esc(d.doc_number || '')}"></label>
        <label>${K.expiry}<input type="date" name="expiry_date" value="${esc(d.expiry_date || '')}"></label>
        <fieldset><legend>Photos, PDF or Word <span class="hint muted small">(up to 4 files, e.g. front and back)</span></legend>
            <div class="thumbs" id="dthumbs"></div>
            ${pickers('dpick', true)}</fieldset>
        <label>Notes<input name="notes" maxlength="500" placeholder="Anything to remember (optional)" value="${esc(d.notes || '')}"></label>
        <button class="btn block">${editing ? 'Save changes' : 'Save document'}</button></form>`, body => {
        const f = body.querySelector('#docf'), thumbs = body.querySelector('#dthumbs');
        const draw = () => {
            const tag = k => k === 'pdf' ? 'PDF' : k === 'word' || k === 'doc' || k === 'docx' ? 'Word' : '';
            thumbs.innerHTML = [...keep.map((p, i) => `<div class="thumb"><div class="doc-thumb">${tag(pathKind(p)) || 'Page ' + (i + 1)}</div><button type="button" data-k="${i}" aria-label="Remove page">✕</button></div>`),
                ...add.map((x, i) => `<div class="thumb">${fileKind(x) !== 'image' ? `<div class="doc-thumb">${tag(fileKind(x))}</div>` : `<img src="${x.url}" alt="">`}<button type="button" data-a="${i}" aria-label="Remove page">✕</button></div>`)].join('');
        };
        draw();
        thumbs.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.k != null) { drop.push(keep[b.dataset.k]); keep.splice(b.dataset.k, 1); } else { URL.revokeObjectURL(add[b.dataset.a].url); add.splice(b.dataset.a, 1); } draw(); };
        body.querySelectorAll('#dpick input').forEach(inp => inp.onchange = async e => {
            for (const fl of [...e.target.files]) {
                if (keep.length + add.length >= 4) { toast('Up to 4 pages per document', true); break; }
                try {
                    let out;
                    if (fileKind(fl) !== 'image') out = asDocFile(fl, 3);
                    else out = await compressImage(fl, 2200, 480e3);      /* sharper than bills so small print stays readable */
                    add.push(Object.assign(out, { url: URL.createObjectURL(out) }));
                } catch (err) { toast(err.message, true); }
            }
            e.target.value = ''; draw();
        });
        f.onsubmit = e => {
            e.preventDefault();
            const v = Object.fromEntries(new FormData(f));
            if (!keep.length && !add.length && !v.doc_number.trim()) { toast('Add a photo of the document or at least its number', true); return; }
            const rec = { id: d.id, kind: d.kind, title: d.kind === 'other' ? v.title.trim() : null, doc_number: v.doc_number.trim().toUpperCase() || null, expiry_date: v.expiry_date || null, notes: v.notes.trim() || null, files: keep };
            busy(e.submitter, async () => { await api.saveDoc(rec, add, drop); await load.docs(true); closeSheet(); location.hash === '#docs' ? render() : (location.hash = '#docs'); toast('Saved'); });
        };
    });
}

/* =================== Mileage =================== */
const HOWTO = `<details class="howto" id="howto"><summary>How mileage works</summary>
    <ol>
        <li>Add every fill-up: <b>litres</b>, <b>₹</b> and the <b>odometer</b>. Any amount works.</li>
        <li>For a mileage on every fill-up, add the <b>DTE</b> on your dash before filling, and turn on <b>Full tank</b> when you fill to the top.</li>
    </ol>
    <div class="formula">Mileage = km ridden ÷ petrol used</div>
    <p class="muted small">A part fill without DTE shows <b>Pending</b> and counts with your next fill-up. Fill-ups that don't add up (a typo, a missed fill-up, a Full tank that can't be) show <b>Check</b>: tap one to fix it.</p>
</details>`;

async function viewMileage() {
    const [logs, svcs, bikes] = await Promise.all([load.fuel(), load.services(), load.bikes()]);
    syncKmpl(logs);
    const want = Number(state.param) || state.mileSlot || 1, b = bikes.find(x => x.slot === want) || bikes[0];
    state.mileSlot = b.slot;
    const ms = mileageStats(logs, b), mine = ms.logs;
    const byEnd = new Map(ms.tanks.map(t => [t.end.id, t]));
    const f1 = v => v == null ? '–' : v.toFixed(1);
    app.innerHTML = top('Mileage') + (bikes.length > 1 ? `<div class="chips bike-chips" role="tablist">${bikes.map(x => `<button class="chip" data-act="bk" data-slot="${x.slot}" aria-pressed="${x.slot === b.slot}">${esc(x.name)}</button>`).join('')}</div>` : '') + HOWTO + `
        <section class="section"><div class="stats">
            <div class="stat accent"><b>${f1(ms.avg)}</b><span>Average km/l</span></div>
            <div class="stat"><b>${ms.last != null && !ms.lastExact ? '≈' : ''}${f1(ms.last)}</b><span>Last reading</span></div>
            <div class="stat"><b>${f1(ms.best)}</b><span>Best reading</span></div>
            <div class="stat"><b>${ms.cpk ? '₹' + ms.cpk.toFixed(2) : '–'}</b><span>Fuel cost / km</span></div>
        </div></section>
        ${b.slot === 1 ? `<section class="section"><h2>You vs RWB</h2><div class="card vs" id="vs"><p class="small muted">Comparing…</p></div></section>` : ''}
        ${TIPS}
        ${mine.length || (b.slot === 1 && svcs.length) ? `<section class="section"><h2>Spends and mileage</h2><div class="card trend" id="trend"></div></section>` : ''}
        <section class="section"><h2>Fill-ups${bikes.length > 1 ? ` · ${esc(b.name)}` : ''}</h2>${mine.length ? `<div class="list">${[...mine].reverse().map(f => fuelCard(f, ms.per.get(f.id), ms.tanks.sus.has(f.id) || ms.tanks.tripFix.has(f.id) ? 'bad' : ms.per.has(f.id) ? '' : ms.tanks.bad.has(f.id) ? 'bad' : ms.tanks.open.includes(f.id) ? 'open' : '')).join('')}</div>` :
            `<div class="card empty"><b>No fill-ups yet</b>Add litres, ₹ and the odometer at every fill-up.</div>`}</section>
        <button class="btn fab" data-act="add-fuel">＋ Add fuel</button>`;
    actions = { open: el => { const f = logs.find(x => String(x.id) === el.dataset.id); fuelForm(f, b.slot, { check: !!f && (ms.tanks.bad.has(f.id) || ms.tanks.tripFix.has(f.id) || ms.tanks.open.includes(f.id)) }); }, 'add-fuel': () => fuelForm(null, b.slot),
        bk: el => { state.mileSlot = Number(el.dataset.slot); state.param ? (location.hash = '#mileage') : render(); } };
    if ($('#trend')) drawTrend($('#trend'), mine, b.slot === 1 ? svcs : [], ms.tanks);
    if ($('#vs')) drawVs($('#vs'), ms.avg);
}
function fuelCard(f, t, bad) {
    const p = parts(f.fill_date);
    return `<button class="card tap item" data-act="open" data-id="${f.id}">
        <div class="date"><b>${p.d}</b><span>${MONTHS[p.m - 1]} ${String(p.y).slice(2)}</span></div>
        <div><p style="font-weight:600">${Number(f.litres).toFixed(2)} L${f.full_tank ? ' <span class="badge ok">Full</span>' : ''}${bad === 'bad' ? ' <span class="badge warn">Check</span>' : bad === 'open' ? ' <span class="badge">Pending</span>' : ''}</p>
            <p class="small muted">${km(f.odometer_km)}${f.range_km != null ? ` · DTE ${Number(f.range_km)}` : ''}${Number(f.trip_a_km) > 0 ? ` · Trip ${Number(f.trip_a_km).toLocaleString('en-IN')}` : ''}${f.amount != null ? ` · ${rs(f.amount)}` : ''}</p></div>
        <div class="right">${t ? `<span class="kmpl">${t.exact ? '' : '≈'}${t.kmpl.toFixed(1)}</span><br><span class="small muted">km/l</span>` : ''}</div></button>`;
}
function chart(t, avg) {
    const W = 600, H = 200, P = { l: 34, r: 12, t: 12, b: 24 };
    const ys = t.map(x => x.kmpl), lo = Math.floor(Math.min(...ys, avg) - 2), hi = Math.ceil(Math.max(...ys, avg) + 2);
    const X = i => P.l + (t.length === 1 ? 0 : i * (W - P.l - P.r) / (t.length - 1)), Y = v => P.t + (hi - v) * (H - P.t - P.b) / (hi - lo);
    const ticks = [lo, Math.round((lo + hi) / 2), hi];
    const pts = t.map((x, i) => `${X(i).toFixed(1)},${Y(x.kmpl).toFixed(1)}`).join(' ');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Mileage per tank, average ${avg.toFixed(1)} km per litre">
        ${ticks.map(v => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${P.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
        <line class="avg" x1="${P.l}" x2="${W - P.r}" y1="${Y(avg)}" y2="${Y(avg)}"/>
        <polyline class="ln" points="${pts}"/>
        ${t.map((x, i) => `<circle class="dot" cx="${X(i)}" cy="${Y(x.kmpl)}" r="4"><title>${fmtDate(x.end.fill_date)}: ${x.kmpl.toFixed(1)} km/l</title></circle>`).join('')}
        <text x="${P.l}" y="${H - 6}">${fmtDayMonth(t[0].end.fill_date)}</text><text x="${W - P.r}" y="${H - 6}" text-anchor="end">${fmtDayMonth(t.at(-1).end.fill_date)}</text>
    </svg><p class="small muted" style="margin-top:6px">km/l per tank · dashed line is your average</p>`;
}

/* odometer to suggest for a bike: the main bike's latest reading, or that bike's last fill-up */
function bikeOdo(slot) {
    if (slot === 1) return currentOdo();
    const b = bikeList().find(x => x.slot === slot), l = b ? bikeLogs(state.fuel, b) : [];
    return l.length ? Math.max(...l.map(f => Number(f.odometer_km))) : '';
}
function fuelForm(f = null, slot = 1, opt = {}) {
    const logs = state.fuel || [], bikes = bikeList();
    let bike = f ? bikeOf(f, bikes) : bikes.find(x => x.slot === slot) || bikes[0];
    const r = f ? { ...f } : { fill_date: todayISO(), odometer_km: bikeOdo(bike.slot), ...(opt.preset || {}) };
    openSheet(f ? 'Edit fill-up' : 'Add fuel', `<form id="ff">
        ${scanBtn('Scan bill or dashboard')}
        ${bikes.length > 1 ? `<div class="chips bike-chips" id="ff-bikes">${bikes.map(x => `<button type="button" class="chip" data-slot="${x.slot}" aria-pressed="${x.slot === bike.slot}">${esc(x.name)}</button>`).join('')}</div>` : ''}
        <div class="grid2">
            <label>Litres filled<input type="number" name="litres" required min="0.1" max="99" step="0.01" inputmode="decimal" value="${esc(r.litres ?? '')}"></label>
            <label>Amount paid (₹)<input type="number" name="amount" min="0" step="0.01" inputmode="decimal" value="${esc(r.amount ?? '')}"></label>
        </div>
        <div class="grid2">
            <label>Odometer (km)<input type="number" name="odometer_km" required min="0"${opt.before ? ` max="${Number(opt.before.odometer_km) - 1}" placeholder="Below ${esc(Number(opt.before.odometer_km).toLocaleString('en-IN'))}"` : ''} inputmode="numeric" value="${esc(r.odometer_km ?? '')}"></label>
            <label>Date<input type="date" name="fill_date" required max="${todayISO()}" value="${esc(r.fill_date)}"></label>
        </div>
        <div class="grid2 ff-opt">
            <label>DTE before filling (km)<input type="number" name="range_km" min="0" max="999" inputmode="numeric" placeholder="Optional" value="${esc(r.range_km ?? '')}"></label>
            <label>Trip A (km)<input type="number" name="trip_a_km" min="0" max="99999" step="0.1" inputmode="decimal" placeholder="Optional" value="${esc(r.trip_a_km ?? '')}"></label>
        </div>
        <label class="switch ff-full">Full tank<input type="checkbox" name="full_tank"${r.full_tank ? ' checked' : ''}></label>
        <p class="calc" id="calc"></p>
        <div class="ff-ask" id="ff-ask" hidden></div>
        ${f && opt.check ? `<button type="button" class="btn ghost block ff-missed" id="ff-missed">＋ Add a missed fill-up before this one</button>` : ''}
        <div id="ff-btns"><button class="btn block">${f ? 'Save changes' : 'Save fill-up'}</button>
        ${f ? '<button type="button" class="btn danger block" id="del">Delete this fill-up</button>' : ''}</div>
    </form>`, body => {
        const form = body.querySelector('#ff'), calc = body.querySelector('#calc'), ask = body.querySelector('#ff-ask'), btns = body.querySelector('#ff-btns');
        let odoTouched = !!f, fullTouched = !!f, sure = {};
        const others = () => bikeLogs(logs, bike).filter(x => !f || x.id !== f.id);
        const draftOf = () => {
            const d = Object.fromEntries(new FormData(form));
            return { fill_date: d.fill_date, odometer_km: num(d.odometer_km), litres: num(d.litres), amount: num(d.amount), range_km: num(d.range_km), trip_a_km: num(d.trip_a_km),
                     full_tank: form.full_tank.checked, full_sure: form.full_tank.checked && !!(f?.full_sure && f.full_tank && Number(f.litres) === num(d.litres) && Number(f.odometer_km) === num(d.odometer_km)), bike_slot: bike.slot, bike_vrn: bike.vrn || null };
        };
        /* this fill-up among the others: its own reading (tank level, else fill to fill), the tank level the app expected
           just before it, and whether it's realistic for the bike */
        const check = rec => {
            const spec = tankSpec(bike), cap = spec.size || 20;
            if (rec.litres > cap + 0.5) return { why: `${bike.ronin ? "A Ronin's" : "This bike's"} tank holds ${cap} L.` };
            const before = others().filter(x => Number(x.odometer_km) < rec.odometer_km || (Number(x.odometer_km) === rec.odometer_km && x.fill_date < rec.fill_date))
                .sort((a, b) => b.odometer_km - a.odometer_km || b.fill_date.localeCompare(a.fill_date))[0];
            if (!before) return {};
            const d = rec.odometer_km - Number(before.odometer_km), t = Number(rec.trip_a_km) || 0;
            /* Trip A that fits no earlier fill-up (reset at none of them): the odometer or Trip A is off */
            const tol = x => Math.max(5, x * 0.03);
            const tripOff = t > 0 && !others().some(x => Number(x.odometer_km) < rec.odometer_km && Math.abs(rec.odometer_km - Number(x.odometer_km) - t) <= tol(t))
                ? `Trip A is ${t.toLocaleString('en-IN')} km, but the odometer is ${d.toLocaleString('en-IN')} km past your fill-up on ${fmtDayMonth(before.fill_date)}.` : null;
            if (d <= 0 && !tripOff) return { d, before, why: `Same odometer as your fill-up on ${fmtDate(before.fill_date)}.` };
            const seq = [...others(), { ...rec, id: '__new' }].sort((a, b) => a.odometer_km - b.odometer_km || a.fill_date.localeCompare(b.fill_date));
            const base = tanks(seq, spec), mine = base.find(x => x.end.id === '__new');
            const out = { d, before, tripOff, est: base.expect.get('__new'), sus: base.sus.has('__new') };
            if (mine) return { ...out, k: mine.kmpl, approx: !mine.exact, joinedKm: mine.dist };
            const k = d / rec.litres;
            if (k > spec.hi && d <= cap * spec.hi) return { ...out, note: 'Part fill: its mileage shows after your next fill-up.' };
            return { ...out, why: k > spec.hi ? `${d.toLocaleString('en-IN')} km on ${rec.litres} L is more than one tank can do. Missed logging a fill-up, or an odometer typo?`
                                    : k < spec.lo ? `${k.toFixed(0)} km/l is too low. Check the odometer and litres.` : null };
        };
        const update = () => {
            const rec = draftOf(), msg = [];
            ask.hidden = true; btns.hidden = false;
            if (rec.litres && rec.amount) msg.push(`₹${(rec.amount / rec.litres).toFixed(2)}/L`);
            if (rec.litres && rec.odometer_km != null) {
                const c = check(rec), cap = tankSpec(bike).size;
                /* the tank should have had ~est L left: est + these litres reaching the brim means a full tank (Bodhi, 1 Dec 2026:
                   he had to tick it himself); ticked once, never again by itself, and the rider can untick it */
                if (!f && !fullTouched && !rec.full_tank && cap && c.est != null && c.est + rec.litres >= cap - 0.8) { form.full_tank.checked = true; fullTouched = true; return update(); }
                if (c.tripOff) { calc.innerHTML = (msg.length ? msg.join(' · ') + '<br>' : '') + (c.k ? `<b style="color:var(--orange)">${c.approx ? '≈ ' : ''}${c.k.toFixed(1)} km/l</b>` : '') + `<span class="ff-warn">${esc(c.tripOff)} Check the odometer.</span>`; return; }
                if (c.note) { calc.innerHTML = (msg.length ? msg.join(' · ') : '') + `<span class="ff-note">${esc(c.note)}</span>`; return; }
                if (c.why) { calc.innerHTML = (msg.length ? msg.join(' · ') : '') + `<span class="ff-warn">${esc(c.why)}</span>`; return; }
                if (c.k) msg.push(`<b style="color:var(--orange)">${c.approx ? '≈ ' : ''}${c.k.toFixed(1)} km/l</b> · ${(c.joinedKm || c.d).toLocaleString('en-IN')} km since ${fmtDayMonth(c.before.fill_date)}`);
            }
            calc.innerHTML = msg.join(' · ');
        };
        /* a second look before saving something that doesn't fit the tank */
        const askSure = (kind, title, text, yes, no) => new Promise(done => {
            ask.innerHTML = `<b>${esc(title)}</b><p>${esc(text)}</p><div class="ff-ask-btns"><button type="button" class="btn block" data-a="yes">${esc(yes)}</button><button type="button" class="btn ghost block" data-a="no">${esc(no)}</button></div>`;
            ask.hidden = false; btns.hidden = true; ask.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            ask.onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; ask.hidden = true; btns.hidden = false; done(a === 'yes'); };
        });
        form.odometer_km.addEventListener('input', () => { odoTouched = true; });
        form.full_tank.addEventListener('input', () => { fullTouched = true; });   /* runs before form.oninput */
        /* a bill gives litres, ₹ and date; the dashboard gives odometer, Trip A and DTE: scan one, then the other */
        bindScan(body, 'fuel', d => {
            const n = setField(form.litres, d.litres) + setField(form.amount, d.amount) + setField(form.fill_date, d.date)
                + setField(form.odometer_km, d.odometer_km) + setField(form.trip_a_km, d.trip_a_km) + setField(form.range_km, d.dte_km);
            if (d.odometer_km != null) odoTouched = true;
            sure = {}; update(); return n;
        });
        const chips = body.querySelector('#ff-bikes');
        if (chips) chips.onclick = e => { const c = e.target.closest('[data-slot]'); if (!c) return;
            bike = bikes.find(x => x.slot === Number(c.dataset.slot)) || bike;
            chips.querySelectorAll('[data-slot]').forEach(x => x.setAttribute('aria-pressed', x === c));
            if (!odoTouched) form.odometer_km.value = bikeOdo(bike.slot);
            update(); };
        form.oninput = () => { sure = {}; update(); }; update();
        if (opt.before) setTimeout(() => form.odometer_km.focus(), 250);
        /* a fill-up the rider forgot: opens Add fuel dated like this one, odometer left for them (it goes before this one) */
        const missed = body.querySelector('#ff-missed');
        if (missed) missed.onclick = () => fuelForm(null, bike.slot, { preset: { fill_date: f.fill_date, odometer_km: '' }, before: f });
        const del = body.querySelector('#del');
        if (del) del.onclick = async () => { if (await confirmBox('Delete this fill-up?')) busy(del, async () => { await api.deleteFuel(f); await load.fuel(true); state.board = null; closeSheet(); render(); toast('Deleted'); }); };
        form.onsubmit = async e => {
            e.preventDefault();
            const btn = btns.querySelector('button.btn.block');
            const rec = { id: f?.id, ...draftOf() }, prev = others(), spec = tankSpec(bike), cap = spec.size;
            if (!f && prev.some(x => fuelKey(x) === fuelKey(rec))) { toast('This fill-up is already saved'); return; }
            const c = check(rec);
            if (rec.litres > (cap || 20) + 0.5) { toast(c.why); form.litres.focus(); return; }
            const later = prev.filter(x => x.fill_date < rec.fill_date).sort((a, b) => b.odometer_km - a.odometer_km)[0];
            if (later && rec.odometer_km < later.odometer_km && !await confirmBox(`The odometer (${km(rec.odometer_km)}) is lower than an earlier fill-up (${km(later.odometer_km)}). Save anyway?`)) return;
            /* Trip A and the odometer disagree: ask before saving */
            if (c.tripOff && !sure.trip) {
                const ok = await askSure('trip', 'Check the odometer', `${c.tripOff} Which one is right?`, 'The odometer is right', 'Let me fix it');
                sure.trip = true;
                if (!ok) { sure = {}; form.odometer_km.focus(); form.odometer_km.select?.(); return; }
            }
            /* Full tank: the petrol the app expects was left + these litres should come close to the tank's size */
            if (rec.full_tank && cap && c.sus && !sure.full) {
                const ok = await askSure('full', 'Full tank?', `After ${c.d.toLocaleString('en-IN')} km the tank should still have about ${Math.max(0, c.est).toFixed(1)} L, so ${rec.litres} L would only bring it to about ${(c.est + rec.litres).toFixed(1)} of ${cap} L. Did you fill till the nozzle clicked off?`, 'Yes, it was a full tank', 'No, it was a part fill');
                if (!ok) { form.full_tank.checked = false; rec.full_tank = false; } else rec.full_sure = true;
                sure.full = true;
            }
            /* DTE: more range than a full tank holds is a typo */
            const k0 = mileageStats(state.fuel || [], bike).avg || 40;
            if (rec.range_km != null && cap && (spec.ronin ? RONIN_EMPTY : 0) + rec.range_km / k0 > cap + 1 && !sure.dte) {
                const ok = await askSure('dte', 'Check the DTE', `${rec.range_km} km left is more than a full ${cap} L tank gives at your mileage. Is the DTE right?`, 'Yes, save it', 'No, leave DTE out');
                if (!ok) { form.range_km.value = ''; rec.range_km = null; }
                sure.dte = true;
            }
            if (c.why && !(later && rec.odometer_km < later.odometer_km) && !await confirmBox(`${c.why} It won't count until it adds up. Save anyway?`)) return;
            busy(btn, async () => {
                await api.saveFuel(rec); await load.fuel(true); state.board = null; state.mileSlot = bike.slot; closeSheet();
                location.hash.startsWith('#mileage') ? (location.hash === '#mileage' ? render() : (location.hash = '#mileage')) : (location.hash = '#mileage');
                toast(f ? 'Saved' : 'Fill-up added');
            });
        };
    });
}

/* =================== Guides: Maintenance + Accessories (same sources as roninwb.in) =================== */
function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
        else if (c === '"') q = true;
        else if (c === ',') { row.push(cur); cur = ''; }
        else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
        else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    const heads = (rows.shift() || []).map(h => h.trim().toLowerCase());
    return rows.filter(r => r.some(v => v.trim())).map(r => Object.fromEntries(heads.map((h, i) => [h, (r[i] || '').trim()])));
}
const fetchText = u => fetch(u).then(r => { if (!r.ok) throw new Error('load'); return r.text(); });
const fetchCSV = u => fetchText(u).catch(() => SITE.CORS_PROXY ? fetchText(SITE.CORS_PROXY + encodeURIComponent(u)) : Promise.reject(new Error('load')));
const driveImg = u => { const m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=)([\w-]+)/); return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w400` : u; };
const priceNum = p => { const m = String(p || '').match(/\d[\d,]*(?:\.\d+)?/); return m ? parseFloat(m[0].replace(/,/g, '')) : null; };
const safeLink = u => /^https?:\/\//i.test(u) ? u : '';
/* Keyword search: every typed word must appear somewhere (title or description), in any order.
   Ignores case, underscores/dashes, and simple word endings (cleaning = clean, brakes = brake); allows one small typo. */
/* common rider spellings and short forms */
const SYN = { tire: ['tyre'], tires: ['tyre'], break: ['brake'], breaks: ['brake'], lube: ['lubric', 'lubricat'], lubricate: ['lube', 'lubric'], grease: ['lubric', 'lube'],
    puncher: ['puncture'], petrol: ['fuel'], fuel: ['petrol'], mileage: ['kmpl', 'efficiency'], tyre: ['tire'], oil: ['lubricant'], bulb: ['light', 'lamp'], light: ['bulb', 'lamp'],
    cleaning: ['wash'], wash: ['clean'], batt: ['battery'], ecu: ['software'], pads: ['pad'], disc: ['disk'], disk: ['disc'], chian: ['chain'], sprocket: ['chain'] };
const normText = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\.pdf$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const stem = w => w.length > 4 ? w.replace(/(ings|ing|ed|es|s)$/, '') : w;
const near = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, e = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return e + (a.length - i) + (b.length - j) <= 1; };
function searchMatch(query, text) {
    const words = normText(query).split(' ').filter(Boolean); if (!words.length) return true;
    const hay = normText(text), toks = hay.split(' ');
    const one = w => hay.includes(w) || toks.some(t => { const a = stem(t), b = stem(w); return a.startsWith(b) || b.startsWith(a) && a.length >= 3 || (b.length >= 5 && near(a, b)); });
    return words.every(w => [w, ...(SYN[w] || [])].some(one));
}
function markWords(html, query) {
    const words = normText(query).split(' ').filter(w => w.length >= 2).map(w => stem(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return words.length ? html.replace(new RegExp(`(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : html;
}
const pdfTitle = n => n.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

/* =================== Guides (the ? button): App, Maintenance and Ride (setup file 66) ===================
   One place for every how-to. Three categories at the top (Maintenance opens first), and inside each one
   short videos ("shorts"), PDFs and pictures, with keyword search. App only has videos.
   Who adds what: Bodhi (super admin) App + Maintenance + Ride, admins Maintenance + Ride, coordinators Ride.
   Files don't use Supabase storage: the guides-media Edge Function keeps them in the free GitHub repo rwb-media and
   phones load them from jsDelivr (free CDN). The old Drive maintenance PDFs and the built-in app videos still show. */
/* Guides = an open book (Bodhi, Dec 3 2026: was a ?) */
const HELP_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.6C10.3 5.2 7.8 4.6 4 4.8v13.4c3.8-.2 6.3.4 8 1.8 1.7-1.4 4.2-2 8-1.8V4.8c-3.8-.2-6.3.4-8 1.8z"/><path d="M12 6.6V20"/></svg>';
/* Warriorboards trophy for the header (moved up from the tab bar, Dec 3 2026) */
const TROPHY_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4.5v1.5A3 3 0 0 0 7.4 10.5M17 6h2.5v1.5a3 3 0 0 1-2.9 3M12 14v3.5M8.5 20.5h7M9.5 17.5h5v3h-5z"/></svg>';
const GS = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const GD_ICO = {
    app: GS('<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.5 18.6h3"/><path d="M10.6 8.4v5.2l4.3-2.6z" fill="currentColor"/>'),
    maint: GS('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>'),
    ride: GS('<path d="M8.5 3 4 21M15.5 3 20 21M12 4.2v2.6M12 10.4v3.2M12 17.4v3"/>'),
    video: GS('<rect x="3" y="5" width="18" height="14" rx="3.5"/><path d="M10.2 9.3v5.4l4.6-2.7z" fill="currentColor"/>'),
    pdf: GS('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4"/>'),
    image: GS('<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17.5 5-4.5 4 3.5 2.5-2 4.5 3.5"/>'),
    all: GS('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'),
    close: GS('<path d="M6 6l12 12M18 6 6 18"/>'),
    sound: GS('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
    mute: GS('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="m16 9.5 5 5m0-5-5 5"/>'),
    more: GS('<circle cx="5.5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="18.5" cy="12" r="1.2" fill="currentColor"/>'),
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
    upload: GS('<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>')
};
const GD_CATS = {
    app: ['App', 'Short videos on using every part of the RWB App.'],
    maint: ['Maintenance', 'Keep your Ronin healthy. Videos, PDFs and pictures from the RWB team.'],
    ride: ['Ride', 'Group riding, safety and touring tips from the RWB team.']
};
const GD_KIND = { video: 'Videos', pdf: 'PDFs', image: 'Pictures' };
const GD_ONE = { video: 'Video', pdf: 'PDF', image: 'Picture' };
const GD_SUGG = { app: ['Track', 'Service', 'Mileage', 'MotoMart', 'Events', 'Pookie'], maint: ['Chain', 'Oil', 'Brakes', 'Tyres', 'Battery', 'Monsoon', 'Service'], ride: ['Group ride', 'Signals', 'Rain', 'Night', 'Packing', 'Touring'] };
/* limits: what fits jsDelivr (20 MB a file), GitHub's free repository size and a phone's data plan */
const GD_LIM = { sec: 60, videoMB: 20, aimMB: 14, side: 1280, pdfMB: 10, imgInMB: 15 };
const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.m4v,.webm';
const PDF_ACCEPT = 'application/pdf,.pdf';
const gState = { cat: 'maint', type: 'all', q: '' };
const mb = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const mmss = s => s == null || !isFinite(s) ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const gdDay = it => it.created_at ? fmtDayMonth(String(it.created_at).slice(0, 10)) : '';
const gdCatsFor = () => isFam() ? ['app'] : ['app', 'maint', 'ride'];

/* everything shown in Guides: uploads, the built-in app videos and the old Drive maintenance PDFs */
function builtinGuides() {
    const list = isFam() ? VIDEOS.filter(v => v[4] === 'fam') : VIDEOS.filter(v => v[4] !== 'fam' && (v[4] !== 'team' || isMod()));
    return list.map(([id, title, sub, sec, who], i) => ({ id: 'b-' + id, builtin: true, cat: 'app', kind: 'video', title, description: sub, tags: who === 'team' ? 'team coordinators admins' : '',
        url: `videos/${id}.mp4`, thumb_url: `videos/${id}.jpg`, duration_s: sec, team: who === 'team', uploader: 'RWB', order: i }));
}
/* The old Google Drive maintenance PDFs were moved into Guides (setup file 73, Nov 2026), so there is no Drive list any more */
async function driveGuides() { return []; }
/* The old Drive PDF list is slow (a Google script), so Guides never waits for it: it joins in when it arrives.
   The last list is also kept on the phone, so Guides opens instantly next time and refreshes in the background. */
const GD_KEY = 'rwb-gd-v2';   /* v2: the Drive PDFs moved into Guides (Nov 2026) */
const gdBuild = (db, drive, cats, setup = true) => ({ db, drive, setup, cats, all: [...db, ...drive, ...builtinGuides()] });
function gdFromPhone() {
    if (state.gd || isFam()) return state.gd;
    try { const c = JSON.parse(localStorage.getItem(GD_KEY)); if (c?.me === state.me?.id) state.gd = gdBuild(c.db || [], c.drive || [], c.cats || [], c.setup !== false); } catch { /* ignore */ }
    return state.gd;
}
let gdDriveJob = null;
async function loadGuides(force = false) {
    if (state.gd && !force) return state.gd;
    const [db, cats] = await Promise.all([
        isFam() ? Promise.resolve([]) : api.guideItems().catch(e => { if (!state.gd) throw e; return state.gd.db; }),
        isMod() ? api.guideCats().catch(() => []) : Promise.resolve([])
    ]);
    state.myId ??= await api.myId().catch(() => null);
    state.gd = gdBuild(db || [], state.gd?.drive || [], cats, db !== null);
    if (!isFam()) gdDriveJob ??= driveGuides().then(drive => {
        state.gd = gdBuild(state.gd.db, drive, state.gd.cats, state.gd.setup); gdSave();
        if (location.hash.startsWith('#guides')) drawGuides();
    }).catch(() => {}).finally(() => { gdDriveJob = null; });
    gdSave();
    return state.gd;
}
function gdSave() { if (isFam() || !state.gd) return; try { localStorage.setItem(GD_KEY, JSON.stringify({ me: state.me?.id, db: state.gd.db, drive: state.gd.drive, cats: state.gd.cats, setup: state.gd.setup })); } catch { /* full or blocked */ } }
const gdCanPost = cat => !!state.gd?.cats?.includes(cat);
const gdCanManage = it => !it.builtin && !it.drive && gdCanPost(it.cat) && (isAdmin() || it.user_id === state.myId);
const gdText = it => [it.title, it.description, it.tags, GD_CATS[it.cat]?.[0], GD_KIND[it.kind], it.uploader].filter(Boolean).join(' ');
/* newest first, built-in app videos in their own order after uploads */
const gdSort = list => [...list].sort((a, b) => (a.builtin - b.builtin) || (a.builtin ? a.order - b.order : String(b.created_at || '').localeCompare(String(a.created_at || ''))));
const gdIn = (cat, q = gState.q) => gdSort((state.gd?.all || []).filter(it => it.cat === cat && searchMatch(q, gdText(it))));

/* ---------- cards ---------- */
function gdShort(it, rail = false) {
    return `<button class="gd-short${rail ? ' in-rail' : ''}" data-act="gopen" data-id="${esc(it.id)}" aria-label="Play: ${esc(it.title)}">
        <span class="gd-cover">${it.thumb_url ? `<img src="${esc(it.thumb_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : `<span class="gd-ph">${GD_ICO.video}</span>`}
            ${it.duration_s ? `<i class="gd-dur">${mmss(it.duration_s)}</i>` : ''}<i class="gd-play">${GD_ICO.play}</i>${it.team ? '<i class="gd-team">Team</i>' : ''}${it.width && it.height && it.width > it.height ? '<i class="gd-land">Landscape</i>' : ''}</span>
        <b class="gd-t">${markWords(esc(it.title), gState.q)}</b><span class="gd-s">${esc([it.builtin ? 'RWB App' : it.uploader, gdDay(it)].filter(Boolean).join(' · '))}</span></button>`;
}
function gdDoc(it) {
    const meta = [it.pages ? `${it.pages} page${it.pages === 1 ? '' : 's'}` : '', it.bytes ? mb(it.bytes) : '', it.uploader, gdDay(it)].filter(Boolean).join(' · ');
    return `<button class="gd-doc" data-act="gopen" data-id="${esc(it.id)}"><span class="gd-doc-ico">${GD_ICO.pdf}<em>PDF</em></span>
        <span class="grow"><b>${markWords(esc(it.title), gState.q)}</b>${it.description ? `<span class="gd-desc">${markWords(esc(it.description), gState.q)}</span>` : ''}<span class="gd-meta">${esc(meta)}</span></span>${ICON.chev}</button>`;
}
function gdPic(it) {
    return `<button class="gd-pic" data-act="gopen" data-id="${esc(it.id)}" aria-label="${esc(it.title)}"><img src="${esc(it.thumb_url || it.url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"><span class="gd-pic-t">${esc(it.title)}</span></button>`;
}
const gdSection = (title, n, kind, body) => `<section class="section gd-sec"><h2>${title}${n > 0 ? ` <button data-act="gtype" data-t="${kind}">See all ${n} ›</button>` : ''}</h2>${body}</section>`;

/* ---------- the screen ---------- */
async function viewGuides() {
    const p = state.param;
    if (p && gdCatsFor().includes(p)) { Object.assign(gState, { cat: p, type: 'all', q: '' }); history.replaceState(history.state, '', '#guides'); state.param = null; }
    if (!gdCatsFor().includes(gState.cat)) gState.cat = gdCatsFor()[0];
    const cats = gdCatsFor();
    app.innerHTML = top('Guides') + `
        ${cats.length > 1 ? `<div class="gd-head">
            <div class="gd-cats" role="tablist" aria-label="Guides">${cats.map(c => `<button role="tab" aria-selected="${c === gState.cat}" data-act="gcat" data-c="${c}">${GD_ICO[c]}<span>${GD_CATS[c][0]}</span><i class="gd-qn" hidden></i></button>`).join('')}</div>
            <button class="mm-search-btn gd-sbtn" data-act="gsearch" aria-label="Search guides">${SEARCH_ICO}</button></div>` : ''}
        <div id="gd-body">${gdFromPhone() ? '' : GD_SKEL}</div><div class="mm-fabs" id="gd-fab" hidden></div>`;
    actions = {
        gcat: el => { const c = el.dataset.c; if (c === gState.cat) return; gState.cat = c; gState.type = 'all'; gdPill(); drawGuides(true); },
        gtype: el => { gState.type = el.dataset.t; drawGuides(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
        gsearch: () => gdSearch(),
        'gq-clear': () => { gState.q = ''; drawGuides(); },
        gopen: el => gdOpen(el.dataset.id),
        gadd: () => gdForm({ cat: gState.cat, kind: gState.type !== 'all' ? gState.type : null }, () => { if (location.hash.startsWith('#guides')) viewGuides(); })
    };
    gdPill(); requestAnimationFrame(() => app.querySelector('.gd-cats')?.classList.add('ready'));
    if (typeof RWBPdf !== 'undefined') setTimeout(() => RWBPdf.preload().catch(() => {}), 1200);   /* PDFs open fast */
    const n = navN;
    if (state.gd) { drawGuides(); loadGuides(true).then(() => stillHere(n) && drawGuides()).catch(() => {}); return; }   /* cache first, fresh copy in the background */
    try { await loadGuides(); } catch (e) { if (stillHere(n)) $('#gd-body').innerHTML = `<div class="card empty"><b>Could not load Guides</b>${esc(e.message)}<p style="margin-top:12px"><button class="btn sm" onclick="location.reload()">Try again</button></p></div>`; return; }
    if (stillHere(n)) drawGuides();
}
/* =================== Part number finder (Guides → Maintenance, Dec 3 2026) ===================
   Built from the two TVS Ronin parts catalogues in Guides (the PDFs "TVS Ronin Base/Mid/Top part number guide" and
   "TVS Ronin Mid/Top variant part number"): `tools/parts/build_parts.py` reads them into app/data/parts.json
   (rows [catalogue, fig, ref, part no, description, qty, remark]) and draws each figure's diagram to app/data/parts/<c><fig>.webp.
   Static files on roninwb.in: no Supabase. Catalogue b = OBD-2A / Special Edition (opens first), a = the earlier Base/Mid/Top.
   Availability: TVS Parts on Call (dealer stock, updated by hand, can show "Internal Server Error" for a moment);
   part numbers: TVS Advantage. Both links come from the Guides PDF "Website for checking part number and parts availability". */
const PF_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M12 3.5l2 2.6 3.2-.4.4 3.2 2.6 2-2 2.6.4 3.2-3.2.4-2 2.6-2-2.6-3.2-.4-.4-3.2-2.6-2 2-2.6-.4-3.2 3.2.4z"/><path d="M12 3.5l2 2.6 3.2-.4.4 3.2 2.6 2-2 2.6.4 3.2-3.2.4-2 2.6-2-2.6-3.2-.4-.4-3.2-2.6-2 2-2.6-.4-3.2 3.2.4z"/><circle cx="12" cy="11.6" r="2.6"/></svg>';
const PF_CATS = { b: 'OBD-2A · Special Edition', a: 'Base · Mid · Top (earlier)' };
const PF_STOCK = 'https://partsoncall.tvsmotor.com/redirection-main?RedirectToken=zsR%2BXuHbmH4cv7tSlWiN6A%3D%3D';
const PF_TVS = 'https://www.advantagetvs.com/PartEcommerceUI/motor';
const PF_POP = [['Oil filter', 'filter engine oil'], ['Spark plug', 'spark plug'], ['Air filter', 'air cleaner'], ['Chain kit', 'chain sprocket kit'], ['Brake pads', 'pad'],
    ['Clutch plates', 'plate clutch'], ['Clutch cable', 'cable clutch'], ['Levers', 'lever'], ['Mirrors', 'mirror'], ['Indicators', 'turn signal'], ['Fuses', 'fuse'], ['Bearings', 'bearing']];
const PF_SYN = { indicator: 'turn signal', indicators: 'turn signal', blinker: 'turn signal', speedo: 'speedometer', meter: 'speedometer', console: 'speedometer',
    silencer: 'muffler', exhaust: 'muffler', handle: 'handlebar', light: 'lamp', lights: 'lamp', bulb: 'lamp', footpeg: 'footrest', peg: 'footrest', 'side stand': 'prop stand', tank: 'fuel tank' };
const pf = { cat: (() => { try { return localStorage.getItem('rwb-pf-cat') || 'b'; } catch { return 'b'; } })(), q: '', fig: null, ref: null };
const PF_UP = /^(ABS|LH|RH|LED|ECU|EFI|USB|ISG|TDC|RR|FR|CH|MC|SPL|OBDIIA|BSVI|PCV|IACV|VRLA|TL|SE|ZNB|ZNG|ZNK|ZNC|CAL|MTG|BRKT|ASSY|COMP)$/;
const pfName = d => d.split(' ').map(w => /\d/.test(w) || PF_UP.test(w.replace(/[.,]/g, '')) ? w.replace(/^ASSY\.?$/, 'Assy').replace(/^COMP\.?$/, 'Comp').replace(/^BRKT$/, 'Bracket').replace(/^MTG$/, 'mounting') : w.charAt(0) + w.slice(1).toLowerCase()).join(' ');
const pfRem = r => { const t = r[6]; if (!t) return ''; return /^[A-Z]\d{5,}|^\d{6,}/.test(t) ? `Also ${t}` : /COLOUR/i.test(t) ? 'Colour part' : t.replace(/\s*\/\s*/g, ' / '); };
async function pfLoad() { if (state.parts) return state.parts; const r = await fetch('data/parts.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('Could not load the parts list'); return state.parts = await r.json(); }
function pfQuery(q) { let t = ' ' + normText(q) + ' '; for (const [k, v] of Object.entries(PF_SYN)) t = t.replace(' ' + k + ' ', ' ' + v + ' '); return t.trim(); }
async function viewParts() {
    app.innerHTML = top('Parts') + `<a class="back-link" href="#guides">‹ Guides</a>
        <div class="pf-head"><div class="seg pf-cats" role="tablist">${Object.entries(PF_CATS).map(([k, n]) => `<button role="tab" aria-selected="${pf.cat === k}" data-act="pf-cat" data-c="${k}">${n}</button>`).join('')}</div>
        <label class="pf-search">${SEARCH_ICO}<input id="pf-q" type="search" enterkeyhint="search" placeholder="Part name or number" value="${esc(pf.q)}" aria-label="Search parts"></label></div>
        <div id="pf-body">${SKEL(4)}</div>
        <div class="pf-sites"><a class="card tap row" href="${PF_STOCK}" target="_blank" rel="noopener"><span class="pf-sico">${ICON.cart}</span><div class="grow"><h3>Parts availability</h3><p class="small muted">TVS Parts on Call: dealers that have it</p></div><span class="kmpl">↗</span></a>
            <a class="card tap row" href="${PF_TVS}" target="_blank" rel="noopener"><span class="pf-sico">${ICON.book}</span><div class="grow"><h3>TVS parts catalogue</h3><p class="small muted">TVS Advantage</p></div><span class="kmpl">↗</span></a></div>`;
    actions = {
        'pf-cat': el => { pf.cat = el.dataset.c; try { localStorage.setItem('rwb-pf-cat', pf.cat); } catch { /* ignore */ } app.querySelectorAll('.pf-cats button').forEach(b => b.setAttribute('aria-selected', b.dataset.c === pf.cat)); pfDraw(); },
        'pf-pop': el => { pf.q = el.dataset.q; pf.fig = null; $('#pf-q').value = el.textContent; pfDraw(); },
        'pf-fig': el => { pf.fig = +el.dataset.f; pf.ref = null; pfDraw(); window.scrollTo({ top: 0 }); },
        'pf-figback': () => { pf.fig = null; pf.ref = null; pfDraw(); },
        'pf-row': el => pfSheet(state.parts.rows[+el.dataset.i]),
        'pf-zoom': el => el.classList.toggle('z')
    };
    const qi = $('#pf-q'); let tm;
    qi.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { pf.q = qi.value; if (pf.q.trim()) pf.fig = null; pfDraw(); }, 150); };
    const n = navN;
    try { await pfLoad(); } catch (e) { if (stillHere(n)) $('#pf-body').innerHTML = `<div class="card empty"><b>Couldn't load the parts list</b>${esc(e.message)}</div>`; return; }
    if (stillHere(n)) pfDraw();
}
const pfRowHtml = (r, i, q) => `<button type="button" class="pf-row" data-act="pf-row" data-i="${i}"><span class="pf-ref">${esc(r[2])}</span><span class="grow"><b>${q ? markWords(esc(pfName(r[4])), q) : esc(pfName(r[4]))}</b><small><span class="pf-no">${q ? markWords(esc(r[3]), q) : esc(r[3])}</span>${pfRem(r) ? ` · ${esc(pfRem(r))}` : ''}</small></span><span class="pf-qty">×${esc(r[5])}</span></button>`;
function pfDraw() {
    const box = $('#pf-body'); if (!box || !state.parts) return;
    const { rows, figs } = state.parts, F = figs[pf.cat] || {}, idx = rows.map((r, i) => [r, i]).filter(([r]) => r[0] === pf.cat);
    const q = pf.q.trim();
    if (pf.fig) {
        const f = F[pf.fig], list = idx.filter(([r]) => r[1] === pf.fig);
        box.innerHTML = `<button type="button" class="linkish pf-figback" data-act="pf-figback">‹ All diagrams</button>
            <h2 class="pf-ftitle"><span>Fig ${pf.fig}</span>${esc(f?.t || '')}</h2>
            ${f?.img ? `<div class="pf-dia" data-act="pf-zoom" aria-label="Tap to zoom"><img src="data/parts/${f.img}" alt="Diagram: ${esc(f.t)}" draggable="false"></div>` : ''}
            <div class="group pf-list">${list.map(([r, i]) => pfRowHtml(r, i)).join('')}</div>`;
        if (pf.ref) box.querySelector(`.pf-row[data-i="${pf.ref}"]`)?.classList.add('hit');
        return;
    }
    if (q) {
        const qq = pfQuery(q), code = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
        /* a part number (letters + digits): exact part of the number first, words only if nothing matches */
        let hits = /\d/.test(code) && code.length >= 4 ? idx.filter(([r]) => r[3].includes(code) || r[6].replace(/[^A-Z0-9]/g, '').includes(code)) : [];
        if (!hits.length) hits = idx.filter(([r]) => searchMatch(qq, `${r[4]} ${r[3]} ${F[r[1]]?.t || ''} ${r[6]}`));
        const seen = new Set(), uniq = hits.filter(([r]) => { const k = r[3] + r[4]; if (seen.has(k)) return false; seen.add(k); return true; });
        box.innerHTML = uniq.length ? `<p class="pf-n">${uniq.length} part${uniq.length === 1 ? '' : 's'}</p>
            <div class="group pf-list">${uniq.slice(0, 80).map(([r, i]) => pfRowHtml(r, i, qq).replace('<span class="grow">', `<span class="grow"><i class="pf-fig">Fig ${r[1]} · ${esc(F[r[1]]?.t || '')}</i>`)).join('')}</div>${uniq.length > 80 ? '<p class="small muted pf-n">Type more to narrow it down.</p>' : ''}`
            : `<div class="card empty"><b>No part matches “${esc(q)}”</b>Try another word, or open the diagram below it would be in.</div>${pfFigList(F)}`;
        return;
    }
    box.innerHTML = `<p class="st-title">Popular</p><div class="pf-pop">${PF_POP.map(([n, w]) => `<button type="button" class="chip" data-act="pf-pop" data-q="${esc(w)}">${n}</button>`).join('')}</div>${pfFigList(F)}`;
}
const pfFigList = F => `<p class="st-title">Browse by diagram</p><div class="group pf-figs">${Object.entries(F).map(([n, f]) => `<button type="button" class="pf-figrow" data-act="pf-fig" data-f="${n}"><span class="pf-fn">${String(n).padStart(2, '0')}</span><span class="grow">${esc(f.t)}</span>${ICON.chev}</button>`).join('')}</div>`;
function pfSheet(r) {
    const F = state.parts.figs[r[0]][r[1]];
    openSheet(pfName(r[4]), `<div class="pf-one"><button type="button" class="pf-big" data-x="copy" aria-label="Copy part number">${esc(r[3])}<small>Tap to copy</small></button>
        <div class="vc-facts"><div><span class="muted">Diagram</span><span>Fig ${r[1]} · ${esc(F?.t || '')} · no. ${esc(r[2])}</span></div><div><span class="muted">Quantity</span><span>${esc(r[5])} on the bike</span></div>
        ${pfRem(r) ? `<div><span class="muted">Note</span><span>${esc(pfRem(r))}</span></div>` : ''}<div><span class="muted">Catalogue</span><span>${esc(PF_CATS[r[0]])}</span></div></div>
        <div class="btns pf-btns"><button type="button" class="btn" data-x="stock">Check availability ↗</button><button type="button" class="btn ghost" data-x="tvs">TVS catalogue ↗</button>${pf.fig === r[1] ? '' : '<button type="button" class="btn ghost" data-x="fig">See diagram</button>'}</div></div>`, body => {
        const copy = async () => { try { await navigator.clipboard.writeText(r[3]); return true; } catch { return false; } };
        body.querySelector('[data-x=copy]').onclick = async () => toast(await copy() ? `${r[3]} copied` : r[3]);
        body.querySelector('[data-x=stock]').onclick = async () => { await copy(); toast(`${r[3]} copied. Paste it in Parts on Call`); window.open(PF_STOCK, '_blank', 'noopener'); };
        body.querySelector('[data-x=tvs]').onclick = async () => { await copy(); toast(`${r[3]} copied`); window.open(PF_TVS, '_blank', 'noopener'); };
        const fg = body.querySelector('[data-x=fig]'); if (fg) fg.onclick = () => { closeSheet(); pf.q = ''; const qi = $('#pf-q'); if (qi) qi.value = ''; pf.fig = r[1]; pf.ref = state.parts.rows.indexOf(r); pfDraw(); window.scrollTo({ top: 0 }); };
    });
}
/* while the very first list loads: a quiet placeholder in the shape of the real screen */
const GD_SKEL = `<div class="gd-skel" aria-hidden="true"><i class="sk-line"></i><div class="sk-row"><i class="sk-pill"></i><i class="sk-pill"></i><i class="sk-pill"></i></div>
    <i class="sk-h"></i><div class="sk-row"><i class="sk-short"></i><i class="sk-short"></i><i class="sk-short"></i></div><i class="sk-h"></i><i class="sk-doc"></i><i class="sk-doc"></i></div><span class="sr-only">Loading</span>`;
/* the white pill slides under the chosen category, sized to its label */
function gdPill() {
    const bar = app.querySelector('.gd-cats'); if (!bar) return;
    bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.c === gState.cat));
    const b = bar.querySelector(`[data-c="${gState.cat}"]`); if (!b) return;
    bar.style.setProperty('--x', b.offsetLeft + 'px'); bar.style.setProperty('--w', b.offsetWidth + 'px');
}
addEventListener('resize', () => gdPill());
function drawGuides(fade = false) {
    const box = $('#gd-body'); if (!box || !state.gd) return;
    const cat = gState.cat, q = gState.q.trim(), list = gdIn(cat);
    const by = k => list.filter(it => it.kind === k);
    const v = by('video'), d = by('pdf'), im = by('image');
    if (cat === 'app') gState.type = 'all';
    /* while searching, each category tab shows how many matches it has */
    app.querySelectorAll('.gd-cats button').forEach(b => { const c = b.querySelector('.gd-qn'), k = q ? gdIn(b.dataset.c).length : 0; c.hidden = !k; c.textContent = k; });
    const types = cat === 'app' ? [] : ['all', 'video', 'pdf', 'image'].filter(k => k === 'all' || by(k).length);
    if (!types.includes(gState.type)) gState.type = 'all';
    const t = gState.type;
    let body = '';
    if (!list.length) {
        body = `<div class="card empty gd-empty"><span class="gd-empty-ico">${GD_ICO[cat]}</span><b>${q ? `Nothing in ${GD_CATS[cat][0]} matches “${esc(q)}”` : 'Nothing here yet'}</b>${q ? 'Try another word, or another category above.' : gdCanPost(cat) ? 'Be the first: tap “＋ Add” below.' : 'The RWB team is adding guides here soon.'}</div>`;
    } else if (cat === 'app' || t === 'video') {
        body = `<div class="gd-shorts">${(cat === 'app' ? list : v).map(it => gdShort(it)).join('')}</div>`;
    } else if (t === 'pdf') body = `<div class="group gd-docs">${d.map(gdDoc).join('')}</div>`;
    else if (t === 'image') body = `<div class="gd-pics">${im.map(gdPic).join('')}</div>`;
    else {
        body = (v.length ? gdSection('Shorts', v.length > 2 ? v.length : 0, 'video', `<div class="gd-rail">${v.slice(0, 12).map(it => gdShort(it, true)).join('')}</div>`) : '')
            + (d.length ? gdSection('PDF guides', d.length > 4 ? d.length : 0, 'pdf', `<div class="group gd-docs">${d.slice(0, 4).map(gdDoc).join('')}</div>`) : '')
            + (im.length ? gdSection('Pictures', im.length > 6 ? im.length : 0, 'image', `<div class="gd-pics">${im.slice(0, 6).map(gdPic).join('')}</div>`) : '');
    }
    const count = list.length, setupNote = !state.gd.setup && isAdmin() && !isFam() ? '<p class="small muted gd-note">Uploads switch on after setup file 66 (guides.sql) is run in Supabase.</p>' : '';
    box.innerHTML = `<div class="gd-pane${fade ? ' gd-in' : ''}">
        <p class="gd-intro"><span>${GD_CATS[cat][1]}</span>${count ? `<b>${count} ${count === 1 ? 'item' : 'items'}</b>` : ''}</p>
        ${types.length > 2 ? `<div class="gd-types" role="tablist">${types.map(k => `<button class="gd-type" role="tab" aria-selected="${t === k}" data-act="gtype" data-t="${k}">${GD_ICO[k]}<span>${k === 'all' ? 'All' : GD_KIND[k]}</span><i>${k === 'all' ? list.length : by(k).length}</i></button>`).join('')}</div>` : ''}
        ${q ? `<div class="mm-qbar"><span>${list.length} result${list.length === 1 ? '' : 's'} for <b>“${esc(q)}”</b></span><button class="linkish" data-act="gq-clear">Clear ✕</button></div>` : ''}
        ${cat === 'maint' && !q ? `<a class="card tap row gd-link pf-entry" href="#parts"><span class="pf-sico">${PF_ICO}</span><div class="grow"><h3>Part number finder</h3><p class="small muted">Every Ronin part, its number and where to get it</p></div><span class="kmpl">›</span></a>` : ''}
        ${body}${setupNote}
        ${cat === 'maint' ? `<a class="card tap row gd-link" href="#motomart/new"><span class="ai-badge sm">${ICON.helmet}</span><div class="grow"><h3>Looking for accessories?</h3><p class="small muted">They’re in MotoMart → Accessories</p></div><span class="kmpl">›</span></a>` : ''}
        ${isFam() ? '' : `<a class="card tap row ai-card gd-link" href="#chat"><span class="pk-ava sm" aria-hidden="true">${POOKIE_FACE}</span><div class="grow"><h3>Can't find it?</h3><p class="small muted">Ask Pookie: it reads these guides too</p></div><span class="kmpl">›</span></a>`}
        </div>`;
    /* the add button sits outside the animated list, so it stays pinned above the tab bar */
    const fab = $('#gd-fab'), canAdd = gdCanPost(cat) && state.gd.setup;
    if (fab) { fab.hidden = !canAdd; fab.innerHTML = canAdd ? `<button class="btn fab-1" data-act="gadd">＋ Add to ${GD_CATS[cat][0]}</button>` : ''; }
}

/* ---------- search: drops down over Guides with live matches from every category ---------- */
function gdSearch() {
    document.querySelector('.mm-search')?.remove();
    const box = document.createElement('div'); box.className = 'mm-search gd-search'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Search Guides');
    const items = state.gd?.all || [];
    const sugg = (GD_SUGG[gState.cat] || []).filter(w => items.some(it => it.cat === gState.cat && searchMatch(w, gdText(it))));
    box.innerHTML = `<div class="mm-search-bar"><span class="mm-s-ico">${SEARCH_ICO}</span><input type="search" enterkeyhint="search" placeholder="Search chain, brakes, group ride…" value="${esc(gState.q)}" aria-label="Search"><button class="linkish" data-x="close">Cancel</button></div><div class="mm-sugg" role="listbox"></div>`;
    document.body.append(box);
    const input = box.querySelector('input'), list = box.querySelector('.mm-sugg');
    const go = q => { gState.q = q; gState.type = 'all';
        if (q && !gdIn(gState.cat, q).length) { const c = gdCatsFor().find(k => gdIn(k, q).length); if (c) { gState.cat = c; gdPill(); } }
        closeMmSearch(); drawGuides(); };
    const row = it => `<button class="mm-s-row" data-id="${esc(it.id)}"><span class="mm-s-img gd-s-img">${it.thumb_url ? `<img src="${esc(it.thumb_url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}${GD_ICO[it.kind]}</span>
        <span class="grow"><b>${markWords(esc(it.title), input.value)}</b><small>${GD_CATS[it.cat][0]} · ${GD_ONE[it.kind]}${it.duration_s ? ' · ' + mmss(it.duration_s) : ''}</small></span></button>`;
    const draw = () => {
        const q = input.value.trim();
        if (!q) {
            const fresh = gdSort(items.filter(it => it.cat === gState.cat && !it.builtin)).slice(0, 4);
            list.innerHTML = (sugg.length ? `<p class="mm-s-h">Try</p><div class="chips">${sugg.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : '')
                + (fresh.length ? `<p class="mm-s-h">New in ${GD_CATS[gState.cat][0]}</p>${fresh.map(row).join('')}` : '');
            return;
        }
        const hits = gdSort(items.filter(it => searchMatch(q, gdText(it)))).sort((a, b) => (b.cat === gState.cat) - (a.cat === gState.cat));
        list.innerHTML = hits.length ? hits.slice(0, 7).map(row).join('') + `<button class="mm-s-all" data-all="1">See all ${hits.length} result${hits.length === 1 ? '' : 's'} for “${esc(q)}” ›</button>`
            : `<p class="mm-s-none">Nothing matches “${esc(q)}” yet. <a href="#chat">Ask Pookie</a></p>`;
    };
    input.oninput = draw;
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(input.value.trim()); } if (e.key === 'Escape') closeMmSearch(); };
    box.onclick = e => {
        if (e.target === box || e.target.closest('[data-x=close]')) return closeMmSearch();
        const c = e.target.closest('[data-q]'); if (c) { input.value = c.dataset.q; draw(); input.focus(); return; }
        if (e.target.closest('[data-all]')) return go(input.value.trim());
        const r = e.target.closest('[data-id]'); if (r) { closeMmSearch(); gdOpen(r.dataset.id); }
    };
    draw(); requestAnimationFrame(() => { box.classList.add('on'); input.focus(); });
}

/* ---------- opening an item ---------- */
function gdOpen(id) {
    const it = state.gd?.all.find(x => String(x.id) === String(id)); if (!it) return;
    /* videos and pictures open with their neighbours, so the rider can swipe through what's on screen */
    const same = gdIn(it.cat).filter(x => x.kind === it.kind);
    const list = same.some(x => x.id === it.id) ? same : [it];
    if (it.kind === 'video') return gdPlayer(list, list.indexOf(it));
    if (it.kind === 'image') return gdViewer(list, list.indexOf(it));
    gdPdf(it);
}
/* PDFs open in our own viewer (js/pdfview.js): pages as pictures, no download, print or "open" buttons */
function gdPdf(it) {
    const demo = api.demo && !/^https:/.test(it.url || ''), ok = !demo && typeof RWBPdf !== 'undefined';
    let v = null;
    openSheet(it.title, `${it.description ? `<p class="small muted" style="margin:-4px 0 10px">${esc(it.description)}</p>` : ''}
        ${ok ? '<div class="gd-pdfhost"></div>' : `<div class="card empty gd-empty"><span class="gd-empty-ico">${GD_ICO.pdf}</span><b>PDF preview</b>${demo ? 'In the real app the PDF opens here.' : 'Please update the app and try again.'}</div>`}
        <p class="gd-meta" style="margin:10px 2px">${esc([it.pages ? it.pages + ' pages' : '', it.bytes ? mb(it.bytes) : '', it.uploader, gdDay(it)].filter(Boolean).join(' · '))}</p>
        <div class="gd-sheet-acts">${ok ? '<button class="btn ghost" data-x="full">Full screen</button>' : ''}${gdCanManage(it) ? `<button class="btn ghost" data-x="manage">${GD_ICO.more} Manage</button>` : ''}</div>`, body => {
        if (ok) { v = RWBPdf.show(body.querySelector('.gd-pdfhost'), it.url, { poster: it.thumb_url }); sheet.addEventListener('close', () => v?.close(), { once: true }); }
        body.querySelector('[data-x=full]')?.addEventListener('click', () => { v?.close(); v = null; closeSheet(); gdPdfFull(it); });
        body.querySelector('[data-x=manage]')?.addEventListener('click', () => gdManage(it));
    });
}
function gdPdfFull(it) {
    const L = gdOverlay('gd-player gd-pdfx', it.title);
    L.el.innerHTML = `<div class="gd-pdfx-host"></div><div class="gd-ptop"><button class="gd-glass" data-x="close" aria-label="Close">${GD_ICO.close}</button><span class="gd-count gd-pdfx-t">${esc(it.title)}</span><span></span></div>`;
    const v = RWBPdf.show(L.el.querySelector('.gd-pdfx-host'), it.url, { poster: it.thumb_url }); L.cleanup.push(() => v.close());
    L.el.querySelector('[data-x=close]').addEventListener('click', () => gdClose());
}

/* full-screen overlays (video player, picture viewer) close with the phone's Back button too */
let gdLayer = null;
function gdOverlay(cls, label) {
    gdClose(true);
    const el = document.createElement('div'); el.className = cls; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', label);
    document.body.append(el); document.documentElement.classList.add('gd-locked');
    try { history.pushState({ ...(history.state || {}), gdLayer: 1 }, ''); } catch { /* ignore */ }
    gdLayer = { el, pushed: true, cleanup: [] };
    requestAnimationFrame(() => el.classList.add('on'));
    return gdLayer;
}
function gdClose(silent = false) {
    if (!gdLayer) return;
    const L = gdLayer; gdLayer = null;
    L.cleanup.forEach(f => { try { f(); } catch { /* ignore */ } });
    L.el.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); });
    L.el.classList.remove('on'); setTimeout(() => L.el.remove(), 200);
    document.documentElement.classList.remove('gd-locked');
    if (!silent && L.pushed && history.state?.gdLayer) history.back();
}
addEventListener('popstate', () => { if (gdLayer) { gdLayer.pushed = false; gdClose(true); } });
addEventListener('keydown', e => { if (gdLayer && e.key === 'Escape') gdClose(); });

let gdMuted = false;
function gdPlayer(list, start = 0) {
    const L = gdOverlay('gd-player', 'Video');
    L.el.innerHTML = `<div class="gd-reel">${list.map((it, i) => `<section class="gd-slide" data-i="${i}">
            <video playsinline preload="none" ${it.thumb_url ? `poster="${esc(it.thumb_url)}"` : ''} data-src="${esc(it.url)}" disablepictureinpicture disableremoteplayback oncontextmenu="return false"></video>
            <div class="gd-shade"></div><span class="gd-paused">${GD_ICO.play}</span><span class="gd-spin"></span>
            <div class="gd-info"><b>${esc(it.title)}</b>${it.description ? `<p>${esc(it.description)}</p>` : ''}<span>${esc([it.builtin ? 'RWB App' : it.uploader, gdDay(it), mmss(it.duration_s)].filter(Boolean).join(' · '))}</span></div>
            <div class="gd-bar" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="100"><i></i></div></section>`).join('')}</div>
        <div class="gd-ptop"><button class="gd-glass" data-x="close" aria-label="Close">${GD_ICO.close}</button>
            ${list.length > 1 ? `<span class="gd-count"><b>${start + 1}</b> / ${list.length}</span>` : '<span></span>'}
            <span class="gd-pr">${gdCanManage(list[start]) ? `<button class="gd-glass" data-x="manage" aria-label="Manage">${GD_ICO.more}</button>` : ''}<button class="gd-glass" data-x="mute" aria-label="${gdMuted ? 'Sound on' : 'Mute'}">${gdMuted ? GD_ICO.mute : GD_ICO.sound}</button></span></div>
        ${list.length > 1 ? '<div class="gd-hint">Swipe up for the next one</div>' : ''}`;
    const reel = L.el.querySelector('.gd-reel'), slides = [...L.el.querySelectorAll('.gd-slide')];
    let cur = -1, raf = 0;
    const vid = i => slides[i]?.querySelector('video');
    const load = (i, pre) => { const v = vid(i); if (v && !v.src) { v.preload = pre; v.src = v.dataset.src; } };
    const tick = () => { const v = vid(cur), bar = slides[cur]?.querySelector('.gd-bar i');
        if (v && bar) { const d = isFinite(v.duration) && v.duration ? v.duration : list[cur].duration_s || 0; bar.style.width = d ? Math.min(100, v.currentTime / d * 100) + '%' : '0'; }
        raf = requestAnimationFrame(tick); };
    const play = async i => {
        const v = vid(i); if (!v) return; v.muted = gdMuted;
        try { await v.play(); }
        catch { if (!gdMuted) { v.muted = true; try { await v.play(); toast('Tap 🔈 for sound'); } catch { slides[i].classList.add('paused'); } } else slides[i].classList.add('paused'); }
    };
    const activate = i => {
        if (i === cur) return; cur = i;
        slides.forEach((s, k) => { const v = vid(k); if (k !== i && v) { v.pause(); s.classList.remove('paused'); } });
        load(i, 'auto'); load(i + 1, 'auto'); load(i + 2, 'metadata');
        const c = L.el.querySelector('.gd-count b'); if (c) c.textContent = i + 1;
        const pr = L.el.querySelector('.gd-pr'), canM = gdCanManage(list[i]), mbtn = pr.querySelector('[data-x=manage]');
        if (canM && !mbtn) pr.insertAdjacentHTML('afterbegin', `<button class="gd-glass" data-x="manage" aria-label="Manage">${GD_ICO.more}</button>`); else if (!canM && mbtn) mbtn.remove();
        const v = vid(i); v.currentTime = 0; play(i);
    };
    slides.forEach((s, i) => {
        const v = vid(i);
        v.addEventListener('waiting', () => s.classList.add('wait')); v.addEventListener('playing', () => { s.classList.remove('wait', 'paused'); });
        v.addEventListener('pause', () => { if (i === cur && !v.ended) s.classList.add('paused'); });
        v.addEventListener('ended', () => { if (i < slides.length - 1) reel.scrollTo({ top: slides[i + 1].offsetTop, behavior: 'smooth' }); else { v.currentTime = 0; play(i); } });
        v.addEventListener('error', () => { s.classList.remove('wait'); s.classList.add('broken'); });
        s.addEventListener('click', e => {
            if (e.target.closest('.gd-bar')) return;
            if (v.paused) { s.classList.remove('paused'); play(i); } else v.pause();
        });
        const bar = s.querySelector('.gd-bar');
        const seek = e => { const r = bar.getBoundingClientRect(), d = isFinite(v.duration) && v.duration ? v.duration : list[i].duration_s; if (d) v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d; };
        bar.addEventListener('pointerdown', e => { seek(e); bar.setPointerCapture(e.pointerId); bar.onpointermove = seek; });
        bar.addEventListener('pointerup', () => { bar.onpointermove = null; });
    });
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.intersectionRatio > .6) activate(Number(e.target.dataset.i)); }), { root: reel, threshold: [.6] });
    slides.forEach(s => io.observe(s));
    L.cleanup.push(() => io.disconnect(), () => cancelAnimationFrame(raf));
    L.el.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return; e.stopPropagation();
        if (x.dataset.x === 'close') gdClose();
        if (x.dataset.x === 'mute') { gdMuted = !gdMuted; const v = vid(cur); if (v) v.muted = gdMuted; x.innerHTML = gdMuted ? GD_ICO.mute : GD_ICO.sound; x.setAttribute('aria-label', gdMuted ? 'Sound on' : 'Mute'); }
        if (x.dataset.x === 'manage') { const it = list[cur]; gdClose(); setTimeout(() => gdManage(it), 250); }
    });
    L.el.addEventListener('keydown', e => { if (e.key === 'ArrowDown' && cur < slides.length - 1) reel.scrollTo({ top: slides[cur + 1].offsetTop, behavior: 'smooth' }); if (e.key === 'ArrowUp' && cur > 0) reel.scrollTo({ top: slides[cur - 1].offsetTop, behavior: 'smooth' }); });
    requestAnimationFrame(() => { reel.scrollTop = slides[start].offsetTop; activate(start); tick(); L.el.tabIndex = -1; L.el.focus(); });
}
function gdViewer(list, start = 0) {
    const L = gdOverlay('gd-player gd-viewer', 'Picture');
    L.el.innerHTML = `<div class="gd-hreel">${list.map((it, i) => `<figure class="gd-ph-slide" data-i="${i}"><div class="gd-zoom"><img src="${esc(it.url)}" alt="${esc(it.title)}" referrerpolicy="no-referrer" draggable="false"></div>
            <figcaption class="gd-info"><b>${esc(it.title)}</b>${it.description ? `<p>${esc(it.description)}</p>` : ''}<span>${esc([it.uploader, gdDay(it)].filter(Boolean).join(' · '))} · double-tap to zoom</span></figcaption></figure>`).join('')}</div>
        <div class="gd-ptop"><button class="gd-glass" data-x="close" aria-label="Close">${GD_ICO.close}</button>
            ${list.length > 1 ? `<span class="gd-count"><b>${start + 1}</b> / ${list.length}</span>` : '<span></span>'}
            <span class="gd-pr">${gdCanManage(list[start]) ? `<button class="gd-glass" data-x="manage" aria-label="Manage">${GD_ICO.more}</button>` : ''}</span></div>`;
    const reel = L.el.querySelector('.gd-hreel'), slides = [...reel.children];
    let cur = start;
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.intersectionRatio > .6) { cur = Number(e.target.dataset.i); const c = L.el.querySelector('.gd-count b'); if (c) c.textContent = cur + 1;
        const pr = L.el.querySelector('.gd-pr'); pr.innerHTML = gdCanManage(list[cur]) ? `<button class="gd-glass" data-x="manage" aria-label="Manage">${GD_ICO.more}</button>` : ''; } }), { root: reel, threshold: [.6] });
    slides.forEach(s => io.observe(s)); L.cleanup.push(() => io.disconnect());
    /* double-tap (or double-click) zooms into that spot; again zooms out */
    let lastTap = 0;
    reel.addEventListener('click', e => {
        const z = e.target.closest('.gd-zoom'); if (!z) return;
        const now = Date.now(); if (now - lastTap > 320) { lastTap = now; L.el.classList.toggle('chrome-off'); return; }
        lastTap = 0; L.el.classList.remove('chrome-off');
        const on = !z.classList.contains('zoomed'), img = z.querySelector('img'), r = img.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
        z.classList.toggle('zoomed', on); reel.style.overflowX = on ? 'hidden' : '';
        if (on) requestAnimationFrame(() => { z.scrollLeft = fx * z.scrollWidth - z.clientWidth / 2; z.scrollTop = fy * z.scrollHeight - z.clientHeight / 2; });
    });
    L.el.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return; e.stopPropagation();
        if (x.dataset.x === 'close') gdClose();
        if (x.dataset.x === 'manage') { const it = list[cur]; gdClose(); setTimeout(() => gdManage(it), 250); }
    });
    requestAnimationFrame(() => { reel.scrollLeft = slides[start].offsetLeft; });
}

/* ---------- edit / delete (the person who added it, or an admin) ---------- */
function gdManage(it) {
    openSheet('Manage', `<form id="gde">
        <div class="gd-mhead"><span class="gd-ath">${it.thumb_url ? `<img src="${esc(it.thumb_url)}" alt="" referrerpolicy="no-referrer">` : GD_ICO[it.kind]}</span><span class="grow"><b>${GD_CATS[it.cat][0]} · ${GD_ONE[it.kind]}</b><span class="small muted">${esc([it.uploader, gdDay(it), it.bytes ? mb(it.bytes) : '', mmss(it.duration_s)].filter(Boolean).join(' · '))}</span></span></div>
        <label>Title<input name="title" required minlength="2" maxlength="80" value="${esc(it.title)}"></label>
        <label>Description <span class="hint">optional</span><textarea name="description" maxlength="400" rows="3">${esc(it.description || '')}</textarea></label>
        <label>Search keywords <span class="hint">optional, helps people find it</span><input name="tags" maxlength="200" placeholder="chain, lube, kerosene" value="${esc(it.tags || '')}"></label>
        <button class="btn block">Save changes</button>
        <button type="button" class="btn danger block" data-x="del" style="margin-top:10px">Delete from Guides</button></form>`, body => {
        body.querySelector('#gde').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); busy(e.submitter || e.target.querySelector('.btn'), async () => {
            await api.guideEdit(it.id, f); await loadGuides(true); closeSheet(); toast('Saved'); gdRefresh(); }); };
        body.querySelector('[data-x=del]').onclick = async el => { const btn = el.currentTarget || el.target; if (!await confirmBox(`Delete “${it.title}” from Guides? It's removed for everyone.`)) return;
            busy(btn, async () => { await api.guideDelete(it); await loadGuides(true); closeSheet(); toast('Deleted'); gdRefresh(); }); };
    });
}
function gdRefresh() { if (location.hash.startsWith('#guides')) drawGuides(); else if (location.hash.startsWith('#admin') && state.adminTab === 'guides') adminGuides(); }

/* ---------- adding: one sheet for videos, PDFs and pictures, with the rules shown up front ---------- */
const GD_RULES = {
    video: [['Hold the phone upright', 'Portrait (9:16) fills the screen; sideways videos show small on phones.'], [`${GD_LIM.sec} seconds or less`, 'Short and to the point. Trim it in your gallery first.'],
        ['We make it small for you', `The app turns it into 720p (about ${GD_LIM.aimMB} MB or less) before sending. Keep this screen open while it works.`], ['MP4, MOV or WebM', 'Good light, steady hands, speak clearly. No music you don’t own.']],
    pdf: [[`PDF only, up to ${GD_LIM.pdfMB} MB`, 'Bigger? Use a PDF compressor or split it.'], ['Typed text, not photos of pages', 'Pookie reads the text, so typed PDFs help him answer questions.'], ['A clear title', 'Like “Chain cleaning in 5 steps”.']],
    image: [['JPG, PNG, WebP or HEIC', `Up to ${GD_LIM.imgInMB} MB. GIF, SVG and other files aren't allowed, for safety.`], ['We shrink it to about 300 KB', 'Still sharp on a phone, light on everyone’s data.'], ['Charts, diagrams, checklists', 'One idea per picture works best.']]
};
function gdForm(pre = {}, onDone) {
    const cats = state.gd?.cats || [];
    if (!cats.length) return toast('Only admins and coordinators can add to Guides', true);
    const f = { cat: cats.includes(pre.cat) ? pre.cat : cats.includes('ride') && !cats.includes('maint') ? 'ride' : cats.includes('maint') ? 'maint' : cats[0], kind: pre.kind || 'video', file: null, out: null, thumb: null, meta: {}, ok: false, shrink: false, keep: false, job: null };
    if (f.cat === 'app') f.kind = 'video';
    const segCats = () => cats.length > 1 ? `<div class="seg gd-fseg" role="tablist">${cats.map(c => `<button type="button" role="tab" aria-selected="${f.cat === c}" data-cat="${c}">${GD_ICO[c]} ${GD_CATS[c][0]}</button>`).join('')}</div>`
        : `<p class="gd-fixed">${GD_ICO[f.cat]} <b>${GD_CATS[f.cat][0]}</b> <span class="small muted">· ${f.cat === 'ride' && !isAdmin() ? 'coordinators add Ride guides' : ''}</span></p>`;
    const kinds = () => f.cat === 'app' ? `<p class="small muted gd-applabel">${GD_ICO.video} App guides are short videos only.</p>`
        : `<div class="gd-kinds">${['video', 'pdf', 'image'].map(k => `<button type="button" class="gd-kind" aria-pressed="${f.kind === k}" data-kind="${k}">${GD_ICO[k]}<b>${GD_ONE[k]}</b><small>${k === 'video' ? `≤ ${GD_LIM.sec} s` : k === 'pdf' ? `≤ ${GD_LIM.pdfMB} MB` : 'JPG · PNG · HEIC'}</small></button>`).join('')}</div>`;
    const rules = () => `<ul class="gd-rules">${GD_RULES[f.kind].map(([b, s]) => `<li><i>✓</i><span><b>${b}</b> ${s}</span></li>`).join('')}
        <li class="pub"><i>!</i><span><b>Everyone can see it.</b> Files are public on the internet. No member’s face without their OK, no number plates, phone numbers or bills.</span></li></ul>`;
    const accept = () => f.kind === 'video' ? VIDEO_ACCEPT : f.kind === 'pdf' ? PDF_ACCEPT : MM_ACCEPT;
    openSheet('Add to Guides', `<form id="gdf" novalidate>
        <div id="gdf-top"></div>
        <label class="gd-drop" id="gdf-drop"><input type="file" id="gdf-file" hidden><span class="gd-drop-ico">${GD_ICO.upload}</span><b id="gdf-pick">Choose a video</b><small class="muted" id="gdf-hint"></small></label>
        <div id="gdf-prev"></div>
        <label>Title<input name="title" required minlength="2" maxlength="80" placeholder="e.g. Chain clean & lube in 50 seconds"></label>
        <label>Description <span class="hint">optional</span><textarea name="description" maxlength="400" rows="2" placeholder="One or two lines: what it shows, any part names or numbers"></textarea></label>
        <label>Search keywords <span class="hint">optional</span><input name="tags" maxlength="200" placeholder="chain, lube, kerosene"></label>
        <div class="gd-progress" id="gdf-prog" hidden><div class="row"><b id="gdf-step">Uploading</b><span class="grow"></span><span id="gdf-pct">0%</span></div><div class="bar"><i></i></div><small class="muted" id="gdf-sub"></small></div>
        <button class="btn block" id="gdf-go" disabled>Add to ${GD_CATS[f.cat][0]}</button>
        <button type="button" class="btn ghost block" id="gdf-stop" hidden style="margin-top:8px">Stop</button>
    </form>`, body => {
        const $b = s => body.querySelector(s), input = $b('#gdf-file');
        const drawTop = () => { $b('#gdf-top').innerHTML = segCats() + kinds() + rules(); input.accept = accept(); $b('#gdf-pick').textContent = `Choose a ${GD_ONE[f.kind].toLowerCase()}`;
            $b('#gdf-hint').textContent = f.kind === 'video' ? 'From your gallery or files' : f.kind === 'pdf' ? 'From your files' : 'From your gallery'; $b('#gdf-go').textContent = `Add to ${GD_CATS[f.cat][0]}`; };
        const reset = () => { if (f.prevUrl) URL.revokeObjectURL(f.prevUrl); Object.assign(f, { file: null, out: null, thumb: null, meta: {}, ok: false, shrink: false, keep: false, prevUrl: null }); input.value = ''; $b('#gdf-prev').innerHTML = ''; $b('#gdf-drop').hidden = false; $b('#gdf-go').disabled = true; };
        drawTop();
        $b('#gdf-top').addEventListener('click', e => {
            const c = e.target.closest('[data-cat]'), k = e.target.closest('[data-kind]');
            if (c) { f.cat = c.dataset.cat; if (f.cat === 'app' && f.kind !== 'video') { f.kind = 'video'; reset(); } drawTop(); }
            if (k && k.dataset.kind !== f.kind) { f.kind = k.dataset.kind; reset(); drawTop(); }
        });
        input.onchange = async () => {
            const file = input.files[0]; if (!file) return;
            /* picked a different kind of file than the tile says? switch to the right tile instead of refusing it */
            const ext = (file.name || '').toLowerCase().split('.').pop();
            const real = /^video\//.test(file.type) || /^(mp4|mov|m4v|webm)$/.test(ext) ? 'video' : file.type === 'application/pdf' || ext === 'pdf' ? 'pdf' : /^image\//.test(file.type) || /^(jpe?g|png|webp|heic|heif)$/.test(ext) ? 'image' : null;
            if (real && real !== f.kind && (f.cat !== 'app' || real === 'video')) { f.kind = real; drawTop(); }
            reset(); f.file = file; $b('#gdf-drop').hidden = true;
            $b('#gdf-prev').innerHTML = `<div class="gd-preview"><span class="gd-pmedia">${GD_ICO[f.kind]}</span><div class="grow"><b>${esc(file.name || 'File')}</b><p class="small muted">Checking…</p></div></div>`;
            try { await gdCheck(f); } catch (e) { f.checks = [['bad', 'Can’t use this file', e.message]]; f.ok = false; }
            drawPrev();
            const t = body.querySelector('[name=title]'); if (!t.value && f.ok) t.value = (file.name || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\b(VID|IMG|PXL|Screenshot)\s?\d[\d ]*/gi, '').trim().slice(0, 80);
        };
        const drawPrev = () => {
            const m = f.meta, media = f.prevUrl ? (f.kind === 'video' ? `<video src="${f.prevUrl}" muted playsinline preload="metadata"${f.thumbUrl ? ` poster="${f.thumbUrl}"` : ''}></video>` : `<img src="${f.prevUrl}" alt="">`) : GD_ICO[f.kind];
            $b('#gdf-prev').innerHTML = `<div class="gd-preview"><span class="gd-pmedia ${f.kind}">${media}</span><div class="grow"><b>${esc(f.file.name || GD_ONE[f.kind])}</b>
                <p class="small muted">${esc([mb(f.file.size), m.duration_s ? mmss(m.duration_s) : '', m.width ? `${m.width}×${m.height}` : '', m.pages ? `${m.pages} pages` : ''].filter(Boolean).join(' · '))}</p>
                <button type="button" class="linkish" data-x="again">Choose another</button></div></div>
                <ul class="gd-checks">${f.checks.map(([lv, b, s]) => `<li class="${lv}"><i>${lv === 'ok' ? '✓' : lv === 'warn' ? '!' : '✕'}</i><span><b>${b}</b>${s ? ' ' + s : ''}</span></li>`).join('')}</ul>
                ${f.shrink && f.file.size <= GD_LIM.videoMB * 1e6 ? `<label class="switch gd-keep"><span>Send the original instead <small class="muted">(bigger, uses more data for everyone)</small></span><input type="checkbox" id="gdf-keep"${f.keep ? ' checked' : ''}></label>` : ''}`;
            $b('#gdf-go').disabled = !f.ok;
            $b('[data-x=again]').onclick = () => { reset(); input.click(); };
            const k = $b('#gdf-keep'); if (k) k.onchange = () => { f.keep = k.checked; };
        };
        const prog = (step, p, sub = '') => { const box = $b('#gdf-prog'); if (!box) return; box.hidden = false; $b('#gdf-step').textContent = step; $b('#gdf-pct').textContent = p == null ? '' : Math.round(p * 100) + '%';
            box.querySelector('.bar i').style.width = p == null ? '100%' : Math.round(p * 100) + '%'; box.classList.toggle('busy', p == null); $b('#gdf-sub').textContent = sub; };
        $b('#gdf').onsubmit = async e => {
            e.preventDefault();
            const form = Object.fromEntries(new FormData(e.target)), title = String(form.title || '').trim();
            if (!f.ok) return toast('Choose a file first', true);
            if (title.length < 2) { body.querySelector('[name=title]').focus(); return toast('Please add a title', true); }
            const go = $b('#gdf-go'), stop = $b('#gdf-stop'); go.disabled = true; go.hidden = true;
            body.querySelectorAll('#gdf-top button, [data-x=again]').forEach(b => b.disabled = true);
            try {
                let out = f.out || f.file;
                if (f.kind === 'video' && f.shrink && !f.keep) {
                    stop.hidden = false; f.job = { stop: false }; stop.onclick = () => { f.job.stop = true; };
                    prog('Making it small', 0, 'Keep this screen open. It takes about as long as the video.');
                    out = await shrinkVideo(f.file, f.meta, p => prog('Making it small', p, 'Keep this screen open. It takes about as long as the video.'), f.job);
                    if (out.dims) Object.assign(f.meta, out.dims);
                    stop.hidden = true;
                    if (out.size > GD_LIM.videoMB * 1e6) throw new Error(`Even after shrinking it's ${mb(out.size)}. Please trim it shorter.`);
                }
                prog('Uploading', 0, `${mb(out.size)}${out.size > 5e6 ? ' · Wi-Fi is faster' : ''}`);
                const meta = { cat: f.cat, kind: f.kind, title, description: form.description || '', tags: form.tags || '', ...f.meta };
                await api.guideUpload(meta, out, f.thumb, p => p >= 1 ? prog('Publishing', null, 'Saving it to the RWB library…') : prog('Uploading', p, `${mb(out.size)}`));
                await loadGuides(true);
                closeSheet(); toast(`Added to ${GD_CATS[f.cat][0]} ✓`);
                Object.assign(gState, { cat: f.cat, type: 'all', q: '' });
                onDone?.();
            } catch (err) {
                $b('#gdf-prog') && ($b('#gdf-prog').hidden = true); stop.hidden = true; go.hidden = false; go.disabled = false;
                body.querySelectorAll('#gdf-top button, [data-x=again]').forEach(b => b.disabled = false);
                toast(err.message || 'Something went wrong', true);
            }
        };
    });
}
/* Reads the chosen file and lists what's fine (✓), worth fixing (!) and blocking (✕). */
async function gdCheck(f) {
    const file = f.file, c = f.checks = [];
    const ext = (file.name || '').toLowerCase().split('.').pop();
    if (f.kind === 'pdf') {
        if (!(file.type === 'application/pdf' || ext === 'pdf')) throw new Error('Please choose a PDF file.');
        const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
        if (String.fromCharCode(...head) !== '%PDF-') throw new Error('This isn’t a real PDF (it may be renamed). Save it as PDF and try again.');
        if (file.size > GD_LIM.pdfMB * 1e6) c.push(['bad', `${mb(file.size)}: too big.`, `The limit is ${GD_LIM.pdfMB} MB. Compress it (search “compress PDF”) or split it.`]);
        else c.push(['ok', `${mb(file.size)}`, `under ${GD_LIM.pdfMB} MB`]);
        try { const txt = new TextDecoder('latin1').decode(await file.arrayBuffer()); const n = (txt.match(/\/Type\s*\/Page[^s]/g) || []).length; if (n) { f.meta.pages = n; c.push(['ok', `${n} page${n === 1 ? '' : 's'}`, '']); }
            if (n && !/\/Font\b/.test(txt)) c.push(['warn', 'Looks like scanned pages.', 'Pookie can’t read photos of text; a typed PDF works better.']); } catch { /* fine */ }
        if (file.size > 3e6 && file.size <= GD_LIM.pdfMB * 1e6) c.push(['ok', 'Heavy PDF: no problem.', 'RWB makes it lighter for members automatically, within about an hour of adding it. It looks exactly the same.']);
        f.out = file; f.ok = !c.some(x => x[0] === 'bad');
        if (f.ok && typeof RWBPdf !== 'undefined') try { f.thumb = await RWBPdf.cover(file); } catch { /* no preview picture: the RWB robot adds one */ }
        return;
    }
    if (f.kind === 'image') {
        const okType = /^image\/(jpe?g|png|webp|heic|heif)$/i.test(file.type) || /^(jpe?g|png|webp|heic|heif)$/.test(ext);
        if (!okType) throw new Error('Please choose a JPG, PNG, WebP or HEIC picture. GIF, SVG and other files aren’t allowed.');
        if (file.size > GD_LIM.imgInMB * 1e6) throw new Error(`That picture is ${mb(file.size)}. Please choose one under ${GD_LIM.imgInMB} MB, or take a screenshot of it.`);
        f.out = await compressImage(file, 1600, 320e3);
        f.thumb = await compressImage(file, 480, 45e3);
        const img = await loadImage(f.out); f.meta.width = img.naturalWidth; f.meta.height = img.naturalHeight; URL.revokeObjectURL(img.src);
        if (f.out.size > 1e6) throw new Error('That picture couldn’t be made small enough. Try a screenshot of it.');
        f.prevUrl = URL.createObjectURL(f.out);
        c.push(['ok', `${mb(file.size)} → ${mb(f.out.size)}`, 'shrunk to save space']);
        c.push(['ok', `${f.meta.width}×${f.meta.height}`, 'sharp on any phone']);
        f.ok = true; return;
    }
    /* video */
    const okType = /^video\/(mp4|quicktime|webm|x-m4v)$/i.test(file.type) || /^(mp4|mov|m4v|webm)$/.test(ext);
    if (!okType) throw new Error('Please choose an MP4, MOV or WebM video.');
    if (file.size > 400e6) throw new Error(`That video is ${mb(file.size)}. Please trim it to ${GD_LIM.sec} seconds first.`);
    const info = await probeVideo(file);
    Object.assign(f.meta, { duration_s: Math.round(info.duration * 10) / 10, width: info.width, height: info.height });
    f.prevUrl = URL.createObjectURL(file);
    try { f.thumb = await videoFrame(f.prevUrl, Math.min(1.2, info.duration / 3)); f.thumbUrl = URL.createObjectURL(f.thumb); } catch { /* no preview picture; fine */ }
    const long = Math.max(info.width, info.height), portrait = info.height >= info.width;
    if (info.duration > GD_LIM.sec + .5) c.push(['bad', `${mmss(info.duration)}: too long.`, `Trim it to ${GD_LIM.sec} seconds or less in your gallery’s editor, then choose it again.`]);
    else c.push(['ok', `${mmss(info.duration)} long`, `under ${GD_LIM.sec} s`]);
    c.push(portrait ? ['ok', 'Portrait', 'fills a phone screen'] : ['warn', 'Sideways (landscape).', 'It will work, but shows small on phones. Portrait is better next time.']);
    f.shrink = long > GD_LIM.side || file.size > GD_LIM.aimMB * 1e6;
    const canShrink = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
    if (f.shrink && !canShrink && file.size > GD_LIM.videoMB * 1e6) c.push(['bad', `${mb(file.size)}: too big,`, `and this phone can’t shrink videos. Export it at 720p in your gallery or video editor (under ${GD_LIM.videoMB} MB).`]);
    else if (f.shrink && !canShrink) { f.shrink = false; c.push(['warn', `${mb(file.size)}`, 'This phone can’t shrink it, so it goes as it is.']); }
    else if (f.shrink) c.push(['warn', `${info.width}×${info.height} · ${mb(file.size)}`, `We’ll make it 720p (about ${mb(Math.min(file.size, estSize(info.duration)))}) before sending.`]);
    else c.push(['ok', `${info.width}×${info.height} · ${mb(file.size)}`, 'already small, sent as it is']);
    f.ok = !c.some(x => x[0] === 'bad');
}
const estSize = sec => Math.round(sec * (videoBps(sec) + 96e3) / 8);
const videoBps = sec => Math.max(900e3, Math.min(2.2e6, GD_LIM.aimMB * 8e6 / Math.max(sec, 1) - 128e3));
function probeVideo(file) {
    return new Promise((res, rej) => {
        const v = document.createElement('video'), url = URL.createObjectURL(file); let done = false;
        const end = (err, val) => { if (done) return; done = true; clearTimeout(t); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); err ? rej(err) : res(val); };
        const t = setTimeout(() => end(new Error('This phone couldn’t open that video. Try MP4, or share it to yourself on WhatsApp and pick that copy.')), 20000);
        v.preload = 'metadata'; v.muted = true; v.playsInline = true;
        v.onloadedmetadata = () => {
            const finish = () => v.videoWidth ? end(null, { duration: v.duration, width: v.videoWidth, height: v.videoHeight }) : end(new Error('This phone can’t play that video (it may be HEVC/H.265). Record in “Most compatible” / H.264, or share it via WhatsApp first and pick that copy.'));
            if (isFinite(v.duration) && v.duration > 0) return finish();
            v.ondurationchange = () => { if (isFinite(v.duration) && v.duration > 0) { v.ondurationchange = null; v.currentTime = 0; finish(); } };   /* some WebM files only know their length at the end */
            v.currentTime = 1e7;
        };
        v.onerror = () => end(new Error('This phone couldn’t open that video. Try an MP4.'));
        v.src = url;
    });
}
function videoFrame(src, at) {
    return new Promise((res, rej) => {
        const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = src;
        const t = setTimeout(() => rej(new Error('no frame')), 12000);
        v.onloadeddata = () => { v.currentTime = at; };
        v.onseeked = () => {
            const w = 360, h = Math.round(w * v.videoHeight / v.videoWidth) || 640, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
            cv.getContext('2d').drawImage(v, 0, 0, w, h); clearTimeout(t);
            cv.toBlob(b => b ? res(new File([b], 'thumb.jpg', { type: 'image/jpeg' })) : rej(new Error('no frame')), 'image/jpeg', .78);
        };
        v.onerror = () => { clearTimeout(t); rej(new Error('no frame')); };
    });
}
/* Re-records the video at 720p on the phone itself (canvas + MediaRecorder), sound included. Free, no server:
   the phone plays it once, silently, so it takes about as long as the video. */
async function shrinkVideo(file, meta, onProgress, job) {
    const mime = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported?.(t));
    if (!mime) throw new Error('This phone can’t shrink videos. Export it at 720p in your gallery or video editor and choose it again.');
    const scale = Math.min(1, GD_LIM.side / Math.max(meta.width, meta.height)), even = n => Math.max(2, Math.round(n / 2) * 2);
    const W = even(meta.width * scale), H = even(meta.height * scale);
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    v.src = url; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('Couldn’t read the video to shrink it.')); });
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d');
    const stream = cv.captureStream(30);
    let ac = null;
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); const src = ac.createMediaElementSource(v), dest = ac.createMediaStreamDestination(); src.connect(dest);   /* not to the speaker: silent while it works */
        dest.stream.getAudioTracks().forEach(t => stream.addTrack(t)); await ac.resume(); }
    catch { v.muted = true; ac = null; }
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: videoBps(meta.duration_s), audioBitsPerSecond: 96e3 });
    const chunks = []; rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    const stopped = new Promise(ok => { rec.onstop = ok; });
    const total = meta.duration_s || v.duration || 1;
    let alive = true;
    const draw = () => { if (!alive) return; cx.drawImage(v, 0, 0, W, H); onProgress?.(Math.min(.99, v.currentTime / total));
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(draw); else requestAnimationFrame(draw); };
    try {
        cx.drawImage(v, 0, 0, W, H);
        rec.start(1000);
        await v.play();
        draw();
        await new Promise((ok, no) => {
            v.onended = ok; v.onerror = () => no(new Error('The video stopped while shrinking. Try again.'));
            const watch = setInterval(() => { if (!alive) return clearInterval(watch); if (job?.stop) { clearInterval(watch); no(new Error('Stopped')); } else if (v.paused && !v.ended) v.play().catch(() => {}); }, 400);
        });
    } finally {
        alive = false; v.pause();
        if (rec.state !== 'inactive') rec.stop();
        await stopped; stream.getTracks().forEach(t => t.stop()); ac?.close().catch(() => {}); URL.revokeObjectURL(url);
    }
    onProgress?.(1);
    const type = mime.split(';')[0];
    const out = new File([new Blob(chunks, { type })], 'video.' + (type === 'video/mp4' ? 'mp4' : 'webm'), { type });
    out.dims = { width: W, height: H };
    return out;
}

/* ---------- Admin / Coordinator panel → Guides: everything sorted into its branch ---------- */
const gpState = { cat: null, type: 'all' };
async function adminGuides() {
    const body = $('#admin-body'); if (!body) return;
    const [g, st] = await Promise.all([loadGuides(true), api.guideStatus().catch(e => ({ ready: false, why: e.message }))]);
    if (!$('#admin-body')) return;
    const cats = g.cats || [];
    if (!g.setup) { body.innerHTML = '<div class="card empty"><b>Guides aren\'t set up yet</b>Run setup file 66 (guides.sql) in Supabase → SQL Editor, then deploy the guides-media function.</div>'; return; }
    if (!cats.length) { body.innerHTML = '<div class="card empty"><b>Nothing to manage</b>Only admins and coordinators add to Guides.</div>'; return; }
    if (!cats.includes(gpState.cat)) gpState.cat = cats.includes('maint') ? 'maint' : cats[0];
    const cat = gpState.cat, mine = gdSort(g.db.filter(it => it.cat === cat));
    const by = k => mine.filter(it => it.kind === k);
    const types = cat === 'app' ? ['video'] : ['all', 'video', 'pdf', 'image'];
    if (!types.includes(gpState.type)) gpState.type = types[0];
    const shown = gpState.type === 'all' ? mine : by(gpState.type);
    const used = st.bytes ?? g.db.reduce((s, it) => s + (it.bytes || 0), 0), budget = st.budget || 900e6, pct = Math.min(100, used / budget * 100);
    body.innerHTML = `
        <div class="card gd-store">
            <div class="row"><span class="gd-store-ico">${HELP_ICON}</span><div class="grow"><b>Guides library</b><p class="small muted">${cats.map(c => GD_CATS[c][0]).join(', ')}: you can add ${cats.length > 1 ? 'to these' : 'here'}.${isAdmin() ? '' : ' You can change or delete your own items.'}</p></div></div>
            <div class="gd-meter" aria-label="Storage used"><i style="width:${pct.toFixed(1)}%"></i></div>
            <p class="small muted">${mb(used)} of ${mb(budget)} used · ${g.db.length} item${g.db.length === 1 ? '' : 's'}</p>
            ${st.ready === false ? `<p class="small gd-warn">${state.me?.role === 'superadmin' && st.why ? esc(st.why) : 'Uploads are being set up. Please try again later.'}</p>` : ''}
        </div>
        <button class="btn block gd-up" data-act="gup">${GD_ICO.upload} Add to Guides</button>
        ${cats.length > 1 ? `<div class="seg section gd-pseg" role="tablist">${cats.map(c => `<button role="tab" aria-selected="${c === cat}" data-act="gpcat" data-c="${c}">${GD_CATS[c][0]} <span class="muted">${g.db.filter(i => i.cat === c).length}</span></button>`).join('')}</div>` : `<h3 class="gd-ptitle section">${GD_ICO[cat]} ${GD_CATS[cat][0]}</h3>`}
        ${types.length > 1 ? `<div class="gd-types">${types.map(k => `<button class="gd-type" aria-selected="${gpState.type === k}" data-act="gptype" data-t="${k}">${GD_ICO[k]}<span>${k === 'all' ? 'All' : GD_KIND[k]}</span><i>${k === 'all' ? mine.length : by(k).length}</i></button>`).join('')}</div>` : ''}
        ${shown.length ? `<div class="group gd-alist">${shown.map(it => `<div class="gd-arow">
            <button class="gd-ath ${it.kind}" data-act="gpopen" data-id="${it.id}" aria-label="Open ${esc(it.title)}">${it.thumb_url ? `<img src="${esc(it.thumb_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}${GD_ICO[it.kind]}</button>
            <span class="grow"><b>${esc(it.title)}</b><span class="small muted">${esc([GD_ONE[it.kind], it.duration_s ? mmss(it.duration_s) : it.pages ? it.pages + ' pages' : '', it.bytes ? mb(it.bytes) : '', it.uploader, gdDay(it)].filter(Boolean).join(' · '))}</span></span>
            ${gdCanManage(it) ? `<button class="icon-btn" data-act="gpman" data-id="${it.id}" aria-label="Manage ${esc(it.title)}">${GD_ICO.more}</button>` : ''}</div>`).join('')}</div>`
            : `<div class="card empty"><b>No ${gpState.type === 'all' ? 'items' : GD_KIND[gpState.type].toLowerCase()} in ${GD_CATS[cat][0]} yet</b>Tap “Add to Guides” to post the first one.</div>`}
        <p class="small muted" style="text-align:center;margin:14px 8px 0">Members see these in Guides (the ? button at the top). ${cat === 'maint' ? 'The older Google Drive PDFs still show there too.' : ''}</p>`;
    Object.assign(actions, {
        gup: () => gdForm({ cat, kind: gpState.type === 'all' ? null : gpState.type }, () => { gpState.cat = gState.cat; adminGuides(); }),
        gpcat: el => { gpState.cat = el.dataset.c; gpState.type = 'all'; adminGuides(); },
        gptype: el => { gpState.type = el.dataset.t; adminGuides(); },
        gpopen: el => gdOpenFrom(shown, el.dataset.id),
        gpman: el => gdManage(g.db.find(it => String(it.id) === el.dataset.id))
    });
}
function gdOpenFrom(list, id) {
    const it = list.find(x => String(x.id) === String(id)); if (!it) return;
    const same = list.filter(x => x.kind === it.kind);
    if (it.kind === 'video') gdPlayer(same, same.indexOf(it)); else if (it.kind === 'image') gdViewer(same, same.indexOf(it)); else gdPdf(it);
}

/* MotoMart product pictures that weren't saved with a post: the store page's preview picture is looked up
   (free link-preview service, same as roninwb.in) and remembered on the phone for a week. */
const accJobs = new Map();
function accPreview(url) {
    const key = 'rwb-pv:' + url;
    try { const c = JSON.parse(localStorage.getItem(key)); if (c && Date.now() - c.t < (c.img ? 7 * 864e5 : 36e5)) return Promise.resolve(c.img); } catch { /* ignore */ }
    if (!accJobs.has(url)) accJobs.set(url, (async () => {
        let img = '';
        try { const j = await (await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url))).json(); const u = j?.data?.image?.url || ''; if (/^https:\/\//i.test(u)) img = u; } catch { /* no preview */ }
        try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), img })); } catch { /* ignore */ }
        return img;
    })());
    return accJobs.get(url);
}
const accObs = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(async e => {
    if (!e.isIntersecting) return; accObs.unobserve(e.target);
    const box = e.target, src = await accPreview(box.dataset.link); if (!src) return;
    const im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.decoding = 'async';
    im.onload = () => { box.prepend(im); box.classList.add('has-img'); }; im.src = src;
}), { rootMargin: '200px' }) : { observe() {} };
/* =================== Me =================== */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
/* opened from "Download Now" on the website */
function installSheet() {
    if (isStandalone()) return;
    openSheet('Install RWB App', `<p style="margin-bottom:14px">Add RWB to your phone. It opens like a normal app, works offline and gets notifications. It uses almost no space.</p>
        ${installEvt ? '<button class="btn block" data-x="go">Install now</button>' : isIOS() ? '<ol style="padding-left:20px;display:grid;gap:6px"><li>Tap <b>Share</b> at the bottom of Safari</li><li>Choose <b>Add to Home Screen</b></li><li>Tap <b>Add</b></li></ol>'
            : '<ol style="padding-left:20px;display:grid;gap:6px"><li>Tap the <b>⋮</b> menu at the top right of Chrome</li><li>Choose <b>Install app</b> (or <b>Add to Home screen</b>)</li><li>Tap <b>Install</b></li></ol>'}
        <p class="small muted" style="margin-top:14px">Then open RWB from your home screen and sign in with Google.</p>`, body => {
        const go = body.querySelector('[data-x=go]');
        if (go) go.onclick = async () => { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; closeSheet(); if (r.outcome === 'accepted') toast('Installing… find RWB on your home screen'); };
    });
}

/* Bikes: the main bike is on the member record (Edit details); bikes 2 and 3 can be added here */
const vBadge = ok => ok ? '<span class="badge ok">✓ Verified</span>' : '';
function bikeRows(m, extra, admin = false, waiting = []) {
    const main = `<div class="bike-row"><span class="g-ico">🏍️</span><span class="grow"><b>${esc(m.vrn || 'No VRN yet')}</b><span class="small muted">${esc(m.bike || 'Main bike')} · main bike</span></span>${vBadge(m.vrn_verified)}${admin ? `<button class="btn sm ghost" data-x="vv" data-slot="1">${m.vrn_verified ? 'Unverify' : 'Verify'}</button>` : `<button class="btn sm ghost" data-act="bike" data-slot="1">Edit</button>`}</div>`;
    if (extra === null) return main + '<p class="small muted" style="padding:10px 14px">Loading…</p>';
    const rows = extra.map(b => `<div class="bike-row"><span class="g-ico">🏍️</span><span class="grow"><b>${esc(b.vrn)}</b><span class="small muted">${esc(b.model || 'Model not set')}</span></span>${vBadge(b.verified)}${admin ? `<button class="btn sm ghost" data-x="vv" data-slot="${b.slot}">${b.verified ? 'Unverify' : 'Verify'}</button>` : `<button class="btn sm ghost" data-act="bike" data-slot="${b.slot}">Edit</button>`}</div>`).join('');
    const wait = waiting.map(c => `<div class="bike-row"><span class="g-ico">⏳</span><span class="grow"><b>${esc(c.new_value)}</b><span class="small muted">${esc(c.new_model || '')} · waiting for an admin</span></span></div>`).join('');
    const free = [2, 3].find(sl => !extra.some(b => b.slot === sl) && !waiting.some(c => c.slot === sl));
    return main + rows + wait + (!admin && free ? `<button class="bike-add" data-act="bike" data-slot="${free}">＋ Add a bike</button>` : '');
}
function changesBox(list) {
    const wait = list.filter(c => c.status === 'pending' && c.kind !== 'bike'), no = list.filter(c => c.status === 'rejected' && Date.now() - Date.parse(c.decided_at || c.created_at) < 14 * 864e5);
    if (!wait.length && !no.length) return '';
    return `<div class="card section chg-box">${wait.map(c => `<p>⏳ <b>${esc(CHANGE_TXT[c.kind])}</b> → ${esc(c.kind === 'tnc' ? 'no longer agree' : c.new_value + (c.new_model ? ' · ' + c.new_model : ''))} <span class="muted">· waiting for an admin</span></p>`).join('')}
        ${no.map(c => `<p>✕ <b>${esc(CHANGE_TXT[c.kind])}</b> change to ${esc(c.new_value)} wasn't approved${c.reject_reason ? `: ${esc(c.reject_reason)}` : ''}</p>`).join('')}</div>`;
}
/* Me → Edit (and the "complete your profile" screen): important details go to the admins, the rest saves now */
const PROFILE_FIELDS = ['full_name', 'nickname', 'dob', 'phone', 'alt_phone', 'bike', 'vrn', 'blood_group', 'locality', 'hideout', 'emergency_phone'];
function saveMyDetails(form, m, submitter, done) {
    const all = joinData(form), d = Object.fromEntries(Object.entries(all).filter(([k]) => PROFILE_FIELDS.includes(k)));   /* only real profile fields (not "More from RWB" answers) */
    const err = joinCheck(d, 'me', m.phone);
    if (err) return toast(err, true);
    Object.keys(d).forEach(k => d[k] = d[k] || null);
    const ask = [];
    if (d.full_name && d.full_name !== m.full_name) ask.push(['name', d.full_name]);
    if (d.phone && d.phone.replace(/\D/g, '').slice(-10) !== m.phone) ask.push(['phone', d.phone]);
    const em = String(all.email || '').trim().toLowerCase();
    if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return toast('Please check the email', true);
    if (em && em !== String(m.email || '').toLowerCase()) ask.push(['email', em]);
    if ((d.vrn && vrnKey(d.vrn) !== vrnKey(m.vrn)) || (d.bike && d.bike !== m.bike)) ask.push(['vrn', d.vrn || m.vrn, d.bike || m.bike]);
    ['full_name', 'phone', 'vrn', 'bike'].forEach(k => delete d[k]);
    busy(submitter, async () => {
        state.me = await api.updateMe(d);
        for (const [kind, v, model] of ask) { await api.requestChange(kind, v, null, model); if (kind === 'vrn') state.vrnSent = true; }
        done();
        toast(ask.length ? `Saved. ${ask.map(a => CHANGE_TXT[a[0]]).join(', ')} sent to the admins for approval` : 'Details saved');
    });
}

/* =================== Blockers: T&C first, then a complete profile =================== */
async function gateFor(m) {
    if ('tnc_agreed' in m && !tncOk(m)) return 'tnc';
    let miss = missingOf(m).filter(x => x !== 'rules');
    if (miss.includes('VRN') && (state.vrnSent || (await api.myChanges().catch(() => [])).some(c => c.kind === 'vrn' && c.status === 'pending'))) { state.vrnSent = true; miss = miss.filter(x => x !== 'VRN'); }
    const [, bikes] = await Promise.all([loadJoinForm(), load.bikes().catch(() => bikeList())]);
    return miss.length || moreMissing(m).length || bikes.some(needTank) ? 'profile' : null;
}
const gateTop = title => `${demoBar()}<header class="top gate-top"><img class="logo" src="icons/logo-128.webp" alt="RWB" decoding="sync"><h1>${esc(title)}</h1></header>`;
function tncGate() {
    const m = state.me, withdrew = m.tnc_agreed === false, updated = m.tnc_agreed === true;
    app.innerHTML = gateTop('RWB') + `<section class="gate card">
        <p class="gate-kicker">${withdrew ? 'Your app access is paused' : updated ? 'We\'ve updated our Terms' : 'One step before you continue'}</p>
        <h2>RWB Terms &amp; Conditions</h2>
        <p class="small muted" style="margin-bottom:12px">${withdrew ? 'You said you no longer agree to the RWB Terms & Conditions. Agree again to keep using the RWB App, talk to an admin, or leave RWB.' : updated ? 'RWB has new, clearer Terms & Conditions, covering privacy, safety, MotoMart and more. Please read them and agree once to keep using the RWB App.' : 'Every RWB member agrees to these. Please read them and agree to keep using the RWB App.'}</p>
        <div class="gate-doc">${tncDoc()}</div>
        <p class="small muted" style="margin-top:8px">How we handle your data: <a href="../privacy.html" target="_blank" rel="noopener">RWB Privacy Policy ↗</a></p>
        <button class="btn block" data-act="g-agree" style="margin-top:14px">I agree to the RWB Terms &amp; Conditions</button>
        <button class="btn ghost block" data-act="g-msg" style="margin-top:8px">💬 Message an admin</button>
        <button class="btn danger block" data-act="g-leave" style="margin-top:8px">Disagree &amp; leave RWB</button></section>`;
    actions = {
        'g-agree': b => busy(b, async () => { await api.agreeTnc(); state.me = await api.me(); toast('Thank you! Welcome back.'); render(); }),
        'g-msg': () => adminsSheet(),
        'g-leave': async b => { if (!await confirmBox('Leave Ronin Warriors of Bengal? Your RWB membership ends and you\'ll be signed out of the app. An admin can add you back later if you change your mind.')) return;
            busy(b, async () => { await api.leaveRwb('Did not agree to the RWB Terms & Conditions'); toast('You have left RWB. Ride safe!'); setTimeout(() => api.signOut(), 1200); }); }
    };
}
async function adminsSheet() {
    const list = await api.rwbAdmins().catch(() => []);
    const me = realFirst(state.me);
    openSheet('Message an admin', `<p class="small muted" style="margin-bottom:10px">Choose who to message on WhatsApp.</p>
        <div class="group">${list.length ? list.map(a => `<div class="bike-row"><span class="g-ico">🛡️</span><span class="grow"><b>${esc(firstName(a))}</b><span class="small muted">Admin</span></span>
            <a class="btn sm wa" target="_blank" rel="noopener" href="${waTo(a.phone, `Hi ${realFirst(a)}, it's ${me} from RWB. I have a question about the RWB Terms & Conditions.`)}">WhatsApp</a></div>`).join('') : '<p class="small muted" style="padding:12px">Could not load the admins. Please try again.</p>'}</div>`);
}
function profileGate() {
    const m = state.me, tk = bikeList().filter(needTank);
    const miss = [...missingOf(m).filter(x => x !== 'rules' && !(x === 'VRN' && state.vrnSent)), ...(moreMissing(m).length ? ['More from RWB'] : []), ...(tk.length ? ['Full tank capacity'] : [])];
    const qs = moreQs(m);
    app.innerHTML = gateTop('RWB') + `<section class="gate card">
        <p class="gate-kicker">Almost there, ${esc(firstName(m))}</p>
        <h2>Complete your profile</h2>
        <p class="small muted" style="margin-bottom:8px">Every RWB member keeps these details up to date, for rides, emergencies and the member list. Please fill in what's missing to continue.</p>
        <div class="fu-miss" style="margin-bottom:14px">${miss.map(x => `<span>${esc(x)}</span>`).join('')}</div>
        <form id="mf">${joinFields(m, 'me')}
            ${qs.length ? `<h3 class="gate-sub">More from RWB</h3>${moreFieldsHtml(m, qs, true)}` : ''}
            ${tk.length ? `<h3 class="gate-sub">Full tank capacity</h3>${tk.map(b => tankField(b, `tank|${b.key}`, true)).join('')}` : ''}
            <button class="btn block">Save and continue</button></form></section>`;
    actions = {};
    $('#mf').onsubmit = e => { e.preventDefault(); const form = e.target, more = readMore(form, m, qs);
        const tanks = readTanks(form);
        saveMyDetails(form, m, e.submitter, async () => {
            if (Object.keys(tanks).length) await saveTanks(tanks).catch(err => toast(err.message, true));
            if (Object.keys(more).length) { const saved = await api.updateMyAnswers(more).catch(err => { toast(err.message, true); return {}; }); state.me.form_answers = { ...(state.me.form_answers || {}), ...saved }; }
            render(); }); };
}

function rulesSheet(m, done) {
    openSheet('RWB Terms & Conditions', `${tncDoc()}
        ${!tncOk(m) ? '<button class="btn block" data-x="agree" style="margin-top:16px">I agree to the RWB Terms & Conditions</button>'
            : '<p class="small muted" style="margin-top:16px">You agreed to these Terms & Conditions as an RWB member.</p><button class="btn ghost block" data-x="disagree" style="margin-top:8px">I no longer agree</button>'}`, body => {
        const a = body.querySelector('[data-x=agree]'), d = body.querySelector('[data-x=disagree]');
        if (a) a.onclick = () => busy(a, async () => { await api.agreeTnc(); state.me = await api.me(); closeSheet(); toast('Thank you!'); render(); });
        if (d) d.onclick = async () => { if (await confirmBox('No longer agree to the RWB Terms & Conditions? Your access to the RWB App pauses until you agree again, and the admins are told.')) busy(d, async () => { await api.withdrawTnc(); state.me = await api.me(); closeSheet(); render(); }); };
    });
}
/* full-tank capacity of a non-Ronin vehicle (Ronins are 14 L and never asked) */
const tankField = (b, name, req) => `<label><span>${esc(b.name)}${b.vrn ? ` <span class="muted">· ${esc(b.vrn)}</span>` : ''} (litres)${req ? ' <span class="req">*</span>' : ''}</span><input type="number" name="${esc(name)}" min="3" max="80" step="0.1" inputmode="decimal" placeholder="e.g. 13"${req ? ' required' : ''} value="${esc(b.tank ?? '')}"></label>`;
const readTanks = form => Object.fromEntries([...form.querySelectorAll('input[name^="tank|"]')].filter(i => Number(i.value) >= 3).map(i => [i.name.slice(5), Math.round(Number(i.value) * 10) / 10]));
async function saveTanks(add) {
    const tanks = { ...(state.me.tanks || {}), ...add };
    await api.updateMe({ tanks }); state.me.tanks = tanks;
}
const BIKE_MODELS = ['TVS Ronin 225', 'TVS Apache RTR 160 4V', 'TVS Apache RTR 200 4V', 'TVS Apache RTR 310', 'Royal Enfield Hunter 350', 'Royal Enfield Classic 350', 'Honda CB350', 'Bajaj Pulsar', 'KTM Duke'];
function bikeSheet(slot, b, done) {
    const main = slot === 1;
    openSheet(main ? 'Edit main bike' : b ? 'Edit bike' : 'Add a bike', `<form id="bk">
        <label><span>VRN <span class="req">*</span></span><input name="vrn" required autocapitalize="characters" placeholder="WB 02 AB 1234" value="${esc(b?.vrn || '')}"></label>
        <label><span>Model</span><input name="model" list="bike-models" value="${esc(b?.model || 'TVS Ronin 225')}"><small class="hint">${main ? 'Changing only the model saves straight away. A new VRN is checked and approved by an admin.' : 'Change it if it\'s a different bike. An admin checks the VRN and approves it.'}</small></label>
        <datalist id="bike-models">${BIKE_MODELS.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <label id="bk-tank"${isRonin(b?.model || 'TVS Ronin 225') ? ' hidden' : ''}><span>Full tank capacity (litres) <span class="req">*</span></span><input type="number" name="tank" min="3" max="80" step="0.1" inputmode="decimal" placeholder="e.g. 13" value="${esc(state.me.tanks?.[bikeKey(slot, b?.vrn)] ?? '')}"></label>
        <button class="btn block">Save bike</button>${b && !main ? '<button type="button" class="btn danger block" data-x="del" style="margin-top:8px">Remove this bike</button>' : ''}</form>`, body => {
        const fm = body.querySelector('#bk'), tw = body.querySelector('#bk-tank');
        const tankOn = () => { const on = !isRonin(fm.model.value.trim()); tw.hidden = !on; fm.tank.required = on; };
        fm.model.addEventListener('input', tankOn); tankOn();
        fm.onsubmit = e => {
            e.preventDefault(); const v = e.target.vrn.value.replace(/\s+/g, ' ').trim().toUpperCase();
            if (v.replace(/[^A-Z0-9]/g, '').length < 6) return toast('Please check the VRN (for example WB 02 AB 1234)', true);
            const tl = !tw.hidden && Number(fm.tank.value) >= 3 ? Math.round(Number(fm.tank.value) * 10) / 10 : null;
            busy(e.submitter, async () => { if (tl) await saveTanks({ [bikeKey(slot, v)]: tl, ...(b?.vrn ? { [bikeKey(slot, b.vrn)]: tl } : {}) }); state.myBikes = null; const r = main ? await api.requestChange('vrn', v, null, e.target.model.value.trim()) : await api.saveBike(slot, v, e.target.model.value.trim()); if (main) state.me = await api.me(); closeSheet(); state.dir = null; toast(r === 'pending' ? 'Sent to the admins for approval' : r === 'unchanged' ? 'Nothing changed' : 'Bike saved'); main ? render() : done(); });
        };
        const del = body.querySelector('[data-x=del]');
        if (del) del.onclick = async () => { if (await confirmBox('Remove this bike from your profile?')) busy(del, async () => { await api.saveBike(slot, ''); closeSheet(); state.dir = null; toast('Bike removed'); done(); }); };
    });
}

/* Me → Name in the app: first name (default) or a nickname, shown everywhere (Track, Warriorboards, events, WhatsApp messages…) */
const NICK_BAD = /(https?:|www\.|@|\d{6})/i, NICK_TEAM = /\b(admin|moderator|co-?ordinator|rwb team|official)\b/i;
function nameSheet(m, done) {
    const first = firstOf(m.full_name) || 'Rider';
    let mode = m.nickname ? 'nick' : 'first';
    openSheet('Your name in the app', `<form id="dnf">
        <div class="seg" role="radiogroup" aria-label="Show my">${[['first', 'First name'], ['nick', 'Nickname']].map(([k, l]) => `<button type="button" role="radio" data-k="${k}" aria-checked="${mode === k}" aria-selected="${mode === k}">${l}</button>`).join('')}</div>
        <label id="dn-nick"${mode === 'nick' ? '' : ' hidden'}>Nickname<input name="nick" maxlength="20" autocomplete="off" autocapitalize="words" enterkeyhint="done" value="${esc(m.nickname || m.nick_old || '')}"></label>
        <div class="dn-prev">${face(m, 'avatar')}<span class="grow"><b id="dn-show"></b><span class="small muted">${esc(ROLE[m.role] || 'Member')}</span></span></div>
        <button class="btn block">Save</button></form>`, body => {
        const f = body.querySelector('#dnf'), box = body.querySelector('#dn-nick'), inp = f.nick, show = body.querySelector('#dn-show');
        const nick = () => inp.value.replace(/\s+/g, ' ').trim();
        const paint = () => { show.textContent = mode === 'nick' && nick() ? nick() : first; };
        body.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
            mode = b.dataset.k; body.querySelectorAll('[data-k]').forEach(x => { x.setAttribute('aria-checked', x === b); x.setAttribute('aria-selected', x === b); });
            box.hidden = mode !== 'nick'; if (mode === 'nick') setTimeout(() => inp.focus(), 40); paint();
        });
        inp.oninput = paint; paint();
        f.onsubmit = e => {
            e.preventDefault();
            const v = mode === 'nick' ? nick() : '';
            if (mode === 'nick' && v.length < 2) return toast('Please type a nickname (2 to 20 letters)', true);
            if (v && NICK_BAD.test(v)) return toast('A nickname can\'t have links, emails or phone numbers', true);
            if (v && NICK_TEAM.test(v) && !isMod()) return toast('Please pick another nickname', true);
            if ((v || null) === (m.nickname || null)) return done();
            busy(e.submitter, async () => {
                state.me = await api.updateMe({ nickname: v || null });
                state.dir = null; state.board = null; state.gps = null; state.gpsAt = 0; state.pookieBoard = null;
                toast(v ? `You're now ${v} in the app` : `You're now ${first} in the app`); done();
            });
        };
    });
}

function viewMe() {
    const m = state.me, role = (ROLE[m.role] || 'Member') + (m.role === 'coordinator' ? ' (MotoMart)' : '');
    const ST = { user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.9-3.6 3.8-5.5 7.5-5.5s6.6 1.9 7.5 5.5', mail: 'M3 6h18v12H3zM3 7l9 6 9-6', phone: 'M7 3h10v18H7zM11 18h2', bike: 'M5 17a3 3 0 1 0 0-.01M19 17a3 3 0 1 0 0-.01M5 17l4-7h5l3 7M9 10l-1-3H6m8 3 2-3h2', plate: 'M3 7h18v10H3zM7 12h.01M10 12h7', cake: 'M5 11h14v9H5zM12 11V8m0-3v.01M5 15c2 1.5 4.5 1.5 7 0s5-1.5 7 0', drop: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z', pin: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 10h.01', sos: 'M12 3l9 16H3zM12 10v4M12 17h.01' };
    const stI = (k, c) => `<span class="st-ico ${c}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ST[k]}"/></svg></span>`;
    const row = (k, v, ic, c) => `<div>${stI(ic, c)}<span class="grow">${k}</span><span class="rt">${esc(v || '–')}</span></div>`;
    const theme = getTheme();
    app.innerHTML = top('Me') + `
        <section class="profile me-hero">
            <span class="lv-wrap"><label class="photo-pick" aria-label="Change profile photo">${lvFace(m, 'avatar xl')}<span class="cam">📷</span><input type="file" accept="image/*,.heic,.heif" id="pic" hidden></label><button class="lv-i" data-act="lv-info" aria-label="About Warrior Levels">${INFO_I}</button></span>
            <div class="grow"><h2>${esc(firstName(m))}</h2>${isFam() ? '' : `<p class="me-lv">${lvTag(m, true)}<span class="small muted" id="me-lvp"></span></p>`}<p class="muted">${m.full_name && m.full_name !== firstName(m) ? esc(m.full_name) + ' · ' : ''}${esc(role)}</p></div>
            <button class="btn sm" data-act="edit">Edit profile</button>
        </section>
        <div id="my-changes"></div>
        <h2 class="st-title">Name in the app</h2>
        <div class="group kv st-group"><button class="dn-row" data-act="dname">${stI('user', 'c-orange')}<span class="grow">Shown as</span><span class="rt">${esc(firstName(m))}${m.nickname ? '' : ' <small>· first name</small>'}</span><span class="dn-chev" aria-hidden="true">›</span></button></div>
        <h2 class="st-title">Personal details</h2>
        <div class="group kv st-group">
            ${row('WhatsApp', m.phone, 'phone', 'c-green')}${row('Email', m.email, 'mail', 'c-blue')}${row('Bike', m.bike, 'bike', 'c-orange')}${row('Registration', m.vrn, 'plate', 'c-blue')}${row('Birthday', m.dob ? fmtDayMonth(m.dob) : '', 'cake', 'c-pink')}${row('Blood group', m.blood_group, 'drop', 'c-red')}${row('Locality', m.locality, 'pin', 'c-teal')}${row('Emergency contact', m.emergency_phone, 'sos', 'c-red')}
        </div>
        <h2 class="st-title">My bikes <span>up to 3</span></h2>
        <div class="group bikes st-group" id="my-bikes">${bikeRows(m, null)}</div>

        <h2 class="st-title">Notifications</h2>
        <div class="card st-card" id="notif-card"><p id="push-state">Checking…</p><div id="push-btn" style="margin-top:10px"></div></div>
        <div class="group st-group">
            ${[...(isMod() ? [['birthday', 'Birthdays']] : []), ['reminder', 'Renewal, service and my reminders'], ['track', 'Riders who start sharing on Track'], ['rsvp', 'Riders joining events'], ['level', 'Riders moving up a Warrior Level'], ['motomart', 'New MotoMart posts'], ['member', 'New members on the app'], ['nudge', 'Come-back nudges']].map(([k, l]) => `<label class="toggle-row"><span class="grow">${l}</span><span class="switch-only"><input type="checkbox" data-pref="${k}"${(m.notify || {})[k] !== false ? ' checked' : ''}></span></label>`).join('')}
        </div>
        <p class="st-foot">RWB announcements always come through.</p>

        <h2 class="st-title">Privacy</h2>
        <div class="group st-group"><label class="toggle-row"><span class="grow">Show me on the Warriorboards<span class="small muted">Other members see your name, photo, km, average mileage and how many services you've logged</span></span><span class="switch-only"><input type="checkbox" id="lb"${m.show_on_leaderboard !== false ? ' checked' : ''}></span></label></div>
        <p class="st-foot">Other members see you by your first name (or nickname) and photo. Choose what else they see below. RWB admins and coordinators can always see your details.</p>
        <div class="group st-group" id="share-box">${SHARE_OPTS.map(([k, t, d]) => `<label class="toggle-row"><span class="grow">${t}<span class="small muted">${d}</span></span><span class="switch-only"><input type="checkbox" data-share="${k}"${m.share?.[k] ? ' checked' : ''}></span></label>`).join('')}
            <button class="bike-add" data-act="share-all">${SHARE_OPTS.every(([k]) => m.share?.[k]) ? '🔒 Hide all from members' : '👁 Share all with members'}</button></div>

        <h2 class="st-title">Appearance</h2>
        <div class="seg st-seg" role="radiogroup" aria-label="Theme">${[['light', 'Light'], ['dark', 'Dark'], ['system', 'Auto']].map(([k, l]) => `<button role="radio" aria-selected="${theme === k}" aria-checked="${theme === k}" data-act="theme" data-t="${k}">${l}</button>`).join('')}</div>
        ${isAndroid ? `<h2 class="st-title">WhatsApp</h2>
        <div class="group"><label class="toggle-row"><span class="grow">Open WhatsApp links in<span class="small muted">For phones with both WhatsApp and WhatsApp Business</span></span>
            <select id="wa-app" style="width:auto;min-height:38px">${Object.entries(WA_APPS).map(([k, [l]]) => `<option value="${k}"${waPref() === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>` : ''}

        <div id="more-rwb"></div>
        <h2 class="st-title">Follow RWB</h2>${followRwb()}
        ${'tnc_agreed' in m ? `<h2 class="st-title">Terms & Conditions</h2>
        <div class="group"><div class="bike-row"><span class="g-ico">📜</span><span class="grow"><b>${tncOk(m) ? 'You agree to the RWB T&C' : m.tnc_agreed === false ? 'You don\'t agree to the RWB T&C' : 'Please read and agree'}</b><span class="small muted">${tncOk(m) ? (m.tnc_version ? 'Version ' + esc(m.tnc_version) + (m.tnc_agreed_at ? ', agreed ' + fmtDate(String(m.tnc_agreed_at).slice(0, 10)) : '') : 'From the RWB join form') : 'Needed for every RWB member'}</span></span>
            <button class="btn sm ${tncOk(m) ? 'ghost' : ''}" data-act="rules">${tncOk(m) ? 'Read' : 'Read & agree'}</button></div></div>` : ''}

        <h2 class="st-title">App</h2>
        <div class="group st-group">
            <a href="../privacy.html" target="_blank" rel="noopener"><span class="g-ico">${ICON.shield}</span><span class="grow"><b>Privacy</b></span>${ICON.out}</a>${navHas('licenses') ? `<button data-act="licenses"><span class="g-ico">${ICON.book}</span><span class="grow"><b>Open-source licences</b></span>${ICON.chev}</button>` : ''}
            <button data-report="other"><span class="g-ico">🚩</span><span class="grow"><b>Report a problem</b><span class="small muted">Something wrong, unsafe or abusive in the app? Tell the RWB team</span></span></button>
</div>
        <div class="group st-group">
            <button data-act="out" class="danger-row"><span class="grow"><b>Sign out</b></span></button>
            <button data-del-acct class="danger-row"><span class="grow"><b>Delete my account</b><span class="small muted">Deletes your RWB App account and what you added in the app</span></span></button>
        </div>
        <div class="me-foot"><img src="icons/app-icon-256.webp" alt=""><p><b>RWB App</b><br>Explore. Evolve. Inspire.<br><small class="muted" id="me-ver"></small></p></div>`;
    if (NATIVE) nativeInfo().then(i => { const el = $('#me-ver'); if (el && i?.version) el.textContent = `Version ${i.version}`; }).catch(() => {});
    let myBikes = [], myChanges = [];
    const drawBikes = async () => {
        [myBikes, myChanges] = await Promise.all([api.myBikes().catch(() => []), api.myChanges().catch(() => [])]);
        const g = $('#my-bikes'); if (g) g.innerHTML = bikeRows(state.me, myBikes, false, myChanges.filter(c => c.kind === 'bike' && c.status === 'pending'));
        const ch = $('#my-changes'); if (ch) ch.innerHTML = changesBox(myChanges);
    };
    const drawMore = () => { const el = $('#more-rwb'); if (el) el.innerHTML = moreQs(m).length ? `<h2 class="st-title">More from RWB</h2><div class="group st-group">${answerRows(m, true)}<button class="bike-add" data-act="more-edit">✎ Edit my answers</button></div>` : ''; };
    drawBikes(); drawMore(); loadJoinForm().then(drawMore);
    if (!isFam()) api.myLevel?.().then(x => { state.myLevel = x; const el = $('#me-lvp'); if (el && x?.need && lvOf(m) < 4) el.textContent = ` · ${x.rides} of ${x.need} rides to Level ${lvOf(m) + 1}`; }).catch(() => {});
    actions = { 'lv-info': () => levelInfo(state.myLevel),
        'more-edit': () => moreSheet(m, drawMore),
        dname: () => nameSheet(m, () => { closeSheet(); render(); }),
        bike: el => { const sl = Number(el.dataset.slot); bikeSheet(sl, sl === 1 ? { vrn: state.me.vrn || '', model: state.me.bike || 'TVS Ronin 225' } : myBikes.find(b => b.slot === sl), drawBikes); },
        rules: () => rulesSheet(m, drawBikes),
        out: async () => { await disablePush(true).catch(() => {}); api.signOut(); },
        theme: el => { setTheme(el.dataset.t); app.querySelectorAll('[data-act=theme]').forEach(b => { const on = b === el; b.setAttribute('aria-selected', on); b.setAttribute('aria-checked', on); }); },
        'push-on': b => busy(b, async () => { await enablePush(); toast('Notifications are on'); drawPushState(); }),
        'push-off': b => busy(b, async () => { await disablePush(); toast('Notifications are off on this phone'); drawPushState(); }),
        'push-test': b => busy(b, async () => { await api.testPush(); toast('Test sent. It should arrive in a few seconds.'); }),
        edit: () => openSheet('My details', `<form id="mf">
            <p class="small muted" style="margin-bottom:10px">Changes to your Full Name, WhatsApp No., Email and main bike (VRN) are checked by an admin first. Everything else saves straight away. <span class="req">*</span> marks answers every member needs.</p>
            ${joinFields(m, 'me')}
            <button class="btn block">Save details</button></form>`, body => {
            body.querySelector('#mf').onsubmit = e => { e.preventDefault(); saveMyDetails(e.target, m, e.submitter, () => { closeSheet(); render(); }); };
        })
    };
    app.querySelectorAll('[data-pref]').forEach(cb => cb.onchange = async () => {
        const notify = { birthday: true, reminder: true, track: true, rsvp: true, level: true, motomart: true, member: true, ...(state.me.notify || {}), [cb.dataset.pref]: cb.checked };
        try { state.me = await api.updateMe({ notify }); toast('Saved'); } catch (e) { cb.checked = !cb.checked; toast(e.message, true); }
    });
    const wa = $('#wa-app'); if (wa) wa.onchange = () => { try { localStorage.setItem('rwb-wa-app', wa.value); } catch { /* ignore */ } toast(`WhatsApp links open in ${WA_APPS[wa.value][0] === 'Let my phone decide' ? 'whichever app your phone picks' : WA_APPS[wa.value][0]}`); };
    const saveShare = async next => { try { const out = await api.setSharing(next); state.me = { ...state.me, share: out }; m.share = out; state.dir = null; state.board = null;
            $('#share-box').querySelectorAll('[data-share]').forEach(x => x.checked = !!out[x.dataset.share]);
            $('#share-box [data-act=share-all]').textContent = SHARE_OPTS.every(([k]) => out[k]) ? '🔒 Hide all from members' : '👁 Share all with members'; return out; }
        catch (err) { toast(err.message, true); $('#share-box').querySelectorAll('[data-share]').forEach(x => x.checked = !!m.share?.[x.dataset.share]); } };
    $('#share-box').querySelectorAll('[data-share]').forEach(x => x.onchange = async () => { const next = Object.fromEntries(SHARE_OPTS.map(([k]) => [k, !!m.share?.[k]])); next[x.dataset.share] = x.checked; if (await saveShare(next)) toast(x.checked ? 'Shared with members' : 'Hidden from members'); });
    actions['share-all'] = async () => { const all = !SHARE_OPTS.every(([k]) => m.share?.[k]); if (await saveShare(Object.fromEntries(SHARE_OPTS.map(([k]) => [k, all])))) toast(all ? 'Your details are shared with members' : 'Your details are hidden from members'); };
    $('#lb').onchange = async e => {
        try { state.me = await api.updateMe({ show_on_leaderboard: e.target.checked }); state.board = null; state.dir = null; state.gps = null; state.gpsAt = 0; state.pookieBoard = null; toast(e.target.checked ? 'You\'re on the Warriorboards' : 'Hidden from the Warriorboards'); }
        catch (err) { e.target.checked = !e.target.checked; toast(err.message, true); }
    };
    $('#pic').onchange = async e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try { toast('Uploading photo…'); state.me = await api.setAvatar(await squarePhoto(f)); render(); toast('Profile photo updated'); }
        catch (err) { toast(err.message, true); }
    };
    if (m.avatar_url) app.querySelector('.profile .grow').insertAdjacentHTML('beforeend', '<button class="link-btn small" data-act="rm-pic">Remove photo</button>');
    actions['rm-pic'] = async b => { if (await confirmBox('Remove your profile photo?')) busy(b, async () => { state.me = await api.setAvatar(null); render(); toast('Photo removed'); }); };
    drawPushState();
}

/* centre-cropped square, 320 px, about 20–40 KB: thousands of members fit in the free storage */
async function squarePhoto(file) {
    const img = await loadImage(file);
    const side = Math.min(img.naturalWidth, img.naturalHeight), cv = document.createElement('canvas'); cv.width = cv.height = 320;
    cv.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
    URL.revokeObjectURL(img.src);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.82));
    return new File([blob], 'avatar.jpg', { type: 'image/jpeg' });
}

/* =================== Admin =================== */
async function viewAdmin() {
    if (!isAdmin()) return viewCoord();
    const s = await api.admin.stats();
    const tab = state.adminTab;
    app.innerHTML = top('Admin', '<a class="btn sm ghost" href="#home">Done</a>') + `
        <div class="stats">
            <button class="stat tap" data-act="mfilter" data-f="all"><b>${s.members}</b><span>Members ›</span></button>
            <button class="stat tap" data-act="mfilter" data-f="app"><b>${s.on_app}</b><span>On the app ›</span></button>
            <button class="stat tap ${s.pending ? 'accent' : ''}" data-act="tab" data-tab="requests"><b>${s.pending}</b><span>Waiting ›</span></button></div>
        <div class="copies" id="copies" hidden></div>
        <div class="sync-row" id="sync-row" hidden><span class="grow small" id="sync-txt"></span><button class="btn sm ghost" data-act="sheet-sync">Sync sheet now</button></div>
        <div class="seg section scroll" role="tablist">
            <button role="tab" aria-selected="${tab === 'requests'}" data-act="tab" data-tab="requests">Approvals${s.pending ? ` (${s.pending})` : ''}</button>
            <button role="tab" aria-selected="${tab === 'members'}" data-act="tab" data-tab="members">Members</button>
            <button role="tab" aria-selected="${tab === 'motomart'}" data-act="tab" data-tab="motomart">MotoMart<span id="mm-count"></span></button>
            <button role="tab" aria-selected="${tab === 'ai'}" data-act="tab" data-tab="ai">Pookie<span id="ai-count"></span></button>
            <button role="tab" aria-selected="${tab === 'bdays'}" data-act="tab" data-tab="bdays">Birthdays</button>
            <button role="tab" aria-selected="${tab === 'whatsapp'}" data-act="tab" data-tab="whatsapp">WhatsApp<span id="wa-count"></span></button>
            <button role="tab" aria-selected="${tab === 'reports'}" data-act="tab" data-tab="reports">Reports<span id="rep-count"></span></button>
            <button role="tab" aria-selected="${tab === 'dupes'}" data-act="tab" data-tab="dupes">Duplicates<span id="dupe-count"></span></button>
            <button role="tab" aria-selected="${tab === 'guides'}" data-act="tab" data-tab="guides">Guides</button></div>
        <div id="admin-body">${SKEL(4)}</div>`;
    actions = { tab: el => { state.adminTab = el.dataset.tab; viewAdmin(); }, mfilter: el => { state.adminTab = 'members'; state.memberFilter = el.dataset.f; state.adminSearch = ''; viewAdmin(); } };
    load.listings(true).then(ls => { const n = ls.filter(l => l.status === 'pending').length; const c = $('#mm-count'); if (c && n) c.textContent = ` (${n})`; }).catch(() => {});
    api.admin.dupes().then(g => { state.dupes = g; const c = $('#dupe-count'); if (c && g.length) c.textContent = ` (${g.length})`; }).catch(() => {});
    syncStatus(); appCopies();
    actions['sheet-sync'] = el => busy(el, async () => {
        await api.admin.sheetSync(); const t0 = Date.now(); const txt = $('#sync-txt'); if (txt) txt.textContent = 'Syncing with the member sheet… (about a minute)';
        for (let i = 0; i < 36; i++) {   /* up to 3 minutes */
            await new Promise(r => setTimeout(r, 5000)); const st = await api.admin.sheetSyncStatus().catch(() => null);
            if (st?.last?.at && Date.parse(st.last.at) >= t0 - 5000) { syncStatus(st); openSheet('Sheet synced', `<p class="small" style="white-space:pre-wrap">${esc(st.last.summary || 'Done')}</p>`); return; }
            if (!$('#sync-txt')) return;   /* left the Admin screen */
        }
        if ($('#sync-txt')) $('#sync-txt').textContent = 'The sheet hasn\'t answered yet. It may still be working; check again in a few minutes.';
    });
    api.admin.pookiePending?.().then(n => { pookieBadge(n); const c = $('#ai-count'); if (c && n) c.textContent = ` (${n})`; }).catch(() => {});
    api.admin.reports?.().then(rs => { const n = (rs || []).filter(r => r.status === 'open').length; const c = $('#rep-count'); if (c && n) c.textContent = ` (${n})`; }).catch(() => {});
    try { await (({ requests: adminRequests, motomart: adminMotoMart, dupes: adminDupes, members: adminMembers, whatsapp: adminWhatsApp, bdays: adminBdays, reports: adminReports, ai: adminAI, guides: adminGuides })[tab] || adminRequests)(); }
    catch (e) { $('#admin-body').innerHTML = `<div class="card empty"><b>Could not load</b>${esc(e.message)}</div>`; }
}
/* Coordinators' panel (setup file 65): MotoMart posts, Teach Pookie answers and reports. They check other people's
   posts and answers; their own are checked by an admin or another coordinator. */
const COORD_TABS = { motomart: ['MotoMart', () => adminMotoMart()], ai: ['Pookie', () => adminAI()], reports: ['Reports', () => adminReports()], guides: ['Guides', () => adminGuides()] };
async function coordCounts() {
    state.myId ??= await api.myId();
    const [ls, ai, rs] = await Promise.all([load.listings(true).catch(() => []), api.admin.pookiePending?.().catch(() => 0), api.admin.reports?.().catch(() => [])]);
    return { motomart: ls.filter(l => l.status === 'pending' && !mine(l)).length, ai: ai || 0, reports: (rs || []).filter(r => r.status === 'open').length };
}
function coordDock() {
    app.querySelectorAll('[data-adtab]').forEach(a => a.addEventListener('click', () => { state.adminTab = a.dataset.adtab; }));
    coordCounts().then(n => {
        const set = (id, v) => { const el = $('#' + id); if (el) { el.textContent = v; el.hidden = !v; } };
        set('ad-mm', n.motomart); set('ad-ai', n.ai); set('ad-rep', n.reports);
        const all = n.motomart + n.ai + n.reports, sum = $('#ad-sum'); if (sum) sum.textContent = all ? `${all} waiting for you` : 'all clear 👍';
        app.querySelector('.coord-dock')?.classList.toggle('busy', !!all);
    }).catch(() => {});
}
async function viewCoord() {
    if (!COORD_TABS[state.adminTab]) state.adminTab = 'motomart';
    const tab = state.adminTab;
    app.innerHTML = top('Panel') + `
        <div class="coord-hero"><span class="ad-ico">${ICON.shield}</span><div><b>Your coordinator panel</b><p class="small muted">Approve MotoMart posts and Pookie answers, handle members' reports and add Ride guides. Your own posts and answers go to an admin or another coordinator.</p></div></div>
        <div class="seg section scroll" role="tablist">${Object.entries(COORD_TABS).map(([k, [label]]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab" data-tab="${k}">${label}<span id="c-${k}"></span></button>`).join('')}</div>
        <div id="admin-body">${SKEL(4)}</div>`;
    actions = { tab: el => { state.adminTab = el.dataset.tab; viewAdmin(); } };
    coordCounts().then(n => Object.entries(n).forEach(([k, v]) => { const c = $('#c-' + k); if (c) c.textContent = v ? ` (${v})` : ''; if (k === 'ai') pookieBadge(v); })).catch(() => {});
    try { await COORD_TABS[tab][1](); }
    catch (e) { $('#admin-body').innerHTML = `<div class="card empty"><b>Could not load</b>${esc(e.message)}</div>`; }
}
/* which copy of the app this is, noted once a day so admins can see who is on the Play test */
const PLAY_TEST_URL = 'https://play.google.com/apps/testing/in.roninwb.twa';
async function pingCopy() {
    if (!state.me || isFam() || api.demo) return;
    const copy = !NATIVE ? 'browser' : (await nativeInfo()).channel === 'play' ? 'play' : 'apk';
    const key = Math.floor(Date.now() / 216e5) + copy;   /* every 6 hours: the come-back nudge (file 113) goes out after 48 h away */
    try { if (localStorage.getItem('rwb-seen-2') === key) return; } catch { /* ignore */ }
    let build = null; if (NATIVE) try { build = Number((await Native('App').getInfo()).build) || null; } catch { /* ignore */ }
    try { await api.appSeen(copy, build); localStorage.setItem('rwb-seen-2', key); } catch { /* try again next time */ }
}
const COPY_NAME = { play: 'Play Store', apk: 'Old APK', browser: 'Browser only', none: 'Not seen lately' };
const nudgeText = m => `Hi ${realFirst(m)}! 👋\n\nThe RWB App is now on the Google Play Store! 🎉 The app you have now won't get updates any more, so please move to the Play Store version (2 minutes):\n\n1️⃣ Uninstall the RWB app you have now (press and hold its icon → Uninstall).\n2️⃣ Install RWB from Google Play: ${PLAY_URL}\n3️⃣ Open RWB and sign in with Google as before. All your data is still there.\n\nRide safe! 🏍️`;
/* Admin: how many members use each copy, and who to nudge to the Play test */
async function appCopies() {
    const box = $('#copies'); if (!box) return;
    const rows = await api.admin.appCopies?.().catch(e => ({ err: e.message || String(e) }));
    if (!$('#copies')) return;
    if (rows?.err) { box.hidden = false; box.innerHTML = `<p class="small muted">App copies couldn't load: ${esc(rows.err)} <button class="btn sm ghost" data-act="copies-retry">Try again</button></p>`; actions['copies-retry'] = () => appCopies(); return; }
    if (rows === null || rows === undefined) { box.hidden = false; box.innerHTML = `<p class="small muted">App copies: run setup file 60 (app-copies.sql) in Supabase to see who uses the Play Store test.${window.rwbCopiesWhy ? `<br><span style="opacity:.7">Supabase says: ${esc(window.rwbCopiesWhy)}</span>` : ''} <button class="btn sm ghost" data-act="copies-retry">Check again</button></p>`; actions['copies-retry'] = () => appCopies(); return; }
    const n = k => rows.filter(r => r.copy === k).length;
    box.hidden = false;
    box.innerHTML = `<div class="cp-head"><b>App copies</b><span class="small muted">last 30 days</span></div>
        <div class="cp-grid">${['play', 'apk', 'browser', 'none'].map(k => `<button class="cp ${k}" data-act="copies" data-k="${k}"><b>${n(k)}</b><span>${COPY_NAME[k]}</span></button>`).join('')}</div>
        ${n('apk') ? `<button class="btn sm block" data-act="copies" data-k="apk" style="margin-top:8px">Move ${n('apk')} old-APK rider${n('apk') === 1 ? '' : 's'} to Google Play</button>` : ''}`;
    actions.copies = el => copiesSheet(rows, el.dataset.k);
}
function copiesSheet(rows, k) {
    const list = rows.filter(r => r.copy === k);
    openSheet(COPY_NAME[k] + ` (${list.length})`, `<p class="small muted" style="margin-bottom:10px">${k === 'play' ? 'These riders opened the Play Store copy. They count towards Google\'s 12 testers.' : k === 'apk' ? 'These riders use the APK from roninwb.in. Tap WhatsApp to send a ready message asking them to join the Play test. Add their Gmail to the tester list in Play Console when they reply.' : k === 'browser' ? 'These riders only used the app in a browser lately.' : 'App accounts that haven\'t opened the app in 30 days (or since this count started).'}</p>
        <div class="cp-list">${list.map(r => `<div class="row cp-row">${face(r, 'avatar sm')}<span class="grow"><b>${esc(r.full_name)}</b><span class="small muted">${r.seen_at ? 'seen ' + timeAgo(r.seen_at) : 'not seen yet'}${r.build ? ' · build ' + (r.build - 100) : ''}${r.copy === 'play' && r.apk_too ? ' · also has the APK' : ''}</span></span>
            ${r.phone && k !== 'play' ? `<a class="btn sm ghost" href="${waTo(r.phone, nudgeText(r))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>`).join('') || '<p class="muted">No one here.</p>'}</div>`);
}
/* Admin: when the member sheet last checked itself against the app (every 12 hours, or "Sync sheet now") */
async function syncStatus(st) {
    const row = $('#sync-row'); if (!row) return; row.hidden = false;
    st ??= await api.admin.sheetSyncStatus?.().catch(() => null); const t = $('#sync-txt'); if (!t) return;
    t.textContent = st?.last?.at ? `Member sheet synced ${timeAgo(st.last.at)}` : 'Member sheet';
}
/* Reports from members (Grievance Officer's queue): acknowledge within 24 h, resolve within 7 days, 2 h for nudity,
   sexual content, impersonation or morphed photos */
async function adminReports() {
    const rs = await api.admin.reports();
    const body = $('#admin-body'); if (!body) return;
    if (rs === null) { body.innerHTML = '<div class="card empty"><b>Reports aren\'t set up yet</b>Run setup file 55 (reports.sql) in Supabase → SQL Editor.</div>'; return; }
    const urgent = r => /nud|sexual|impersonat|fake profile|morphed/i.test(r.reason);
    const due = r => { const h = urgent(r) ? 2 : 7 * 24, left = Date.parse(r.created_at) + h * 36e5 - Date.now();
        return left <= 0 ? '<b class="warn">Overdue</b>' : left < 36e5 * 3 ? `<b class="warn">${Math.max(1, Math.round(left / 6e4))} min left</b>` : `${Math.round(left / 36e5 / (left > 48 * 36e5 ? 24 : 1))} ${left > 48 * 36e5 ? 'days' : 'h'} left`; };
    const open = rs.filter(r => r.status === 'open').sort((a, b) => urgent(b) - urgent(a)), done = rs.filter(r => r.status !== 'open');
    const card = r => `<div class="card" style="margin-bottom:10px${r.status === 'open' && urgent(r) ? ';border:2px solid var(--danger,#c0392b)' : ''}">
        <div class="row" style="justify-content:space-between;gap:8px"><b>${urgent(r) ? '🚨 ' : '🚩 '}${esc(r.reason)}</b><span class="small muted">${timeAgo(r.created_at)}</span></div>
        <p class="small" style="margin:4px 0">${r.kind === 'listing' ? 'MotoMart post' : 'Report'}${r.label ? ': <b>' + esc(r.label) + '</b>' : ''}</p>
        ${r.details ? `<p class="small" style="margin:4px 0;white-space:pre-wrap">${esc(r.details)}</p>` : ''}
        <p class="small muted">From ${esc(r.reporter_name || 'a member')}${r.status === 'open' ? ' · ' + due(r) : ` · ✅ ${esc(r.outcome || 'Handled')} (${esc(r.handled_by || '')}, ${timeAgo(r.handled_at)})`}</p>
        ${r.status === 'open' ? `<div class="btns" style="margin-top:8px">${r.kind === 'listing' && r.ref ? `<button class="btn ghost sm" data-act="rep-open" data-ref="${esc(r.ref)}">Open post</button>` : ''}<button class="btn sm" data-act="rep-done" data-id="${r.id}">Mark resolved</button></div>` : ''}</div>`;
    body.innerHTML = `<p class="small muted" style="margin-bottom:12px">Members' reports. Reply to the person within 24 hours and resolve within 7 days. 🚨 Nudity, sexual content, impersonation or morphed photos: remove within 2 hours. </p>
        <details class="card" style="margin-bottom:12px"><summary><b>📋 How to handle complaints and data breaches</b></summary><div class="small" style="margin-top:8px">
            <p><b>A report or complaint</b> (in the app, by email to ronin.warriors.bengal@gmail.com, or on WhatsApp)</p>
            <ol><li>Within <b>24 hours</b>: reply to the person ("We got your complaint and are looking into it").</li>
            <li>🚨 Nudity, sexual content, impersonation or a morphed photo of a person: remove it (delete the post, or remove the photo/nickname) within <b>2 hours</b>, then check the details.</li>
            <li>Otherwise check it against the RWB Terms. Remove the content, warn or suspend the member if needed.</li>
            <li>Within <b>7 days</b>: tell the person what you did, then tap <b>Mark resolved</b> here with a short note. Tell Sayantan (Grievance Officer) about anything serious.</li>
            <li>Police, court or government order to remove something: remove it within <b>3 hours</b> and tell the super admin. Keep the order.</li></ol>
            <p style="margin-top:8px"><b>A data breach</b> (member data leaked, an admin's phone or Google account lost or hacked, the member sheet shared by mistake, strange admin activity)</p>
            <ol><li>Stop it now: change the Google password, sign out other devices, remove the person's admin role in the app, and turn off sharing on the member sheet.</li>
            <li>Tell the super admin and Sayantan straight away. Write down what happened, when, which data and how many members.</li>
            <li>Serious cyber incidents: report to <b>CERT-In within 6 hours</b> (incident@cert-in.org.in).</li>
            <li>Tell the members affected without delay: what happened, what it means for them, and what they should do (for example, watch for scam calls).</li>
            <li>Report to the <b>Data Protection Board of India</b> as the DPDP rules require (an initial report straight away and a full report within 72 hours).</li></ol>
        </div></details>
        ${open.length ? open.map(card).join('') : '<div class="card empty"><b>No open reports</b>All clear 👍</div>'}
        ${done.length ? `<details style="margin-top:14px"><summary class="small muted">Resolved (last 60 days): ${done.length}</summary>${done.map(card).join('')}</details>` : ''}`;
    actions['rep-done'] = el => { const out = prompt('What did you do? (e.g. "Post removed", "Warned the member", "No action: not against the Terms")'); if (out === null) return;
        busy(el, async () => { await api.admin.reportDone(Number(el.dataset.id), out); toast('Resolved'); adminReports(); }); };
    actions['rep-open'] = async el => { const ls = await load.listings(true).catch(() => []); const l = ls.find(x => String(x.id) === el.dataset.ref); if (l) listingDetail(l); else toast('That post is no longer there (deleted)'); };
}
/* Every new entry (join form or app) waits here. Admins see 4 checks before approving. */
/* free sites to look up a VRN; the admin picks any one (or all three) */
const VRN_SITES = [
    ['CarInfo', 'https://www.carinfo.app/rto-vehicle-registration-detail', 'Quick lookup, no sign-in'],
    ['Motorpedia', 'https://themotorpedia.com/vahan-check', 'Vahan check: owner and RC details'],
    ['VAHAN (official, Govt. of India)', 'https://vahan.parivahan.gov.in/nrservices/', 'Know Your Vehicle Details · free, mobile OTP sign-in']];
const vrnSites = (vrn, hint = 'Mark it verified only if the owner name matches.') => `<p class="small muted" style="margin:12px 0 8px">Tap a site. <b class="vrn">${esc(vrn)}</b> is copied, so just paste it there. ${hint}</p>
    <div class="vrn-sites">${VRN_SITES.map(([n, u, d], i) => `<a class="vrn-site" href="${u}" target="_blank" rel="noopener" data-vrn="${esc(vrn)}"><span class="n">${i + 1}</span><span class="grow"><b>${esc(n)}</b><small>${esc(d)}</small></span>${ICON.out}</a>`).join('')}</div>`;
document.addEventListener('click', e => { const a = e.target.closest('a.vrn-site'); if (a) navigator.clipboard?.writeText(a.dataset.vrn).catch(() => {}); });
function vrnSheet(vrn) {
    navigator.clipboard?.writeText(vrn).catch(() => {});
    openSheet('Check VRN', vrnSites(vrn));
}
function entryCheck(r) {
    const since = r.member_since ? fmtDate(String(r.member_since).slice(0, 10)) : '';
    if (r.check_entry === 'existing') return { ok: true, t: 'Existing member', s: `Member since ${since}.${r.on_app ? ' Approving links this app account to them' : ' Approving updates their details'}.` };
    if (r.check_entry === 'returning') return { ok: false, warn: true, t: 'Returning member', s: `${r.match_status === 'left' ? 'Left' : 'Removed'}${r.match_removed_at ? ' on ' + fmtDate(String(r.match_removed_at).slice(0, 10)) : ''}. Approving restores them.` };
    if (r.check_entry === 'recent') return { ok: true, t: 'New member', s: `Joined on ${since} and filled the form again.` };
    return { ok: true, t: 'New member', s: 'Not in the member list yet.' };
}
/* The 4 checks: worked out automatically, and every one can be set by an admin (who set it is shown) */
function checksOf(r) {
    const e = entryCheck(r), c = r.checks || {}, by = k => c['by_' + k] ? ` · set by ${c['by_' + k]}` : '';
    const entry = c.entry === 'ok' ? { ok: true, t: e.t, s: 'Checked' + by('entry') }
        : c.entry === 'dup' ? { ok: false, warn: true, t: 'Possible duplicate', s: 'Flagged for a closer look' + by('entry') }
        : { ok: e.ok, warn: e.warn, t: e.t, s: e.s };
    const kind = c.ronin === 'ok' ? 'yes' : c.ronin === 'booked' ? 'booked' : c.ronin === 'no' ? 'no' : roninKind(r);
    const other = [r.answers?.[OTHER_BIKE_Q], kind === 'no' ? r.bike : ''].find(v => !notBikeAns(v)) || '';
    const needs = kind === 'no' ? joinNeeds(r) : [], needVrn = kind === 'yes' || (kind === 'no' && (r.answers?.[PLAN_Q] === P_OTHER || !!other));
    const ronin = kind === 'yes' ? { ok: true, t: 'Owns a Ronin', s: c.ronin ? 'Confirmed' + by('ronin') : `Answer: ${r.answers?.[RONIN_Q] || r.bike || '–'}` }
        : kind === 'booked' ? { ok: true, t: 'Ronin booked', s: 'Delivery pending' + by('ronin') }
        : { ok: !needs.includes('why'), warn: needs.includes('why'), t: 'Non-Ronin rider', s: (r.answers?.[PLAN_Q] === P_BUY ? 'Planning to buy a Ronin' : other ? `Rides: ${other}` : r.answers?.[PLAN_Q] === P_NONE ? 'No bike yet' : 'No Ronin yet') + by('ronin') + (needs.includes('why') ? ' · hasn\'t said why they\'d like to join' : '') };
    const vrn = !needVrn && !r.vrn_verified ? { ok: true, t: 'No VRN needed', s: kind === 'booked' ? 'They can add it in Me after delivery' : 'No bike yet' }
        : needs.includes('vrn') && !r.vrn_verified && c.vrn !== 'no' ? { ok: false, warn: true, t: 'VRN not given yet', s: 'Ask them for it (Message)' }
        : r.vrn_verified ? { ok: true, t: 'VRN verified', s: (c.vrn === 'ok' ? 'Checked' : 'Ticked') + by('vrn') }
        : c.vrn === 'no' ? { ok: false, t: 'VRN couldn\'t be verified', s: 'Marked' + by('vrn') }
        : r.vrn_known ? { ok: true, t: 'VRN verified', s: 'Verified earlier, same VRN on their record' }
        : { ok: false, unk: true, pending: true, t: 'VRN not checked yet', s: 'Tap to mark it after checking' };
    const tnc = r.tnc === true ? { ok: true, t: 'Agreed to the T&C', s: c.tnc === 'ok' ? 'Confirmed' + by('tnc') : '' }
        : r.tnc === false ? { ok: false, t: 'Did not agree to the T&C', s: c.tnc === 'no' ? 'Marked' + by('tnc') : 'From their answer' }
        : r.member_tnc === true ? { ok: true, t: 'Agreed to the T&C', s: 'When they joined RWB' }
        : { ok: false, unk: true, t: 'T&C answer not found', s: 'Tap to send them the T&C, or mark it once they agree' };
    return [{ k: 'entry', ...entry }, { k: 'ronin', ...ronin }, { k: 'vrn', ...vrn }, { k: 'tnc', ...tnc }];
}
function reqCard(r) {
    const cks = checksOf(r), all = cks.every(c => c.ok), st = r.status || 'pending';
    const ico = c => c.ok ? '✓' : c.pending ? '' : c.warn || c.unk ? '!' : '✕';
    const btns = st === 'rejected' ? `<button class="btn ghost" data-act="ask" data-id="${r.id}">💬 Message</button><button class="btn ghost" data-act="reopen" data-id="${r.id}">Move to New</button><button class="btn ghost" data-act="hold" data-id="${r.id}">On hold</button><button class="btn" data-act="approve" data-id="${r.id}">Approve</button>`
        : `<button class="btn ghost" data-act="ask" data-id="${r.id}" aria-label="Message ${esc(r.full_name)} on WhatsApp">💬 Message</button>${st === 'hold' ? `<button class="btn ghost" data-act="reopen" data-id="${r.id}">Back to New</button>` : `<button class="btn ghost" data-act="hold" data-id="${r.id}">On hold</button>`}<button class="btn ghost" data-act="reject" data-id="${r.id}">Reject</button><button class="btn" data-act="approve" data-id="${r.id}">Approve</button>`;
    return `<div class="card req-card st-${st}" data-id="${r.id}">
        <div class="row" style="gap:8px;align-items:flex-start"><div class="grow"><h3>${esc(r.full_name)} ${RONIN_TAG[roninKind(r)]}</h3>
            <p class="small muted">${r.source === 'form' ? 'Google Form' : 'RWB join form'} · ${timeAgo(r.form_ts || r.created_at)}${r.on_app ? ' · signed in' : ''}</p>
            ${st === 'hold' ? `<p class="req-note hold">⏸️ On hold${r.decided_by ? ` by ${esc(r.decided_by)}` : ''} ${r.decided_at ? timeAgo(r.decided_at) : ''}${r.hold_note ? `<b>“${esc(r.hold_note)}”</b>` : ''}</p>` : ''}
            ${st === 'rejected' ? `<p class="req-note rej">Rejected${r.decided_by ? ` by ${esc(r.decided_by)}` : ''} ${r.decided_at ? timeAgo(r.decided_at) : ''}${r.spam ? ' · <span class="badge danger-tag">Spam: can\'t apply again</span>' : ''}${r.reject_reason ? `<b>“${esc(r.reject_reason)}”</b>` : ''}</p>` : ''}
            ${st === 'pending' && r.updated_at && Date.now() - Date.parse(r.updated_at) < 3 * 864e5 ? `<span class="upd-tag">✏️ Updated ${timeAgo(r.updated_at)}</span>` : ''}</div>
            <span class="req-score ${all ? 'ok' : ''}">${cks.filter(c => c.ok).length}/4</span></div>
        ${r.answers?.[WHY_Q] ? `<div class="req-msg why"><span>🙋 Why ${esc(firstName(r))} would like to join</span><p>${esc(r.answers[WHY_Q])}</p></div>` : ''}
        ${r.answers?.[NOTE_Q] ? `<div class="req-msg"><span>💬 Message from ${esc(firstName(r))}</span><p>${esc(r.answers[NOTE_Q])}</p></div>` : ''}
        <ul class="checks">${cks.map(c => `<li class="${c.ok ? 'yes' : c.pending ? 'no pend' : c.warn || c.unk ? 'warn' : 'no'} tap-chk" data-act="chk" data-id="${r.id}" data-k="${c.k}" role="button" tabindex="0" aria-label="${esc(c.t)}: change">
            <span class="ci">${ico(c)}</span><span class="grow"><b>${esc(c.t)}</b>${c.k === 'vrn' ? `<small>${c.t === 'No VRN needed' ? '' : `<span class="vrn">${esc(r.vrn || r.member_vrn || 'No VRN given')}</span>`}${c.s ? (c.t === 'No VRN needed' ? '' : ' · ') + esc(c.s) : ''}</small>` : c.s ? `<small>${esc(c.s)}</small>` : ''}</span><span class="chk-edit" aria-hidden="true">›</span>
            ${c.k === 'vrn' && r.vrn && c.t !== 'No VRN needed' ? `<span class="vrn-tools"><button class="link-btn" data-act="copy-vrn" data-v="${esc(r.vrn)}">Copy</button><button class="link-btn" data-act="vrn-sites" data-v="${esc(r.vrn)}">Check VRN ↗</button></span>` : ''}
            ${c.k === 'vrn' && r.vrn_other ? `<small class="dup">⚠ Same VRN as ${esc(r.vrn_other)}</small>` : ''}</li>`).join('')}</ul>
        ${r.match_linked && r.on_app && r.check_entry !== 'new' ? '<p class="warn small" style="margin-bottom:10px">⚠ This number is already linked to another app account.</p>' : ''}
        ${isMinor(r.dob) ? `<p class="warn small" style="margin-bottom:10px">⛔ Under 18 (age ${ageOf(r.dob)} from the date of birth given). RWB is for riders 18 and over, so this entry can't be approved. Reject it, or check the date of birth with them if it's a typo.</p>` : ''}
        <details class="answers"><summary>All answers</summary>${r.answers && Object.keys(r.answers).length ? `<dl class="facts">${Object.entries(r.answers).map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('')}<dt>Phone link</dt><dd><a href="${waTo(r.phone)}" target="_blank" rel="noopener">WhatsApp ${esc(r.phone)}</a></dd></dl>` : `<dl class="facts">
            <dt>WhatsApp</dt><dd><a href="${waTo(r.phone)}" target="_blank" rel="noopener">${esc(r.phone)}</a></dd><dt>Email</dt><dd>${esc(r.email || '–')}</dd>
            ${r.dob ? `<dt>Birthday</dt><dd>${fmtDayMonth(r.dob)}</dd>` : ''}<dt>Bike</dt><dd>${esc(r.bike || '–')}</dd>${r.blood_group ? `<dt>Blood group</dt><dd>${esc(r.blood_group)}</dd>` : ''}
            ${r.locality ? `<dt>Locality</dt><dd>${esc(r.locality)}</dd>` : ''}${r.hideout ? `<dt>Hometown</dt><dd>${esc(r.hideout)}</dd>` : ''}
            ${r.emergency_phone ? `<dt>Emergency</dt><dd>${esc(r.emergency_phone)}</dd>` : ''}${r.alt_phone ? `<dt>Alt. mobile</dt><dd>${esc(r.alt_phone)}</dd>` : ''}</dl>`}</details>
        <div class="btns req-btns ${st === 'rejected' ? 'two' : 'four'}" style="margin-top:12px">${btns}</div></div>`;
}
/* age from a date of birth (YYYY-MM-DD); RWB is 18+ (Terms, Privacy Policy and the DPDP Act's rules for children) */
function ageOf(dob) {
    const d = String(dob || '').slice(0, 10).split('-').map(Number); if (d.length < 3 || !d[0] || d[0] < 1910) return null;
    const n = new Date(); let a = n.getFullYear() - d[0]; if (n.getMonth() + 1 < d[1] || (n.getMonth() + 1 === d[1] && n.getDate() < d[2])) a--; return a;
}
const isMinor = dob => { const a = ageOf(dob); return a !== null && a < 18; };
/* Tap a check: choose how it should count */
function checkSheet(r, k) {
    const c = r.checks || {}, cur = k === 'vrn' ? (r.vrn_verified ? 'ok' : c.vrn === 'no' ? 'no' : 'auto') : k === 'tnc' ? (c.tnc || 'auto') : (c[k] || 'auto');
    const e = entryCheck(r);
    const OPTS = {
        entry: { title: 'New or existing member', opts: [['auto', `Automatic: ${e.t}`, e.s], ['ok', '✓ Checked, looks fine', 'You checked who they are'], ['dup', '⚠ Possible duplicate', 'Already registered under another number or name']] },
        ronin: { title: 'Ronin', opts: [['auto', 'From their answer', `“${r.answers?.[RONIN_Q] || r.bike || 'No answer'}”`], ['ok', '✓ Owns a Ronin', 'Confirmed by you'], ['booked', '✓ Ronin booked', 'Delivery pending'], ['no', '✓ Non-Ronin rider', 'Doesn\'t own one. Welcome too']] },
        vrn: { title: 'VRN verified', opts: [['ok', '✓ Verified', 'Checked with Check VRN, the RC, or with the rider'], ['no', '✕ Couldn\'t verify', 'The number or the owner didn\'t match'], ['auto', 'Not checked yet', r.vrn_known ? 'Same VRN as on their member record (counts as verified)' : '']] },
        tnc: { title: 'Agreed to the T&C', opts: [['auto', 'From their answer', r.tnc == null && !(c.tnc_orig ?? null) ? 'No answer on record' : ''], ['ok', '✓ Agreed', 'For example, they replied “I agree” on WhatsApp'], ['no', '✕ Doesn\'t agree', '']] }
    }[k];
    openSheet(OPTS.title, `<p class="small muted" style="margin-bottom:10px">${esc(r.full_name)} · choose how this check counts.</p>
        <div class="chk-opts">${OPTS.opts.map(([v, t, sub]) => `<button type="button" class="chk-opt${v === cur ? ' on' : ''}" data-v="${v}"><b>${esc(t)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>
        ${k === 'vrn' && r.vrn ? `<div class="btns" style="margin-top:12px"><button class="btn ghost" data-x="copy">Copy ${esc(r.vrn)}</button></div>${vrnSites(r.vrn)}` : ''}
        ${k === 'tnc' ? `<button class="btn wa block" data-x="tnc-send" style="margin-top:12px">Send them the T&C on WhatsApp</button>` : ''}`, body => {
        body.querySelectorAll('.chk-opt').forEach(b => b.onclick = () => busy(b, async () => { await api.admin.setCheck(r.id, k, b.dataset.v); closeSheet(); toast('Saved'); adminRequests(); }));
        const cp = body.querySelector('[data-x=copy]'); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(r.vrn); toast('VRN copied'); } catch { toast(r.vrn); } };
        const ts = body.querySelector('[data-x=tnc-send]'); if (ts) ts.onclick = () => { tellOnWhatsApp(`Message ${firstName(r)}`, r.phone, waMsg('ask', { ...r, asks: ['Agree to the RWB Terms & Conditions'] })); };
    });
}
/* Ready-made WhatsApp messages; the admin can edit them before sending (free: sent from the admin's own WhatsApp) */
/* Where to get the app. Inside the Play Store app (and once RWB is public on Play) only the Play Store link is ever shown:
   Google rejects apps that point people to an APK outside Play ("Device and Network Abuse", Nov 2026). */
let PLAY_APP = false;
const getLink = () => PLAY_APP || PLAY_LIVE ? PLAY_URL : 'https://roninwb.in/get';
const playOnly = () => PLAY_APP || PLAY_LIVE;
function waMsg(kind, x = {}) {
    const first = realFirst(x), me = firstOf(state.me?.full_name) || 'RWB';
    /* one place for every rider, whether they joined in the app, on the website or on the old Google Form */
    const joinLink = `roninwb.in/join and continue with Google using ${x.email ? x.email : 'the email you joined with'}`;
    const T = {
        welcome: `Hi ${first}! 🎉\n\nWelcome to Ronin Warriors of Bengal! We'll add you to our official RWB WhatsApp group within 24 hours.\n\nUntil then, download the RWB App: ${getLink()}\nSign in with Google using ${x.email ? `the same email you joined with (${x.email})` : 'the same email you used on the RWB join form'}. Your details are already there.\n\nAnd check out our socials:\n${[['📸', 'Instagram'], ['👍', 'Facebook']].map(([i, n]) => `${i} ${n}: ${FOLLOW.find(f => f[0] === n)?.[1]}`).join('\n')}\n\nExplore. Evolve. Inspire. 🏍️\n– ${me}, RWB`,
        existing: `Hi Warrior ${first}! 👋\n\nYou're already in our RWB WhatsApp group, so nothing to worry about. Your RWB App account is ready: just open the app and explore.\n\n📍 Track: live location on rides, SOS to the RWB team\n🔧 Service: records, bills and next-service reminders\n⛽ Mileage: your real km/l and fuel spends\n🛒 MotoMart: buy and sell used riding gear\n📘 Guides: maintenance help and tested gear\n📅 Events: rides, RSVPs and shared expenses\n🗓️ Calendar: events plus renewal, service and parts due dates, with reminders\n🏍️ RWB: members and leaderboards\n🤖 Pookie: our AI for any bike question\n\nPlease also update your details in the Me tab (you can set your bike model and add up to 3 bikes).\n\n${getLink()}\nExplore. Evolve. Inspire.\n– ${me}, RWB`,
        returning: `Hi ${first}! 🎉\n\nWelcome back to Ronin Warriors of Bengal! We'll add you to our official RWB WhatsApp group within 24 hours.\n\nUntil then, download the RWB App: ${getLink()}\nSign in with Google using ${x.email ? `the same email you joined with (${x.email})` : 'the same email you used on the RWB join form'}.\n\nAnd check out our socials:\n${[['📸', 'Instagram'], ['👍', 'Facebook']].map(([i, n]) => `${i} ${n}: ${FOLLOW.find(f => f[0] === n)?.[1]}`).join('\n')}\n\nExplore. Evolve. Inspire. 🏍️\n– ${me}, RWB`,
        group: `Hi ${first}! 👋\n\nWe'll add you to the official RWB WhatsApp group within 24 hours. See you on the road! 🏍️\n– ${me}, RWB`,
        rejected: `Hi ${first},\n\nThank you for your interest in Ronin Warriors of Bengal. We're sorry, we couldn't approve your registration this time${x.reason ? `: ${x.reason.replace(/[.\s]+$/, '')}.` : '.'}\n\nIf things change, you can apply again: open ${joinLink}. If you think this is a mistake, just reply here.\n\nRide safe! 🙏\n– ${me}, RWB`,
        fam_reject: `Hi ${first}! 👋\n\nThanks for registering with Ronin Warriors of Bengal. Your form came to us as a new RWB member, but you're family of an RWB rider, so *RWB FAM* is the right place for you. It's free, and you'll see your rider's live location on rides, their bike and RWB events.\n\n1️⃣ Ask your rider for their RWB FAM invite code (in their app: Home → FAM)\n2️⃣ Open the RWB App: ${getLink()}\n3️⃣ Tap Continue with Google${x.email ? ` (${x.email})` : ''}\n4️⃣ Tap the big *Join RWB FAM* button and type the code\n\n🎥 Watch how (48 s): ${FAM_VIDEO}\n\nAny questions? Just reply here.\n– ${me}, RWB`,
        hold: `Hi ${first}! 👋\n\nThanks for your interest in Ronin Warriors of Bengal. Your join request is on hold for now${x.note ? `: ${x.note.replace(/[.\s]+$/, '')}.` : '.'}\n\nTo see your request or update your answers, open ${joinLink}. Any questions? Just reply here.\n– ${me}, RWB`,
        change_ok: `Hi ${first}! ✅ Your ${x.what || 'profile'} update in the RWB App is approved. Thanks for keeping your details up to date.\n– ${me}, RWB`,
        change_no: `Hi ${first}, we couldn't approve your ${x.what || 'profile'} update in the RWB App${x.reason ? `: ${x.reason.replace(/[.\s]+$/, '')}.` : '.'} Just reply here if you'd like help with it. 🙏\n– ${me}, RWB`,
        ask: `Hi ${first}! 👋\n\nThanks for registering with Ronin Warriors of Bengal. Before we approve you, could you please help us with:\n${(x.asks || []).map(a => '• ' + a).join('\n') || '• '}\n${(x.asks || []).some(a => /terms/i.test(a)) ? `\n📜 RWB Terms & Conditions: ${TNC_URL}\nIf you agree, just reply “I agree” here.\n` : ''}\nTo update your answers, open ${joinLink}. Or just reply here.\n\nThank you!\n– ${me}, RWB`,
        invite: `Hi ${first}! 👋\n\nRWB now has its own free app for members: service records and reminders, a calendar that reminds you of renewals and service dates, mileage tracker, MotoMart for used gear, events, guides and more.\n\n📲 Get it here: ${getLink()}\nSign in with Google using the email you gave on the RWB join form. Don't remember it? The app will help: on the “No Account Found” screen, enter your WhatsApp number and VRN.${playOnly() ? `\n\n🎥 iPhone: ${INSTALL_IPHONE}` : `\n\n🎥 How to install:\nAndroid: ${INSTALL_ANDROID}\niPhone: ${INSTALL_IPHONE}`}\n\nExplore. Evolve. Inspire.\n– ${me}, RWB`,
        sticker: `Hi ${first}! 👋\n\nIf you haven't got your RWB sticker yet, you can collect it at our next meet-up or ride. 🏍️\n\nIf you already have one, kindly update it in the RWB App → Me → More from RWB: https://roninwb.in/app/#me\n\nThank you!\n– ${me}, RWB`,
        comeback: `Hi ${first}! 👋\n\nIt's ${me} from Ronin Warriors of Bengal. We miss you on the road! If you'd like to come back to RWB, just reply here or fill the join form again at roninwb.in.\n\nRide safe! 🏍️`,
        remind: `Hi ${first}! 👋\n\nA quick one from the RWB team: please complete your RWB profile.${x.rules ? `\n\n📜 Please read and agree to the RWB Terms & Conditions: ${TNC_URL}\nAgree in the app (Me → Terms & Conditions → Read & agree), or just reply “I agree” here.` : ''}${x.missing?.length ? `\n\nMissing: ${x.missing.join(', ')}.` : ''}\n\nIt takes a minute in the RWB App: ${getLink()} → Me.${x.on_app ? '' : ' Sign in with Google using the email you gave on the join form.'}\n\nThank you! Explore. Evolve. Inspire.\n– ${me}, RWB`
    };
    return T[kind];
}
const INSTALL_ANDROID = 'https://roninwb.in/app/videos/track.mp4', INSTALL_IPHONE = 'https://roninwb.in/app/videos/install-iphone.mp4';
/* Send a message to the RWB WhatsApp group: with the saved group link it's copied and the group opens (paste it);
   otherwise WhatsApp's share screen opens with the message ready (long lists use the phone's share sheet). */
async function toGroup(text) {
    const link = state.settings?.wa_group_link;
    if (link) {
        try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
        toast('Message copied. Paste it in the RWB group.');
        setTimeout(() => openWA(link), 600);
        return;
    }
    if (text.length > 1800 && navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    openWA(waShare(text));
}
function tellOnWhatsApp(title, phone, text, done) {
    openSheet(title, `<p class="small muted" style="margin-bottom:8px">Sent from your own WhatsApp. Change anything you like first.</p>
        <textarea id="wa-text" rows="12" style="font-size:.9rem;line-height:1.45">${esc(text)}</textarea>
        <button class="btn wa block" data-x="send" style="margin-top:10px">Send on WhatsApp</button>
        <button class="btn ghost block" data-x="skip" style="margin-top:8px">Not now</button>`, body => {
        body.querySelector('[data-x=send]').onclick = () => { openWA(waTo(phone, body.querySelector('#wa-text').value)); closeSheet(); done?.(true); };
        body.querySelector('[data-x=skip]').onclick = () => { closeSheet(); done?.(false); };
    });
}
const azSort = l => [...l].sort((a, b) => String(a.full_name || '').trim().localeCompare(String(b.full_name || '').trim(), 'en', { sensitivity: 'base' }));
const CHANGE_TXT = { name: 'Name', phone: 'WhatsApp No.', email: 'Email', vrn: 'Main bike (VRN)', bike: 'New bike', tnc: 'Terms & Conditions' };
function changeCard(c) {
    const isVrn = c.kind === 'vrn' || c.kind === 'bike';
    return `<div class="card req-card change-card" data-cid="${c.id}">
        <div class="row" style="gap:8px;align-items:flex-start"><div class="grow"><h3>${esc(c.full_name)}</h3><p class="small muted">Change request · ${timeAgo(c.created_at)}</p></div><span class="badge orange">${esc(CHANGE_TXT[c.kind])}${c.slot ? ' ' + c.slot : ''}</span></div>
        ${c.kind === 'tnc' ? '<p class="warn" style="margin:12px 0">They no longer agree to the RWB Terms & Conditions. If they\'re leaving, use <b>Remove from RWB</b> on their profile.</p>'
            : `<div class="chg"><span class="old">${esc(c.old_value || (c.kind === 'bike' ? 'No bike in this slot' : '–'))}</span><span class="arr">→</span><span class="new">${esc(c.new_value)}${c.new_model ? ` · ${esc(c.new_model)}` : ''}</span></div>`}
        ${isVrn ? `<ul class="checks"><li class="${c.vrn_verified ? 'yes' : 'no'}"><label class="vrn-tick"><input type="checkbox" data-act="chg-vrn" data-cid="${c.id}"${c.vrn_verified ? ' checked' : ''}><span class="ci">${c.vrn_verified ? '✓' : '✕'}</span>
            <span class="grow"><b>VRN verified</b><small><span class="vrn">${esc(c.new_value)}</span> · tick once you've checked it</small></span></label>
            <span class="vrn-tools"><button class="link-btn" data-act="copy-vrn" data-v="${esc(c.new_value)}">Copy</button><button class="link-btn" data-act="vrn-sites" data-v="${esc(c.new_value)}">Check VRN ↗</button></span>
            ${c.vrn_other ? `<small class="dup">⚠ Same VRN as ${esc(c.vrn_other)}</small>` : ''}</li></ul>` : ''}
        <div class="btns req-btns" style="margin-top:12px"><button class="btn ghost" data-act="chg-msg" data-cid="${c.id}">💬 Message</button><button class="btn ghost" data-act="chg-no" data-cid="${c.id}">${c.kind === 'tnc' ? 'Dismiss' : 'Reject'}</button><button class="btn" data-act="chg-ok" data-cid="${c.id}">${c.kind === 'tnc' ? 'Record it' : 'Approve'}</button></div></div>`;
}
/* ---------- Duplicates in the RWB contact sheet: found every 10 minutes, never removed without an admin ---------- */
const phoneTxt = p => String(p || '').replace(/^(\d{5})(\d{5})$/, '$1 $2');
function dupeCard(g) {
    const phones = new Set(g.entries.map(e => e.phone));
    const head = g.kind === 'vrn' ? `Same VRN <b class="vrn">${esc(g.value)}</b> on ${phones.size} numbers` : `Same WhatsApp number <b>${esc(phoneTxt(g.value))}</b>`;
    return `<section class="card dupe" data-key="${esc(g.key)}">
        <p class="dupe-h"><span class="dupe-ico">${g.kind === 'vrn' ? '🏍️' : '📱'}</span><span class="grow">${head}</span></p>
        <div class="dupe-list">${g.entries.map(e => `<div class="dupe-e${e.best ? '' : ' rm'}" data-id="${esc(e.id)}">
            <div class="dupe-who"><b>${esc(e.name || 'No name')}</b>${e.best ? '<span class="badge ok">Suggested to keep</span>' : ''}
                <span class="small muted">Row ${e.row} · ${esc(phoneTxt(e.phone))}${e.vrn ? ` · <span class="vrn">${esc(e.vrn)}</span>` : ''}</span>
                <span class="small muted">${e.joined ? 'Sent ' + esc(e.joined) : ''}${e.email ? ` · ${esc(e.email)}` : ''}</span>
                <span class="dupe-tags">${e.status ? `<span class="badge">${esc(e.status)}</span>` : ''}${e.on_app ? '<span class="badge ok">On the app</span>' : ''}${e.tnc ? '<span class="badge">T&amp;C ✓</span>' : ''}<span class="badge">${e.filled} answers</span>${e.added === 'RWB App' ? '<span class="badge">Added by the app</span>' : ''}</span></div>
            <div class="seg dupe-pick" role="group" aria-label="Keep or remove"><button data-act="dupe-pick" data-v="keep" aria-pressed="${!!e.best}">Keep</button><button data-act="dupe-pick" data-v="rm" aria-pressed="${!e.best}">Remove</button></div>
        </div>`).join('')}</div>
        <div class="btns"><button class="btn" data-act="dupe-go">Apply</button><button class="btn ghost" data-act="dupe-skip">Not a duplicate</button></div>
    </section>`;
}
async function adminDupes() {
    const list = state.dupes = await api.admin.dupes();
    const c = $('#dupe-count'); if (c) c.textContent = list.length ? ` (${list.length})` : '';
    $('#admin-body').innerHTML = list.length ? `<p class="small muted" style="margin-bottom:10px">The same rider twice in the RWB contact sheet: the same WhatsApp number, or the same VRN on different numbers. Nothing is removed until you choose. Pick <b>Keep</b> or <b>Remove</b> for each entry, then Apply.</p>
        <div class="list">${list.map(dupeCard).join('')}</div>`
        : '<div class="card empty"><b>No duplicates</b>The sheet is checked every 10 minutes. If the same rider shows up twice (same WhatsApp number, or the same VRN on different numbers), you decide here which entry stays.</div>';
    const groupOf = el => list.find(g => g.key === el.closest('.dupe').dataset.key);
    Object.assign(actions, {
        'dupe-pick': b => { const row = b.closest('.dupe-e'); row.classList.toggle('rm', b.dataset.v === 'rm'); row.querySelectorAll('[data-act=dupe-pick]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); },
        'dupe-go': async b => {
            const g = groupOf(b), card = b.closest('.dupe');
            const rm = [...card.querySelectorAll('.dupe-e.rm')].map(x => g.entries.find(e => e.id === x.dataset.id));
            if (!rm.length) return toast('Mark at least one entry Remove, or tap Not a duplicate', true);
            if (rm.length === g.entries.length) return toast('Keep at least one entry', true);
            const keepPhones = new Set(g.entries.filter(e => !rm.includes(e)).map(e => e.phone));
            const lines = rm.map(e => keepPhones.has(e.phone) || e.member !== 'active'
                ? `• ${e.name} (row ${e.row}): the row moves to the "Older entries" tab`
                : `• ${e.name} (${phoneTxt(e.phone)}): removed from RWB${e.on_app ? ', and their app account is deleted' : ''}. You can restore them from Members → Left / removed`);
            if (!await confirmBox(`Remove ${rm.length === 1 ? 'this entry' : 'these entries'}?\n\n${lines.join('\n')}`)) return;
            busy(b, async () => { await api.admin.resolveDupe(g.key, rm.map(e => e.id)); state.adminMembers = null; state.dir = null; toast('Done. The sheet updates in a few seconds'); await adminDupes(); });
        },
        'dupe-skip': async b => { const g = groupOf(b); if (await confirmBox('Keep all of these entries? This group won\'t be shown again.')) busy(b, async () => { await api.admin.resolveDupe(g.key, [], true); toast('Marked as not a duplicate'); await adminDupes(); }); }
    });
}
/* ---------- WhatsApp check: an admin pastes the RWB WhatsApp group's member list (names and numbers, as WhatsApp shows them)
   and the app compares it with RWB members on the phone. Nothing is added or removed by itself; admins act from the lists.
   WhatsApp shows numbers for people the admin hasn't saved and the saved name for the rest, so names are matched too. ---------- */
const WA_SKIP = /^(group admin|admin|online|typing.*|(click|tap) here for group info|view all.*|search.*|\d+ (members?|participants?).*|add (members?|participants?).*|invite.*link.*|exit group|report group|community.*|.*last seen.*|hey there!? i am using whatsapp\.?|available|busy|at work|in a meeting|urgent calls only|members?|participants?|group info|media.*|starred messages|disappearing messages.*|encryption.*|mute notifications)$/i;
const waKey = s => String(s || '').toLowerCase().replace(/ronin warriors? of bengal|\brwb\b|\bronin\b/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
const ph10 = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d.length > 10 && !d.startsWith('91') ? d : d.slice(-10); };
function waParse(text) {
    const phones = new Set(), names = new Set(); let me = false;
    String(text || '').split(/[\n,;]+/).forEach(raw => {
        let t = raw.replace(/[​-‏‪-‮⁦-⁩]/g, '').replace(/^[~\s•·*-]+/, '').trim();
        if (!t) return;
        const num = t.match(/\+?\d[\d\s().-]{8,}\d/);
        if (num) { const d = ph10(num[0]); if (d.length >= 10) phones.add(d); t = t.replace(num[0], '').replace(/^[~\s•·*:-]+|[~\s•·*:-]+$/g, '').trim(); if (!t) return; }
        if (/^you$/i.test(t)) { me = true; return; }
        if (WA_SKIP.test(t) || t.length > 40 || t.split(/\s+/).length > 5 || !/[a-zঀ-৿]/i.test(t)) return;
        names.add(t);
    });
    return { phones: [...phones], names: [...names], me };
}
function waCompare(all, paste) {
    const byPhone = new Map(), byName = new Map();
    const add = (map, k, m) => { if (!k) return; const l = map.get(k) || []; if (!l.includes(m)) l.push(m); map.set(k, l); };
    for (const m of all) {
        add(byPhone, ph10(m.phone), m);
        for (const n of [m.full_name, m.nickname, m.nick_old]) {
            const k = waKey(n), w = k.split(' ');
            add(byName, k, m); if (w.length > 2) add(byName, w[0] + ' ' + w[w.length - 1], m);
        }
        add(byName, '1:' + waKey(firstOf(m.full_name)), m);
    }
    const pick = l => { const live = (l || []).filter(m => !isGone(m)); return live.length ? live : (l || []); };
    const hit = new Map(), strangers = [], unsure = [], unknownNames = [];
    for (const p of paste.phones) { const l = pick(byPhone.get(p)); if (l.length) l.forEach(m => hit.set(m.id, 'number')); else strangers.push(p); }
    for (const n of paste.names) {
        const k = waKey(n), w = k.split(' ');
        let l = pick(byName.get(k)); if (!l.length && w.length > 1) l = pick(byName.get(w[0] + ' ' + w[w.length - 1]));
        if (!l.length && w.length === 1) l = pick(byName.get('1:' + k));
        if (l.length === 1) { if (!hit.has(l[0].id)) hit.set(l[0].id, 'name'); }
        else if (l.length > 1) unsure.push({ name: n, who: l });
        else unknownNames.push(n);
    }
    const meM = paste.me && all.find(m => m.user_id && m.user_id === state.me?.user_id); if (meM) hit.set(meM.id, 'you');
    const live = all.filter(m => !isGone(m));
    return {
        hit, strangers, unsure, unknownNames,
        appOut: azSort(live.filter(m => m.user_id && !hit.has(m.id))),
        sheetOut: azSort(live.filter(m => !m.user_id && !hit.has(m.id))),
        noApp: azSort(live.filter(m => !m.user_id && hit.has(m.id))),
        goneIn: azSort(all.filter(m => isGone(m) && hit.has(m.id))),
        matched: live.filter(m => hit.has(m.id)).length, live: live.length
    };
}
/* The RWB WhatsApp group step after approving / restoring (add) or removing (remove) someone. WhatsApp lets no app add or
   remove group members, so "now" does the most WhatsApp allows: add = send them the group link (they ask to join, an
   admin lets them in: "Approve new participants" is on in the group); remove = copy their number and open the group.
   "Later" keeps it on the shared list in Admin → WhatsApp (wa_todo, file 96). opts.welcome = the approval message kind. */
function waGroupSheet(m, action, opts = {}) {
    const add = action === 'add', link = state.settings?.wa_group_link, first = realFirst(m), welcome = opts.welcome;
    const done = () => (m.id ? api.admin.waTodoDone(m.id).catch(() => {}) : Promise.resolve()).then(() => opts.after?.());
    openSheet(add ? `Add ${first} to the RWB WhatsApp group` : `Remove ${first} from the RWB WhatsApp group`, `
        <div class="card row" style="gap:10px;margin-bottom:12px">${face(m, 'avatar sm')}<div class="grow"><div class="who">${esc(m.full_name)}</div><div class="meta">${esc(phoneTxt(ph10(m.phone)))}</div></div></div>
                <p class="small muted" style="margin-bottom:12px">${add ? `Add now copies ${esc(first)}'s number so you can add them in the group (group info → Add member → paste), then lets them know. No message carries the group link.` : 'Remove now copies their number and opens the group: tap the group name → 🔍 → paste → Remove.'}</p>
        <button class="btn wa block" data-x="now">${add ? 'Add now' : 'Remove now'}</button>
        <button class="btn ghost block" data-x="later" style="margin-top:8px">${add ? 'Add later' : 'Remove later'}</button>
        <button class="link-btn block" data-x="skip" style="margin:12px auto 0">${add ? 'Already in the group' : 'Not in the group'}</button>`, body => {
        body.querySelector('[data-x=now]').onclick = async () => {
            if (add) {
                /* no message ever carries the group link (Bodhi, Nov 28 2026): copy their number, the admin adds them */
                const num = '+91 ' + phoneTxt(ph10(m.phone));
                try { await navigator.clipboard.writeText(num); toast(`${num} copied. Add them in the RWB group`); } catch { toast(num); }
                done(); return tellOnWhatsApp(`Let ${first} know`, m.phone, waMsg(welcome || 'group', m));
            }
            const num = '+91 ' + phoneTxt(ph10(m.phone));
            try { await navigator.clipboard.writeText(num); toast(`${num} copied`); } catch { toast(num); }
            closeSheet(); done();
            if (link) setTimeout(() => openWA(link), 600); else toast('Open the RWB group in WhatsApp and remove them');
        };
        body.querySelector('[data-x=later]').onclick = e => busy(e.target, async () => {
            if (!m.id) { toast('Couldn\'t save it for later. Find them in Admin → WhatsApp → check', true); return; }
            await api.admin.waTodoAdd(m.id, action); toast('Saved in Admin → WhatsApp'); opts.after?.();
            if (welcome) tellOnWhatsApp(`Let ${first} know`, m.phone, waMsg(welcome, m)); else closeSheet();
        });
        body.querySelector('[data-x=skip]').onclick = () => { done(); if (welcome) tellOnWhatsApp(`Let ${first} know`, m.phone, waMsg(welcome, m)); else closeSheet(); };
    });
}
/* run in WhatsApp Web's console (Ctrl+Shift+J) with the group open: copies every member's number (Bodhi tested it, Nov 27 2026) */
const WA_COPY_CODE = "(()=>{try{const C=require('WAWebCollections');let L=null;try{L=require('WAWebApiContact')}catch(e){}const ch=C.Chat.getActive(),g=ch&&(ch.groupMetadata||C.GroupMetadata.get(ch.id));if(!g)return console.log('Open the RWB group first');const out=[];let nameOnly=0;g.participants.getModelsArray().forEach(p=>{let id=p.id;if(id.server==='lid'&&L&&L.getPhoneNumber){const pn=L.getPhoneNumber(id);if(pn)id=pn}if(id.server==='lid'){const c=C.Contact.get(p.id);out.push('~ '+((c&&(c.name||c.pushname))||'unknown'));nameOnly++}else out.push('+'+id.user)});copy(out.join('\\n'));console.log('Copied '+out.length+' members ('+nameOnly+' without a number)')}catch(e){console.log('Did not work: '+e.message)}})()";
async function adminWhatsApp() {
    state.adminMembers ??= await api.admin.members();
    const all = state.adminMembers;
    state.waPaste ??= '';
    const todo = await api.admin.waTodo().catch(() => []);
    const c = $('#wa-count'); if (c) c.textContent = todo.length ? ` (${todo.length})` : '';
    const tRow = t => `<div class="card row wa-todo" style="gap:10px;align-items:center"><div class="grow" style="min-width:0"><div class="who">${esc(t.full_name || '')} <span class="badge ${t.action === 'add' ? 'ok' : 'gone-tag removed'}">${t.action === 'add' ? 'Add' : 'Remove'}</span></div>
        <div class="meta">${esc(phoneTxt(ph10(t.phone)))}${t.added_by ? ` · by ${esc(t.added_by)}` : ''} · ${timeAgo(t.created_at)}</div></div>
        <button class="btn sm wa" data-act="wa-do" data-id="${t.member_id}">${t.action === 'add' ? 'Add now' : 'Remove now'}</button><button class="btn sm ghost" data-act="wa-done" data-id="${t.member_id}" aria-label="Done">✓</button></div>`;
    $('#admin-body').innerHTML = `${todo.length ? `<h2 class="group-title">To do in the WhatsApp group (${todo.length})</h2><div class="list" style="margin-bottom:18px">${todo.map(tRow).join('')}</div>` : ''}
        <h2 class="group-title">Check the group against RWB</h2><details class="howto"${state.waPaste ? '' : ' open'}><summary>How to copy the group list</summary>
        <ol class="small"><li>On a computer, open <b>web.whatsapp.com</b> and this app (<b>roninwb.in/app</b> → Admin → WhatsApp) in two tabs.</li>
            <li>Tap <b>Copy code</b> below.</li>
            <li>In WhatsApp Web, open the RWB group, press <b>Ctrl + Shift + J</b>, paste (Ctrl+V) and press Enter. First time only: type <b>allow pasting</b> and Enter, then paste again.</li>
            <li>It says <b>“Copied 604 members”</b>. Come back here, paste into the box and tap <b>Check</b>.</li></ol>
        <button class="btn ghost block" data-act="wa-code" style="margin-bottom:12px">Copy code</button>
        <p class="small muted">It only reads the member list on your screen; nothing is changed or sent. Numbers match exactly. Nothing changes in RWB by itself: you decide what to do with each list.</p></details>
        <textarea id="wa-paste" rows="6" placeholder="Paste the WhatsApp group's member list here" style="margin-top:12px;font-size:.88rem">${esc(state.waPaste)}</textarea>
        <div class="row" style="gap:8px;margin:8px 0 14px"><button class="btn grow" data-act="wa-check">Check</button><button class="btn ghost" data-act="wa-clear">Clear</button></div>
        <div id="wa-out"></div>`;
    const out = $('#wa-out');
    const row = (m, extra = '') => `<div class="row" style="gap:8px;align-items:center"><button class="card tap row member-row grow" data-act="member" data-id="${m.id}" style="min-width:0">${face(m, 'avatar sm')}
        <div class="grow"><div class="who">${esc(m.full_name)} ${roleBadge(m)}${isGone(m) ? ` <span class="badge gone-tag ${m.status}">${GONE_TXT[m.status]}</span>` : ''}</div>
        <div class="meta">${esc([phoneTxt(m.phone), m.vrn, m.locality].filter(Boolean).join(' · '))}${state.waRes?.hit.get(m.id) === 'name' ? ' · <i>matched by name</i>' : ''}</div></div>${m.user_id ? '<span class="badge ok">On app</span>' : ''}</button>${extra}</div>`;
    const box = (title, n, lead, body, open) => `<details class="howto" style="margin-bottom:10px"${open && n ? ' open' : ''}><summary>${title} (${n})</summary>${n ? `<p class="small muted">${lead}</p><div class="list" style="margin-bottom:12px">${body}</div>` : '<p class="small muted">Nobody.</p>'}</details>`;
    const draw = () => {
        const r = state.waRes; if (!r) { out.innerHTML = ''; return; }
        const low = r.matched < r.live * 0.4;
        out.innerHTML = `<div class="stats" style="margin-bottom:12px"><div class="stat"><b>${r.matched}</b><span>In the WhatsApp Group</span></div><div class="stat ${r.appOut.length ? 'accent' : ''}"><b>${r.appOut.length}</b><span>On the RWB App, not in the WhatsApp Group</span></div><div class="stat"><b>${r.strangers.length + r.unknownNames.length}</b><span>Not in the RWB App member list</span></div></div>
            ${low ? `<p class="warn" style="margin-bottom:12px">Only ${r.matched} of ${r.live} RWB App members were found in the WhatsApp Group list you pasted. Was the whole list copied? Check before acting on the lists below.</p>` : ''}
            ${box('On the RWB App, not in the WhatsApp Group', r.appOut.length, 'They use the RWB App but aren\'t in the WhatsApp Group. Tap a name to open their RWB App profile: if they\'ve left RWB, remove them there; if not, add them to the WhatsApp Group.', r.appOut.map(m => row(m)).join(''), true)}
            ${box('Removed from the RWB App, still in the WhatsApp Group', r.goneIn.length, 'They\'re marked Left / removed in the RWB App but are still in the WhatsApp Group. Remove them from the WhatsApp Group, or restore them in the RWB App.', r.goneIn.map(m => row(m)).join(''), true)}
            ${box('In the WhatsApp Group, not in the RWB App member list', r.strangers.length + r.unknownNames.length, 'These numbers are in the WhatsApp Group but don\'t belong to any RWB App member. Tap Chat to ask who they are, or ask them to join RWB through the RWB App.',
                r.strangers.map(p => `<div class="card row" style="gap:8px;align-items:center"><div class="grow"><div class="who">${esc(phoneTxt(p))}</div><div class="meta">Not an RWB App member</div></div><a class="btn sm ghost" href="${waTo(p)}" target="_blank" rel="noopener">Chat</a></div>`).join('')
                + r.unknownNames.map(n => `<div class="card row"><div class="grow"><div class="who">${esc(n)}</div><div class="meta">No number shown; no RWB App member has this name</div></div></div>`).join(''), true)}
            ${r.unsure.length ? box('Names that fit more than one RWB App member', r.unsure.length, 'This name matches several RWB App members, so it wasn\'t counted. Check these by hand.', r.unsure.map(u => `<div class="card"><div class="who">${esc(u.name)}</div><div class="meta">Could be ${esc(u.who.map(m => m.full_name).join(', '))}</div></div>`).join(''), false) : ''}
            ${box('In the WhatsApp Group, not using the RWB App yet', r.noApp.length, 'RWB members who are in the WhatsApp Group but haven\'t signed in to the RWB App. Tap Invite to send them the RWB App link from your WhatsApp.', r.noApp.map(m => row(m, `<button class="btn sm ghost" data-act="wa-inv" data-id="${m.id}">Invite</button>`)).join(''), false)}
            ${box('Not in the WhatsApp Group and not using the RWB App', r.sheetOut.length, 'On the RWB member list, but neither in the WhatsApp Group nor signed in to the RWB App.', r.sheetOut.map(m => row(m)).join(''), false)}`;
    };
    draw();
    Object.assign(actions, {
        'wa-check': () => {
            state.waPaste = $('#wa-paste').value;
            const p = waParse(state.waPaste);
            if (!p.phones.length && !p.names.length) return toast('Paste the group\'s member list first', true);
            state.waRes = waCompare(all, p); draw();
            out.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        'wa-code': async b => { try { await navigator.clipboard.writeText(WA_COPY_CODE); toast('Code copied. Paste it in WhatsApp Web (Ctrl+Shift+J)'); b.textContent = 'Copied ✓'; } catch { openSheet('Copy this code', `<textarea rows="8" readonly style="font:12px monospace">${esc(WA_COPY_CODE)}</textarea>`); } },
        'wa-clear': () => { state.waPaste = ''; state.waRes = null; $('#wa-paste').value = ''; draw(); },
        'wa-inv': b => { const m = all.find(x => String(x.id) === b.dataset.id); if (m) tellOnWhatsApp(`Invite ${realFirst(m)}`, m.phone, waMsg('invite', m)); },
        member: el => memberSheet(all.find(m => String(m.id) === el.dataset.id)),
        'wa-do': b => { const t = todo.find(x => String(x.member_id) === b.dataset.id); if (t) waGroupSheet({ ...t, id: t.member_id }, t.action, { after: adminWhatsApp }); },
        'wa-done': b => busy(b, async () => { await api.admin.waTodoDone(Number(b.dataset.id)); toast('Done'); await adminWhatsApp(); })
    });
}
async function adminRequests() {
    /* the approval list shows first; the follow-ups (they need every member) fill in under it when they arrive */
    const later = Promise.all([api.admin.incomplete().catch(() => null), state.adminMembers ? Promise.resolve(state.adminMembers) : api.admin.members().then(m => (state.adminMembers = m)).catch(() => [])]);
    state.joinView ||= 'pending';
    const view = state.joinView;
    const [jl, chg] = await Promise.all([api.admin.joinList(view), view === 'pending' ? api.admin.changes().catch(() => []) : Promise.resolve([])]);
    const reqs = jl.list || [], cnt = jl.counts || {};
    const seg = `<div class="seg join-seg" role="tablist" aria-label="Join requests">${[['pending', 'New'], ['hold', 'On hold'], ['rejected', 'Rejected']].map(([k, t]) => `<button role="tab" aria-selected="${view === k}" data-act="jview" data-v="${k}">${t}${cnt[k] ? ` (${cnt[k]})` : ''}</button>`).join('')}</div>`;
    const lead = { pending: 'New join requests. Check the 4 points, then approve and add them to the WhatsApp group. Non-Ronin riders are welcome too.', hold: 'Paused requests. The rider sees your note in the app and can update their answers; an update brings them back to New.', rejected: 'Rejected in the last 60 days. The rider sees the reason and can apply again, unless marked as spam.' }[view];
    const digest = () => `🛡️ RWB App: ${reqs.length + chg.length} waiting for approval\n${reqs.length ? `\nNew entries (${reqs.length}):\n${azSort(reqs).slice(0, 15).map(r => `• ${r.full_name} (${r.source === 'form' ? 'form' : 'app'})`).join('\n')}` : ''}${chg.length ? `\n\nProfile changes (${chg.length}):\n${azSort(chg).slice(0, 15).map(c => `• ${c.full_name}: ${CHANGE_TXT[c.kind]}`).join('\n')}` : ''}\n\nOpen: roninwb.in/app → Home → Admin`;
    $('#admin-body').innerHTML = seg + (view === 'pending' && (reqs.length || chg.length) ? `<button class="btn ghost block share-admins" data-act="digest">📣 Share this list to the admin WhatsApp group</button>` : '') + (reqs.length || chg.length ? `${reqs.length ? `<p class="small muted" style="margin-bottom:10px">${lead}</p>
        <div class="list">${reqs.map(reqCard).join('')}</div>` : ''}
        ${chg.length ? `<h2 class="group-title" style="margin-top:${reqs.length ? 22 : 0}px">Changes to approve</h2><p class="small muted" style="margin-bottom:10px">Members changed an important detail in their profile.</p><div class="list">${chg.map(changeCard).join('')}</div>` : ''}`
        : `<div class="card empty"><b>${view === 'pending' ? 'All clear' : 'Nobody here'}</b>${view === 'pending' ? 'Nothing waiting for approval.' : view === 'hold' ? 'No requests on hold.' : 'No rejected requests in the last 60 days.'}</div>`) + (view === 'pending' ? '<div id="fu-box"></div>' : '');
    const byCid = id => chg.find(c => c.id === Number(id));
    const fuBox = $('#fu-box');
    later.then(([inc, all]) => { if (!inc || !fuBox?.isConnected) return; fuBox.outerHTML = followUps(inc, all); bindFollowUps(inc, all); }).catch(() => {});
    Object.assign(actions, {
        digest: () => openWA(waShare(digest())),
        'chg-msg': b => { const c = byCid(b.dataset.cid); tellOnWhatsApp(`Message ${firstName(c)}`, c.phone, `Hi ${realFirst(c)}! 👋 About your ${CHANGE_TXT[c.kind].toLowerCase()} update in the RWB App: \n\n– ${realFirst(state.me)}, RWB`); },
        'chg-ok': async b => { const c = byCid(b.dataset.cid); if ((c.kind === 'vrn' || c.kind === 'bike') && !c.vrn_verified && !await confirmBox('The VRN isn\'t ticked as verified. Approve anyway?')) return;
            busy(b, async () => { await api.admin.decideChange(c.id, true); state.adminMembers = null; state.dir = null; toast(c.kind === 'tnc' ? 'Recorded' : 'Change approved'); await viewAdmin();
                if (c.kind !== 'tnc') tellOnWhatsApp(`Let ${firstName(c)} know`, c.phone, waMsg('change_ok', { ...c, what: CHANGE_TXT[c.kind].toLowerCase() })); }); },
        'chg-no': b => { const c = byCid(b.dataset.cid); reasonSheet(`Reject ${firstName(c)}'s change`, ['Could not verify the VRN', 'Please message an admin', 'Not allowed'], async reason => { await api.admin.decideChange(c.id, false, reason); toast(c.kind === 'tnc' ? 'Dismissed' : 'Change rejected'); await viewAdmin();
            if (c.kind !== 'tnc') tellOnWhatsApp(`Let ${firstName(c)} know`, c.phone, waMsg('change_no', { ...c, reason, what: CHANGE_TXT[c.kind].toLowerCase() })); }); }
    });
    $('#admin-body').querySelectorAll('[data-act=chg-vrn]').forEach(cb => cb.onchange = async () => {
        try { await api.admin.setChangeVrn(Number(cb.dataset.cid), cb.checked); await adminRequests(); toast(cb.checked ? 'VRN marked as verified' : 'VRN unmarked'); }
        catch (e) { cb.checked = !cb.checked; toast(e.message, true); }
    });
    const byId = id => reqs.find(r => r.id === Number(id));
    Object.assign(actions, {
        'vrn-sites': b => vrnSheet(b.dataset.v),
        'copy-vrn': async b => { try { await navigator.clipboard.writeText(b.dataset.v); toast('VRN copied'); } catch { toast(b.dataset.v); } },
        approve: async b => {
            const r = byId(b.dataset.id), miss = checksOf(r).filter(c => !c.ok).map(c => c.t);
            if (miss.length && !await confirmBox(`Not all 4 checks are green:\n• ${miss.join('\n• ')}\n\nApprove ${r.full_name} anyway?`)) return;
            busy(b, async () => {
                await api.admin.approve(r.id); state.adminMembers = null; state.dir = null; toast(`${r.full_name} approved`); await viewAdmin();
                const kind = r.check_entry === 'existing' || r.check_entry === 'recent' ? 'existing' : r.check_entry === 'returning' ? 'returning' : 'welcome';
                if (kind === 'existing') return tellOnWhatsApp(`Let ${firstName(r)} know`, r.phone, waMsg(kind, r));
                const mid = r.member_id || (await api.admin.members().then(all => { state.adminMembers = all; return all.find(m => !isGone(m) && r.email && m.email && m.email.toLowerCase() === r.email.toLowerCase()) || all.find(m => !isGone(m) && ph10(m.phone) === ph10(r.phone)); }).catch(() => null))?.id;
                waGroupSheet({ ...r, id: mid }, 'add', { welcome: kind });
            });
        },
        reject: b => rejectSheet(byId(b.dataset.id)),
        hold: b => holdSheet(byId(b.dataset.id)),
        reopen: async b => { const r = byId(b.dataset.id); if (await confirmBox(`Move ${r.full_name} back to New?${r.spam ? ' They will be able to apply again.' : ''}`)) busy(b, async () => { await api.admin.reopen(r.id); toast('Moved back to New'); state.joinView = 'pending'; await adminRequests(); }); },
        jview: el => { state.joinView = el.dataset.v; adminRequests(); },
        ask: b => askSheet(byId(b.dataset.id)),
        chk: el => checkSheet(byId(el.dataset.id), el.dataset.k)
    });
    /* keep the list fresh while it's open: people may update their details after a message */
    clearInterval(state.apprTimer);
    state.apprTimer = setInterval(() => { if (location.hash.startsWith('#admin') && state.adminTab === 'requests' && state.joinView === 'pending' && document.visibilityState === 'visible' && !$('dialog#sheet[open]')) adminRequests(); else if (!location.hash.startsWith('#admin')) clearInterval(state.apprTimer); }, 30000);
}
/* Follow-ups: Terms & Conditions, missing details, not on the app, and people who left — with a view filter */
const FU_VIEWS = { app: 'On the app', all: 'Members', gone: 'Left / removed' };
function followUps(inc, all) {
    state.fuView ||= 'all';
    return `<h2 class="group-title" style="margin-top:24px">Follow-ups</h2>
        <div class="seg fu-seg" role="tablist" aria-label="Follow-up view">${Object.entries(FU_VIEWS).map(([k, v]) => `<button role="tab" aria-selected="${state.fuView === k}" data-act="fu-view" data-v="${k}">${v}</button>`).join('')}</div>
        <div id="fu-body"></div>`;
}
function bindFollowUps(inc, all) {
    const gone = (all || []).filter(isGone), notApp = (all || []).filter(m => !isGone(m) && !m.user_id), notAppAll = notApp;
    /* "Have you received RWB sticker?" answered with anything but a yes */
    const stickerQ = m => Object.keys(m.form_answers || {}).find(q => /sticker/i.test(q) && /receiv|got/i.test(q) && !/willing/i.test(q));
    const noSticker = (all || []).filter(m => { if (isGone(m)) return false; const q = stickerQ(m); return q && !/^\s*(yes|yeah|yep|done|got|received|already|ha+n?)\b/i.test(ansText(m.form_answers[q])); });
    const rowHtml = (m, kind) => `<div class="fu-row" data-mid="${m.id}"><div class="grow"><b>${esc(m.full_name)}</b>${m.on_app || m.user_id ? ' <span class="badge ok">On the app</span>' : ''}
            ${kind === 'gone' ? `<div class="small muted">${esc(GONE_TXT?.[m.status] || 'Left')}${m.removed_at ? ' · ' + fmtDate(String(m.removed_at).slice(0, 10)) : ''}</div>` : kind === 'notapp' ? `<div class="small muted">${esc([m.vrn, m.locality].filter(Boolean).join(' · ') || 'Not on the app yet')}</div>` : kind === 'sticker' ? `<div class="small muted">Answered: “${esc(ansText(m.form_answers[stickerQ(m)]))}”${m.locality ? ' · ' + esc(m.locality) : ''}</div>`
                : `<div class="fu-miss">${m.missing.map(x => `<span>${esc(x === 'rules' ? 'T&C' : x)}</span>`).join('')}</div>`}${m.reminded_at ? `<small class="muted">Reminded ${timeAgo(m.reminded_at)}</small>` : ''}</div>
        <div class="fu-btns"><button class="btn sm wa" data-act="fu-wa" data-kind="${kind}" data-mid="${m.id}">WhatsApp</button>${kind === 'todo' && m.missing.includes('rules') ? `<button class="btn sm ghost" data-act="fu-agree" data-mid="${m.id}">Agreed</button>` : ''}</div></div>`;
    const block = (id, title, sub, list, kind) => `<details class="fu card section" id="${id}"${list.length && list.length < 6 ? ' open' : ''}><summary><b>${title}</b> <span class="badge ${list.length ? 'orange' : ''}">${list.length}</span><span class="small muted">${sub}</span></summary>
        ${list.length ? `<input class="search" type="search" placeholder="Search name" data-fu="${id}" style="margin:10px 0"><div class="fu-list"></div><button class="btn ghost block" data-more="${id}" hidden>Show more</button>` : '<p class="small muted" style="margin-top:8px">Nobody here.</p>'}</details>`;
    const draw = () => {
        const v = state.fuView, onApp = m => m.on_app;
        const scope = v === 'app' ? inc.filter(onApp) : inc;
        const tnc = scope.filter(m => m.missing.includes('rules')), other = scope.filter(m => !m.missing.includes('rules'));
        const lists = v === 'gone' ? [['fu-gone', 'Left / removed', 'Say hello, or invite them back.', gone, 'gone']]
            : [['fu-rules', 'Not agreed to the T&C', 'No “read carefully” answer on record, or they said no. Tap Agreed if they confirmed to you.', tnc, 'todo'],
               ['fu-other', 'Missing details', 'Emergency contact, blood group, birthday, VRN, locality or permanent hideout.', other, 'todo'],
               ['fu-sticker', 'RWB sticker not received', 'Tell them where to collect it, or to update the app if they already have one.', v === 'app' ? noSticker.filter(m => m.user_id) : noSticker, 'sticker'],
               ...(v === 'all' ? [['fu-notapp', 'Not on the app', 'Send them the app link with the Android and iPhone install videos.', notApp, 'notapp']] : [])];
        $('#fu-body').innerHTML = `<p class="small muted" style="margin:10px 0">${v === 'gone' ? 'Members who left or were removed.' : 'Members on the app get an in-app reminder every Sunday. For everyone else, tap WhatsApp to send a ready-made reminder.'}</p>
            ${lists.map(([id, t, sub, list, kind]) => block(id, t, sub, list, kind)).join('')}
            ${(v === 'gone' ? gone.length : tnc.length + other.length + (v === 'all' ? notApp.length : 0) + (v === 'app' ? noSticker.filter(m => m.user_id) : noSticker).length) ? `<button class="btn block section" data-act="fu-share">📣 Share ${FU_VIEWS[v] === 'Members' ? 'all' : `“${FU_VIEWS[v]}”`} follow-ups to the RWB group</button>` : ''}
            ${v !== 'gone' ? `<button class="btn ghost block" data-act="fu-remind" style="margin-top:8px">🔔 Send in-app reminders now (members on the app)</button>` : ''}
            <details class="fu card section"><summary><b>RWB WhatsApp group link</b><span class="small muted">Optional. Admins only: opens the group in one tap. It's never sent to riders.</span></summary>
                <form id="grp" style="margin-top:10px"><input name="link" type="url" placeholder="https://chat.whatsapp.com/…" value="${esc(state.settings?.wa_group_link || '')}">
                <p class="small muted" style="margin:6px 0 10px">In WhatsApp: open the RWB group → tap its name → Invite via link → Copy link. Only admins can see it in the app.</p>
                <button class="btn block">Save link</button></form></details>`;
        lists.forEach(([id, , , list, kind]) => {
            const box = $('#' + id); if (!box || !list.length) return;
            let lim = 25, q = '';
            const paint = () => { const hits = list.filter(m => !q || m.full_name.toLowerCase().includes(q)); box.querySelector('.fu-list').innerHTML = hits.slice(0, lim).map(m => rowHtml(m, kind)).join('') || '<p class="small muted">No one matches.</p>'; box.querySelector('[data-more]').hidden = hits.length <= lim; };
            box.querySelector('[data-fu]').oninput = e => { q = e.target.value.trim().toLowerCase(); lim = 25; paint(); };
            box.querySelector('[data-more]').onclick = () => { lim += 50; paint(); };
            paint();
        });
        $('#grp').onsubmit = e => { e.preventDefault(); busy(e.submitter, async () => { const v = await api.admin.setSetting('wa_group_link', e.target.link.value); state.settings = { ...(state.settings || {}), wa_group_link: v || null }; toast(v ? 'Group link saved' : 'Group link removed'); }); };
    };
    draw();
    const byMid = id => inc.find(m => m.id === Number(id)) || (all || []).find(m => m.id === Number(id));
    /* what the selected tab shows: On the app → only app users; Members → everyone; Left / removed → only them */
    const inTab = () => {
        const v = state.fuView, scope = v === 'app' ? inc.filter(m => m.on_app) : v === 'gone' ? [] : inc;
        return { tnc: scope.filter(m => m.missing.includes('rules')), other: scope.filter(m => !m.missing.includes('rules')), app: v === 'all' ? notAppAll : [], gone: v === 'gone' ? gone : [], sticker: v === 'gone' ? [] : v === 'app' ? noSticker.filter(m => m.user_id) : noSticker };
    };
    const shareAll = (pick = { tnc: true, other: true, app: true, gone: true, sticker: true }) => {
        const t = inTab(), tnc = pick.tnc ? t.tnc : [], other = pick.other ? t.other : [], notApp = pick.app ? t.app : [], left = pick.gone ? t.gone : [], sticker = pick.sticker ? t.sticker : [];
        const firstNames = l => groupLabels(l).map(r => `• ${r.label}`).join('\n');
        if (state.fuView === 'gone') return `🏍️ *We miss these warriors!* 🧡\n\n${firstNames(left)}\n\nIf you're in touch with them, let them know they're always welcome back. They can rejoin with the join form at roninwb.in or the RWB App: ${getLink()}\n\nExplore. Evolve. Inspire.`;
        return `🏍️ *RWB App: a quick to-do for some of our warriors* 🙏\n`
            + (tnc.length ? `\n📜 *Please respond to the RWB Terms & Conditions in the app*\nOpen it directly: https://roninwb.in/app/#terms\n(or RWB App → Me → Terms & Conditions → Read & agree)\n${firstNames(tnc)}\n` : '')
            + (other.length ? `\n✍️ *Please add your missing details* (RWB App → Me → Edit)\n${groupLabels(other).map(({ m, label }) => `• ${label}: ${m.missing.join(', ')}`).join('\n')}\n` : '')
            + (sticker.length ? `\n🏷️ *RWB sticker not received yet?*\nCollect it at our next meet-up or ride. Already got one? Update it in the RWB App → Me → More from RWB: https://roninwb.in/app/#me\n${firstNames(sticker)}\n` : '')
            + (notApp.length ? `\n📲 *Not on the RWB App yet?* Get it: ${getLink()}\nSign in with the email you gave on the join form.${playOnly() ? '' : `\nAndroid guide: ${INSTALL_ANDROID}`}\niPhone guide: ${INSTALL_IPHONE}\n${firstNames(notApp)}\n` : '')
            + (notApp.length ? '' : `\n📲 Don't have the RWB App yet? Get it on Google Play: ${getLink()}\n`)
            + `\nThank you! Explore. Evolve. Inspire.`;
    };
    Object.assign(actions, {
        'fu-view': el => { state.fuView = el.dataset.v; document.querySelectorAll('.fu-seg [role=tab]').forEach(t => t.setAttribute('aria-selected', t === el)); draw(); },
        'fu-wa': b => {
            const m = byMid(b.dataset.mid), kind = b.dataset.kind;
            const text = kind === 'sticker' ? waMsg('sticker', m) : kind === 'notapp' ? waMsg('invite', m) : kind === 'gone' ? waMsg('comeback', m) : waMsg('remind', { ...m, rules: m.missing.includes('rules'), missing: m.missing.filter(x => x !== 'rules') });
            openWA(waTo(m.phone, text));
            if (kind === 'todo' || kind === 'notapp') { api.admin.markReminded(m.id).catch(() => {}); m.reminded_at = new Date().toISOString(); }
        },
        'fu-agree': async b => { const m = byMid(b.dataset.mid); if (await confirmBox(`Record that ${m.full_name} agreed to the RWB Terms & Conditions?`)) busy(b, async () => { await api.admin.setTnc(m.id, true); toast('Recorded'); adminRequests(); }); },
        'fu-share': () => {
            const t = inTab(), v = state.fuView, n = { tnc: t.tnc.length, other: t.other.length, app: t.app.length, gone: t.gone.length, sticker: t.sticker.length };
            const opt = (k, label) => v === 'app' && k === 'app' ? '' : `<label class="share-pick"><input type="checkbox" name="${k}"${n[k] ? ' checked' : ' disabled'}> <span class="grow">${label}</span><span class="badge ${n[k] ? 'orange' : ''}">${n[k]}</span></label>`;
            openSheet('Share follow-ups to the RWB group', `<p class="small muted" style="margin-bottom:8px">Only names from the <b>${FU_VIEWS[v]}</b> tab, one per line, A–Z.${v === 'gone' ? '' : ' Choose what to include:'}</p>
                <form id="sp" class="group" style="margin-bottom:10px">${v === 'gone' ? opt('gone', '👋 Left / removed members') : opt('tnc', '📜 Respond to the Terms & Conditions in the app') + opt('other', '✍️ Missing details') + opt('sticker', '🏷️ RWB sticker not received') + opt('app', '📲 Not on the app (with Android & iPhone install videos)')}</form>
                <textarea id="wa-text" rows="12" style="font-size:.85rem;line-height:1.45"></textarea>
                <button class="btn wa block" data-x="send" style="margin-top:10px">${state.settings?.wa_group_link ? 'Copy & open the RWB group' : 'Send in the RWB group'}</button>`, body => {
                const f = body.querySelector('#sp'), ta = body.querySelector('#wa-text');
                const upd = () => { ta.value = shareAll({ tnc: !!f.tnc?.checked, other: !!f.other?.checked, app: !!f.app?.checked, gone: !!f.gone?.checked, sticker: !!f.sticker?.checked }); };
                f.onchange = upd; upd();
                body.querySelector('[data-x=send]').onclick = () => { const t = ta.value.trim(); closeSheet(); toGroup(t); };
            });
        },
        'fu-remind': b => busy(b, async () => { const n = await api.admin.remindIncomplete(); toast(n ? `Reminder sent to ${n} member${n > 1 ? 's' : ''} on the app` : 'Everyone on the app was reminded in the last week'); adminRequests(); })
    });
}
/* Ask the applicant for something before deciding (they can update their details; the card refreshes by itself) */
function askSheet(r) {
    const ASKS = ['Confirm your bike\'s VRN (registration number)', 'Share a photo of your RC', 'Confirm that you own a TVS Ronin', 'Agree to the RWB Terms & Conditions', 'Add an emergency contact number', 'Check your WhatsApp number', 'Tell us why you\'d like to join RWB (do you know someone in RWB, or is it a special request?)'];
    const needs = joinNeeds(r), vrnAsk = (roninKind(r) === 'yes' || needs.includes('vrn') || (roninKind(r) === 'no' && joinRides(r))) && !(r.vrn_verified || r.vrn_known);
    const pre = [vrnAsk && ASKS[0], !(r.tnc === true || r.member_tnc === true) && ASKS[3], !r.emergency_phone && ASKS[4], needs.includes('why') && ASKS[6]].filter(Boolean);
    openSheet(`Message ${firstName(r)}`, `<p class="small muted" style="margin-bottom:8px">Pick what you need from them. When they update their details, this card refreshes by itself.</p>
        <div class="chips" id="ask-chips" style="margin-bottom:10px">${ASKS.map(a => `<button type="button" class="chip" aria-pressed="${pre.includes(a)}" data-a="${esc(a)}">${esc(a)}</button>`).join('')}</div>
        <textarea id="wa-text" rows="11" style="font-size:.9rem;line-height:1.45"></textarea>
        <button class="btn wa block" data-x="send" style="margin-top:10px">Send on WhatsApp</button>`, body => {
        const ta = body.querySelector('#wa-text');
        const draw = () => { ta.value = waMsg('ask', { ...r, asks: [...body.querySelectorAll('#ask-chips [aria-pressed=true]')].map(c => c.dataset.a) }); };
        body.querySelectorAll('#ask-chips .chip').forEach(c => c.onclick = () => { c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true'); draw(); });
        draw();
        body.querySelector('[data-x=send]').onclick = () => { openWA(waTo(r.phone, ta.value)); closeSheet(); };
    });
}
function reasonSheet(title, quick, done) {
    openSheet(title, `<form id="rs"><div class="chips" style="margin-bottom:10px">${quick.map(q => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        <label>Reason (optional, the member sees it in their profile)<textarea name="reason" rows="2" maxlength="200"></textarea></label><button class="btn danger block">Reject</button></form>`, body => {
        body.querySelectorAll('[data-q]').forEach(c => c.onclick = () => { body.querySelector('[name=reason]').value = c.dataset.q; });
        body.querySelector('#rs').onsubmit = e => { e.preventDefault(); const reason = e.target.reason.value.trim(); busy(e.submitter, async () => { closeSheet(); await new Promise(r => setTimeout(r, 50)); await done(reason); }); };
    });
}
/* "Intended FAM member": a rider's family member filled the RWB join form instead of joining RWB FAM.
   The rider sees this reason with a Join RWB FAM button; the WhatsApp message carries the how-to video. */
const FAM_REJECT = 'You are family of an RWB rider: please join RWB FAM with your rider\'s invite code';
const isFamReject = t => /join RWB FAM/i.test(t || '');
const FAM_VIDEO = 'https://roninwb.in/app/videos/fam-invite.mp4';
const famVideo = () => gdPlayer([{ id: 'b-fam-invite', builtin: true, cat: 'app', kind: 'video', title: 'Invite your family', description: 'Add family to RWB FAM, and how they join', url: 'videos/fam-invite.mp4', thumb_url: 'videos/fam-invite.jpg', duration_s: 48, uploader: 'RWB' }], 0);
function rejectSheet(r) {
    const quick = ['VRN could not be verified', 'Duplicate entry', 'Did not agree to the T&C', 'Details look fake'];
    openSheet('Reject ' + firstName(r), `<form id="rj"><p class="small muted" style="margin-bottom:10px">They see the reason in the app${r.source === 'form' ? ', and their entry is deleted from the sheet' : ''}. They can apply again unless you mark it as spam. Not sure yet? Use <b>On hold</b> instead.</p>
        <div class="chips" style="margin-bottom:10px">${quick.map(q => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}<button type="button" class="chip" data-q="${esc(FAM_REJECT)}">👨‍👩‍👧 Intended FAM member</button></div>
        <label>Reason (the rider sees this)<textarea name="reason" rows="2" maxlength="200"></textarea></label>
        <label class="check-row"><input type="checkbox" name="spam"> <span><b>Spam or fake</b><small class="muted"> They can't send a new request. You can undo it from Rejected.</small></span></label>
        <button class="btn danger block">Reject</button></form>`, body => {
        body.querySelectorAll('[data-q]').forEach(c => c.onclick = () => { body.querySelector('[name=reason]').value = c.dataset.q; if (c.dataset.q === FAM_REJECT) body.querySelector('[name=spam]').checked = false; });
        body.querySelector('#rj').onsubmit = e => { e.preventDefault(); const reason = e.target.reason.value.trim(), spam = e.target.spam.checked; busy(e.submitter, async () => { await api.admin.reject(r.id, reason, spam); closeSheet(); toast(spam ? 'Rejected as spam' : 'Rejected'); await viewAdmin(); if (!spam) tellOnWhatsApp(`Let ${firstName(r)} know`, r.phone, waMsg(isFamReject(reason) ? 'fam_reject' : 'rejected', { ...r, reason })); }); };
    });
}
/* On hold: not yes, not no. The rider sees the note in the app (and gets a notification) and can update their answers */
function holdSheet(r) {
    const quick = ['We\'ll call you soon to say hello', 'Waiting for your Ronin delivery. Add the VRN when you get it', 'Please send a photo of your RC on WhatsApp', 'Please check your details and send them again'];
    openSheet('Put ' + firstName(r) + ' on hold', `<form id="hd"><p class="small muted" style="margin-bottom:10px">They see your note when they open roninwb.in/join or the RWB app${r.on_app ? ' (and get a notification)' : ''}. You can also send it on WhatsApp next. When they update their answers, the request comes back to New.</p>
        <div class="chips" style="margin-bottom:10px">${quick.map(q => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        <label>Note for the rider<textarea name="note" rows="2" maxlength="300"></textarea></label>
        <button class="btn block">Put on hold</button></form>`, body => {
        body.querySelectorAll('[data-q]').forEach(c => c.onclick = () => { body.querySelector('[name=note]').value = c.dataset.q; });
        body.querySelector('#hd').onsubmit = e => { e.preventDefault(); const note = e.target.note.value.trim(); busy(e.submitter, async () => { await api.admin.hold(r.id, note); closeSheet(); toast('On hold'); await viewAdmin(); tellOnWhatsApp(`Let ${firstName(r)} know`, r.phone, waMsg('hold', { ...r, note })); }); };
    });
}
async function adminMembers() {
    state.adminMembers ??= await api.admin.members();
    const all = state.adminMembers;
    state.famAll ??= await api.adminFamList().catch(() => []);
    const famOf = id => state.famAll.filter(f => f.member?.id === id);
    const nNew = all.filter(isNewMember).length, nGone = all.filter(isGone).length;
    const live = all.filter(m => !isGone(m)), nApp = live.filter(m => m.user_id).length;
    const F = { all: 'Everyone', new: `New${nNew ? ` (${nNew})` : ''}`, app: `On app (${nApp})`, noapp: `Not on app (${live.length - nApp})`, admins: 'RWB team', gone: `Left / removed${nGone ? ` (${nGone})` : ''}` };
    state.memberFilter ||= 'all'; state.memberSort ||= 'team';
    const SORTS = { team: 'Team, A–Z', new: 'Newest first', old: 'Oldest first' };
    $('#admin-body').innerHTML = `<div class="chips" style="margin-bottom:10px">${Object.entries(F).map(([k, v]) => `<button class="chip" data-act="mf" data-f="${k}" aria-pressed="${state.memberFilter === k}">${v}</button>`).join('')}<button class="chip fam-chip" data-act="fam-all">👨‍👩‍👧 RWB FAM${state.famAll?.length ? ` (${state.famAll.length})` : ''}</button></div>
    ${state.memberFilter === 'admins' ? `<p class="small muted" style="margin-bottom:10px">Tap a person to ${state.me.role === 'superadmin' ? 'make them an admin or a coordinator' : 'make them a coordinator'} or change their role. Coordinators can approve MotoMart posts.</p>` : ''}${state.memberFilter === 'gone' ? '<p class="small muted" style="margin-bottom:10px">Members who left or were removed, newest first. Their app account and data are deleted; this record stays so you know who left and when. Tap someone to <b>restore</b> them.</p>' : ''}${state.memberFilter === 'new' ? '<p class="small muted" style="margin-bottom:10px">Joined in the last 7 days, through the join form or the app. Add them to the RWB WhatsApp group; the <b>New Member</b> tag goes away after 7 days.</p>' : ''}
    <div class="row" style="gap:8px;margin-bottom:12px"><input class="search" type="search" id="mq" placeholder="Search name, number, bike no. or place" value="${esc(state.adminSearch)}" aria-label="Search members" style="margin:0;flex:1">
        <select id="msort" aria-label="Sort" style="width:auto;flex:none;max-width:40%">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${state.memberSort === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
        <button class="btn sm ghost mp-toggle" id="mpick" aria-pressed="${!!state.memberPick}">${state.memberPick ? 'Done' : 'Select'}</button></div>
    <p class="small muted" id="mcount" style="margin:-4px 0 10px"></p><div class="list${state.memberPick ? ' picking' : ''}" id="ml"></div><button class="btn ghost block section" id="more" hidden>Show more</button>
    ${state.memberPick ? '<div class="mp-bar" id="mp-bar"></div>' : ''}`;
    let limit = 50, shown = [];
    const sel = state.memberSel ??= new Set();
    const draw = () => {
        const q = state.adminSearch.trim().toLowerCase(), qd = q.replace(/\D/g, '');
        const gone = state.memberFilter === 'gone';
        const picked = all.filter(m => gone ? isGone(m) : !isGone(m) && (state.memberFilter === 'app' ? m.user_id : state.memberFilter === 'noapp' ? !m.user_id : state.memberFilter === 'admins' ? isTeam(m) : state.memberFilter === 'new' ? isNewMember(m) : true));
        const jt = m => Date.parse(m.joined_at || m.created_at || 0) || 0;
        const sort = (state.memberFilter === 'new' || gone) && state.memberSort === 'team' ? 'new' : state.memberSort;
        const gt = m => Date.parse(m.removed_at || 0) || 0;
        const pool = gone ? [...picked].sort((a, b) => sort === 'old' ? gt(a) - gt(b) : gt(b) - gt(a)) : sort === 'new' ? [...picked].sort((a, b) => jt(b) - jt(a)) : sort === 'old' ? [...picked].sort((a, b) => jt(a) - jt(b)) : teamFirst(picked);
        const hits = pool.filter(m => !q || m.full_name.toLowerCase().includes(q) || (m.nickname || '').toLowerCase().includes(q) || (qd.length >= 3 && (m.phone || '').includes(qd)) || (vrnKey(q).length >= 2 && [m.vrn, ...(m.member_bikes || []).map(b => b.vrn)].some(v => vrnKey(v).includes(vrnKey(q)))) || (m.locality || '').toLowerCase().includes(q) || (m.hideout || '').toLowerCase().includes(q));
        $('#mcount').textContent = `${hits.length} ${state.memberFilter === 'app' ? 'on the app' : state.memberFilter === 'noapp' ? 'not on the app yet' : state.memberFilter === 'admins' ? 'in the RWB team' : state.memberFilter === 'new' ? 'new in the last 7 days' : gone ? 'left or removed' : 'member' + (hits.length === 1 ? '' : 's')}`;
        shown = hits;
        const pick = m => state.memberPick ? ` data-act="mpick" aria-pressed="${sel.has(m.id)}"` : ' data-act="member"', chk = state.memberPick ? '<span class="mp-chk" aria-hidden="true"></span>' : '';
        $('#ml').innerHTML = hits.slice(0, limit).map(m => isGone(m) ? `<button class="card tap row member-row gone-row"${pick(m)} data-id="${m.id}">${chk}${face(m, 'avatar sm')}
            <div class="grow"><div class="who">${esc(m.full_name)} <span class="badge gone-tag ${m.status}">${GONE_TXT[m.status]}</span></div>
            <div class="meta">${GONE_TXT[m.status]} ${m.removed_at ? fmtDate(String(m.removed_at).slice(0, 10)) : ''}${m.removed_by ? ` · by ${esc(m.removed_by)}` : ''}${m.removed_note ? ` · “${esc(m.removed_note)}”` : ''} · ${esc(m.phone || '')}</div></div></button>`
            : `<button class="card tap row member-row"${pick(m)} data-id="${m.id}">${chk}${lvFace(m, 'avatar sm')}
            <div class="grow"><div class="who">${esc(m.full_name)} ${lvTag(m)} ${roleBadge(m)}${RONIN_TAG[roninKind(m)]}${isNewMember(m) ? ' <span class="badge new-tag">New Member</span>' : ''}</div>
            <div class="meta">${sort !== 'team' || isNewMember(m) ? `<span class="joined">Joined ${fmtDate(String(m.joined_at || m.created_at).slice(0, 10))}</span> · ` : ''}${m.avg_kmpl ? `<b class="kmpl-tag">${kmplTxt(m.avg_kmpl)}</b> · ` : ''}${esc([m.phone, m.vrn, m.locality].filter(Boolean).join(' · '))}</div></div>
            ${famOf(m.id).length ? `<span class="badge fam-badge" title="RWB FAM">👨‍👩‍👧 ${famOf(m.id).length}</span>` : ''}${m.user_id ? '<span class="badge ok">On app</span>' : ''}</button>`).join('') || '<div class="card empty">No one matches.</div>';
        $('#more').hidden = hits.length <= limit;
        drawBar();
    };
    /* bulk actions (Dec 2026, Bodhi): Select → tick members → act on all of them at once */
    const drawBar = () => { const bar = $('#mp-bar'); if (!bar) return;
        const gone = state.memberFilter === 'gone', n = sel.size, allOn = shown.length && shown.every(m => sel.has(m.id));
        bar.innerHTML = `<div class="mp-top"><b>${n}</b><span>selected</span><button class="mp-all" data-act="mp-all">${allOn ? 'Clear' : `Select all ${shown.length}`}</button></div>
            <div class="mp-acts">${gone ? `<button data-act="mp-do" data-k="restore"${n ? '' : ' disabled'}>Restore</button>`
                : `<button data-act="mp-do" data-k="level"${n ? '' : ' disabled'}>Warrior Level</button><button data-act="mp-do" data-k="role"${n ? '' : ' disabled'}>Role</button><button data-act="mp-do" data-k="vrn"${n ? '' : ' disabled'}>Verify VRN</button><button data-act="mp-do" data-k="copy"${n ? '' : ' disabled'}>Copy numbers</button><button class="danger" data-act="mp-do" data-k="remove"${n ? '' : ' disabled'}>Remove</button>`}</div>`; };
    $('#mpick').onclick = () => { state.memberPick = !state.memberPick; sel.clear(); adminMembers(); };
    actions.mpick = el => { const id = Number(el.dataset.id); sel.has(id) ? sel.delete(id) : sel.add(id); el.setAttribute('aria-pressed', sel.has(id)); drawBar(); };
    actions['mp-all'] = () => { const allOn = shown.every(m => sel.has(m.id)); shown.forEach(m => allOn ? sel.delete(m.id) : sel.add(m.id)); draw(); };
    actions['mp-do'] = el => bulkMembers(el.dataset.k, all.filter(m => sel.has(m.id)), () => { sel.clear(); state.memberPick = false; state.adminMembers = null; state.dir = null; state.board = null; adminMembers(); });
    $('#mq').oninput = e => { state.adminSearch = e.target.value; limit = 50; draw(); };
    $('#more').onclick = () => { limit += 100; draw(); };
    draw();
    actions.member = el => memberSheet(all.find(m => String(m.id) === el.dataset.id));
    actions.mf = el => { state.memberFilter = el.dataset.f; adminMembers(); };
    $('#msort').onchange = e => { state.memberSort = e.target.value; limit = 50; draw(); };
}
/* bulk member actions: the same rules as one member's sheet (nobody changes themselves or the super admin; admins only by
   the super admin); runs one by one so every server check still applies, then says what was done and what was skipped */
function bulkMembers(kind, list, done) {
    const superA = state.me.role === 'superadmin', self = m => m.user_id && m.user_id === state.me.user_id;
    const touch = m => !self(m) && m.role !== 'superadmin' && (m.role !== 'admin' || superA);
    const run = async (btn, ms, fn, word) => busy(btn, async () => {
        let ok = 0, bad = 0;
        for (const m of ms) { try { await fn(m); ok++; } catch { bad++; } }
        closeSheet(); toast(`${word} ${ok} member${ok === 1 ? '' : 's'}${bad ? ` · ${bad} couldn't be changed` : ''}${list.length - ms.length ? ` · ${list.length - ms.length} skipped` : ''}`, !!bad); done();
    });
    const skipNote = n => n ? `<p class="small muted" style="margin:0 0 12px">${n} of the selected can't be changed by you (you, the super admin${superA ? '' : ' or other admins'}) and will be skipped.</p>` : '';
    if (kind === 'copy') {
        const nums = list.map(m => String(m.phone || '').replace(/\D/g, '').slice(-10)).filter(x => x.length === 10).map(x => '+91' + x);
        navigator.clipboard?.writeText(nums.join('\n')).then(() => toast(`${nums.length} number${nums.length === 1 ? '' : 's'} copied`)).catch(() => toast('Couldn\'t copy', true));
        return;
    }
    if (kind === 'level') {
        const ms = list.filter(m => touch(m) && (!['admin', 'superadmin'].includes(m.role) || superA));
        openSheet(`Warrior Level · ${ms.length} member${ms.length === 1 ? '' : 's'}`, `${skipNote(list.length - ms.length)}
            <div class="lv-set bulk" role="radiogroup" aria-label="Warrior Level">${[1, 2, 3, 4].map(k => `<button class="lv-opt lv${k}" data-lv="${k}">${k}</button>`).join('')}</div>
            <p class="small muted" style="margin-top:12px">Everyone moved up gets a notification (RWB sends at most 20 an hour).</p>`, body =>
            body.querySelectorAll('[data-lv]').forEach(b => b.onclick = async () => { const k = Number(b.dataset.lv), go = ms.filter(m => lvOf(m) !== k);
                if (!go.length) return toast(`They're all at Level ${k} already`);
                if (await confirmBox(`Set ${go.length} member${go.length === 1 ? '' : 's'} to Warrior Level ${k}?`)) run(b, go, m => api.admin.setLevel(m.id, k), `Level ${k}:`); }));
        return;
    }
    if (kind === 'role') {
        const ms = list.filter(touch), opts = [['coordinator', 'Make coordinator', m => m.role === 'member' || !m.role], ['member', 'Remove coordinator role', m => m.role === 'coordinator'],
            ...(superA ? [['admin', 'Make admin', m => m.role !== 'admin'], ['member', 'Remove admin rights', m => m.role === 'admin']] : [])];
        openSheet(`Role · ${ms.length} member${ms.length === 1 ? '' : 's'}`, `${skipNote(list.length - ms.length)}
            <div class="btns col">${opts.map(([to, t, f], i) => { const n = ms.filter(f).length; return `<button class="btn ghost block" data-i="${i}"${n ? '' : ' disabled'}>${t} <span class="muted">(${n})</span></button>`; }).join('')}</div>`, body =>
            body.querySelectorAll('[data-i]').forEach(b => b.onclick = async () => { const [to, t, f] = opts[Number(b.dataset.i)], go = ms.filter(f);
                const off = go.filter(m => !m.user_id).length;
                if (await confirmBox(`${t}: ${go.length} member${go.length === 1 ? '' : 's'}?${off && to !== 'member' ? ` ${off} aren't on the app yet; they get the rights when they sign in.` : ''}`)) run(b, go, m => api.admin.setRole(m.id, to), `${t}:`); }));
        return;
    }
    if (kind === 'vrn') {
        const go = list.filter(m => m.vrn && !m.vrn_verified);
        if (!go.length) return toast('Their VRNs are already verified (or missing)');
        openSheet('Verify VRN', `<p class="small" style="margin-bottom:12px">Mark the main bike's VRN as verified for <b>${go.length}</b> member${go.length === 1 ? '' : 's'}. Only do this after checking them.</p>
            <div class="list" style="margin-bottom:12px">${go.slice(0, 30).map(m => `<div class="small">${esc(m.full_name)} · <b>${esc(m.vrn)}</b></div>`).join('')}${go.length > 30 ? `<div class="small muted">+${go.length - 30} more</div>` : ''}</div>
            <button class="btn block" data-x="go">Mark ${go.length} verified</button>`, body =>
            body.querySelector('[data-x=go]').onclick = e => run(e.target, go, m => api.admin.setVrnVerified(m.id, 1, true), 'VRN verified:'));
        return;
    }
    if (kind === 'restore') {
        openSheet(`Restore ${list.length}?`, `<p class="small" style="margin-bottom:12px">They come back to the member list and the RWB contact sheet with a New Member tag, and go on the WhatsApp to-do list (Admin → WhatsApp) to be added to the group.</p>
            <button class="btn block" data-x="go">Restore ${list.length}</button>`, body =>
            body.querySelector('[data-x=go]').onclick = e => run(e.target, list, async m => { await api.admin.restore(m.id); await api.admin.waTodoAdd(m.id, 'add').catch(() => {}); }, 'Restored'));
        return;
    }
    if (kind === 'remove') {
        const ms = list.filter(touch);
        openSheet(`Remove ${ms.length} from RWB?`, `<form id="brm">${skipNote(list.length - ms.length)}
            <fieldset><legend>Why?</legend>
                <label class="wish-opt"><input type="radio" name="why" value="left" checked><span><b>Left the group</b></span></label>
                <label class="wish-opt"><input type="radio" name="why" value="removed"><span><b>Removed by admin</b></span></label></fieldset>
            <label>Note <span class="hint">(optional, only admins see it)</span><input name="note" maxlength="200"></label>
            <div class="warn">Their app accounts, service records, bills, fuel logs, documents and MotoMart posts are <b>deleted</b>, and their rows leave the RWB contact sheet. They stay under <b>Left / removed</b> and can be restored. They go on the WhatsApp to-do list to be removed from the group.</div>
            <label>Type <b>REMOVE</b> to confirm<input name="ok" autocomplete="off" autocapitalize="characters"></label>
            <button class="btn danger block">Remove ${ms.length}</button></form>`, body => {
            const f = body.querySelector('#brm');
            f.onsubmit = e => { e.preventDefault();
                if (f.ok.value.trim().toUpperCase() !== 'REMOVE') return toast('Type REMOVE to confirm', true);
                const why = f.why.value, note = f.note.value.trim();
                run(e.submitter, ms, async m => { await api.admin.remove(m.id, m.user_id, why, note); await api.admin.waTodoAdd(m.id, 'remove').catch(() => {}); }, 'Removed'); };
        });
    }
}
function memberSheet(m) {
    if (isGone(m)) return goneSheet(m);
    const superA = state.me.role === 'superadmin', self = m.user_id && m.user_id === state.me.user_id;
    const canRemove = !self && m.role !== 'superadmin' && (m.role !== 'admin' || superA);
    openSheet(m.full_name, `
        ${m.avatar_url ? `<img class="member-photo lvb${lvOf(m)}" src="${esc(m.avatar_url)}" alt="">` : ''}<div class="tags" style="margin:0 0 10px">${lvTag(m, true)}${m.user_id ? '<span class="badge ok">On the app</span>' : '<span class="badge">Not on the app yet</span>'}${roleBadge(m)}${isNewMember(m) ? '<span class="badge new-tag">New Member</span>' : ''}</div>
        <dl class="facts">
            <dt>WhatsApp</dt><dd>${esc(m.phone || '–')}</dd><dt>Email</dt><dd>${esc(m.email || '–')}${m.move_from && !m.user_id ? '<br><span class="small muted">Email changed: waiting for them to sign in with it</span>' : ''}</dd>
            <dt>Birthday</dt><dd>${m.dob ? fmtDayMonth(m.dob) : '–'}</dd>
            <dt>Blood group</dt><dd>${esc(m.blood_group || '–')}</dd><dt>Locality</dt><dd>${esc(m.locality || '–')}</dd>
            <dt>Hometown</dt><dd>${esc(m.hideout || '–')}</dd><dt>Emergency</dt><dd>${esc(m.emergency_phone || '–')}</dd>
            <dt>Joined</dt><dd>${m.joined_at ? fmtDate(String(m.joined_at).slice(0, 10)) : '–'}</dd>
        </dl>
        ${(() => { const fl = (state.famAll || []).filter(f => f.member?.id === m.id); return fl.length ? `<h3 class="group-title">RWB FAM <span class="small muted" style="text-transform:none;letter-spacing:0">${fl.length} of ${FAM_MAX}</span></h3><div class="list ms-fam">${fl.map(famAdminCard).join('')}</div>` : ''; })()}
        ${extraAnswers(m).length ? `<details class="answers" style="margin:-6px 0 12px"><summary>Other join-form answers (${extraAnswers(m).length})</summary><div class="group" style="margin-top:8px">${answerRows(m, false)}</div></details>` : ''}
        <p class="small muted" style="margin:2px 0 6px">Bikes · check each VRN, then mark it verified</p>
        <div class="group bikes" style="margin-bottom:12px">${bikeRows(m, (m.member_bikes || []).slice().sort((a, b) => a.slot - b.slot), true)}</div>
        <div class="btns" style="margin-bottom:10px">${m.phone ? `<a class="btn wa" href="${waTo(m.phone)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<button class="btn ghost" data-x="edit">Edit details</button></div>
        <div class="lv-admin"><span class="grow"><b>Warrior Level</b>${['admin', 'superadmin'].includes(m.role) && !superA ? '<span class="small muted" style="display:block">Only the super admin can change an admin\'s level</span>' : ''}</span>
            <div class="lv-set" role="radiogroup" aria-label="Warrior Level">${[1, 2, 3, 4].map(k => `<button class="lv-opt lv${k}${k === lvOf(m) ? ' on' : ''}" data-lv="${k}"${['admin', 'superadmin'].includes(m.role) && !superA ? ' disabled' : ''} aria-pressed="${k === lvOf(m)}">${k}</button>`).join('')}</div></div>
        ${!self && m.role !== 'superadmin' && (m.role !== 'admin' || superA) ? `<div class="btns" style="margin-bottom:10px">
            ${m.role === 'admin' ? '' : `<button class="btn ghost" data-x="role" data-to="${m.role === 'coordinator' ? 'member' : 'coordinator'}">${m.role === 'coordinator' ? 'Remove coordinator' : 'Make coordinator'}</button>`}
            ${superA ? `<button class="btn ghost" data-x="role" data-to="${m.role === 'admin' ? 'member' : 'admin'}">${m.role === 'admin' ? 'Remove admin rights' : 'Make admin'}</button>` : ''}</div>
            <p class="small muted" style="margin:-4px 0 12px">Coordinators can approve, reject and delete MotoMart posts. They can't manage members.</p>` : ''}
        ${canRemove ? `<button class="btn danger block" data-x="remove">Remove from RWB</button><p class="small muted" style="margin-top:6px">Use when someone leaves the RWB WhatsApp community. Deletes their profile${m.user_id ? ', app account, service records, fuel log and bills' : ''}, and their row in the RWB contact sheet (a copy goes to its “Removed members” tab). This can't be undone in the app.</p>` : ''}`, body => {
        bindFamRemove(body, () => { closeSheet(); state.adminMembers && adminMembers(); });
        body.querySelector('[data-x=edit]').onclick = () => memberEdit(m);
        body.querySelectorAll('[data-lv]').forEach(b => b.onclick = async () => { const k = Number(b.dataset.lv), was = lvOf(m); if (k === was) return;
            if (!await confirmBox(`${k > was ? 'Promote' : 'Demote'} ${m.full_name} to Warrior Level ${k}?${k > was ? ' Everyone gets a notification.' : ''}`)) return;
            busy(b, async () => { m.warrior_level = await api.admin.setLevel(m.id, k); state.dir = null; toast(`${firstName(m)} is now Warrior Level ${k}`); memberSheet(m); adminMembers(); }); });
        body.querySelectorAll('[data-x=vv]').forEach(btn => btn.onclick = () => {
            const slot = Number(btn.dataset.slot), b = (m.member_bikes || []).find(x => x.slot === slot), now = slot === 1 ? !m.vrn_verified : !b?.verified;
            busy(btn, async () => { await api.admin.setVrnVerified(m.id, slot, now); if (slot === 1) m.vrn_verified = now; else b.verified = now; state.dir = null; toast(now ? 'VRN verified' : 'Marked as not verified'); memberSheet(m); });
        });
        body.querySelectorAll('[data-x=role]').forEach(role => role.onclick = async () => {
            const to = role.dataset.to;
            if (to !== 'member' && !m.user_id && !await confirmBox(`${m.full_name} hasn't signed in to the app yet. They'll get ${ROLE[to].toLowerCase()} rights when they do. Continue?`)) return;
            busy(role, async () => { await api.admin.setRole(m.id, to); m.role = to; state.dir = null; toast(to === 'member' ? 'Role removed' : `Now ${to === 'admin' ? 'an admin' : 'a coordinator'}`); memberSheet(m); adminMembers(); });
        });
        const rm = body.querySelector('[data-x=remove]');
        if (rm) rm.onclick = () => removeSheet(m);
    });
}
function removeSheet(m) {
    openSheet(`Remove ${firstName(m)}?`, `<form id="rmf">
        <fieldset><legend>Why?</legend>
            <label class="wish-opt"><input type="radio" name="why" value="left" checked><span><b>Left the group</b><span class="wish-prev">They left the RWB WhatsApp group or asked to leave</span></span></label>
            <label class="wish-opt"><input type="radio" name="why" value="removed"><span><b>Removed by admin</b><span class="wish-prev">The RWB team removed them</span></span></label></fieldset>
        <label>Note <span class="hint">(optional, only admins see it)</span><input name="note" maxlength="200" placeholder="e.g. Moved to Bangalore"></label>
        <div class="warn">${m.user_id ? 'Their app account, service records, bills, fuel log, documents and MotoMart posts are <b>deleted</b>. ' : ''}Their row is removed from the RWB contact sheet (a copy goes to its “Removed members” tab). Their name stays here under <b>Left / removed</b>, and you can restore them any time.</div>
        <label>Type <b>REMOVE</b> to confirm<input name="ok" autocomplete="off" autocapitalize="characters"></label>
        <button class="btn danger block">Remove ${esc(firstName(m))}</button></form>`, body => {
        const f = body.querySelector('#rmf');
        f.onsubmit = e => {
            e.preventDefault();
            if (f.ok.value.trim().toUpperCase() !== 'REMOVE') { toast('Type REMOVE to confirm', true); return; }
            const why = f.why.value, note = f.note.value.trim();
            busy(e.submitter, async () => { await api.admin.remove(m.id, m.user_id, why, note); state.adminMembers = null; closeSheet(); toast(`${m.full_name} moved to Left / removed`); state.dir = null; state.board = null; render(); setTimeout(() => waGroupSheet(m, 'remove'), 350); });
        };
    });
}
function goneSheet(m) {
    openSheet(m.full_name, `
        <div class="gone-card ${m.status}"><b>${GONE_TXT[m.status]}${m.removed_at ? ' on ' + fmtDate(String(m.removed_at).slice(0, 10)) : ''}</b>
            <span>${m.removed_by ? `By ${esc(m.removed_by)}` : ''}${m.removed_note ? `${m.removed_by ? ' · ' : ''}“${esc(m.removed_note)}”` : ''}</span></div>
        <dl class="facts">
            <dt>WhatsApp</dt><dd>${esc(m.phone || '–')}</dd><dt>Email</dt><dd>${esc(m.email || '–')}</dd>
            <dt>Bike</dt><dd>${esc([m.bike, m.vrn].filter(Boolean).join(' · ') || '–')}</dd><dt>Locality</dt><dd>${esc(m.locality || '–')}</dd>
            <dt>Joined</dt><dd>${m.joined_at ? fmtDate(String(m.joined_at).slice(0, 10)) : '–'}</dd>
        </dl>
        <button class="btn block" data-x="restore">Restore to RWB</button>
        <p class="small muted" style="margin-top:8px">Adds them back to the member list and the RWB contact sheet with a <b>New Member</b> tag. If they had the app, they sign in again and an admin approves them. People who register again through the form or the app are restored automatically.</p>`, body => {
        body.querySelector('[data-x=restore]').onclick = e => busy(e.target, async () => { await api.admin.restore(m.id); state.adminMembers = null; state.dir = null; closeSheet(); toast(`${m.full_name} restored`); render(); setTimeout(() => waGroupSheet(m, 'add'), 350); });
    });
}
function memberEdit(m) {
    openSheet('Edit ' + firstName(m), `<form id="ae">
        ${joinFields(m, 'admin')}
        <button class="btn block">Save</button></form>`, body => {
        body.querySelector('#ae').onsubmit = async e => {
            e.preventDefault();
            const d = joinData(e.target), err = joinCheck(d, 'admin');
            if (err) return toast(err, true);
            if (!d.dob && m.dob?.startsWith('1904')) delete d.dob;   /* keep a "year unknown" birthday */
            if ('email' in d) {
                d.email = d.email.replace(/\s/g, '').toLowerCase();
                if (!d.email && m.user_id) return toast('They\'re on the app, so they need an email', true);
            }
            const emailChanged = 'email' in d && d.email !== String(m.email || '').toLowerCase();
            const self = m.user_id && m.user_id === state.me.user_id;
            if (emailChanged && m.user_id && !await confirmBox(`Change ${self ? 'your' : firstName(m) + "'s"} email to ${d.email}?\n\n${self ? 'You' : firstName(m)} will be signed out of the RWB App and must sign in with ${d.email}. ${self ? 'Your' : 'Their'} records and role come along.`)) return;
            busy(e.submitter, async () => {
                const r = await api.admin.update(m.id, d);
                Object.assign(m, d, { phone: d.phone.replace(/\D/g, '').slice(-10), dob: d.dob || null, email: d.email || null });
                if (r === 'moved') { if (self) return location.reload(); m.move_from = m.user_id; m.user_id = null; }
                toast(r === 'moved' ? `Saved. ${firstName(m)} is signed out; ask them to sign in with ${d.email}` : 'Saved'); state.dir = null; memberSheet(m); adminMembers();
            });
        };
    });
}
async function adminBdays() {
    state.bdays = await api.birthdays(7);
    const today = state.bdays.filter(b => b.day === todayISO()), later = state.bdays.filter(b => b.day !== todayISO());
    const personal = b => `Happy Birthday ${realFirst(b)}! 🎂 Have a fantastic day and many more miles ahead. — RWB 🧡`;
    $('#admin-body').innerHTML = `
        <div class="card bday"><h3>Today</h3>${today.length ? `<ul>${today.map(b => `<li class="row" style="justify-content:space-between;margin:6px 0"><span>${esc(b.full_name)}</span>${b.phone ? `<a class="btn sm ghost" href="${waTo(b.phone, personal(b))}" target="_blank" rel="noopener">Message</a>` : ''}</li>`).join('')}</ul>
            <p class="small muted" style="margin-bottom:10px">“Wish in group” opens WhatsApp with the message ready. Pick the RWB community, then type @ and their name to tag them before sending.</p>
            <button class="btn wa block" data-act="wish">Wish in group on WhatsApp</button>` : '<p class="muted">No birthdays today.</p>'}</div>
        <section class="section"><h2>Next 7 days</h2>${later.length ? `<div class="list">${later.map(b => `<div class="card row"><div class="grow"><b>${esc(b.full_name)}</b><p class="small muted">${fmtDayMonth(b.day)}</p></div></div>`).join('')}</div>` : '<p class="muted">None in the coming week.</p>'}</section>`;
}

/* Running inside the downloaded Android app (APK)? Android tells the page once, at launch; remember it. */
const isTWA = () => { try { if (document.referrer.startsWith('android-app://in.roninwb.app')) localStorage.setItem('rwb-twa', '1'); return localStorage.getItem('rwb-twa') === '1'; } catch { return false; } };
isTWA();

/* =================== Theme =================== */
const getTheme = () => { try { return localStorage.getItem('rwb-theme') || 'light'; } catch { return 'light'; } };
function setTheme(t) {
    try { localStorage.setItem('rwb-theme', t); } catch { /* ignore */ }
    document.documentElement.dataset.theme = t;
    const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    const m = document.getElementById('theme-color'); if (m) m.content = dark ? '#0b0908' : '#fbf3ec';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => getTheme() === 'system' && setTheme('system'));

/* =================== Push notifications =================== */
const pushSupported = () => NATIVE || ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
const b64ToBytes = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function enablePush() {
    if (NATIVE) { await nativePushOn(true); try { localStorage.setItem('rwb-push-dismissed', '1'); } catch { /* ignore */ } return; }
    if (!pushSupported()) throw new Error(isIOS() ? 'On iPhone: first add RWB to your Home Screen (Share → Add to Home Screen), open it from there, then turn on notifications.' : 'This browser does not support notifications. Try Chrome.');
    if (!C.VAPID_PUBLIC_KEY) throw new Error('Notifications are not set up yet.');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { drawPushState(); throw new Error(isTWA() ? 'Notifications are off for the RWB app. See the steps on the Me page.' : 'Notifications are blocked. See the steps on the Me page.'); }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(C.VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    await api.savePush(j.endpoint, j.keys.p256dh, j.keys.auth);
}
async function disablePush(quiet = false) {
    if (NATIVE) { let t = null; try { t = localStorage.getItem(FCM_KEY); } catch { /* ignore */ } if (t) await api.deleteFcm(t).catch(e => { if (!quiet) throw e; }); await Native('PushNotifications').unregister().catch(() => {}); try { localStorage.removeItem(FCM_KEY); } catch { /* ignore */ } return; }
    if (!pushSupported()) return;
    const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return;
    const sub = await reg.pushManager.getSubscription(); if (!sub) return;
    await api.deletePush(sub.endpoint).catch(e => { if (!quiet) throw e; });
    await sub.unsubscribe();
}
/* what the phone reports about notifications: a screenshot of this tells us exactly what's wrong */
async function pushDetails() {
    const out = [];
    try {
        out.push(`Inside RWB app: ${isTWA() ? 'yes' : 'no'} (opened from: ${document.referrer || 'nothing'})`);
        out.push(`Full-screen app mode: ${isStandalone() ? 'yes' : 'no'}`);
        out.push(`Notification permission: ${'Notification' in window ? Notification.permission : 'not supported'}`);
        const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
        out.push(`Service worker: ${reg ? 'ready' : 'missing'}`);
        if (reg?.pushManager) {
            out.push(`Push permission: ${await reg.pushManager.permissionState({ userVisibleOnly: true }).catch(e => 'error ' + e.message)}`);
            out.push(`Subscribed: ${(await reg.pushManager.getSubscription()) ? 'yes' : 'no'}`);
        }
        out.push(`Browser: ${(navigator.userAgent.match(/(Chrome|SamsungBrowser|Firefox|Version)\/[\d.]+/g) || []).join(', ')}`);
    } catch (e) { out.push('error: ' + e.message); }
    return out.join('\n');
}
async function drawPushState() {
    const st = $('#push-state'), btn = $('#push-btn'); if (!st) return;
    if (NATIVE) {
        const p = await Native('PushNotifications').checkPermissions().catch(() => ({ receive: 'prompt' }));
        let tok = null; try { tok = localStorage.getItem(FCM_KEY); } catch { /* ignore */ }
        const on = p.receive === 'granted' && !!tok;
        st.textContent = p.receive === 'denied' ? 'Notifications are off for the RWB app. Turn them on in Settings → Apps → RWB → Notifications, then tap Turn on.' : on ? 'On for this phone (RWB app).' : 'Off for this phone.';
        btn.innerHTML = on ? `<div class="btns">${isAdmin() ? '<button class="btn sm ghost" data-act="push-test">Send test</button>' : ''}<button class="btn sm ghost" data-act="push-off">Turn off</button></div>` : '<button class="btn block" data-act="push-on">Turn on notifications</button>';
        return;
    }
    pushDetails().then(t => { const c = $('#notif-card'); if (!c) return; c.querySelector('details.tech')?.remove(); c.insertAdjacentHTML('beforeend', `<details class="tech"><summary>Notification details</summary><pre class="diag">${esc(t)}</pre></details>`); });
    let on = false;
    if (pushSupported()) { const reg = await navigator.serviceWorker.getRegistration(); on = !!(reg && await reg.pushManager.getSubscription()) && Notification.permission === 'granted'; }
    if (!pushSupported()) { st.textContent = isIOS() && !isStandalone() ? 'On iPhone, notifications work after you add RWB to your Home Screen and open it from there.' : 'This browser does not support notifications.'; btn.innerHTML = ''; return; }
    if (Notification.permission === 'denied') {
        st.innerHTML = 'Notifications are blocked on this phone. The app can\'t ask again, so allow them once in your settings:';
        if (isTWA()) {
            btn.innerHTML = `<ol class="steps"><li>Open phone <b>Settings → Apps → RWB → Notifications</b></li><li>Turn on <b>Allow notifications</b> and also <b>every category</b> listed under it (tap <b>Notification categories</b> if you see it)</li><li>Go back to <b>App info</b> and tap <b>Force stop</b>. The app only checks this setting when it starts.</li><li>Open RWB again and come back here</li></ol>
                <p class="small muted" style="margin-top:8px">Nothing to change in Chrome: the RWB app handles its own notifications.</p>
                <button class="btn sm" data-act="push-on" style="margin-top:10px">I've allowed it, try again</button>`;
            return;
        }
        btn.innerHTML = isIOS() ? `<ol class="steps"><li>Open iPhone <b>Settings → Notifications</b></li><li>Find <b>RWB</b> and turn on <b>Allow Notifications</b></li><li>Come back here and tap <b>Turn on</b></li></ol><button class="btn sm" data-act="push-on" style="margin-top:10px">Turn on</button>`
            : `<p class="small" style="margin:4px 0 6px"><b>Using the RWB Android app</b></p><ol class="steps"><li>Open phone <b>Settings → Apps → RWB → Notifications</b></li><li>Turn on <b>Allow notifications</b></li></ol>
               <p class="small" style="margin:12px 0 6px"><b>Using Chrome</b></p><ol class="steps"><li>Tap the icon left of <b>roninwb.in</b> in the address bar</li><li><b>Permissions → Notifications → Allow</b></li></ol>
               <p class="small muted" style="margin-top:10px">Then close and reopen the app, and come back to this page.</p>`;
        return;
    }
    st.textContent = on ? 'On for this phone.' : 'Off for this phone.';
    btn.innerHTML = on ? `<div class="btns">${isAdmin() ? '<button class="btn sm ghost" data-act="push-test">Send test</button>' : ''}<button class="btn sm ghost" data-act="push-off">Turn off</button></div>` : '<button class="btn block" data-act="push-on">Turn on notifications</button>';
}

/* =================== Announcements =================== */
const STICKY = n => n.kind === 'announcement' || n.kind === 'event';   /* only admins can remove these */
const KIND_ICON = { event: ICON.cal, announcement: ICON.mega, birthday: ICON.cake, motomart: ICON.cart, member: ICON.bike, admin: ICON.approve, personal: ICON.profile, sos: ICON.alert, reminder: ICON.cal, track: ICON.pin, rsvp: ICON.cal, level: ICON.approve };
function shortAgo(iso) {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 7 * 86400) return Math.floor(s / 86400) + 'd';
    const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
function timeAgo(iso) {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    if (s < 7 * 86400) return Math.floor(s / 86400) + ' d ago';
    const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
const linkify = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`).replace(/\n/g, '<br>');
function newsCard(n, del = false) {
    const go = n.url && n.url !== '#news' && n.url.startsWith('#');
    return `<article class="card news ${n.kind}"><div class="row" style="align-items:flex-start"><span class="news-ico" aria-hidden="true">${KIND_ICON[n.kind] || ICON.mega}</span>
        <div class="grow"><h3>${esc(n.title)}</h3>${n.body ? `<p>${linkify(n.body)}</p>` : ''}
        <p class="small muted" style="margin-top:6px">${timeAgo(n.created_at)}${n.audience === 'admins' ? ' · admins only' : n.audience === 'moderators' ? ' · team only' : ''}${go ? ` · <a href="${esc(safeUrl(n.url))}">Open</a>` : ''}</p></div>
        ${del ? `<button class="icon-btn" data-act="del-news" data-id="${n.id}" aria-label="Delete">🗑</button>` : ''}</div></article>`;
}
/* Notifications screen sections (Dec 2026, Bodhi: Home's "Latest from RWB" is gone, the bell holds everything) */
const NEWS_GROUPS = [['important', 'Important'], ['you', 'For you'], ['team', 'Team'], ['rides', 'Rides and events'], ['members', 'Members'], ['shop', 'MotoMart']];
function newsGroup(n) {
    if (['announcement', 'event', 'sos'].includes(n.kind)) return 'important';
    if (['personal', 'reminder', 'nudge'].includes(n.kind)) return 'you';
    if (n.kind === 'admin' || n.audience === 'admins' || n.audience === 'moderators') return 'team';
    if (['rsvp', 'track', 'level'].includes(n.kind)) return 'rides';
    if (n.kind === 'motomart') return 'shop';
    return 'members';
}
async function viewNews() {
    const all = await load.news(true);
    try { if (all[0]) localStorage.setItem('rwb-news-seen', String(Math.max(...all.map(n => n.id)))); } catch { /* ignore */ }
    const news = visibleNews(all);
    const canClear = news.length > 0;
    app.innerHTML = top('News') + `
        ${isAdmin() ? `<details class="howto" style="margin-bottom:6px"><summary>Post an announcement</summary>
            <form id="ann" style="padding-bottom:16px"><label>Title<input name="title" required maxlength="120" placeholder="e.g. Sunday breakfast ride"></label>
            <label>Message<textarea name="body" maxlength="1000" placeholder="Meeting point, time, anything members should know"></textarea></label>
            <p class="small muted">Goes to everyone's feed and as a notification to every phone that has them on.</p>
            <button class="btn block">Send to all members</button></form></details>` : ''}
        <section class="section">${news.length ? `<div class="news-bar"><p class="small muted swipe-hint">Swipe an alert left or right to hide it.</p>${canClear ? '<button class="clear-all" data-act="clear-news">Clear all</button>' : ''}</div>
            ${NEWS_GROUPS.map(([key, title]) => { const l = news.filter(n => newsGroup(n) === key); return l.length ? `<h3 class="news-h">${title}<span>${l.length}</span></h3><div class="group">${l.map(n => newsRow(n, isAdmin())).join('')}</div>` : ''; }).join('')}` : `<div class="card empty"><b>${all.length ? 'All caught up' : 'No news yet'}</b>${isFam() ? 'Important announcements from the RWB admins show up here.' : 'Announcements, birthdays and new MotoMart posts show up here.'}</div>`}</section>`;
    swipeToDismiss(app, () => { if ([...app.querySelectorAll('.section .group')].some(g => !g.querySelector('[data-swipe]'))) render(); });
    actions = {
        'clear-news': () => clearNews(all), 'del-news': async b => { if (await confirmBox('Delete this from the feed?')) busy(b, async () => { await api.deleteNews(Number(b.dataset.id)); render(); }); } };
    const f = $('#ann');
    if (f) f.onsubmit = async e => {
        e.preventDefault(); const d = Object.fromEntries(new FormData(f));
        if (!await confirmBox(`Send “${d.title}” to all members?`)) return;
        busy(e.submitter, async () => { await api.announce(d.title.trim(), d.body.trim()); toast('Announcement sent'); render(); });
    };
}

const ICON_CLEAR = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h11M3 12h8M3 18h6"/><path d="m15 14 5 5m0-5-5 5"/></svg>';

/* =================== MotoMart ===================
   One shop, three kinds of post (setup file 65):
   - used:  members sell their own gear; an admin or coordinator approves it; buyers WhatsApp the seller
   - new:   new accessories listed by admins/coordinators with a link to the store ("Check product")
   - merch: RWB merch listed by admins/coordinators
   Sold used posts are greyed out and deleted (with photos) 7 days later. roninwb.in shows new accessories and merch. */
const CONDITIONS = ['Brand new (unused)', 'Like new', 'Good', 'Fair', 'Needs repair'];
/* MotoMart categories (Nov 21 2026): one fixed list in groups, each with its own icon. No "Other": every post picks one of these.
   [name, short name for the round tiles (blank = the part before " and " or ","), icon] */
const MM_GROUPS = [
    ['Helmets and riding gear', [
        ['Helmets', '', '<path d="M3.5 15.5a8.5 8.5 0 0 1 17 0v1.5h-17z"/><path d="M12 7v5.5h8.3M3.5 17l1 2.5h7"/>'],
        ['Visors', '', '<path d="M4 14a8 8 0 0 1 16 0"/><path d="M6.5 11.5h11a1.5 1.5 0 0 1 0 3h-11a1.5 1.5 0 0 1 0-3z"/>'],
        ['Helmet parts', '', '<path d="M3.5 15.5a8.5 8.5 0 0 1 17 0v1.5h-17z"/><circle cx="17" cy="7" r="3"/><path d="M17 5.5V7l1 1"/>'],
        ['Riding jackets', '', '<path d="M8.5 3.5 12 6l3.5-2.5L20 6.5 18 11l-1.5-.8V20.5h-9V10.2L6 11 4 6.5z"/><path d="M12 6v14.5"/>'],
        ['Riding pants', '', '<path d="M7 3h10l1 18h-4.5L12 10l-1.5 11H6z"/><path d="M7 6.5h10"/>'],
        ['Riding gloves', '', '<path d="M8 21v-3.5L5.6 14a1.5 1.5 0 0 1 2.3-1.9L9 13.3V5.5a1.3 1.3 0 0 1 2.6 0V11V4.3a1.3 1.3 0 0 1 2.6 0V11V5.3a1.3 1.3 0 0 1 2.6 0V12V8.5a1.3 1.3 0 0 1 2.6 0v5.5c0 3-1.5 4.8-3.5 5.8V21z"/>'],
        ['Riding boots', '', '<path d="M6 3h7v9.5l5.5 3a2.5 2.5 0 0 1 1.5 2.3V20H6z"/><path d="M6 17h14M6 7h7"/>'],
        ['Rain gear', '', '<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v6.5a2 2 0 0 1-4 0M12 3v-.5"/>'],
        ['Base layers and balaclavas', '', '<path d="M12 3a7 7 0 0 0-7 7v6c0 2.8 3 5 7 5s7-2.2 7-5v-6a7 7 0 0 0-7-7z"/><path d="M7.5 10.5h9v2.5h-9z"/>'],
        ['Body armour and knee guards', '', '<path d="M8 3h8v6a4 4 0 0 1-8 0z"/><path d="M8.5 13.5 8 21h8l-.5-7.5"/><circle cx="12" cy="8.5" r="1.8"/>']]],
    ['Communication and electronics', [
        ['Mesh intercoms', '', '<rect x="8" y="10" width="8" height="10" rx="2"/><path d="M12 13.5v3.5M8.5 7a5 5 0 0 1 7 0M5.5 4.5a9 9 0 0 1 13 0"/>'],
        ['Bluetooth headsets', '', '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>'],
        ['Navigation screens and GPS', '', '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="m10 12.5 5-3-2 4.5-.8-1.7z"/><path d="M12 16v4M8.5 20h7"/>'],
        ['Phone mounts', '', '<rect x="7.5" y="3.5" width="9" height="15" rx="1.8"/><path d="M5 7V5a2 2 0 0 1 2-2M19 7V5a2 2 0 0 0-2-2M5 15v2a2 2 0 0 0 2 2M19 15v2a2 2 0 0 1-2 2M12 19v2.5M8 21.5h8M10.5 16h3"/>'],
        ['Chargers and USB sockets', '', '<path d="M9 3v4M15 3v4M6.5 7h11v3a5.5 5.5 0 0 1-11 0z"/><path d="M12 15.5V21"/>'],
        ['Action cameras and dashcams', '', '<rect x="3" y="7" width="18" height="12" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M7 7l1.5-2.5h4L14 7"/>'],
        ['Tyre pressure monitors (TPMS)', 'TPMS', '<path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="m12 13 3.5-4"/><circle cx="12" cy="13" r="1.3"/><path d="M8 20h8"/>'],
        ['GPS trackers and alarms', '', '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>']]],
    ['Bike protection', [
        ['Crash guards', '', '<path d="M12 3 5 6v5.5c0 4.4 3 8 7 9.5 4-1.5 7-5.1 7-9.5V6z"/><path d="m9 12 2 2 4-4"/>'],
        ['Bash plates and sump guards', '', '<path d="M3 9h18l-2.5 7.5a2 2 0 0 1-1.9 1.5H7.4a2 2 0 0 1-1.9-1.5z"/><path d="M8 12.5h.01M12 12.5h.01M16 12.5h.01"/>'],
        ['Frame and engine sliders', 'Sliders', '<ellipse cx="12" cy="7.5" rx="6" ry="2.5"/><path d="M6 7.5v8.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V7.5M12 10v11"/>'],
        ['Radiator and headlight grills', 'Grills', '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>'],
        ['Tank pads and tank grips', '', '<path d="M5 9c0-3 3-5 7-5s7 2 7 5c0 6-3.5 11-7 11S5 15 5 9z"/><path d="M9 8.5v6M12 8v8M15 8.5v6"/>'],
        ['Bike covers', '', '<path d="M3 18c0-6 4-11 9-11s9 5 9 11z"/><path d="M3 18h18M12 7V4.5"/>']]],
    ['Luggage and touring', [
        ['Saddle bags and saddle stays', '', '<rect x="3" y="8" width="7" height="11" rx="2"/><rect x="14" y="8" width="7" height="11" rx="2"/><path d="M10 10h4M3 12.5h7M14 12.5h7"/>'],
        ['Tail bags', '', '<rect x="3" y="9" width="18" height="10" rx="3"/><path d="M8 9V6.5h8V9M9 9v10M15 9v10"/>'],
        ['Tank and handlebar bags', 'Tank bags', '<path d="M5 10a7 3 0 0 1 14 0v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M8 13.5h8M12 10V7"/>'],
        ['Top boxes and top racks', '', '<rect x="4" y="4" width="16" height="11" rx="3"/><path d="M4 9h16M10.5 11.5h3M7 15v4M17 15v4M5 19h14"/>'],
        ['Backpacks and hydration packs', '', '<path d="M6 10a6 6 0 0 1 12 0v9a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M9 4.5V3h6v1.5M9 14h6v4H9z"/>'],
        ['Bungee cords and cargo nets', '', '<path d="M7 3v3a2 2 0 0 1-4 0M17 21v-3a2 2 0 0 1 4 0M7 6c0 6 10 6 10 12"/>'],
        ['Jerry cans and fuel bottles', '', '<path d="M6 6h7l5 5v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"/><path d="M15 3h3v3M9 11l5 5M14 11l-5 5"/>']]],
    ['Lights and horns', [
        ['Fog and auxiliary lights', 'Fog lights', '<circle cx="9" cy="12" r="5.5"/><path d="M17 8.5h4M17 12h4M17 15.5h4"/>'],
        ['Headlight and indicator bulbs', 'Bulbs', '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>'],
        ['Horns', '', '<path d="M3 10v4h3l9 5V5L6 10z"/><path d="M18.5 9a4 4 0 0 1 0 6"/>']]],
    ['Comfort and controls', [
        ['Handlebars and risers', '', '<path d="M3 8c2 0 3 1 4 3h10c1-2 2-3 4-3"/><path d="M10 11v4h4v-4M12 15v5"/>'],
        ['Grips and bar-end weights', '', '<rect x="3" y="9" width="12" height="6" rx="2"/><path d="M6.5 9v6M9 9v6M11.5 9v6M15 12h3"/><rect x="18" y="10" width="3" height="4" rx="1"/>'],
        ['Seats and seat covers', '', '<path d="M3 13c2-3 5-3 8-2s6 1 10 0c0 3-2 5-5 5H7c-2.5 0-4-1.3-4-3z"/><path d="M7 16v3M16 16v3"/>'],
        ['Windscreens and wind visors', '', '<path d="M7 21 5 8c0-3 3-5 7-5s7 2 7 5l-2 13z"/><path d="M8.5 8.5c1-1.5 2.3-2 3.5-2"/>'],
        ['Footpegs and foot rests', '', '<rect x="3" y="10" width="13" height="4" rx="2"/><path d="M6.5 10v4M9.5 10v4M12.5 10v4M16 12h5M19 9v6"/>'],
        ['Mirrors', '', '<ellipse cx="14" cy="8" rx="6" ry="4.5"/><path d="M10 11.5 5 20M3.5 20h3"/>'],
        ['Levers', '', '<path d="M3 9h6l11 4.5a1.5 1.5 0 0 1-.6 2.9L8 14H3z"/><circle cx="6" cy="11.5" r="1"/>']]],
    ['Looks', [
        ['Stickers and decals', '', '<path d="M20 12.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h7.5z"/><path d="M12.5 20c0-4.1 3.4-7.5 7.5-7.5"/>'],
        ['Number plates and frames', '', '<rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M6 12h3M11 12h2.5M15.5 12h2.5"/>']]],
    ['Maintenance and spares', [
        ['Tyres and tubes', '', '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><path d="M12 3.5V8M12 16v4.5M3.5 12H8M16 12h4.5"/>'],
        ['Chain and sprockets', '', '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.5 2.5M16.2 16.2l2.5 2.5M5.3 18.7l2.5-2.5M16.2 7.8l2.5-2.5"/>'],
        ['Brake pads and discs', '', '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 6.2h.01M17.8 12h.01M12 17.8h.01M6.2 12h.01"/>'],
        ['Engine oil and filters', '', '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M9.5 15a2.5 2.5 0 0 0 2.5 2.5"/>'],
        ['Batteries', '', '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M6.5 7V5h3v2M14.5 7V5h3v2M6.5 13.5h3M15 12v3M13.5 13.5h3"/>'],
        ['Exhausts', '', '<rect x="6" y="8.5" width="13" height="7" rx="3.5"/><path d="M2.5 14H6M19 12h2.5M10 8.5v7"/>'],
        ['Cleaning and care', '', '<path d="M9 9h5v2.5a2 2 0 0 0 1 1.7 2 2 0 0 1 1 1.8V20a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-5a2 2 0 0 1 1-1.8 2 2 0 0 0 1-1.7z"/><path d="M9 9V6h6l-2 3M18 5h.01M20 7h.01M18 9h.01"/>'],
        ['Tools and puncture kits', '', '<path d="M14.7 6.3a4 4 0 0 1 5.2-1.6L17 7.6 18.4 9l2.9-2.9a4 4 0 0 1-5.6 5.2L7 20a2 2 0 0 1-3-3l8.7-8.7a4 4 0 0 1 2-2z"/>'],
        ['Locks and security', '', '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11M12 15v2"/>'],
        ['First aid kits', '', '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M12 10.5v6M9 13.5h6"/>'],
        ['Paddock stands', '', '<path d="M4 20 8 8h8l4 12M8 8V5M16 8V5M6 14h12"/>'],
        ['Other spare parts', '', '<path d="M12 3 19.8 7.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="3"/>']]]
];
const MERCH_GROUP = [
    ['Clothing', '', '<path d="M8.5 3.5 12 5l3.5-1.5L21 7l-2 4-2-1v10.5H7V10l-2 1-2-4z"/>'],
    ['Stickers', '', '<path d="M20 12.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h7.5z"/><path d="M12.5 20c0-4.1 3.4-7.5 7.5-7.5"/>'],
    ['Keychains and patches', '', '<circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8 19 4M16 7l2 2M14 9l1.5 1.5"/>'],
    ['Accessories', '', '<path d="M3.5 11.6V4.5a1 1 0 0 1 1-1h7.1l8.9 8.9-8.1 8.1z"/><circle cx="8" cy="8" r="1.5"/>']];
/* Sub-categories (Nov 29 2026, Bodhi: "Riding jackets → Mesh, Waterproof, Touring…"). [name, rule on the product name].
   A post's saved `subcat` wins (file 107); otherwise the first rule that matches its name; a rule of null is the fallback. */
const SUBCATS = {
    'Helmets': [['Modular (flip-up)', /modular|flip/], ['Off-road and dual sport', /off.?road|motocross|\bmx\b|dual.?sport|enduro|\badv/], ['Open face and half face', /open.?face|half.?face|\bjet\b|\bhf\b|3\/4/], ['Full face', null]],
    /* Visors (Bodhi, Nov 30 2026): shown in this order; a name is matched in SUB_MATCH order (see subOf) */
    'Visors': [['Clear', null], ['Smoke', /smoke|tint|dark/], ['Iridium', /iridium|revo|rainbow|mercury|chrome|silver|gold|mirror/], ['Night vision', /night|photochrom|amber|yellow|revo clear|clear (red|blue|gold|green|purple)/],
        ['Antifog lens', /pinlock|anti.?fog|fog.?city|fog gone|fogtech|insert|spray|wipe|repell/]],
    'Riding jackets': [['Mesh', /mesh|summer|\bair|\bvent/], ['Waterproof', /waterproof|h2o|\brain|all.?weather|laminat|drystar|gore/], ['Leather', /leather/], ['Urban and casual', /urban|city|casual|hoodie|denim|cafe|street|flannel|shirt/], ['Touring', null]],
    'Riding pants': [['Riding jeans', /jean|denim/], ['Mesh', /mesh|summer|\bair/], ['Off-road', /off.?road|motocross|\bmx\b|enduro/], ['Touring', null]],
    'Riding gloves': [['Waterproof and winter', /waterproof|winter|h2o|thermal|cold/], ['Mesh', /mesh|summer|\bair/], ['Leather and racing', /leather|race|racing|track/], ['Off-road and dual sport', /off.?road|motocross|\bmx\b|dual.?sport|enduro|trail/], ['Short and urban', /short|urban|city|fingerless|commut/], ['Touring', null]],
    'Riding boots': [['Riding shoes', /shoe|sneaker|trainer|urban/], ['Off-road', /off.?road|motocross|\bmx\b|enduro/], ['Short and ankle', /short|ankle|\bmid\b/], ['Touring', null]],
    'Rain gear': [['Waterproof socks', /sock/], ['Boot and glove covers', /boot|glove|shoe|overshoe/], ['Rain suits', /suit|set|combo|jacket.*(pant|trouser)/], ['Rain pants', /pant|trouser/], ['Rain jackets', null]],
    'Base layers and balaclavas': [['Balaclavas and neck warmers', /balaclava|neck|buff|bandana|gaiter|face/], ['Base layers', null]],
    'Body armour and knee guards': [['Knee guards', /knee|leg|shin/], ['Elbow and shoulder', /elbow|shoulder|\barm\b/], ['Back and chest', null]],
    'Phone mounts': [['With charger', /charg|wireless|usb/], ['Waterproof cases', /waterproof|pouch|case/], ['Handlebar and mirror mounts', null]],
    'Crash guards': [['Fork covers', /fork/], ['Small part guards', /reservoir|caliper|master|cylinder|lever guard|tank guard|screen guard|display/], ['Engine guards', /engine guard|engine protect/], ['Crash bars', null]],
    'Radiator and headlight grills': [['Headlight grills', /head ?light|head ?lamp/], ['Radiator guards', null]],
    'Saddle bags and saddle stays': [['Saddle stays', /stay|bracket|mount/], ['Hard panniers', /hard|alumin|box/], ['Soft saddle bags', null]],
    'Top boxes and top racks': [['Backrests', /back ?rest/], ['Top racks and carriers', /rack|carrier|touring kit|downtown kit/], ['Top boxes', null]],
    'Tank and handlebar bags': [['Magnetic tank bags', /magnet/], ['Handlebar bags', /handlebar|bar bag/], ['Strap-on tank bags', null]],
    'Backpacks and hydration packs': [['Hydration packs', /hydration|bladder/], ['Waist, sling and thigh bags', /waist|thigh|\bleg\b|belt|sling/], ['Backpacks', null]],
    'Seats and seat covers': [['Seat covers', /cover/], ['Seats and cushions', null]],
    'Footpegs and foot rests': [['Pillion foot rests', /pillion|passenger|lady|ladies|rear/], ['Rider footpegs', null]],
    'Mirrors': [['Bar-end mirrors', /bar.?end/], ['Standard mirrors', null]],
    'Tyres and tubes': [['Front and rear sets', /front ?(&|and) ?rear|front\s*&\s*rear|\bpair\b/], ['Tubes and valves', /\btubes?\b|valve/], ['Rear tyres', /rear|130\/70|140\/70|150\/60/], ['Front tyres', null]],
    'Chain and sprockets': [['Chain and sprocket kits', /kit/], ['Sprockets', /sprocket/], ['Chains', null]],
    'Brake pads and discs': [['Discs and brake fluid', /rotor|fluid|dot ?[345]|brake disc\b/], ['Front and rear pad sets', /front ?(&|and) ?rear|both/], ['Rear pads', /rear/], ['Front pads', null]],
    'Engine oil and filters': [['Oil filters', /oil ?filter/], ['Air filters', /air ?filter|air-filter/], ['Coolant and other fluids', /coolant|fork oil|brake fluid|additive|dot ?[345]/], ['Engine oil', null]],
    'Cleaning and care': [['Chain care', /chain/], ['Helmet and gear care', /helmet|visor|gear|leather|jacket/], ['Wash and polish', null]],
    'Tools and puncture kits': [['Puncture kits', /puncture|tyre repair|tire repair|plug/], ['Inflators and gauges', /inflat|pump|compressor|gauge/], ['Tool kits', null]]
};
const SUB_MATCH = { Visors: ['Antifog lens', 'Night vision', 'Iridium', 'Smoke', 'Clear'] };
function subOf(l) {
    const def = SUBCATS[catGroup(l)]; if (!def) return '';
    if (l.subcat && def.some(([n]) => n === l.subcat)) return l.subcat;
    const t = String(l.product_name || '').toLowerCase(), order = SUB_MATCH[catGroup(l)] ? SUB_MATCH[catGroup(l)].map(n => def.find(([d]) => d === n)) : def;
    return (order.find(([, re]) => re && re.test(t)) || def.find(([, re]) => !re) || [''])[0];
}
const MM_CATS = MM_GROUPS.flatMap(([, items]) => items.map(i => i[0]));
const MERCH_CATS = MERCH_GROUP.map(i => i[0]);
const MM_SHORT = Object.fromEntries([...MM_GROUPS.flatMap(([, items]) => items), ...MERCH_GROUP].map(([n, s]) => [n, s || n.split(/ and |, /)[0]]));
const MM_KIND = { used: 'Pre-owned', new: 'Accessories', merch: 'RWB Merch' };   /* kind 'new' stays in the database; shown as Accessories (Bodhi, Nov 29 2026) */
const SOLD_DAYS = 7;   /* was 15 until Nov 29 2026 (Bodhi: keep Supabase storage low) */
const mmState = { branch: 'used', cat: 'all', sub: '', sort: 'newest', q: '', mine: false, review: false, swept: false };
const price = n => Number(n) === 0 ? 'Free' : '₹' + Number(n).toLocaleString('en-IN');
/* a "Coming soon" merch post has no price yet: it shows "Coming soon" and can't be ordered */
const soon = l => kindOf(l) === 'merch' && !!l.coming_soon;
const lprice = l => soon(l) ? 'Coming soon' : price(l.price);
const photo = (l, i = 0) => l.photos?.[i] ? api.photoUrl(l.photos[i]) : i === 0 && l.image_url ? l.image_url : '';
/* grids, strips and search show the small preview copy; if a post has none yet, the full photo (Nov 2026) */
const thumb = l => l.photos?.[0] ? (api.thumbUrl ? api.thumbUrl(l.photos[0]) : api.photoUrl(l.photos[0])) : l.image_url || '';
const thumbImg = (l, cls = '') => { const t = thumb(l), f = photo(l); return t ? `<img${cls ? ` class="${cls}"` : ''} src="${esc(t)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-full="${esc(f)}" onerror="if(this.dataset.f||this.dataset.full===this.getAttribute('src'))this.remove();else{this.dataset.f=1;this.src=this.dataset.full}">` : ''; };
const allPhotos = l => l.photos?.length ? l.photos.map(p => api.photoUrl(p)) : l.image_url ? [l.image_url] : [];
const mine = l => l.user_id === state.myId;
const kindOf = l => l.kind || 'used';
const soldAt = l => new Date(l.sold_at || l.updated_at || l.published_at || l.created_at || Date.now());
const goneOn = l => new Date(soldAt(l).getTime() + SOLD_DAYS * 864e5);
const expired = l => kindOf(l) === 'used' && l.status === 'sold' && goneOn(l) < new Date();
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/* Every post's category is one of MM_CATS (merch: MERCH_CATS). Old posts with older names are shown under the closest new one. */
const CAT_OLD = [[/mesh/, 'Mesh intercoms'], [/headset|bluetooth/, 'Bluetooth headsets'], [/intercom/, 'Mesh intercoms'], [/visor|pinlock|anti.?fog/, 'Visors'], [/helmet part|cheek ?pad|helmet lock/, 'Helmet parts'], [/helmet/, 'Helmets'],
    [/pant|trouser/, 'Riding pants'], [/glove/, 'Riding gloves'], [/boot|shoe/, 'Riding boots'], [/rain/, 'Rain gear'], [/balaclava|base layer/, 'Base layers and balaclavas'], [/armou?r|knee|elbow/, 'Body armour and knee guards'],
    [/jacket|riding gear|apparel|suit|jersey/, 'Riding jackets'], [/tracker|alarm/, 'GPS trackers and alarms'], [/navig|gps|electr/, 'Navigation screens and GPS'], [/mount|phone/, 'Phone mounts'], [/charg|usb/, 'Chargers and USB sockets'],
    [/camera|dashcam/, 'Action cameras and dashcams'], [/tpms|pressure/, 'Tyre pressure monitors (TPMS)'], [/cover/, 'Bike covers'], [/bash|sump/, 'Bash plates and sump guards'], [/slider/, 'Frame and engine sliders'],
    [/grill/, 'Radiator and headlight grills'], [/tank ?(pad|grip)/, 'Tank pads and tank grips'], [/crash|guard|protect|frame/, 'Crash guards'], [/saddle|pannier/, 'Saddle bags and saddle stays'], [/tank ?bag|handlebar bag|bar bag/, 'Tank and handlebar bags'],
    [/top ?box|rack/, 'Top boxes and top racks'], [/backpack|hydration/, 'Backpacks and hydration packs'], [/bungee|cargo|net\b/, 'Bungee cords and cargo nets'], [/jerry|fuel/, 'Jerry cans and fuel bottles'],
    [/fog|aux/, 'Fog and auxiliary lights'], [/light|lamp|bulb|indicator/, 'Headlight and indicator bulbs'], [/horn/, 'Horns'], [/handle ?bar|riser/, 'Handlebars and risers'], [/grip|bar.?end/, 'Grips and bar-end weights'],
    [/seat/, 'Seats and seat covers'], [/windscreen|windshield/, 'Windscreens and wind visors'], [/peg|foot/, 'Footpegs and foot rests'], [/mirror/, 'Mirrors'], [/lever/, 'Levers'],
    [/sticker|decal/, 'Stickers and decals'], [/number|plate/, 'Number plates and frames'], [/tyre|tire|tube/, 'Tyres and tubes'], [/chain|sprocket/, 'Chain and sprockets'], [/brake|disc/, 'Brake pads and discs'],
    [/oil|filter/, 'Engine oil and filters'], [/batter/, 'Batteries'], [/exhaust|silencer/, 'Exhausts'], [/clean|wash|polish|lube/, 'Cleaning and care'], [/tool|puncture/, 'Tools and puncture kits'], [/lock/, 'Locks and security'],
    [/first aid/, 'First aid kits'], [/stand/, 'Paddock stands'], [/luggage|bag/, 'Tail bags'], [/spare|part|accessor/, 'Other spare parts']];
function catGroup(l) {
    const c = String(typeof l === 'string' ? l : l.category || '').trim();
    const k = c.toLowerCase();
    if (typeof l !== 'string' && kindOf(l) === 'merch') return MERCH_CATS.find(x => x.toLowerCase() === k) || (/key|patch/.test(k) ? 'Keychains and patches' : c || 'Accessories');
    return MM_CATS.find(x => x.toLowerCase() === k) || CAT_OLD.find(([re]) => re.test(k))?.[1] || c || 'Other spare parts';
}
const S = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const CAT_ICO = {
    all: S('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'),
    other: S('<path d="M3.5 11.6V4.5a1 1 0 0 1 1-1h7.1l8.9 8.9-8.1 8.1z"/><circle cx="8" cy="8" r="1.5"/>'),
    ...Object.fromEntries([...MM_GROUPS.flatMap(([, items]) => items), ...MERCH_GROUP].map(([n, , p]) => [n, S(p)]))
};
const catIco = c => CAT_ICO[c] || CAT_ICO.other;
const SEARCH_ICO = S('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>');

function listingCard(l) {
    const img = photo(l), k = kindOf(l), sold = l.status === 'sold';
    const cs = MM_SHORT[catGroup(l)] || catGroup(l);
    const fit = k === 'new' ? fitsOf(l) : 'any';
    const sub = k === 'new' ? [fit !== 'any' ? 'For ' + FIT_SHORT[fit] : cs, storeOf(l)].filter(Boolean).join(' · ') : k === 'merch' ? cs : [l.condition, l.size && 'Size ' + l.size].filter(Boolean).join(' · ') || cs;
    const flag = { pending: 'Waiting for approval', rejected: 'Not approved' }[l.status];
    return `<button class="mm-card tap${sold ? ' is-sold' : ''}" data-act="listing" data-id="${l.id}">
        <div class="mm-img"${!img && l.link ? ` data-link="${esc(safeUrl(l.link))}"` : ''}>${thumbImg(l)}<span class="mm-ph">${catIco(catGroup(l))}</span>
            <span class="mm-kind k-${k}">${MM_KIND[k]}</span>${soon(l) && !sold ? '<span class="mm-sold mm-soon-tag">Coming soon</span>' : ''}${flag ? `<span class="mm-flag ${l.status}">${flag}</span>` : ''}${sold ? `<span class="mm-sold">${k === 'used' ? 'Sold' : 'Sold out'}</span>` : ''}</div>
        <div class="mm-body"><b class="mm-price">${lprice(l)}</b><span class="mm-name">${esc(l.product_name)}</span><span class="mm-sub">${esc(sub)}</span></div></button>`;
}
/* store pictures that weren't saved with the post are looked up from the product link (same free preview service as before) */
const watchPreviews = root => root.querySelectorAll('.mm-img[data-link]').forEach(b => accObs.observe(b));

function mmVisible(all) {
    return all.filter(l => !expired(l) && (['live', 'sold'].includes(l.status) || mine(l)));
}
function mmSort(list) {
    const by = { 'price-asc': (a, b) => a.price - b.price, 'price-desc': (a, b) => b.price - a.price, name: (a, b) => String(a.product_name).localeCompare(String(b.product_name)),
        newest: (a, b) => String(b.published_at || b.created_at).localeCompare(String(a.published_at || a.created_at)) }[mmState.sort];
    return [...list].sort((a, b) => (a.status === 'sold') - (b.status === 'sold') || by(a, b));   /* sold always last */
}
const mmText = l => [l.product_name, l.category, catGroup(l), subOf(l), MM_KIND[kindOf(l)], l.details, l.condition, hostOf(l.link)].filter(Boolean).join(' ');

/* sold used posts are removed for good after SOLD_DAYS (7) days: the team (or the seller) deletes them, with their photos, when they open MotoMart */
async function sweepSold(all) {
    if (mmState.swept) return; mmState.swept = true;
    const old = all.filter(l => expired(l) && (isMod() || mine(l)));
    for (const l of old) { try { await api.deleteListing(l); } catch { /* try again next time */ } }
    if (old.length) state.listings = state.homeListings = null;
}

/* ---- Shop bar (Nov 29 2026, Bodhi: like shopping sites, dropdowns instead of the sideways category roll) ----
   Category and Sort drop down under the bar; Filters opens a sheet (made for: bike, price, genuine/aftermarket,
   store, condition, hide sold) that shows the live result count before applying; applied filters show as chips
   that remove with one tap. Counts in the category list follow the other filters. */
const FITS = { ronin: 'TVS Ronin', xsr: 'Yamaha XSR 155', him450: 'Himalayan 450', any: 'Any bike (gear & tech)' };
const FIT_SHORT = { ronin: 'Ronin', xsr: 'XSR 155', him450: 'Himalayan 450' };
const fitsOf = l => { const t = `${l.product_name || ''} ${l.details || ''}`;
    return /ronin/i.test(t) ? 'ronin' : /xsr/i.test(t) ? 'xsr' : /himalayan\W{0,3}450|\bhim(alayan)? ?450/i.test(t) ? 'him450' : 'any'; };
const myFit = () => { const m = bikeList().map(b => b.ronin || /ronin/i.test(b.model) ? 'ronin' : /xsr/i.test(b.model) ? 'xsr' : /himalayan/i.test(b.model) && /450/.test(b.model) ? 'him450' : '').find(Boolean); return m || ''; };
const PRICE_BANDS = [['Under ₹1,000', 0, 999], ['₹1,000 – ₹5,000', 1000, 5000], ['₹5,000 – ₹15,000', 5001, 15000], ['Over ₹15,000', 15001, null]];
const srcOf = l => kindOf(l) !== 'new' ? '' : /genuine/i.test(l.details || '') ? 'genuine' : 'aftermarket';
const STORE_NAMES = { 'shop.tvsmotor.com': 'TVS Motor', 'rynoxgears.com': 'Rynox', 'viaterragear.com': 'ViaTerra', 'bikesterglobal.com': 'Bikester', 'thebluarmor.com': 'BluArmor', 'bigbadbikes.com': 'Big Bad Bikes', 'motocentral.in': 'Moto Central', 'okamiwolf.com': 'Okami Wolf',
    'nhkindia.com': 'NHK India', 'mototorque.in': 'Moto Torque', 'axorhelmets.com': 'Axor', 'carbonracing.in': 'Carbon Racing', 'cramster.in': 'Cramster', 'grandpitstop.com': 'Grand Pitstop',
    'kriega.in': 'Kriega India', 'ls2helmetsindia.com': 'LS2 India', 'underthehood.co.in': 'Under The Hood', 'tyretitans.in': 'Tyre Titans', 'royalbikes.co.in': 'Royal Bikes', 'bandidospitstop.com': 'Bandidos Pitstop', 'amzn.in': 'Amazon', 'amazon.in': 'Amazon', 'flipkart.com': 'Flipkart', 'visorwala.com': 'Visorwala', 'visorpro.in': 'VisorPro', 'htrzmodz.com': 'HTRZ Modz' };
const storeOf = l => { if (kindOf(l) !== 'new' || !l.link) return ''; const h = hostOf(l.link); return STORE_NAMES[h] || h; };
const MM_SORTS = [['newest', 'Newest first'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low'], ['name', 'Name: A to Z']];
const mmF0 = () => ({ fit: '', min: null, max: null, src: '', store: '', cond: '', hideSold: false });
mmState.f = mmF0();
const inrN = n => '₹' + Number(n).toLocaleString('en-IN');
const priceLabel = f => f.min != null && f.max != null ? `${inrN(f.min)} – ${inrN(f.max)}` : f.min != null ? `${inrN(f.min)} and up` : f.max != null ? `Up to ${inrN(f.max)}` : '';
function mmFilter(list, f = mmState.f) {
    return list.filter(l => (!f.fit || fitsOf(l) === f.fit) && (f.min == null || l.price >= f.min) && (f.max == null || l.price <= f.max)
        && (!f.src || srcOf(l) === f.src) && (!f.store || storeOf(l) === f.store) && (!f.cond || l.condition === f.cond) && (!f.hideSold || l.status !== 'sold'));
}
/* the applied filters as removable chips: [label, key to clear] */
function mmApplied(f = mmState.f) {
    const out = [];
    if (mmState.cat !== 'all') out.push([MM_SHORT[mmState.cat] || mmState.cat, 'cat']);
    if (mmState.cat !== 'all' && mmState.sub) out.push([mmState.sub, 'sub']);
    if (f.fit) out.push([f.fit === 'any' ? 'Any bike' : 'For ' + FITS[f.fit], 'fit']);
    if (f.min != null || f.max != null) out.push([priceLabel(f), 'price']);
    if (f.src) out.push([f.src === 'genuine' ? 'Genuine' : 'Aftermarket', 'src']);
    if (f.store) out.push([f.store, 'store']);
    if (f.cond) out.push([f.cond, 'cond']);
    if (f.hideSold) out.push(['Hide sold', 'hideSold']);
    return out;
}
const nFilters = (f = mmState.f) => mmApplied(f).filter(([, k]) => k !== 'cat' && k !== 'sub').length;
const CHEV = '<svg class="dd-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const FILTER_ICO = S('<path d="M4 6h16M7 12h10M10 18h4"/>');
const SORT_ICO = S('<path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5"/>');

/* redraw MotoMart in place: keep the scroll position, no entrance animation, no new download */
function mmRedraw() { const y = scrollY; mmState.local = true; viewMotoMart().then(() => scrollTo(0, y)).catch(() => {}); }
async function viewMotoMart() {
    state.myId ??= await api.myId();
    const p = state.param;
    if (p === 'review') { if (isMod()) Object.assign(mmState, { review: true, mine: false }); }
    else if (['new', 'used', 'merch'].includes(p)) Object.assign(mmState, { branch: p, cat: 'all', sub: '', sort: p === 'new' ? 'price-asc' : 'newest', review: false, mine: false, f: mmF0() });
    if (['review', 'new', 'used', 'merch'].includes(p)) { state.param = null; history.replaceState(history.state, '', '#motomart'); }
    const all = await load.listings(!mmState.local); mmState.local = false;   /* tabs, filters and sorting reuse what's loaded */
    /* a post opened from Home or a link: show its own tab behind it, so closing it lands among the same kind of items */
    if (p && !['review', 'new', 'used', 'merch'].includes(p) && !navReturn) { const l = all.find(x => String(x.id) === p);
        if (l && kindOf(l) !== mmState.branch && mmState.cat === 'all') Object.assign(mmState, { branch: kindOf(l), sort: kindOf(l) === 'new' ? 'price-asc' : 'newest' }); }
    sweepSold(all);
    const mod = isMod(), waiting = mod ? all.filter(l => l.status === 'pending' && (isAdmin() || !mine(l))) : [];
    if (!mod || !waiting.length) mmState.review = false;
    const base = mmVisible(all).filter(l => mmState.branch === 'all' || kindOf(l) === mmState.branch);
    const q = mmState.q.trim();
    const pool = base.filter(l => (!mmState.mine || mine(l)) && searchMatch(q, mmText(l)));
    const filtered = mmFilter(pool);
    /* category counts follow every other filter */
    const counts = {}; for (const l of filtered) if (l.status !== 'pending' && l.status !== 'rejected') { const c = catGroup(l); counts[c] = (counts[c] || 0) + 1; }
    /* sub-category counts, per category */
    const subN = {}; for (const l of filtered) if (l.status !== 'pending' && l.status !== 'rejected') { const sc = subOf(l); if (sc) { const k = catGroup(l) + '|' + sc; subN[k] = (subN[k] || 0) + 1; } }
    if (mmState.cat !== 'all' && !counts[mmState.cat]) mmState.cat = 'all';
    if (mmState.cat === 'all' || !subN[mmState.cat + '|' + mmState.sub]) mmState.sub = '';
    const inCatSub = l => (mmState.cat === 'all' || catGroup(l) === mmState.cat) && (!mmState.sub || subOf(l) === mmState.sub);
    const shown = mmState.review ? waiting : mmSort(filtered.filter(inCatSub));
    const subsHere = mmState.cat !== 'all' ? (SUBCATS[mmState.cat] || []).map(([n]) => n).filter(n => subN[mmState.cat + '|' + n]) : [];
    const branchBtn = (k, label) => `<button role="tab" aria-selected="${mmState.branch === k}" data-act="branch" data-b="${k}">${label}</button>`;
    const fabLabel = mmState.branch === 'merch' ? 'List merch' : 'List accessory';
    const nf = nFilters(), applied = mmApplied(); const mf = myFit();
    const catName = mmState.cat === 'all' ? 'All' : mmState.sub || MM_SHORT[mmState.cat] || mmState.cat;
    const myN = mf ? pool.filter(l => fitsOf(l) === mf && inCatSub(l)).length : 0;
    app.innerHTML = top('MotoMart') + `
        <div class="mm-head">
            <div class="mm-branches" role="tablist" aria-label="Shop">${branchBtn('all', 'All')}${branchBtn('new', 'Accessories')}${branchBtn('used', 'Pre-owned')}${branchBtn('merch', 'RWB Merch')}</div>
        </div>
        <button class="mm-searchbox" data-act="search" aria-label="Search MotoMart">${SEARCH_ICO}<span>${q ? esc(q) : 'Search helmets, guards, bags…'}</span></button>
        ${mmState.review ? '' : `<div class="mm-bar" id="mm-bar">
            <button class="mm-dd${mmState.cat !== 'all' ? ' on' : ''}" id="mm-dd-cat" data-act="dd" data-dd="cat" aria-haspopup="true" aria-expanded="false" aria-controls="mm-pop">
                <span class="dd-ico">${catIco(mmState.cat)}</span><span class="dd-txt"><small>Category</small><b>${esc(catName)}</b></span>${CHEV}</button>
            <button class="mm-dd${nf ? ' on' : ''}" data-act="filters" aria-haspopup="dialog">
                <span class="dd-ico">${FILTER_ICO}</span><span class="dd-txt"><small>Filters</small><b>${nf ? nf + ' on' : 'None'}</b></span></button>
            <button class="mm-dd${mmState.sort !== 'newest' ? ' on' : ''}" id="mm-dd-sort" data-act="dd" data-dd="sort" aria-haspopup="true" aria-expanded="false" aria-controls="mm-pop">
                <span class="dd-ico">${SORT_ICO}</span><span class="dd-txt"><small>Sort</small><b>${({ newest: 'Newest', 'price-asc': 'Price ↑', 'price-desc': 'Price ↓', name: 'A to Z' })[mmState.sort] || 'Newest'}</b></span>${CHEV}</button>
            <div class="mm-pop" id="mm-pop" hidden></div>
        </div>
        ${subsHere.length > 1 ? `<div class="mm-subs-row" role="radiogroup" aria-label="Type of ${esc(MM_SHORT[mmState.cat] || mmState.cat)}">
            <button class="mm-subc" role="radio" aria-checked="${!mmState.sub}" data-act="sub" data-s="">All ${esc((MM_SHORT[mmState.cat] || mmState.cat).toLowerCase())}<span class="o-n">${counts[mmState.cat]}</span></button>
            ${subsHere.map(n => `<button class="mm-subc" role="radio" aria-checked="${mmState.sub === n}" data-act="sub" data-s="${esc(n)}">${esc(n)}<span class="o-n">${subN[mmState.cat + '|' + n]}</span></button>`).join('')}</div>` : ''}`}
        <div class="mm-applied">
            ${!mmState.review && ['new', 'all'].includes(mmState.branch) && myN && myN < shown.length && !mmState.f.fit ?   /* parts shortcut: Accessories and All only (Bodhi, Nov 29 2026) */ `<button class="mm-mybike" data-act="mybike">${catIco('Crash guards')}<span>Parts for my <b>${esc(FIT_SHORT[mf])}</b></span><span class="o-n">${myN}</span></button>` : ''}
            <p class="mm-count" aria-live="polite"><b>${shown.length}</b> ${shown.length === 1 ? 'item' : 'items'}${q ? ` for “${esc(q)}”` : ''}</p>
            ${applied.length || q ? `<div class="mm-chips">${q ? `<button class="mm-chip" data-act="q-clear" aria-label="Remove search ${esc(q)}">“${esc(q)}”<span aria-hidden="true">✕</span></button>` : ''}${applied.map(([t, k]) => `<button class="mm-chip" data-act="unf" data-k="${k}" aria-label="Remove filter ${esc(t)}">${esc(t)}<span aria-hidden="true">✕</span></button>`).join('')}${applied.length + (q ? 1 : 0) > 1 ? '<button class="linkish mm-clear" data-act="clear-all">Clear all</button>' : ''}</div>` : ''}
        </div>
        ${mod || all.some(mine) ? `<div class="mm-tools"><button class="chip" data-act="mine" aria-pressed="${mmState.mine}">My posts</button>${waiting.length ? `<button class="chip warn-chip" data-act="review" aria-pressed="${mmState.review}">To approve (${waiting.length})</button>` : ''}</div>` : ''}
        ${mmState.review ? '<p class="small muted" style="margin:-2px 0 12px">Check photos, price and details, then approve or reject. Members are notified when a post goes live.</p>' : ''}
        ${shown.length ? `<div class="mm-grid">${shown.map(listingCard).join('')}</div>` : `<div class="card empty"><b>${base.length ? 'Nothing matches' : mmState.branch === 'merch' ? 'No merch yet' : mmState.branch === 'new' ? 'No accessories yet' : 'Nothing for sale yet'}</b>${mmState.mine ? 'You haven’t posted anything yet.' : base.length ? (applied.length || q ? 'Try removing a filter.' : '') : mmState.branch === 'used' || mmState.branch === 'all' ? 'Selling old gear? Be the first to post it.' : 'The RWB team will add them here soon.'}${base.length && (applied.length || q) ? '<br><button class="btn ghost" data-act="clear-all" style="margin-top:10px">Clear filters</button>' : ''}</div>`}
        <div class="mm-fabs">${mod ? `<button class="btn fab-2" data-act="list">＋ ${fabLabel}</button>` : ''}<button class="btn fab-1" data-act="sell">＋ Sell something</button></div>`;
    watchPreviews(app);
    const pop = $('#mm-pop');
    /* Category and Sort lists drop down under the bar (disclosure pattern: Esc or tapping outside closes, focus returns) */
    const ddOpen = which => {
        const btn = $(`#mm-dd-${which}`), was = btn.getAttribute('aria-expanded') === 'true';
        ddClose(); if (was) return;
        const opt = (k, label, cur, extra = '', ico = '') => `<button class="mm-opt" data-v="${esc(k)}" aria-pressed="${cur}">${ico ? `<span class="o-ico">${ico}</span>` : ''}<span class="grow">${esc(label)}</span>${extra}</button>`;
        if (which === 'cat') {
            const total = Object.values(counts).reduce((a, b) => a + b, 0);
            const groups = [...MM_GROUPS, ['RWB Merch', MERCH_GROUP]].map(([g, items]) => [g, items.map(i => i[0]).filter(c => counts[c])]).filter(([, cs]) => cs.length);
            const extra = Object.keys(counts).filter(c => !groups.some(([, cs]) => cs.includes(c)));
            if (extra.length) groups.push(['More', extra]);
            /* a category with types gets a ▸ button that opens them in place; the chosen category opens with them shown */
            const subsOf = c => (SUBCATS[c] || []).map(([n]) => n).filter(n => subN[c + '|' + n]);
            const row = c => { const ss = subsOf(c); if (ss.length < 2) return opt(c, c, mmState.cat === c && !mmState.sub, `<span class="o-n">${counts[c]}</span>`, catIco(c));
                const open = mmState.cat === c, id = 'mm-s-' + c.replace(/\W+/g, '-');
                return `<div class="mm-opt-row">${opt(c, c, mmState.cat === c && !mmState.sub, `<span class="o-n">${counts[c]}</span>`, catIco(c))}<button class="mm-exp" aria-expanded="${open}" aria-controls="${id}" aria-label="Types of ${esc(c)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
                    <div class="mm-subs" id="${id}"${open ? '' : ' hidden'}>${ss.map(n => `<button class="mm-opt mm-subopt" data-v="${esc(c)}" data-s="${esc(n)}" aria-pressed="${mmState.cat === c && mmState.sub === n}"><span class="grow">${esc(n)}</span><span class="o-n">${subN[c + '|' + n]}</span></button>`).join('')}</div>`; };
            /* group headers fold too (Bodhi, Nov 30 2026): only the group holding the chosen category opens by itself */
            const gOpen = g => mmState.gOpen?.has(g) ?? groups.find(([, cs]) => cs.includes(mmState.cat))?.[0] === g;
            pop.innerHTML = `<div class="mm-pop-in" role="group" aria-label="Category">${opt('all', 'All categories', mmState.cat === 'all', `<span class="o-n">${total}</span>`, catIco('all'))}
                ${groups.map(([g, cs], gi) => `<button class="mm-pop-h mm-gexp" aria-expanded="${gOpen(g)}" aria-controls="mm-g-${gi}" data-g="${esc(g)}"><span class="grow">${esc(g)}</span><span class="o-n">${cs.reduce((a, c) => a + counts[c], 0)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
                    <div id="mm-g-${gi}"${gOpen(g) ? '' : ' hidden'}>${cs.map(row).join('')}</div>`).join('')}</div>`;
        } else pop.innerHTML = `<div class="mm-pop-in" role="group" aria-label="Sort by">${MM_SORTS.map(([k, v]) => opt(k, v, mmState.sort === k, mmState.sort === k ? '<span class="o-tick" aria-hidden="true">✓</span>' : '')).join('')}</div>`;
        pop.hidden = false; pop.dataset.dd = which; btn.setAttribute('aria-expanded', 'true');
        $('#mm-bar').classList.add('open');
        (pop.querySelector('[aria-pressed=true]') || pop.querySelector('.mm-opt'))?.focus({ preventScroll: true });
        pop.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    };
    const ddClose = (back) => { if (!pop || pop.hidden) return; const which = pop.dataset.dd; pop.hidden = true; pop.innerHTML = '';
        $('#mm-bar')?.classList.remove('open'); document.querySelectorAll('.mm-dd[aria-expanded]').forEach(b => b.setAttribute('aria-expanded', 'false')); if (back) $(`#mm-dd-${which}`)?.focus(); };
    if (pop) {
        pop.onclick = e => {
            const gx = e.target.closest('.mm-gexp');
            if (gx) { const box = $('#' + gx.getAttribute('aria-controls')), op = gx.getAttribute('aria-expanded') !== 'true'; gx.setAttribute('aria-expanded', op); if (box) box.hidden = !op;
                mmState.gOpen = new Set([...pop.querySelectorAll('.mm-gexp[aria-expanded=true]')].map(b => b.dataset.g)); return; }
            const x = e.target.closest('.mm-exp');
            if (x) { const box = $('#' + x.getAttribute('aria-controls')), op = x.getAttribute('aria-expanded') !== 'true'; x.setAttribute('aria-expanded', op); if (box) box.hidden = !op; return; }
            const o = e.target.closest('.mm-opt'); if (!o) return; const which = pop.dataset.dd; ddClose();
            if (which === 'cat') { mmState.cat = o.dataset.v; mmState.sub = o.dataset.s || ''; mmState.gOpen = null; } else mmState.sort = o.dataset.v; mmRedraw(); };
        pop.onkeydown = e => { const opts = [...pop.querySelectorAll('.mm-opt, .mm-exp, .mm-gexp')].filter(b => !b.closest('[hidden]')), i = opts.indexOf(document.activeElement);
            const xb = document.activeElement?.closest?.('.mm-opt-row')?.querySelector('.mm-exp');
            if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && xb) { e.preventDefault(); if ((xb.getAttribute('aria-expanded') === 'true') !== (e.key === 'ArrowRight')) xb.click(); return; }
            if (e.key === 'Escape') { e.preventDefault(); ddClose(true); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); opts[Math.max(0, Math.min(opts.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus(); }
            else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); opts[e.key === 'Home' ? 0 : opts.length - 1]?.focus(); }
            else if (e.key === 'Tab') ddClose(); };
        mmOutside = e => { if (!pop.hidden && !e.target.closest('#mm-bar')) ddClose(); };
    }
    actions = {
        branch: el => { mmState.branch = el.dataset.b; mmState.sort = el.dataset.b === 'new' ? 'price-asc' : 'newest'; /* Accessories open cheapest first (Bodhi, Nov 29 2026) */ mmState.cat = 'all'; mmState.sub = ''; mmState.review = false; mmState.f = mmF0(); mmRedraw(); },
        sub: el => { mmState.sub = el.dataset.s; mmRedraw(); },
        dd: el => ddOpen(el.dataset.dd),
        mybike: () => { mmState.f.fit = mf; mmRedraw(); },
        filters: () => mmFilterSheet(pool),
        unf: el => { const k = el.dataset.k; if (k === 'cat') { mmState.cat = 'all'; mmState.sub = ''; } else if (k === 'sub') mmState.sub = ''; else if (k === 'price') Object.assign(mmState.f, { min: null, max: null }); else mmState.f[k] = mmF0()[k]; mmRedraw(); },
        'clear-all': () => { mmState.cat = 'all'; mmState.sub = ''; mmState.f = mmF0(); mmState.q = ''; mmRedraw(); },
        mine: () => { mmState.mine = !mmState.mine; mmState.review = false; mmRedraw(); },
        review: () => { mmState.review = !mmState.review; mmState.mine = false; mmRedraw(); },
        search: () => mmSearch(mmVisible(all)),
        'q-clear': () => { mmState.q = ''; mmRedraw(); },
        sell: () => listingForm(),
        list: () => teamForm(null, mmState.branch === 'merch' ? 'merch' : 'new'),
        listing: el => listingDetail(all.find(l => String(l.id) === el.dataset.id))
    };
    /* a post opened by link (e.g. from Home or a WhatsApp share): open it once, then forget it so filters don't reopen it */
    if (state.param) { const id = state.param; state.param = null; history.replaceState(history.state, '', '#motomart'); const l = all.find(x => String(x.id) === id); if (l && !expired(l)) listingDetail(l); else toast('That post is no longer available', true); }
}
/* one listener for "tap outside closes the dropdown" (set per visit, ignored elsewhere) */
let mmOutside = null;
document.addEventListener('pointerdown', e => mmOutside?.(e), true);
addEventListener('hashchange', () => { mmOutside = null; });

/* Filters sheet: choose, see how many items match, then Show. Nothing changes until Show is tapped. */
function mmFilterSheet(pool) {
    const f = { ...mmState.f }, mf = myFit();
    const inCat = l => (mmState.cat === 'all' || catGroup(l) === mmState.cat) && (!mmState.sub || subOf(l) === mmState.sub);
    const has = { fit: pool.some(l => fitsOf(l) !== 'any'), src: pool.some(l => srcOf(l)), store: pool.some(l => storeOf(l)), cond: pool.some(l => l.condition) };
    const stores = () => { const c = {}; for (const l of mmFilter(pool, { ...f, store: '' }).filter(inCat)) { const s = storeOf(l); if (s) c[s] = (c[s] || 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
    const conds = [...new Set(pool.map(l => l.condition).filter(Boolean))];
    const radio = (name, v, label, cur, note = '') => `<button type="button" class="fchip" role="radio" aria-checked="${cur}" data-f="${name}" data-v="${esc(v)}">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</button>`;
    const sec = (title, body, id) => `<fieldset class="fsec"${id ? ` id="${id}"` : ''}><legend>${title}</legend>${body}</fieldset>`;
    const draw = body => {
        const n = mmFilter(pool, f).filter(inCat).length, st = stores();
        body.innerHTML = `<div class="fsheet">
            ${has.fit ? sec('Made for', `<div class="fchips" role="radiogroup" aria-label="Made for">${radio('fit', '', 'All', !f.fit)}${['ronin', 'xsr', 'him450'].filter(k => pool.some(l => fitsOf(l) === k)).map(k => radio('fit', k, FITS[k], f.fit === k, k === mf ? 'My bike' : '')).join('')}${radio('fit', 'any', 'Any bike (gear & tech)', f.fit === 'any')}</div>`) : ''}
            ${sec('Price', `<div class="fchips" role="radiogroup" aria-label="Price range">${PRICE_BANDS.map(([t, a, b]) => radio('band', `${a}-${b ?? ''}`, t, f.min === a && f.max === b)).join('')}</div>
                <div class="frange"><label>Min ₹<input type="number" inputmode="numeric" min="0" step="100" id="f-min" value="${f.min ?? ''}" placeholder="0"></label><span aria-hidden="true">–</span><label>Max ₹<input type="number" inputmode="numeric" min="0" step="100" id="f-max" value="${f.max ?? ''}" placeholder="Any"></label></div>`)}
            ${has.src ? sec('Type', `<div class="fchips" role="radiogroup" aria-label="Type">${radio('src', '', 'All', !f.src)}${radio('src', 'genuine', 'Genuine (company-made)', f.src === 'genuine')}${radio('src', 'aftermarket', 'Aftermarket', f.src === 'aftermarket')}</div>`) : ''}
            ${has.store && st.length ? sec('Sold by', `<div class="fchips" role="radiogroup" aria-label="Sold by">${radio('store', '', 'All stores', !f.store)}${st.map(([s, c]) => radio('store', s, s, f.store === s, String(c))).join('')}</div>`) : ''}
            ${has.cond && conds.length ? sec('Condition', `<div class="fchips" role="radiogroup" aria-label="Condition">${radio('cond', '', 'Any', !f.cond)}${conds.map(c => radio('cond', c, c, f.cond === c)).join('')}</div>`) : ''}
            ${sec('Availability', `<label class="switch"><span>Hide sold items</span><input type="checkbox" id="f-sold"${f.hideSold ? ' checked' : ''}></label>`)}
            <div class="fsheet-foot"><button type="button" class="btn ghost" data-x="reset">Clear all</button><button type="button" class="btn" data-x="apply">${n ? `Show ${n} ${n === 1 ? 'item' : 'items'}` : 'No items match'}</button></div></div>`;
    };
    openSheet('Filters', '', body => {
        draw(body);
        const num = v => v === '' || v == null ? null : Math.max(0, Math.round(Number(v)));
        body.onclick = e => {
            const r = e.target.closest('[data-f]');
            if (r) { const k = r.dataset.f, v = r.dataset.v;
                if (k === 'band') { const [a, b] = v.split('-'); const same = f.min === num(a) && f.max === num(b); f.min = same ? null : num(a); f.max = same ? null : num(b); }
                else f[k] = v;
                draw(body); body.querySelector(`[data-f="${k}"][data-v="${CSS.escape(v)}"]`)?.focus(); return; }
            if (e.target.closest('[data-x=reset]')) { Object.assign(f, mmF0()); draw(body); return; }
            if (e.target.closest('[data-x=apply]')) { mmState.f = f; closeSheet(); mmRedraw(); }
        };
        body.onchange = e => {
            if (e.target.id === 'f-min' || e.target.id === 'f-max') { f.min = num(body.querySelector('#f-min').value); f.max = num(body.querySelector('#f-max').value);
                if (f.min != null && f.max != null && f.min > f.max) [f.min, f.max] = [f.max, f.min]; const id = e.target.id; draw(body); body.querySelector('#' + id)?.focus(); }
            if (e.target.id === 'f-sold') { f.hideSold = e.target.checked; draw(body); body.querySelector('#f-sold')?.focus(); }
        };
        /* arrow keys move between options in a group (radio group pattern) */
        body.onkeydown = e => { const r = e.target.closest('[role=radio]'); if (!r || !/Arrow(Left|Right|Up|Down)/.test(e.key)) return; e.preventDefault();
            const opts = [...r.parentElement.querySelectorAll('[role=radio]')], i = opts.indexOf(r); opts[(i + (/Right|Down/.test(e.key) ? 1 : -1) + opts.length) % opts.length].focus(); };
    });
}

/* Search: a small bar that drops down over the shop, with live matches as you type.
   Back (button or swipe) and leaving MotoMart close it. */
const closeMmSearch = () => document.querySelectorAll('.mm-search').forEach(b => { b.classList.remove('on'); setTimeout(() => b.remove(), 180); });
function mmSearch(items) {
    document.querySelector('.mm-search')?.remove();
    const box = document.createElement('div'); box.className = 'mm-search'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Search MotoMart');
    const popular = [...new Set(items.filter(l => l.status === 'live').map(catGroup))].slice(0, 6);
    box.innerHTML = `<div class="mm-search-bar"><span class="mm-s-ico">${SEARCH_ICO}</span><input type="search" enterkeyhint="search" placeholder="Search helmets, guards, jerseys…" value="${esc(mmState.q)}" aria-label="Search"><button class="linkish" data-x="close">Cancel</button></div><div class="mm-sugg" role="listbox"></div>`;
    document.body.append(box);
    const input = box.querySelector('input'), list = box.querySelector('.mm-sugg');
    const close = closeMmSearch;
    const go = q => { mmState.q = q; mmState.review = false; close(); mmRedraw(); };
    const draw = () => {
        const q = input.value.trim();
        if (!q) { list.innerHTML = popular.length ? `<p class="mm-s-h">Popular</p><div class="chips">${popular.map(c => `<button class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''; return; }
        const hits = mmSort(items.filter(l => searchMatch(q, mmText(l))));
        list.innerHTML = hits.length ? hits.slice(0, 6).map(l => { const img = photo(l); return `<button class="mm-s-row" data-id="${l.id}"><span class="mm-s-img">${img ? thumbImg(l) : catIco(catGroup(l))}</span>
                <span class="grow"><b>${markWords(esc(l.product_name), q)}</b><small>${MM_KIND[kindOf(l)]} · ${esc(catGroup(l))}${l.status === 'sold' ? ' · sold' : ''}</small></span><b class="mm-s-price">${lprice(l)}</b></button>`; }).join('')
            + `<button class="mm-s-all" data-all="1">See all ${hits.length} result${hits.length === 1 ? '' : 's'} for “${esc(q)}” ›</button>`
            : `<p class="mm-s-none">Nothing matches “${esc(q)}” yet.</p>`;
    };
    input.oninput = draw;
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(input.value.trim()); } if (e.key === 'Escape') close(); };
    box.onclick = e => {
        if (e.target === box || e.target.closest('[data-x=close]')) return close();
        const c = e.target.closest('[data-q]'); if (c) { input.value = c.dataset.q; draw(); input.focus(); return; }
        if (e.target.closest('[data-all]')) return go(input.value.trim());
        const r = e.target.closest('[data-id]'); if (r) { close(); listingDetail(items.find(l => String(l.id) === r.dataset.id)); }
    };
    draw(); requestAnimationFrame(() => { box.classList.add('on'); input.focus(); });
}

/* WhatsApp shares never carry the seller's full name or number: members open the app to contact them */
const maskName = n => String(n || '').trim().split(/\s+/).filter(Boolean).map(w => w[0] + '•'.repeat(Math.min(Math.max(w.length - 1, 2), 5))).join(' ') || '–';
const maskPhone = p => { const d = String(p || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `${d.slice(0, 2)}••••••${d.slice(-2)}` : '–'; };
function sellPostText(l) {
    const url = `https://roninwb.in/app/#motomart/${l.id}`, k = kindOf(l);
    if (k === 'new') return `🛠️ *RWB MOTOMART · Accessories*\n\n${l.product_name}\nCategory: ${catGroup(l)}\nPrice: ${lprice(l)}${l.details ? `\n\n${l.details}` : ''}\n\n👉 See it and open the store page in the RWB App: ${url}`;
    if (k === 'merch') return `🔥 *RWB MERCH*\n\n${l.product_name}\nPrice: ${lprice(l)}${l.details ? `\n${l.details}` : ''}\n\n👉 Order in the RWB App: ${url}`;
    return `📌 *RWB MOTOMART · Pre-owned*\n\nProduct Name: ${l.product_name}\nSize: ${l.size || '–'}\nCategory: ${l.category}\nAge: ${l.age || '–'}\nCondition: ${l.condition || '–'}\nReason for Selling: ${l.reason || '–'}\nSelling Price: ${lprice(l)}\nSeller: ${maskName(l.seller_name)} · ${maskPhone(l.seller_phone)}${l.details ? `\n\n${l.details}` : ''}\n\n🔒 The seller's contact is in the RWB App only.\n👉 Photos & contact: ${url}`;
}
/* MotoMart share card: 1080×1350 with the product photo, kind, name, price and details (never the seller's name or number) */
async function listingCard1080(l) {
    const W = 1080, H = 1350, PH = 760, L = 64, k = kindOf(l), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), D = "'Barlow Condensed','Arial Narrow',sans-serif", F = "'Barlow',system-ui,sans-serif";
    await Promise.all(['800 100px "Barlow Condensed"', '600 40px "Barlow"', '700 40px "Barlow"'].map(f => document.fonts?.load(f).catch(() => {})));
    x.fillStyle = '#0f0b09'; x.fillRect(0, 0, W, H);
    const src = allPhotos(l)[0], im = src ? await cardImg(src).catch(() => null) : null;
    if (im) {   /* blurred fill behind, the whole product in front */
        const c = Math.max(W / im.naturalWidth, PH / im.naturalHeight), f = Math.min(W / im.naturalWidth, PH / im.naturalHeight);
        x.save(); x.beginPath(); x.rect(0, 0, W, PH); x.clip(); x.filter = 'blur(40px) brightness(.55)';
        x.drawImage(im, (W - im.naturalWidth * c) / 2 - 40, (PH - im.naturalHeight * c) / 2 - 40, im.naturalWidth * c + 80, im.naturalHeight * c + 80);
        x.filter = 'none'; x.drawImage(im, (W - im.naturalWidth * f) / 2, (PH - im.naturalHeight * f) / 2, im.naturalWidth * f, im.naturalHeight * f); x.restore();
    } else { const g = x.createLinearGradient(0, 0, W, PH); g.addColorStop(0, '#3a1d0e'); g.addColorStop(.55, '#a8431a'); g.addColorStop(1, '#f0712f'); x.fillStyle = g; x.fillRect(0, 0, W, PH);
        x.fillStyle = 'rgba(255,255,255,.9)'; x.textAlign = 'center'; x.font = `800 96px ${D}`; x.fillText('RWB MOTOMART', W / 2, PH / 2 + 30); x.textAlign = 'left'; }
    const fade = x.createLinearGradient(0, PH - 200, 0, PH + 2); fade.addColorStop(0, 'rgba(15,11,9,0)'); fade.addColorStop(1, '#0f0b09'); x.fillStyle = fade; x.fillRect(0, PH - 200, W, 202);
    /* kind badge on the photo */
    const kt = { used: 'PRE-OWNED', new: 'ACCESSORIES', merch: 'RWB MERCH' }[k]; x.font = `700 28px ${F}`; const kw = x.measureText(kt).width + 48;
    x.fillStyle = k === 'merch' ? '#f0712f' : 'rgba(15,11,9,.72)'; x.beginPath(); x.roundRect(L, 48, kw, 56, 28); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(kt, L + 24, 78);
    /* name, price, details */
    x.textBaseline = 'alphabetic'; let y = PH + 14;
    x.fillStyle = '#f5a06d'; x.font = `700 28px ${F}`; x.fillText([...catGroup(l).toUpperCase()].join(String.fromCharCode(8202)).slice(0, 60), L, y += 30);
    x.fillStyle = '#fff'; x.font = `800 84px ${D}`;
    const words = String(l.product_name || '').toUpperCase().split(/\s+/), lines = []; let ln = '';
    for (const w of words) { const t = ln ? ln + ' ' + w : w; if (x.measureText(t).width > W - 2 * L && ln) { lines.push(ln); ln = w; } else ln = t; }
    if (ln) lines.push(ln); if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].replace(/\s*\S*$/, '') + '…'; }
    for (const t of lines) x.fillText(t, L, y += 82);
    y += 26; x.font = `800 72px ${D}`; const pr = lprice(l), pw = x.measureText(pr).width + 56;
    const pg = x.createLinearGradient(L, 0, L + pw, 0); pg.addColorStop(0, '#ffa766'); pg.addColorStop(1, '#cf5119');
    x.fillStyle = pg; x.beginPath(); x.roundRect(L, y, pw, 92, 22); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(pr, L + 28, y + 50);
    const chips = (k === 'used' ? [l.condition, l.size && `Size ${l.size}`, l.age] : k === 'new' ? [l.link && hostOf(l.link)] : ['Official RWB']).filter(Boolean);
    let cx = L + pw + 20; x.font = `600 28px ${F}`;
    for (const c of chips) { const cw = x.measureText(c).width + 40; if (cx + cw > W - L) break; x.fillStyle = 'rgba(255,255,255,.1)'; x.beginPath(); x.roundRect(cx, y + 18, cw, 56, 28); x.fill(); x.fillStyle = 'rgba(255,255,255,.88)'; x.fillText(c, cx + 20, y + 47); cx += cw + 12; }
    await cardBrand(x, W, H, k === 'merch' ? 'ORDER NOW' : k === 'new' ? 'SEE IT' : 'SEE IN APP');
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .9));
    return new File([blob], `rwb-motomart-${l.id}.jpg`, { type: 'image/jpeg' });
}
async function shareListing(l) {
    return shareCard(await listingCard1080(l), sellPostText(l), l.product_name);
}

/* RWB Merch "Get now": the post's own link (Google Form, store…) if it has one, otherwise RWB's Instagram DM.
   (No WhatsApp: the old "Direct orders to WhatsApp" switch was removed in Nov 2026.) */
const IG_DM = () => SITE.INSTAGRAM_DM_URL || 'https://ig.me/m/ronin_warriors_bengal';
const merchHref = l => l.link && safeUrl(l.link) !== '#' ? safeUrl(l.link) : IG_DM();

function listingDetail(l) {
    if (!l) return toast('That post is no longer available', true);
    const own = mine(l), adm = isMod(), judge = isAdmin() || (adm && !own), k = kindOf(l), sold = l.status === 'sold', team = k !== 'used';
    const pics = allPhotos(l);
    const fact = (key, v) => v ? `<dt>${key}</dt><dd>${esc(v)}</dd>` : '';
    const contact = `Hi ${firstOf(l.seller_name)}, I saw your ${l.product_name} (${lprice(l)}) on RWB MotoMart. Is it still available?`;
    const statusTxt = { live: 'Available', sold: k === 'used' ? 'Sold' : 'Sold out', pending: 'Waiting for approval', rejected: 'Not approved' }[l.status];
    openSheet(l.product_name, `<div class="mm-detail${sold ? ' is-sold' : ''}">
        <div class="mm-gal">${pics.length ? `<div class="gallery">${pics.map((u, i) => `<img src="${esc(u)}" alt="Photo ${i + 1} of ${esc(l.product_name)}" referrerpolicy="no-referrer">`).join('')}</div>`
            : `<div class="mm-gal-ph"${l.link ? ` data-link="${esc(safeUrl(l.link))}"` : ''}><span class="mm-ph">${catIco(catGroup(l))}</span></div>`}
            <span class="mm-kind k-${k}">${MM_KIND[k]}</span>${sold ? `<span class="mm-sold">${statusTxt}</span>` : ''}${l.status === 'live' && (adm || own) && !(soon(l) && !adm) ? `<button class="evt-sharebtn mm-share" data-x="share" aria-label="Share">${EVT_ICON.share}</button>` : ''}</div>
        ${pics.length > 1 ? `<p class="small muted" style="text-align:center;margin-top:4px">Swipe for ${pics.length} photos</p>` : ''}
        <div class="mm-d-head"><b class="mm-price">${lprice(l)}</b>${soon(l) && l.status === 'live' ? '' : `<span class="badge ${l.status === 'live' ? 'ok' : sold ? '' : 'orange'}">${statusTxt}</span>`}</div>
        <p class="mm-d-cat">${esc(catGroup(l))}${k === 'new' && l.link ? ` · from <b>${esc(hostOf(l.link))}</b>` : ''}</p>
        ${l.status === 'rejected' && l.reject_reason ? `<p class="warn" style="margin:8px 0">Admin note: ${esc(l.reject_reason)}. Edit the post to send it again.</p>` : ''}
        ${l.status === 'pending' && own && !isAdmin() ? `<p class="warn" style="margin:8px 0">${adm ? 'An admin or another coordinator' : 'An admin or coordinator'} will check and publish your post, usually within 24 hours.</p>` : ''}
        ${sold && k === 'used' ? `<p class="mm-note">This item is sold. The post and its photos are deleted on ${fmtDate(goneOn(l).toISOString().slice(0, 10))}.</p>` : ''}
        ${k === 'used' ? `<dl class="facts">${fact('Size', l.size)}${fact('Age', l.age)}${fact('Condition', l.condition)}${fact('Reason', l.reason)}${fact('Seller', firstOf(l.seller_name))}${fact('Posted', l.published_at ? fmtDate(String(l.published_at).slice(0, 10)) : '')}</dl>` : ''}
        ${l.details ? `<p style="margin:10px 0 16px">${linkify(l.details)}</p>` : ''}
        <div class="list">
            ${k === 'new' && l.link && !sold ? `<a class="btn block mm-cta" href="${esc(safeUrl(l.link))}" target="_blank" rel="noopener noreferrer">Check product ↗</a><p class="small muted" style="text-align:center;margin-top:-4px">Sold by ${esc(hostOf(l.link) || 'the store')}, not by RWB. Price and stock can change.</p>` : ''}
            ${k === 'merch' && !sold && soon(l) ? `<span class="btn block mm-soon" role="note">Coming Soon</span>` : ''}
            ${k === 'merch' && !sold && !soon(l) ? `<a class="btn block mm-cta" href="${esc(merchHref(l))}" target="_blank" rel="noopener noreferrer">Get now</a>` : ''}
            ${k === 'used' && !own && l.status === 'live' ? `<a class="btn wa block" href="${waTo(l.seller_phone, contact)}" target="_blank" rel="noopener">Message seller on WhatsApp</a>` : ''}
            ${judge && l.status === 'pending' ? `<div class="btns"><button class="btn ghost" data-x="reject">Reject</button><button class="btn" data-x="approve">Approve</button></div>` : ''}
            ${(own && k === 'used' || adm && k === 'merch') && ['live', 'sold'].includes(l.status) ? `<button class="btn ${l.status === 'live' ? '' : 'ghost'} block" data-x="toggle">${l.status === 'live' ? (team ? 'Mark as sold out' : 'Mark as sold') : (team ? 'Back in stock' : 'Put back on sale')}</button>` : ''}
            ${own && k === 'used' || adm && team ? '<button class="btn ghost block" data-x="edit">Edit</button>' : ''}
            ${!own && k === 'used' && l.status === 'live' ? `<button class="linkish" data-report="listing" data-ref="${l.id}" data-label="${esc(l.product_name + ' · ' + (l.seller_name || ''))}" style="margin:6px auto 0;display:block;color:var(--muted)">🚩 Report this post</button>` : ''}
            ${own || adm ? '<button class="btn danger block" data-x="del">Delete</button>' : ''}
        </div></div>`, body => {
        const ph = body.querySelector('.mm-gal-ph[data-link]'); if (ph) accObs.observe(ph);
        const on = (x, fn) => { const b = body.querySelector(`[data-x=${x}]`); if (b) b.onclick = () => fn(b); };
        const after = async msg => { await load.listings(true); closeSheet(); render(); toast(msg); };
        on('approve', b => busy(b, async () => { await api.setListingStatus(l.id, 'live'); await after('Approved. It’s live and members are notified.'); }));
        on('reject', b => { const r = window.prompt('Reason (the seller will see this):', 'Please add clearer photos'); if (r === null) return; busy(b, async () => { await api.setListingStatus(l.id, 'rejected', r.trim() || null); await after('Rejected'); }); });
        on('toggle', b => busy(b, async () => { await api.setListingStatus(l.id, l.status === 'live' ? 'sold' : 'live'); await after(l.status === 'live' ? (team ? 'Marked as sold out' : `Marked as sold 🎉 It’s removed after ${SOLD_DAYS} days.`) : 'Back on sale'); }));
        on('share', b => { if (b.disabled) return; b.disabled = true; shareListing(l).catch(er => toast(er.message || 'Could not share', true)).finally(() => { b.disabled = false; }); });
        on('edit', () => team ? teamForm(l, k) : listingForm(l));
        on('del', async b => { if (await confirmBox(l.static ? 'Remove this item from MotoMart?' : 'Delete this post and its photos?')) busy(b, async () => { await (l.static ? api.hideStoreItem(l.id) : api.deleteListing(l)); await after(l.static ? 'Removed from MotoMart' : 'Deleted'); }); });
    });
}

/* category picker: the fixed list, in groups (no "Other"). An old post keeps its old name until it's re-saved. */
function catField(list, cur) {
    const opt = c => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`;
    const body = list === MM_CATS ? MM_GROUPS.map(([g, items]) => `<optgroup label="${esc(g)}">${items.map(i => opt(i[0])).join('')}</optgroup>`).join('') : list.map(opt).join('');
    return `<label>Category<select name="category" required><option value="">Choose…</option>${cur && !list.includes(cur) ? opt(cur) : ''}${body}</select></label>
        <label class="sub-l" hidden>Type <span class="hint">helps riders find it</span><select name="subcat"></select></label>`;
}
const catValue = d => d.category;
/* the Type list follows the chosen category (SUBCATS); the post's current type, or the one its name suggests, is picked */
function subWire(root, l) {
    const cat = root.querySelector('select[name=category]'), wrap = root.querySelector('.sub-l'), sel = wrap?.querySelector('select');
    if (!cat || !sel) return;
    const draw = () => { const def = SUBCATS[cat.value]; wrap.hidden = !def;
        if (!def) { sel.innerHTML = ''; return; }
        const pick = subOf({ ...(l || {}), kind: 'new', category: cat.value, product_name: root.querySelector('[name=product_name]')?.value || l?.product_name || '' });
        sel.innerHTML = def.map(([n]) => `<option${n === pick ? ' selected' : ''}>${esc(n)}</option>`).join(''); };
    cat.addEventListener('change', draw); draw();
}
const subValue = d => SUBCATS[d.category]?.some(([n]) => n === d.subcat) ? d.subcat : null;

/* photos: up to MAX, shown as small tiles you can remove */
function photoPicker(body, kept, removed, added, MAX, onChange = () => {}) {
    const thumbs = body.querySelector('#thumbs');
    const draw = () => {
        thumbs.innerHTML = [...kept.map(p => ({ src: api.photoUrl(p), k: 'k:' + p })), ...added.map((f, i) => ({ src: f.url, k: 'a:' + i }))]
            .map(t => `<div class="thumb"><img src="${esc(t.src)}" alt=""><button type="button" aria-label="Remove photo" data-k="${esc(t.k)}">✕</button></div>`).join('');
        body.querySelector('.file-pick').hidden = kept.length + added.length >= MAX;
        onChange();
    };
    thumbs.onclick = e => {
        const k = e.target.closest('button')?.dataset.k; if (!k) return;
        if (k.startsWith('k:')) { const p = k.slice(2); kept.splice(kept.indexOf(p), 1); removed.push(p); }
        else { const i = Number(k.slice(2)); URL.revokeObjectURL(added[i].url); added.splice(i, 1); }
        draw();
    };
    body.querySelector('#pics').onchange = async e => {
        const all = [...e.target.files]; e.target.value = '';
        if (all.length > MAX - kept.length - added.length) toast(`Up to ${MAX} photo${MAX === 1 ? '' : 's'}: the first ${Math.max(0, MAX - kept.length - added.length)} are added`);
        for (const f of all.slice(0, MAX - kept.length - added.length)) {
            try { const c = await mmPhoto(f); added.push({ file: c, url: URL.createObjectURL(c) }); draw(); }
            catch (err) { toast(err.message, true); }
        }
    };
    draw();
}
/* MotoMart photos: only real pictures (JPG, PNG, WebP, HEIC), under 15 MB, shrunk on the phone to a ~200 KB JPEG.
   The database also refuses anything that isn't a small JPEG/WebP in the poster's own folder (setup file 65). */
const MM_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';
async function mmPhoto(f) {
    const okType = /^image\/(jpe?g|png|webp|heic|heif)$/i.test(f.type) || (!f.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (!okType) throw new Error('Please choose a photo (JPG, PNG, WebP or HEIC). Other files can’t be added.');
    if (f.size > 15 * 1024 * 1024) throw new Error('That photo is over 15 MB. Please choose a smaller one or take a screenshot.');
    const c = await compressImage(f, 1400, 200e3);
    if (c.size > 400 * 1024) throw new Error('That photo couldn’t be made small enough. Try a screenshot of it.');
    return c;
}

function listingForm(l = null) {
    const r = l ? { ...l } : { seller_name: firstName(state.me), seller_phone: state.me.phone || '', photos: [] };
    const kept = [...(r.photos || [])], removed = [], added = [];
    const MAX = 4, cur = l ? catGroup(l.category) : '';
    openSheet(l ? 'Edit post' : 'Sell on MotoMart', `<form id="lf">
        ${l ? '' : `<p class="small muted">${isAdmin() ? 'As an admin, your post goes live at once.' : 'Your post goes live after an admin or coordinator approves it, usually within 24 hours.'} Members can then message you on WhatsApp. Once you mark it sold, it’s removed after ${SOLD_DAYS} days.</p>`}
        <fieldset><legend>Photos <span class="hint muted small">(1 to ${MAX}, clear and well lit · JPG, PNG or HEIC)</span></legend>
            <div class="thumbs" id="thumbs"></div>
            <label class="file-pick"><input type="file" accept="${MM_ACCEPT}" multiple id="pics"><span>📷 Add photos</span></label></fieldset>
        <label>Product name<input name="product_name" required maxlength="120" placeholder="e.g. Axor Apex helmet, matte black" value="${esc(r.product_name || '')}"></label>
        ${catField(MM_CATS, cur)}
        <div class="grid2">
            <label>Size<input name="size" maxlength="60" placeholder="L / 42 / Free size" value="${esc(r.size || '')}"></label>
            <label>Age<input name="age" maxlength="60" placeholder="e.g. 8 months" value="${esc(r.age || '')}"></label>
        </div>
        <label>Condition<select name="condition" required><option value="">Choose…</option>${CONDITIONS.map(c => `<option${c === r.condition ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
        <label>Reason for selling<input name="reason" maxlength="300" value="${esc(r.reason || '')}"></label>
        <label>Selling price (₹)<input name="price" type="number" required min="0" step="1" inputmode="numeric" value="${esc(r.price ?? '')}"></label>
        <label>More details <span class="hint">optional</span><textarea name="details" maxlength="1000" placeholder="Bill available? Any scratches? Pickup area?">${esc(r.details || '')}</textarea></label>
        <div class="grid2">
            <label>Seller name<input name="seller_name" required maxlength="80" value="${esc(r.seller_name || '')}"></label>
            <label>Seller WhatsApp<input name="seller_phone" required inputmode="tel" value="${esc(r.seller_phone || '')}"></label>
        </div>
        <p class="small muted">Shared on WhatsApp, your name and number are hidden (like A•••• S•• · 98••••••10). Members see them only inside the app.</p>
        <button class="btn block">${l ? (l.status === 'rejected' ? 'Save and send for approval' : 'Save changes') : isAdmin() ? 'Publish' : 'Send for approval'}</button>
    </form>`, body => {
        photoPicker(body, kept, removed, added, MAX);
        subWire(body, l);
        body.querySelector('#lf').onsubmit = e => {
            e.preventDefault();
            if (kept.length + added.length === 0) return toast('Please add at least one photo', true);
            const d = Object.fromEntries(new FormData(e.target));
            const phone = d.seller_phone.replace(/\D/g, '').slice(-10);
            if (phone.length !== 10) return toast('Seller WhatsApp needs 10 digits', true);
            const category = catValue(d); if (!category) return toast('Choose a category', true);
            const rec = { id: l?.id, kind: 'used', photos: kept.concat(removed), product_name: d.product_name.trim(), category, subcat: subValue(d), size: d.size.trim() || null, age: d.age.trim() || null,
                condition: d.condition, reason: d.reason.trim() || null, price: Number(d.price), details: d.details.trim() || null, seller_name: d.seller_name.trim(), seller_phone: phone };
            busy(e.submitter, async () => {
                await api.saveListing(rec, added.map(a => a.file), removed);
                added.forEach(a => URL.revokeObjectURL(a.url));
                await load.listings(true); closeSheet();
                if (location.hash.startsWith('#motomart')) render(); else location.hash = '#motomart';
                toast(l && l.status !== 'rejected' ? 'Saved' : isAdmin() ? 'Live on MotoMart 👍' : 'Sent for approval 👍');
            });
        };
    });
}

/* Read a product page's title and picture (free preview service). Returns {title, image}; blank when the store blocks it. */
async function linkPreview(url) {
    try {
        const j = await (await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url), { signal: AbortSignal.timeout?.(9000) })).json();
        const image = j?.data?.image?.url || '';
        return { title: String(j?.data?.title || '').trim(), image: /^https:\/\//i.test(image) ? image : '' };
    } catch { return { title: '', image: '' }; }
}

/* Admins and coordinators: list a new accessory or RWB merch. Goes live at once. */
function teamForm(l = null, kind = 'new') {
    if (!isMod()) return;
    let k = l ? kindOf(l) : kind, image_url = l?.image_url || '', pv = 0;
    const kept = [...(l?.photos || [])], removed = [], added = [];
    openSheet(l ? 'Edit listing' : 'List on MotoMart', `<form id="tf">
        ${l ? '' : `<div class="seg" role="tablist"><button type="button" role="tab" data-k="new" aria-selected="${k === 'new'}">Accessory</button><button type="button" role="tab" data-k="merch" aria-selected="${k === 'merch'}">RWB Merch</button></div>`}
        <p class="small muted" id="tf-help"></p>
        <label><span id="link-l"></span><input name="link" type="url" inputmode="url" maxlength="1000" placeholder="https://…" value="${esc(l?.link || '')}"></label>
        <div class="tf-pv" id="tf-pv" hidden></div>
        <label>Product name<input name="product_name" required maxlength="120" placeholder="e.g. Mototorque crash guard for Ronin" value="${esc(l?.product_name || '')}"></label>
        <div id="tf-cat"></div>
        <label class="switch tf-soon"><span>Coming Soon<span class="hint" style="display:block">Tease it before launch: members see “Coming Soon” and can’t order or contact anyone. No price needed. Turn it off when it’s ready.</span></span><input type="checkbox" name="soon"${l && soon(l) ? ' checked' : ''}></label>
        <label class="switch tf-free"><span>Free<span class="hint" style="display:block">Given away at no cost. Shown as “Free” instead of a price.</span></span><input type="checkbox" name="free"${l && kindOf(l) === 'merch' && !soon(l) && Number(l.price) === 0 ? ' checked' : ''}></label>
        <label id="tf-price">Price (₹)<input name="price" type="number" required min="0" step="1" inputmode="numeric" value="${esc(l && soon(l) ? '' : l?.price ?? '')}"></label>
        <label>Description <span class="hint">optional</span><textarea name="details" maxlength="1000" placeholder="Fits Ronin 225? Colour, sizes, offer…">${esc(l?.details || '')}</textarea></label>
        <fieldset><legend>Photo <span class="hint muted small" id="ph-hint"></span></legend>
            <div class="thumbs" id="thumbs"></div>
            <label class="file-pick"><input type="file" accept="${MM_ACCEPT}" multiple id="pics"><span>📷 Add photo or screenshot</span></label></fieldset>
        <button class="btn block">${l ? 'Save changes' : isAdmin() ? 'Publish' : 'Send for approval'}</button>
    </form>`, body => {
        const f = body.querySelector('#tf'), pvBox = body.querySelector('#tf-pv'), link = f.link;
        const needPhoto = () => !image_url && kept.length + added.length === 0;
        const drawPv = (state_, msg = '') => {
            pvBox.hidden = !state_;
            pvBox.className = 'tf-pv ' + (state_ || '');
            pvBox.innerHTML = state_ === 'busy' ? '<span class="spin"></span> Getting the picture from the website…'
                : state_ === 'ok' ? `<img src="${esc(image_url)}" alt="" referrerpolicy="no-referrer"><span class="grow"><b>✓ Picture found on the website</b><small>${kept.length + added.length ? 'Your own photo is shown first.' : 'This is shown on MotoMart. Add your own photo below to use that instead.'}</small></span><button type="button" class="linkish" data-x="pv-off">Remove</button>`
                : state_ === 'none' ? `<span class="grow"><b>Couldn’t get a picture from this website</b><small>${msg || 'Please add one photo or a screenshot of the product below.'}</small></span>` : '';
            const off = pvBox.querySelector('[data-x=pv-off]'); if (off) off.onclick = () => { image_url = ''; drawPv('none', 'Add one photo or a screenshot below.'); hint(); };
        };
        const hint = () => { const h = body.querySelector('#ph-hint'); if (h) h.textContent = needPhoto() ? '(needed: 1 photo or screenshot)' : '(optional)'; };
        const fetchPv = async () => {
            const u = link.value.trim(); if (!/^https?:\/\//i.test(u)) return;
            const my = ++pv; drawPv('busy');
            const r = await linkPreview(u); if (my !== pv || !f.isConnected) return;
            if (r.image) { image_url = r.image; drawPv('ok'); } else { image_url = ''; drawPv('none'); }
            if (r.title && !f.product_name.value.trim()) f.product_name.value = r.title.replace(/\s*[|–-]\s*[^|–-]*$/, '').slice(0, 120);
            hint();
        };
        const freeUI = () => {
            const m = k === 'merch', sn = m && f.soon.checked, fr = m && !sn && f.free.checked;
            body.querySelector('.tf-soon').hidden = !m;
            body.querySelector('.tf-free').hidden = !m || sn;
            body.querySelector('#tf-price').hidden = sn || fr; f.price.required = !(sn || fr);
        };
        f.free.onchange = f.soon.onchange = freeUI;
        const setKind = nk => {
            k = nk;
            body.querySelectorAll('.seg [data-k]').forEach(b => b.setAttribute('aria-selected', b.dataset.k === k));
            const when = isAdmin() || k === 'new' ? 'It goes live at once' : 'An admin or another coordinator approves it, then it goes live';   /* accessories need no approval (file 105) */
            body.querySelector('#tf-help').textContent = k === 'new' ? `An accessory from a store. ${when} on the app and roninwb.in. Members tap “Check product” to open the store page.`
                : `RWB merch. ${when} on the app and roninwb.in, and members get a notification.`;
            body.querySelector('#link-l').innerHTML = k === 'new' ? 'Product link <span class="hint">the store page</span>' : 'Order link <span class="hint">optional · Google Form or any website. “Get now” opens it; with no link it opens RWB’s Instagram DM</span>';
            link.required = k === 'new';
            if (!l) f.querySelector('button.btn.block').textContent = isAdmin() || k === 'new' ? 'Publish' : 'Send for approval';
            freeUI();
            const cur = l?.category || ''; const list = k === 'merch' ? MERCH_CATS : MM_CATS;
            body.querySelector('#tf-cat').innerHTML = catField(list, l ? catGroup({ ...l, kind: k }) : '');
            subWire(body, l);
        };
        body.querySelectorAll('.seg [data-k]').forEach(b => b.onclick = () => setKind(b.dataset.k));
        setKind(k);
        photoPicker(body, kept, removed, added, l?.static ? 1 : 3, () => { hint(); if (image_url && !pvBox.hidden) drawPv('ok'); });
        if (image_url) drawPv('ok');
        link.addEventListener('change', fetchPv);
        link.addEventListener('paste', () => setTimeout(fetchPv, 50));
        f.onsubmit = e => {
            e.preventDefault();
            const d = Object.fromEntries(new FormData(f));
            if (pvBox.classList.contains('busy')) return toast('One moment, still reading the website…');
            if (needPhoto()) return toast('Add one photo or a screenshot of the product', true);
            const category = catValue(d); if (!category) return toast('Choose a category', true);
            const rec = { id: l?.id, kind: k, photos: kept.concat(removed), product_name: d.product_name.trim(), category, subcat: k === 'merch' ? null : subValue(d), price: k === 'merch' && (f.soon.checked || f.free.checked) ? 0 : Number(d.price), coming_soon: k === 'merch' && f.soon.checked,
                details: d.details.trim() || null, link: d.link.trim() || null, image_url: image_url || null,
                seller_name: null, seller_phone: null, wa_orders: false,
                size: null, age: null, condition: null, reason: null };
            busy(e.submitter, async () => {
                if (l?.static) await api.saveStoreItem(l.id, { n: rec.product_name, c: rec.category, s: rec.subcat, p: rec.price, d: rec.details, l: rec.link, m: rec.image_url }, added[0]?.file || null, l.image_url);   /* curated item (file 108): only the change is saved; a new photo goes to GitHub */
                else await api.saveListing(rec, added.map(a => a.file), removed);
                added.forEach(a => URL.revokeObjectURL(a.url));
                await load.listings(true); closeSheet();
                mmState.branch = k; mmState.cat = 'all'; mmState.sub = '';
                if (location.hash.startsWith('#motomart')) render(); else location.hash = '#motomart';
                toast(l ? 'Saved' : isAdmin() || k === 'new' ? `Live on MotoMart${k === 'merch' ? ' · members are notified' : ''} 👍` : 'Sent for approval 👍');
            });
        };
    });
}

async function adminMotoMart() {
    state.myId ??= await api.myId();
    const pend = (await load.listings(true)).filter(l => l.status === 'pending' && (isAdmin() || !mine(l)));   /* coordinators don't approve their own */
    $('#admin-body').innerHTML = pend.length ? `<p class="small muted" style="margin-bottom:10px">Check photos, price and details, then approve. Members are notified when a post goes live. You can then share it to the WhatsApp group from the post.</p><div class="mm-grid">${pend.map(listingCard).join('')}</div>`
        : '<div class="card empty"><b>All clear</b>No MotoMart posts waiting for approval.</div>';
    actions.listing = el => listingDetail(pend.find(l => String(l.id) === el.dataset.id));
}

/* =================== Pookie chatbot =================== */
const CHAT_KEY = () => 'rwb-chat-' + (state.me?.id || 'x');
const chat = { msgs: null, busy: false, image: null, left: null };
const loadChat = () => { if (chat.msgs) return; try { chat.msgs = JSON.parse(localStorage.getItem(CHAT_KEY())) || []; } catch { chat.msgs = []; } };
const saveChat = () => { try { localStorage.setItem(CHAT_KEY(), JSON.stringify(chat.msgs.slice(-40))); } catch { /* ignore */ } };
const SUGGEST = ['Which chain lube works in monsoon?', 'What tyre pressure do RWB riders use?', 'Which engine oil for the Ronin 225?', 'Who are the RWB admins?', 'What is OWB? 👀', 'Ronin niye ekta joke bolo 😄'];
const AI_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/></svg>';

/* tiny, safe markdown: **bold**, *italic*, lists, links, paragraphs */
function md(text) {
    const lines = esc(String(text || '').replace(/\[\[[^\]]*\]\]/g, '').trim()).split(/\n/); let html = '', list = null;
    const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>')
        .replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    const close = () => { if (list) { html += `</${list}>`; list = null; } };
    for (const raw of lines) {
        const l = raw.trim(), ul = l.match(/^[-*•]\s+(.*)/), ol = l.match(/^\d+[.)]\s+(.*)/), h = l.match(/^#{1,4}\s+(.*)/);
        if (ul || ol) { const t = ul ? 'ul' : 'ol'; if (list !== t) { close(); html += `<${t}>`; list = t; } html += `<li>${inline((ul || ol)[1])}</li>`; }
        else { close(); if (h) html += `<p><b>${inline(h[1])}</b></p>`; else if (l) html += `<p>${inline(l)}</p>`; }
    }
    close(); return html;
}

/* a short summary of the rider's own bike data, so answers can be personal */
function riderContext() {
    const s = state.services || [], f = state.fuel || [], m = state.me || {};
    const last = s[0], ms = f.length ? mileageStats(f) : null;
    const odo = latestOdo(s, f)?.km || 0, due = odo ? nextService(s, odo) : null;
    return {
        first_name: firstName(m), bike: m.bike || null, odometer_km: odo || null,
        last_service: last ? { date: last.service_date, km: last.odometer_km, type: SERVICE_TYPES[last.service_type], number: last.service_no, items: last.items } : null,
        next_service_due: due ? { km: due.km, date: due.date, which: due.label, status: due.status || 'on track' } : null,
        average_kmpl: ms?.avg ? Number(ms.avg.toFixed(1)) : null, last_tank_kmpl: ms?.last ? Number(ms.last.toFixed(1)) : null
    };
}

async function viewChat() {
    loadChat();
    await Promise.all([load.services().catch(() => []), load.fuel().catch(() => [])]);
    /* Dec 2026 (Bodhi): a full-screen chat like WhatsApp / ChatGPT: own header (back, Pookie, new chat), no tab bar,
       Pookie's replies as plain full-width text (easier to read), the rider's as bubbles, one pill composer docked
       on top of the keyboard (photo inside the pill, send appears when there's something to send). */
    app.innerHTML = `${demoBar()}<header class="top chat-top">
            <button class="icon-btn chat-back" data-act="chat-close" aria-label="Close Pookie">${CHAT_BACK}</button>
            <span class="pk-ava chat-ava" aria-hidden="true">${POOKIE_FACE}</span>
            <div class="grow chat-who"><b>Pookie</b><span>RWB AI</span></div>
            <a class="chat-teach" href="#teach">${ICON.book}<span>Teach Pookie</span><i class="dot" id="teach-dot" hidden></i></a>
            <button class="icon-btn" data-act="clear" id="chat-new" aria-label="New chat"${chat.msgs.length ? '' : ' hidden'}>${CHAT_NEW}</button>
        </header>
        <div id="chatlog" class="chatlog" aria-live="polite"></div>
        <form id="ask" class="askbar">
            <div id="att" class="att" hidden></div>
            <div class="ask-pill">
                <label class="ask-photo" aria-label="Add a photo">${CAM_ICON}<input type="file" accept="image/*,.heic,.heif" id="aphoto" hidden></label>
                <textarea id="q" rows="1" maxlength="1500" placeholder="Message Pookie" aria-label="Your question" enterkeyhint="send"></textarea>
                <button class="send" aria-label="Send" disabled>${CHAT_SEND}</button>
            </div>
            <p class="ai-note" id="left" hidden></p>
        </form>`;
    drawChat();
    api.teach?.stats().then(st => { pookieDot(st?.urgent || 0); const d = $('#teach-dot'); if (d) d.hidden = !st?.urgent; }).catch(() => {});
    const q = $('#q'), form = $('#ask'), send = form.querySelector('.send');
    const can = () => { send.disabled = chat.busy || (!q.value.trim() && !chat.image); };
    const grow = () => { q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 132) + 'px'; can(); };
    q.oninput = grow; chat.can = can;
    /* keyboard opening: keep the newest message in view (the composer sits on the keyboard) */
    q.addEventListener('focus', () => setTimeout(() => window.scrollTo({ top: document.body.scrollHeight }), 250));
    q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); form.requestSubmit(); } };
    $('#aphoto').onchange = async e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try { const c = await compressImage(f, 1024, 180e3); chat.image = { file: c, url: URL.createObjectURL(c) }; drawAttach(); can(); }
        catch (err) { toast(err.message, true); }
    };
    form.onsubmit = e => { e.preventDefault(); sendChat(q.value); };
    actions = {
        clear: async () => { if (await confirmBox('Start a new chat? This clears the conversation on this phone.')) { chat.msgs = []; saveChat(); viewChat(); } },
        suggest: el => sendChat(el.textContent),
        'rm-att': () => { URL.revokeObjectURL(chat.image.url); chat.image = null; drawAttach(); can(); }
    };
    drawAttach(); chatLeft();
}
/* "N questions left today" only when it's getting low */
function chatLeft() { const l = $('#left'); if (!l) return; const n = chat.left; l.hidden = n == null || n > 3; l.textContent = n === 0 ? 'No questions left today. Back tomorrow!' : `${n} question${n === 1 ? '' : 's'} left today`; }
const CHAT_BACK = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
const CHAT_NEW = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const CHAT_SEND = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>';
const POOKIE_FACE = '<svg viewBox="0 0 24 24"><path class="pk-shell" d="M3.6 15.2A8.4 8.4 0 0 1 20.4 14v3.2a2.3 2.3 0 0 1-2.3 2.3H5.9a2.3 2.3 0 0 1-2.3-2.3z"/><rect class="pk-visor" x="6" y="11.2" width="12" height="5" rx="2.5"/><circle class="pk-eye" cx="9.7" cy="13.7" r="1.05"/><circle class="pk-eye" cx="14.3" cy="13.7" r="1.05"/></svg>';
function drawAttach() {
    const a = $('#att'); if (!a) return;
    a.hidden = !chat.image;
    a.innerHTML = chat.image ? `<div class="thumb"><img src="${esc(chat.image.url)}" alt="Photo to send"><button type="button" data-act="rm-att" aria-label="Remove photo">✕</button></div>` : '';
}
function drawChat() {
    const log = $('#chatlog'); if (!log) return;
    const nb = $('#chat-new'); if (nb) nb.hidden = !chat.msgs.length;
    log.innerHTML = chat.msgs.length ? chat.msgs.map(m => `<div class="msg ${m.role}">${m.img ? `<img src="${esc(m.img)}" alt="" class="msg-img">` : ''}${m.role === 'model' ? md(m.text) : `<p>${esc(m.text).replace(/\n/g, '<br>')}</p>`}${m.err ? '<p class="small" style="margin-top:6px"><button class="btn sm ghost" data-act="retry">Try again</button></p>' : ''}</div>`).join('')
        + (chat.busy ? '<div class="msg model typing"><span></span><span></span><span></span></div>' : '')
        : `<div class="chat-hello"><div class="pk-ava lg" aria-hidden="true">${POOKIE_FACE}</div><h2>Hey ${esc(firstName(state.me))}, Pookie here 🏍️</h2>
            <p class="muted">Ask me about Ronin care, gear, routes, RWB and this app, then keep the chat going with follow-ups. Bangla, Hindi or English, your choice. If I don't know something, I'll ask the warriors to teach me.</p>
            <div class="chips sugg">${SUGGEST.map(s => `<button class="chip" data-act="suggest">${esc(s)}</button>`).join('')}</div></div>`;
    actions.retry = () => { const last = [...chat.msgs].reverse().find(m => m.role === 'user'); chat.msgs = chat.msgs.filter(m => !m.err); if (last) { chat.msgs.pop(); sendChat(last.text); } };
    requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
}
async function sendChat(text) {
    text = (text || '').trim();
    if (chat.busy || (!text && !chat.image)) return;
    if (!text) text = 'What can you tell me from this photo?';
    let imgB64 = null, imgUrl = null;
    if (chat.image) {
        imgUrl = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(chat.image.file); });
        imgB64 = imgUrl.split(',')[1]; URL.revokeObjectURL(chat.image.url); chat.image = null; drawAttach();
    }
    chat.msgs.push({ role: 'user', text, img: imgUrl && imgUrl.length < 400e3 ? imgUrl : null });
    const q = $('#q'); if (q) { q.value = ''; q.style.height = 'auto'; }
    chat.busy = true; drawChat(); chat.can?.();
    let live = null, frame = 0;
    const onText = t => {
        if (!live) { live = { role: 'model', text: '' }; chat.msgs.push(live); chat.busy = false; drawChat(); }
        live.text = t;
        if (!frame) frame = requestAnimationFrame(() => {   /* redraw at most once per screen refresh */
            frame = 0; const el = [...document.querySelectorAll('#chatlog .msg.model')].pop();
            if (el) { el.innerHTML = md(live.text); window.scrollTo({ top: document.body.scrollHeight }); }
        });
    };
    try {
        const history = chat.msgs.filter(m => !m.err).slice(-12).map(m => ({ role: m.role, text: m.text }));   /* Pookie remembers the last 12 messages */
        const r = await api.ask(history, riderContext(), imgB64, onText);
        if (live) live.text = r.reply; else chat.msgs.push({ role: 'model', text: r.reply });
        chat.left = r.left;
        chatLeft();
    } catch (e) {
        if (live && live.text) live.text += '\n\n*(Connection lost. The answer may be incomplete.)*';
        else { if (live) chat.msgs.pop(); chat.msgs.push({ role: 'model', text: (e.message || 'Something went wrong. Please try again.') + (isAdmin() && e.detail ? `\n\n*Admin info: ${e.detail}*` : ''), err: true }); }
    } finally {
        chat.busy = false; saveChat(); drawChat(); chat.can?.();
    }
}

/* "N URGENT questions" on the Teach Pookie links (questions riders asked that Pookie didn't know) */
function teachUrgent(sel, chip) {
    if (isFam()) return;
    api.teach?.stats().then(st => { if (!isFam()) pookieDot(st?.urgent || 0); const el = $(sel); if (!el || !st?.urgent) return;
        el.innerHTML = chip ? `<b>Teach Pookie</b> · <span class="tq-urgent">URGENT</span> ${st.urgent} question${st.urgent > 1 ? 's' : ''} to answer`
            : `<span class="tq-urgent">URGENT</span> ${st.urgent} rider question${st.urgent > 1 ? 's' : ''} Pookie couldn't answer. Can you?`; }).catch(() => {});
}
/* =================== Teach Pookie: members answer Pookie's Ronin questions; admins check; Pookie learns =================== */
const TEACH_LEVELS = [[0, 'Rookie', 'helmet'], [30, 'Rider', 'bike'], [100, 'Mechanic', 'wrench'], [250, 'Road Guru', 'globe'], [500, 'Ronin Sensei', 'approve']];
const teachLevel = xp => { let i = 0; while (i + 1 < TEACH_LEVELS.length && xp >= TEACH_LEVELS[i + 1][0]) i++; const [from, name, ico] = TEACH_LEVELS[i], next = TEACH_LEVELS[i + 1];
    return { name, ico, next: next?.[1], need: next ? next[0] - xp : 0, p: next ? (xp - from) / (next[0] - from) : 1 }; };
async function viewTeach() {
    const skip = state.teachSkip ??= [];
    let d; try { d = await api.teach.next(skip); } catch (e) {
        app.innerHTML = top('Teach Pookie') + `<div class="card empty"><b>Teach Pookie isn't set up yet</b>${/function|could not find/i.test(e.message) ? 'An admin needs to run setup file 56 in Supabase.' : esc(e.message)}</div>`; return; }
    const st = d.stats || {}, lv = teachLevel(st.xp || 0), q = d.question;
    pookieDot(st.urgent || 0);
    app.innerHTML = top('Teach Pookie') + `
        <section class="teach-hero card">
            <div class="th-row"><span class="th-badge" aria-hidden="true">${ICON[lv.ico]}</span><div class="grow"><b class="th-level">${lv.name}</b>
                <span class="small muted">${st.xp || 0} XP${lv.next ? ` · ${lv.need} XP to ${lv.next}` : ' · top level!'}</span></div>
                <div class="th-num"><b>${st.approved || 0}</b><span>taught</span></div></div>
            <div class="th-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(lv.p * 100)}"><i style="width:${Math.round(lv.p * 100)}%"></i></div>
            <p class="small muted" style="margin-top:8px">Answer from your own experience with the Ronin. Pookie answers riders <b>only</b> from what warriors teach it, so every answer counts. Admins check each one first. <b>+10 XP</b> for each answer they approve.</p>
            ${st.urgent ? `<p class="small th-urgent"${q?.urgent ? '' : ' data-x="unskip" role="button" tabindex="0" style="cursor:pointer"'}><span class="tq-urgent">URGENT</span> ${st.urgent} question${st.urgent > 1 ? 's' : ''} from riders that Pookie couldn't answer${q?.urgent || !skip.length ? '' : ' · <b>Show</b>'}</p>` : ''}
        </section>
        ${q ? `<section class="teach-q card" id="tq">
            <div class="tq-head"><span class="pk-ava" aria-hidden="true">${POOKIE_FACE}</span><div><b>Pookie asks</b>${q.urgent ? '<span class="tq-urgent">URGENT</span>' : ''}<span class="tq-cat">${esc(q.category)}</span></div></div>
            ${q.urgent ? `<p class="small tq-why">A warrior asked Pookie this and it didn't know${q.asked > 1 ? ` (asked ${q.asked} times)` : ''}. Your answer helps right away.</p>` : ''}
            <p class="tq-text" id="tq-text" aria-live="polite">${esc(q.question)}</p>
            <form id="tqf"><label class="sr-only" for="tqa">Your answer</label>
                <textarea id="tqa" name="a" rows="4" maxlength="1500" placeholder="Share what you know: brands, km, prices, steps, what worked and what didn't…"></textarea>
                <div class="tq-btns"><button type="button" class="btn ghost sm" data-x="skip">Skip</button><button class="btn sm grow">Teach Pookie</button></div></form>
            <p class="small muted" style="margin-top:8px">${q.answers ? `${q.answers} rider${q.answers > 1 ? 's have' : ' has'} answered this already. Yours adds more.` : 'Nobody has answered this yet. Be the first!'}</p>
        </section>` : skip.length ? `<div class="card empty"><b>That's all for now</b>You skipped ${skip.length} question${skip.length > 1 ? 's' : ''}.<p style="margin-top:12px"><button type="button" class="btn sm" data-x="unskip">Show skipped questions</button></p></div>`
            : `<div class="card empty"><b>You've answered every question 🙌</b>Thank you! Admins add new questions regularly, so check back soon.</div>`}
        ${(st.top || []).length ? `<section class="section"><h2>Top teachers</h2><ol class="group teach-top">${st.top.map((t, i) => `<li class="${t.me ? 'me' : ''}"><span class="rk">${i + 1}</span><span class="grow"><b>${esc(t.name)}${t.me ? ' (you)' : ''}</b><span class="small muted">${t.approved} taught</span></span><b class="xp">${t.xp} XP</b></li>`).join('')}</ol></section>` : ''}
        <p class="small muted" style="text-align:center;margin:18px 8px 0">Pookie also reads the maintenance PDFs in Guides. Please don't share anyone's private details in answers.</p>`;
    /* skipped questions come back (a mistaken Skip used to hide an URGENT one until the app restarted) */
    app.querySelectorAll('[data-x=unskip]').forEach(el => el.onclick = () => { skip.length = 0; render(); });
    if (!q) return;
    /* Pookie "types" the question */
    const qt = $('#tq-text'), full = q.question;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) { let k = 0; qt.textContent = ''; const tick = () => { k += 2; qt.textContent = full.slice(0, k); if (k < full.length) setTimeout(tick, 14); }; tick(); }
    const f = $('#tqf');
    f.querySelector('[data-x=skip]').onclick = () => { skip.push(q.id); render(); };
    f.onsubmit = e => { e.preventDefault(); const t = f.a.value.trim();
        if (t.length < 8) return toast('Write a little more so Pookie can learn from it', true);
        busy(e.submitter, async () => { const before = st.xp || 0, s2 = await api.teach.answer(q.id, t);
            const card = $('#tq'); card.classList.add('tq-done'); card.insertAdjacentHTML('beforeend', `<div class="tq-xp" aria-hidden="true">+${Math.max(2, (s2.xp || 0) - before)} XP</div>`);
            toast(s2.live ? 'Pookie knows it now 🎓 (admin answers go live at once)' : 'Thanks! An admin will check it, then Pookie learns it 🎓');
            setTimeout(render, 900); }); };
}
/* coordinators: just the Teach Pookie answers to check (not their own) */
async function coordAI() {
    const queue = await api.admin.teachQueue();
    const body = $('#admin-body'); if (!body) return;
    const draw = () => {
        const left = body.querySelectorAll('.tq-review').length; pookieBadge(left);
        const c = $('#c-ai'); if (c) c.textContent = left ? ` (${left})` : '';
        if (!left) body.querySelector('.tq-list').innerHTML = '<p class="muted">Nothing waiting 👍</p>';
    };
    body.innerHTML = `<div class="card"><h3>Answers to check${queue.length ? ` (${queue.length})` : ''}</h3>
        <p class="small muted" style="margin:4px 0 10px">From Teach Pookie. Approve what's right (fix the wording first if needed), reject what's wrong. Pookie uses approved answers from the next question.</p>
        <div class="tq-list">${queue.length ? queue.map(a => `<div class="tq-review" data-id="${a.id}"><p class="small muted">${esc(a.category || '')} · ${esc(a.member_name || 'member')} · ${timeAgo(a.created_at)}</p>
            <b>${esc(a.question)}</b><textarea rows="3" maxlength="1500">${esc(a.answer)}</textarea>
            <div class="btns"><button class="btn ghost sm" data-x="no">Reject</button><button class="btn sm" data-x="ok">Approve</button></div></div>`).join('') : '<p class="muted">Nothing waiting 👍</p>'}</div></div>`;
    body.querySelectorAll('.tq-review').forEach(r => r.querySelectorAll('[data-x]').forEach(b => b.onclick = () => busy(b, async () => {
        const ok = b.dataset.x === 'ok'; await api.admin.teachReview(Number(r.dataset.id), ok, r.querySelector('textarea').value.trim());
        r.remove(); toast(ok ? 'Approved. Pookie knows it now 🎓' : 'Rejected'); draw(); })));
}
/* Dec 2026 (Bodhi): the floating Pookie bubble shows no numbers. Answers waiting for approval are counted on the admin
   dock's Pookie tile; the bubble only gets a red dot when riders' URGENT questions (Pookie didn't know) need answering. */
function pookieBadge() { /* kept for older callers: the admin count lives on the dock now */ }
function pookieDot(n) {
    const fab = document.getElementById('pookie-fab'); if (!fab) return;
    fab.querySelector('.fab-n')?.remove();
    let d = fab.querySelector('.fab-dot'); if (!d && n) { d = document.createElement('i'); d.className = 'fab-dot'; fab.appendChild(d); }
    if (d) d.hidden = !n;
    fab.setAttribute('aria-label', n ? `Ask Pookie (${n} rider question${n > 1 ? 's' : ''} to answer in Teach Pookie)` : 'Ask Pookie, the RWB AI');
}
async function adminAI() {
    if (!isAdmin()) return coordAI();
    const [queue, know] = await Promise.all([api.admin.teachQueue?.().catch(() => null), api.admin.pookieKnowledge?.().catch(() => null)]);
    const ready = queue !== null && know !== null;
    const nAns = (know || []).filter(k => k.source === 'answer').length, nGuide = (know || []).filter(k => k.source === 'guide').length, nAdm = (know || []).filter(k => k.source === 'admin').length;
    if (queue) { pookieBadge(queue.length); const c = $('#ai-count'); if (c) c.textContent = queue.length ? ` (${queue.length})` : ''; }
    $('#admin-body').innerHTML = (ready ? `<div class="card"><h3>Answers to check${queue.length ? ` (${queue.length})` : ''}</h3>
        <p class="small muted" style="margin:4px 0 10px">From Teach Pookie. Approve what's right (edit it first if needed); Pookie uses approved answers from the next question.</p>
        ${queue.length ? queue.map(a => `<div class="tq-review" data-id="${a.id}"><p class="small muted">${esc(a.category || '')} · ${esc(a.member_name || 'member')} · ${timeAgo(a.created_at)}</p>
            <b>${esc(a.question)}</b><textarea rows="3" maxlength="1500">${esc(a.answer)}</textarea>
            <div class="btns"><button class="btn ghost sm" data-x="no">Reject</button><button class="btn sm" data-x="ok">Approve</button></div></div>`).join('')
          : '<p class="muted">Nothing waiting 👍</p>'}</div>
        <div class="card section"><h3>Learn from the Guides PDFs</h3>
        <p class="small muted" style="margin:4px 0 10px">Pookie reads the text of each maintenance PDF in Guides. Run this again after adding new PDFs. The PDFs must be shared as "Anyone with the link". Scanned (photo) PDFs also need the Gemini key.</p>
        <p class="small"><b>${nGuide}</b> guide${nGuide === 1 ? '' : 's'} learned</p>
        <button class="btn ghost block" id="learn">Learn from Guides</button><pre id="learn-out" class="diag" hidden></pre></div>
        <div class="card section"><h3>What Pookie has learned</h3>
        <p class="small muted" style="margin:4px 0 10px"><b>${nAns}</b> rider answer${nAns === 1 ? '' : 's'}, <b>${nGuide}</b> guide${nGuide === 1 ? '' : 's'}${nAdm ? ` and <b>${nAdm}</b> admin note${nAdm === 1 ? '' : 's'}` : ''}. Pookie answers only from these, so remove anything that's wrong or out of date. Tip: your own answers in Teach Pookie go live at once.</p>
        ${(know || []).length ? `<details><summary class="small">Show all</summary>${know.map(k => `<div class="kn-row"><span class="grow"><span class="small muted">${k.source === 'guide' ? '📄 Guide' : k.source === 'admin' ? '🛡️ Admin' : '🧑 Rider'}</span><b>${esc(k.title)}</b><span class="small">${esc(k.content.slice(0, 160))}${k.content.length > 160 ? '…' : ''}</span></span><button class="btn ghost sm" data-forget="${k.id}">Forget</button></div>`).join('')}</details>` : ''}
        </div>
        <div class="card section"><h3>Pookie's questions</h3>
        <p class="small muted" style="margin:4px 0 10px">Members see these in Teach Pookie, the least-answered first. Add your own, or let the AI write 20 new ones.</p>
        <form id="addq" class="row" style="gap:8px"><input name="q" maxlength="300" placeholder="e.g. Which oil filter do you use?" style="flex:1"><button class="btn sm">Add</button></form>
        <button class="btn ghost block" id="genq" style="margin-top:10px">✨ Write 20 new questions with AI</button></div>`
      : `<div class="card"><h3>Teach Pookie</h3><p class="small muted">Run setup file 56 in Supabase (and deploy the latest ask-ronin function) to turn on Teach Pookie, the answers queue and learning from the Guides PDFs.</p></div>`) + `
        <div class="card section"><h3>Is Pookie working?</h3>
        <p class="small muted" style="margin:4px 0 12px">Runs a quick test of every step (settings, teachings, AI keys) and shows what happened. Doesn't use anyone's daily questions.</p>
        <button class="btn ghost block" id="diag">Run a check</button><pre id="diag-out" class="diag" hidden></pre></div>`;
    $('#diag').onclick = e => busy(e.target, async () => { const out = $('#diag-out'); out.hidden = false; out.textContent = 'Checking… (up to 30 seconds)'; out.textContent = (await api.diagnoseAI()).filter(Boolean).join('\n'); });
    if (!ready) return;
    const body = $('#admin-body');
    body.querySelectorAll('.tq-review').forEach(r => r.querySelectorAll('[data-x]').forEach(b => b.onclick = () => busy(b, async () => {
        const ok = b.dataset.x === 'ok'; await api.admin.teachReview(Number(r.dataset.id), ok, r.querySelector('textarea').value.trim());
        r.remove(); toast(ok ? 'Approved. Pookie knows it now 🎓' : 'Rejected');
        const left = body.querySelectorAll('.tq-review').length; pookieBadge(left); const c = $('#ai-count'); if (c) c.textContent = left ? ` (${left})` : ''; })));
    body.querySelectorAll('[data-forget]').forEach(b => b.onclick = async () => { if (await confirmBox('Remove this from what Pookie knows?')) busy(b, async () => { await api.admin.pookieForget(Number(b.dataset.forget)); b.closest('.kn-row').remove(); toast('Pookie forgot it'); }); });
    $('#learn').onclick = e => busy(e.target, async () => {
        const out = $('#learn-out'); out.hidden = false; out.textContent = 'Reading the Guides PDFs, one at a time (a few seconds each)…\n';
        let errs = 0, finished = false;
        for (let i = 0; i < 80 && errs < 3; i++) {
            let r; try { r = await api.pookieOp('learn-guides', { retry: i === 0 }); errs = 0; }
            catch (err) { errs++; out.textContent += `✗ ${err.message || 'The server stopped on this one'}${errs < 3 ? ' · moving on…' : ''}\n`; continue; }
            if (r.done) { finished = true; out.textContent += `\nDone. ${r.learned} of ${r.total} guides learned${r.failed ? ` (${r.failed} couldn't be read, see above)` : ''}.`; break; }
            out.textContent += r.learned ? `✓ ${r.learned}\n` : `✗ ${r.failed}: ${r.reason}\n`;
        }
        toast(finished ? 'Pookie has read the guides 📄' : 'Stopped. Press Learn from Guides again to carry on.', !finished);
    });
    $('#genq').onclick = e => busy(e.target, async () => { const r = await api.pookieOp('gen-questions'); toast(`${r.added} new question${r.added === 1 ? '' : 's'} added`); });
    $('#addq').onsubmit = e => { e.preventDefault(); const q = e.target.q.value.trim(); if (q.length < 12) return toast('Write the full question', true);
        busy(e.submitter, async () => { const n = await api.admin.pookieAddQuestions([{ category: 'General', question: q }]); toast(n ? 'Question added' : 'That question is already there'); e.target.reset(); }); };
}

/* =================== RWB: leaderboards =================== */
const MEDAL = ['🥇', '🥈', '🥉'];
const kmTxt = n => Number(n).toLocaleString('en-IN') + ' km';
const bikeShort = b => String(b).replace(/^TVS\s+/i, '').trim();
const kmplTxt = v => Number(v).toFixed(1) + ' km/l';
const BOARDS = {
    gps: { title: 'Track Warriors', sub: 'Kilometres ridden while sharing live location with Track', how: 'How to get on it: tap <b>Track</b> (the middle button) → <b>Share</b> before you ride. Every km you ride while sharing counts, checked by GPS.', has: r => r.km > 0, val: r => Number(r.km), big: r => `${Number(r.km).toLocaleString('en-IN', { maximumFractionDigits: r.km < 100 ? 1 : 0 })} km`, small: r => r.rides ? `${r.rides} ride${r.rides === 1 ? '' : 's'}` : '', empty: 'No one yet! Tap Track → Share on your next ride to be the first Track Warrior.' },
    mileage: { title: 'Mileage Warriors', sub: 'Best average km/l of each rider\'s main bike', subP: 'Best average km/l of main bikes in this period', has: r => r.kmpl > 0, val: r => Number(r.kmpl), big: r => kmplTxt(r.kmpl), small: r => r.bike ? bikeShort(r.bike) : '', empty: 'Add two fill-ups with the range on your dash to get on this board.' },
    service: { title: 'Service Warriors', sub: 'Most services logged in the app', subP: 'Most services done in this period', has: r => r.services > 0, val: r => r.services * 1e5 + (r.last_service ? Date.parse(r.last_service) / 864e5 : 0), big: r => `${r.services} service${r.services === 1 ? '' : 's'}`, small: r => [r.kmpl ? kmplTxt(r.kmpl) : '', r.last_service ? 'last ' + fmtDayMonth(r.last_service) : ''].filter(Boolean).join(' · '), empty: 'Log your services to get on this board.' },
    road: { title: 'Road Warriors', sub: 'Most km on the odometer', subP: 'Most km ridden, from odometer readings', has: r => r.km > 0, val: r => r.km, big: r => kmTxt(r.km), small: r => r.kmpl ? kmplTxt(r.kmpl) : '', empty: 'Update your odometer on Home, or add a fill-up or service, to get on this board.' },
    pookie: { title: 'Pookie Warriors', sub: 'Most XP from teaching Pookie about the Ronin', subP: 'Most XP earned teaching Pookie in this period', how: 'How to get on it: open <a href="#teach"><b>Teach Pookie</b></a> and answer its questions. <b>10 XP</b> for every answer the admins approve, 2 XP while it waits.', has: r => r.xp > 0, val: r => r.xp * 1000 + r.approved, big: r => `${r.xp} XP`, small: r => `${r.approved} taught`, empty: 'Answer a question in Teach Pookie to get on this board.' }
};
const rankBoard = (rows, key) => rows.filter(BOARDS[key].has).sort((a, b) => BOARDS[key].val(b) - BOARDS[key].val(a) || a.full_name.localeCompare(b.full_name)).map((r, i) => ({ ...r, rank: i + 1 }));
const LB_ICON = { gps: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M12 21.5s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z"/><path d="M12 21.5s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z"/><circle cx="12" cy="10.5" r="2.4"/></svg>',
    mileage: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="ac" x="7" y="6.5" width="5" height="4" rx=".8"/><path d="M5 20.5V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5v15M3.5 20.5h12M14 9h2a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8.5L18 6"/><rect x="7" y="6.5" width="5" height="4" rx=".8"/></svg>',
    service: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
    road: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M4 19a8 8 0 1 1 16 0z"/><path d="M4 19a8 8 0 1 1 16 0M12 19l3.5-5.5M7 15.5h.01M8.5 11.5h.01M12 10h.01M15.5 11.5h.01"/></svg>',
    pookie: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M3.6 15.2A8.4 8.4 0 0 1 20.4 14v3.2a2.3 2.3 0 0 1-2.3 2.3H5.9a2.3 2.3 0 0 1-2.3-2.3z"/><path d="M3.6 15.2A8.4 8.4 0 0 1 20.4 14v3.2a2.3 2.3 0 0 1-2.3 2.3H5.9a2.3 2.3 0 0 1-2.3-2.3z"/><rect x="6.4" y="11.4" width="11.2" height="4.6" rx="2.3"/><path d="M9.8 13.7h.01M14.2 13.7h.01" stroke-width="2.6"/></svg>' };
const TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4.5v1.5A3 3 0 0 0 7.4 10.5M17 6h2.5v1.5a3 3 0 0 1-2.9 3M12 14v3.5M8.5 20.5h7M9.5 17.5h5v3h-5z"/></svg>';
const CROWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8l4.2 3.6L12 5l4.3 6.6L20.5 8l-1.8 10H5.3z"/></svg>';
const lbRows = (key, raw) => rankBoard(lbSrc(key, raw).filter(r => !(r.is_me && state.me?.show_on_leaderboard === false)), key);   /* hidden riders never see themselves, even on a saved copy */
const lbName = r => esc(firstName(r));
function boardHtml(key, raw) {
    const B = BOARDS[key], board = lbRows(key, raw);
    const me = board.find(r => r.is_me), top3 = board.slice(0, 3), rest = board.slice(3, 10);
    const pod = (r, p) => r ? `<div class="lp lp${p}${r.is_me ? ' me' : ''}" style="--d:${[0, .5, .25, .7][p]}s">
            <div class="lp-who"><span class="lp-ring">${p === 1 ? `<span class="lp-crown">${CROWN}</span>` : ''}${face(r, 'avatar lp-face')}</span>
            <b>${lbName(r)}</b><span class="lp-val lb-count">${B.big(r)}</span><span class="lp-sub">${esc(B.small(r))}</span></div>
            <div class="lp-step"><span>${p}</span></div></div>` : `<div class="lp lp${p} empty" style="--d:${[0, .5, .25, .7][p]}s"><div class="lp-who"><span class="lp-ring"><span class="avatar lp-face"><i>?</i></span></span><b>Open spot</b></div><div class="lp-step"><span>${p}</span></div></div>`;
    const sub = (state.boardPer || 'all') !== 'all' && B.subP ? B.subP : B.sub;
    return `<div class="lb-head"><span class="lb-ico">${LB_ICON[key]}</span><div class="grow"><h2 class="board-title">${B.title}</h2><p class="small muted">${sub}</p></div><span class="lb-n"><b class="lb-count">${board.length}</b><small>rider${board.length === 1 ? '' : 's'}</small></span>${isMod() && !isFam() ? `<button class="lb-share" data-act="lb-share" aria-label="Share ${B.title}">${EVT_ICON.share}</button>` : ''}</div>
        ${board.length ? `<div class="lb-stage"><i class="lb-rays"></i>${[1, 2, 3].map(i => `<i class="lb-spark s${i}"></i>`).join('')}<div class="lb-podium">${pod(top3[1], 2)}${pod(top3[0], 1)}${pod(top3[2], 3)}</div></div>`
            + (rest.length ? `<ol class="lb-list" start="4">${rest.map((r, i) => `<li class="${r.is_me ? 'me' : ''}" style="--i:${i}"><span class="rk">${r.rank}</span>${face(r, 'avatar sm')}<span class="grow"><b>${lbName(r)}</b><span class="small muted">${esc(r.bike || '')}</span></span><span class="num km"><span class="lb-count">${B.big(r)}</span><small>${key === 'mileage' ? '' : esc(B.small(r))}</small></span></li>`).join('')}</ol>` : '')
            + (me && me.rank > 10 ? `<p class="lb-me">You're <b>#${me.rank}</b> of ${board.length} with ${B.big(me)}. ${board[me.rank - 2] ? `Just <b>${esc(lbGap(key, board[me.rank - 2], me))}</b> behind #${me.rank - 1}.` : ''}</p>` : '')
            + (!me && !isFam() ? `<p class="small muted lb-note">${state.me.show_on_leaderboard === false ? 'You\'re hidden from the Warriorboards (Me → Privacy).' : B.empty}</p>` : '')
          : `<div class="lb-empty"><span class="lb-trophy">${TROPHY}</span><b>Be the first!</b><span class="muted">${B.empty}</span></div>`}
        ${B.how && !isFam() ? `<p class="small board-how">${B.how}</p>` : ''}`;
}
/* Warriorboards by period (file 87): everyone (members + RWB FAM) can switch; the numbers for a period come in one small call,
   kept for 10 minutes (and offline). "All time" uses the boards as before. */
const lbDefPer = k => k === 'service' ? '365' : '30';
const LB_PERIODS = [['7', 'Week'], ['30', 'Month'], ['90', '3M'], ['180', '6M'], ['365', 'Year'], ['all', 'All']];
const lbPerLabel = p => p === 'all' ? 'All time' : ({ 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 3 months', 180: 'Last 6 months', 365: 'Last 12 months' })[p];
async function lbPeriodLoad(p) {
    if (p === 'all') return;
    const c = state.wp?.[p]; if (c && Date.now() - c.at < 10 * 60e3) return;
    const rows = await api.warriorPeriod(Number(p));
    (state.wp ??= {})[p] = { at: Date.now(), rows: rows || [] };
}
const lbSrc = (key, raw) => {
    const p = state.boardPer || 'all', pr = p !== 'all' && state.wp?.[p]?.rows;
    if (pr) return key === 'gps' ? pr.map(r => ({ ...r, km: Number(r.gps_km) })) : pr;
    return key === 'gps' ? (state.gps || []) : key === 'pookie' ? (state.pookieBoard || []) : raw;
};
/* the board's share card (admins and coordinators): 1080×1350, glowing stage, podium with the top 3, #4–#8 with bars */
async function boardCard1080(key, raw) {
    const B = BOARDS[key], rows = lbRows(key, raw).slice(0, 8), per = state.boardPer || 'all';
    const W = 1080, H = 1350, L = 64, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), D = "'Barlow Condensed','Arial Narrow',sans-serif", F = "'Barlow',system-ui,sans-serif";
    await Promise.all(['800 100px "Barlow Condensed"', '600 40px "Barlow"', '700 40px "Barlow"'].map(f => document.fonts?.load(f).catch(() => {})));
    const name = r => realFirst(r);
    const fit = (t, mw) => { while (x.measureText(t).width > mw && t.length > 3) t = t.slice(0, -2).trimEnd() + '…'; return t; };
    const lin = (x0, y0, x1, y1, stops) => { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
    const rad = (cx, cy, r, c0, c1) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, c0); g.addColorStop(1, c1); return g; };
    /* stage: deep night, ember glows, light rays */
    x.fillStyle = lin(0, 0, 0, H, [[0, '#1d0d06'], [.5, '#0e0806'], [1, '#090605']]); x.fillRect(0, 0, W, H);
    x.fillStyle = rad(W / 2, 520, 620, 'rgba(240,113,47,.42)', 'rgba(240,113,47,0)'); x.fillRect(0, 0, W, H);
    x.fillStyle = rad(120, 60, 420, 'rgba(255,167,102,.22)', 'rgba(255,167,102,0)'); x.fillRect(0, 0, W, H);
    x.fillStyle = rad(W - 80, 980, 460, 'rgba(207,81,25,.20)', 'rgba(207,81,25,0)'); x.fillRect(0, 0, W, H);
    x.save(); x.translate(W / 2, 560); x.globalAlpha = .07; x.fillStyle = '#ffd6b0';
    for (let i = 0; i < 18; i++) { x.rotate(Math.PI / 9); x.beginPath(); x.moveTo(0, 0); x.lineTo(-38, -900); x.lineTo(38, -900); x.closePath(); x.fill(); }
    x.restore();
    for (const [sx, sy, s] of [[180, 380, 5], [905, 330, 4], [820, 520, 3], [250, 600, 3], [980, 640, 3], [95, 520, 2]]) { x.fillStyle = 'rgba(255,214,176,.75)'; x.beginPath(); x.arc(sx, sy, s, 0, Math.PI * 2); x.fill(); }
    /* header: board icon, kicker, title, period */
    const ico = await cardImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LB_ICON[key].replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ').replace(/class="ac"/g, 'fill="rgba(255,255,255,.25)" stroke="none"'))).catch(() => null);
    x.fillStyle = lin(W / 2 - 46, 52, W / 2 + 46, 144, [[0, '#ffa766'], [1, '#cf5119']]); x.beginPath(); x.roundRect(W / 2 - 46, 50, 92, 92, 26); x.fill();
    if (ico) x.drawImage(ico, W / 2 - 30, 66, 60, 60);
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.fillStyle = '#f5a06d'; x.font = `700 26px ${F}`; x.fillText([...'RWB WARRIORBOARDS'].join(String.fromCharCode(8202)), W / 2, 182);
    let ts = 104; do { x.font = `800 ${ts}px ${D}`; ts -= 4; } while (x.measureText(B.title.toUpperCase()).width > W - 2 * L && ts > 60);
    x.fillStyle = lin(0, 190, 0, 272, [[0, '#ffffff'], [1, '#ffd9bd']]); x.fillText(B.title.toUpperCase(), W / 2, 272);
    const ist = d => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).toUpperCase();
    const pt = per === 'all' ? 'ALL TIME' : `${lbPerLabel(per).toUpperCase()}  ·  ${ist(new Date(Date.now() - (Number(per) - 1) * 864e5))} – ${ist(new Date())}`;
    x.font = `700 26px ${F}`; const pw = x.measureText(pt).width + 52;
    x.fillStyle = 'rgba(255,255,255,.08)'; x.strokeStyle = 'rgba(255,167,102,.55)'; x.lineWidth = 2; x.beginPath(); x.roundRect((W - pw) / 2, 292, pw, 50, 25); x.fill(); x.stroke();
    x.fillStyle = '#ffd2b3'; x.textBaseline = 'middle'; x.fillText(pt, W / 2, 318);
    /* podium */
    const pics = await Promise.all(rows.slice(0, 3).map(r => r.avatar_url ? cardImg(r.avatar_url).catch(() => null) : null));
    const MET = [['#fff2b8', '#ffcf4d', '#c98a12'], ['#ffffff', '#d5dbe3', '#8d97a5'], ['#ffd9b8', '#e79a62', '#9c5426']];
    const base = 890, colW = 300;
    const step = (i, cx, h) => {
        const top = base - h, m = MET[i];
        x.fillStyle = lin(0, top, 0, base, [[0, m[1]], [1, 'rgba(0,0,0,0)']]); x.globalAlpha = .9;
        x.beginPath(); x.roundRect(cx - colW / 2 + 12, top, colW - 24, h, [22, 22, 0, 0]); x.fill(); x.globalAlpha = 1;
        x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(cx - colW / 2 + 34, top + 10, colW - 68, 3);
        x.fillStyle = 'rgba(40,20,8,.55)'; x.textBaseline = 'alphabetic'; x.font = `800 ${i ? 84 : 108}px ${D}`; x.fillText(String(i + 1), cx, top + (i ? 86 : 110));
    };
    const who = (i, cx, h, r0) => {
        const r = rows[i]; if (!r) return;
        const m = MET[i], vy = base - h - 22, ny = vy - (i ? 44 : 50), cy = ny - (i ? 46 : 56) - r0 - 10;
        x.fillStyle = rad(cx, cy, r0 + 70, 'rgba(255,190,120,.35)', 'rgba(255,190,120,0)'); x.fillRect(cx - r0 - 80, cy - r0 - 80, 2 * r0 + 160, 2 * r0 + 160);
        x.fillStyle = lin(cx - r0, cy - r0, cx + r0, cy + r0, [[0, m[0]], [.5, m[1]], [1, m[2]]]); x.beginPath(); x.arc(cx, cy, r0 + 9, 0, Math.PI * 2); x.fill();
        x.save(); x.beginPath(); x.arc(cx, cy, r0, 0, Math.PI * 2); x.clip();
        if (pics[i]) { const im = pics[i], s = Math.max(2 * r0 / im.naturalWidth, 2 * r0 / im.naturalHeight); x.drawImage(im, cx - im.naturalWidth * s / 2, cy - im.naturalHeight * s / 2, im.naturalWidth * s, im.naturalHeight * s); }
        else { x.fillStyle = lin(0, cy - r0, 0, cy + r0, [[0, '#4a2a19'], [1, '#24140c']]); x.fillRect(cx - r0, cy - r0, 2 * r0, 2 * r0); x.fillStyle = '#ffe6d3'; x.textBaseline = 'middle'; x.font = `800 ${Math.round(r0 * .78)}px ${D}`; x.fillText(initials(r), cx, cy + 4); }
        x.restore();
        if (i === 0) {   /* crown */
            const cy0 = cy - r0 - 26; x.fillStyle = lin(0, cy0 - 40, 0, cy0 + 18, [[0, '#fff2b8'], [1, '#e0a21a']]);
            x.beginPath(); x.moveTo(cx - 52, cy0 + 16); x.lineTo(cx - 60, cy0 - 30); x.lineTo(cx - 24, cy0 - 6); x.lineTo(cx, cy0 - 44); x.lineTo(cx + 24, cy0 - 6); x.lineTo(cx + 60, cy0 - 30); x.lineTo(cx + 52, cy0 + 16); x.closePath(); x.fill();
        }
        x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; x.font = `800 ${i ? 46 : 56}px ${D}`; x.fillText(fit(name(r).toUpperCase(), colW - 10), cx, ny);
        x.fillStyle = '#ffb27a'; x.font = `700 ${i ? 32 : 38}px ${F}`; x.fillText(fit(B.big(r), colW - 10), cx, vy);
    };
    const cols = [[1, W / 2 - colW, 130, 74], [0, W / 2, 180, 88], [2, W / 2 + colW, 100, 74]];
    if (rows.length) { cols.forEach(([i, cx, h]) => rows[i] && step(i, cx, h)); cols.forEach(([i, cx, h, r0]) => who(i, cx, h, r0)); }
    else { x.fillStyle = 'rgba(255,255,255,.75)'; x.textBaseline = 'alphabetic'; x.font = `700 44px ${F}`; x.fillText('Be the first on this board!', W / 2, 640); }
    x.fillStyle = 'rgba(255,255,255,.1)'; x.fillRect(L, base, W - 2 * L, 2);
    /* #4–#8 with a bar for the score */
    const rest = rows.slice(3, 8), top1 = rows[0] ? B.val(rows[0]) : 1;
    let y = base + 24; const rh = rest.length > 4 ? 54 : 62;
    x.textAlign = 'left';
    for (const r of rest) {
        x.fillStyle = 'rgba(255,255,255,.06)'; x.beginPath(); x.roundRect(L, y, W - 2 * L, rh - 10, 16); x.fill();
        const pct = Math.max(.04, Math.min(1, B.val(r) / (top1 || 1)));
        x.fillStyle = lin(L, 0, L + (W - 2 * L) * pct, 0, [[0, 'rgba(240,113,47,.38)'], [1, 'rgba(240,113,47,.08)']]); x.beginPath(); x.roundRect(L, y, (W - 2 * L) * pct, rh - 10, 16); x.fill();
        x.textBaseline = 'middle'; const my = y + (rh - 10) / 2 + 2;
        x.fillStyle = '#ffb27a'; x.font = `800 34px ${D}`; x.fillText(`#${r.rank}`, L + 24, my);
        x.fillStyle = '#fff'; x.font = `600 32px ${F}`; x.fillText(fit(name(r), 520), L + 110, my);
        x.textAlign = 'right'; x.fillStyle = 'rgba(255,255,255,.9)'; x.font = `700 30px ${F}`; x.fillText(B.big(r), W - L - 24, my); x.textAlign = 'left';
        y += rh;
    }
    await cardBrand(x, W, H, 'JOIN RWB');
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .92));
    return new File([blob], `rwb-${key}-warriors-${per === 'all' ? 'all-time' : per + '-days'}.jpg`, { type: 'image/jpeg' });
}
async function shareBoard(key, raw) {
    const B = BOARDS[key], top3 = lbRows(key, raw).slice(0, 3);
    const text = `🏆 *RWB ${B.title}* · ${lbPerLabel(state.boardPer || 'all')}\n${top3.map((r, i) => `${MEDAL[i]} ${realFirst(r)} · ${B.big(r)}`).join('\n')}\n\n👉 https://roninwb.in`;
    await shareCard(await boardCard1080(key, raw), text, B.title);
}
/* how far behind the next rider you are, in the board's own units */
function lbGap(key, ahead, me) {
    const d = { gps: ahead.km - me.km, mileage: ahead.kmpl - me.kmpl, service: ahead.services - me.services, road: ahead.km - me.km, pookie: ahead.xp - me.xp }[key];
    return key === 'mileage' ? kmplTxt(Math.max(d, 0.1)) : key === 'service' ? `${Math.max(d, 1)} service${d > 1 ? 's' : ''}` : key === 'pookie' ? `${Math.max(d, 1)} XP` : kmTxt(Math.max(Math.round(d), 1));
}
/* numbers roll up from zero when a board appears */
function lbCount(root) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.querySelectorAll('.lb-count').forEach((el, n) => {
        const txt = el.textContent, m = txt.match(/\d[\d,]*(\.\d+)?/); if (!m) return;
        const end = parseFloat(m[0].replace(/,/g, '')), dec = m[1] ? m[1].length - 1 : 0, t0 = performance.now() + Math.min(n, 8) * 60, dur = 1100;
        const fmt = v => txt.replace(m[0], v.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
        el.textContent = fmt(0);
        const step = t => { const k = Math.min(1, Math.max(0, (t - t0) / dur)); el.textContent = fmt(end * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
        requestAnimationFrame(step);
    });
}
async function viewCrew() {
    const raw = state.board ??= await api.boards().catch(() => api.leaderboard().then(rs => rs.map(r => ({ ...r, services: 0, kmpl: null }))).catch(() => []));
    if (!state.gps || Date.now() - (state.gpsAt || 0) > 120e3) { [state.gps, state.pookieBoard] = await Promise.all([api.gpsBoard().catch(() => []), api.pookieBoard?.().catch(() => []) ?? []]); state.gpsAt = Date.now(); }
    state.boardKey ??= 'gps'; state.boardPer ??= lbDefPer(state.boardKey);   /* every visit opens on Month, Service on Year (Bodhi); reset when leaving #crew */
    if (state.boardPer !== 'all') await lbPeriodLoad(state.boardPer).catch(() => { state.boardPer = 'all'; });
    const keys = Object.keys(BOARDS);
    const mine = Object.fromEntries(keys.map(k => [k, isFam() ? 0 : lbRows(k, raw).find(r => r.is_me)?.rank || 0]));   /* RWB FAM aren't on the boards */
    const best = keys.filter(k => mine[k]).sort((a, b) => mine[a] - mine[b])[0];
    app.innerHTML = top('RWB') + `
        <section class="lb-hero"><div class="grow"><span class="lb-kick">RWB Hall of Fame</span><h2>Warriorboards</h2>
            <p>${best ? `Your best: <b>#${mine[best]}</b> in ${BOARDS[best].title}${mine[best] <= 3 ? ' 🔥' : ''}` : isFam() ? 'The riders leading RWB right now' : 'Ride, log and teach Pookie to climb the ranks'}</p>
            <a class="lb-mem" href="#members">${CREW_ICON}RWB Members ›</a></div>
            <span class="lb-cup"><img src="icons/logo-384.png" alt="RWB"></span></section>
        <div class="lb-tabs" role="tablist" aria-label="Warriorboard">${keys.map(k => `<button role="tab" aria-selected="${k === state.boardKey}" data-act="board" data-b="${k}">
            <span class="lt-ico">${LB_ICON[k]}</span><b>${BOARDS[k].title.replace(' Warriors', '')}</b><small>${mine[k] ? `You #${mine[k]}` : '—'}</small></button>`).join('')}</div>
        <div class="lb-per" role="tablist" aria-label="Period">${LB_PERIODS.map(([v, t]) => `<button role="tab" aria-selected="${v === state.boardPer}" data-act="lb-per" data-p="${v}" aria-label="${lbPerLabel(v)}">${t}</button>`).join('')}</div>
        <section class="board card lb-card" id="board">${boardHtml(state.boardKey, raw)}</section>
        <p class="board-dots" aria-hidden="true">${keys.map(k => `<i${k === state.boardKey ? ' class="on"' : ''}></i>`).join('')}</p>
        <a class="mem-entry" href="#members"><span class="mem-faces">${[...new Map([...(state.gps || []), ...raw].filter(r => r.full_name).map(r => [r.full_name, r])).values()].slice(0, 4).map(r => face(r, 'avatar sm')).join('')}</span>
            <span class="grow"><b>RWB Members</b><span class="small muted">${state.dir ? `${state.dir.length} riders · ` : ''}Find a rider · RWB team contacts</span></span>${ICON.chev}</a>`;
    lbCount($('#board'));
    const showBoard = (k, dir = 0) => { state.boardKey = k; const el = $('#board'); if (!el) return; app.classList.remove('same'); el.innerHTML = boardHtml(k, raw);
        app.querySelectorAll('.lb-tabs [data-b]').forEach(b => b.setAttribute('aria-selected', b.dataset.b === k));
        app.querySelector(`.lb-tabs [data-b="${k}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
        app.querySelectorAll('.board-dots i').forEach((d, i) => d.classList.toggle('on', keys[i] === k));
        el.classList.remove('slide-l', 'slide-r'); void el.offsetWidth; if (dir) el.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
        lbCount(el); };
    /* the Service board opens on Year every time; leaving it goes back to Month (Bodhi, Dec 2026) */
    const openBoard = (k, dir) => { const want = k === 'service' ? '365' : state.boardKey === 'service' ? '30' : state.boardPer;
        if (want === state.boardPer) return showBoard(k, dir);
        state.boardKey = k; lbPeriodLoad(want).then(() => { state.boardPer = want; }).catch(() => {}).finally(() => { if (location.hash === '#crew') render(); }); };
    actions = { board: el => { if (el.dataset.b !== state.boardKey) openBoard(el.dataset.b, Math.sign(keys.indexOf(el.dataset.b) - keys.indexOf(state.boardKey))); },
        'lb-per': el => { const p = el.dataset.p; if (p === state.boardPer) return;
            app.querySelectorAll('.lb-per button').forEach(b => b.setAttribute('aria-selected', b === el));
            lbPeriodLoad(p).then(() => { state.boardPer = p; if (location.hash === '#crew') render(); })
                .catch(() => { toast('Couldn\'t load that period. Check your internet and try again.', true); app.querySelectorAll('.lb-per button').forEach(b => b.setAttribute('aria-selected', b.dataset.p === state.boardPer)); }); },
        'lb-share': el => { if (el.disabled) return; el.disabled = true; shareBoard(state.boardKey, raw).catch(er => toast(er.message || 'Could not share', true)).finally(() => { el.disabled = false; }); } };
    /* swipe left / right to change leaderboard */
    let sx = null, sy = 0;
    $('#board').addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    $('#board').addEventListener('touchend', e => {
        if (sx == null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
        if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const i = keys.indexOf(state.boardKey), j = Math.min(keys.length - 1, Math.max(0, i + (dx < 0 ? 1 : -1)));
        if (j !== i) openBoard(keys[j], dx < 0 ? 1 : -1);
    }, { passive: true });
}
/* =================== RWB members (directory; admins get their member tools) =================== */
async function viewMembers() {
    app.innerHTML = top('RWB') + `<a class="back-link" href="#crew">‹ Warriorboards</a><h2 class="mem-title">RWB Members</h2>
        <p class="small muted" style="margin:-2px 0 12px">Find riders and reach the RWB team for help</p><div id="crew-body">${SKEL(5)}</div>`;
    actions = {};
    if (isMod() && !isAdmin()) $('#crew-body').insertAdjacentHTML('beforebegin', '<button class="btn ghost block" data-act="fam-all" style="margin-bottom:12px">👨‍👩‍👧 RWB FAM members</button>');
    if (isAdmin()) {   /* admins get their full member tools here too */
        $('#crew-body').id = 'admin-body';
        await adminMembers(); return;
    }
    const all = state.dir ??= teamFirst(await api.directory());
    const team = all.filter(isTeam), others = all.filter(m => !isTeam(m));
    const name = m => `${esc(firstName(m))}${isMod() && m.full_name && m.full_name !== firstName(m) ? ` <span class="muted" style="font-weight:400">${esc(m.full_name)}</span>` : ''}`;
    $('#crew-body').innerHTML = (team.length ? `<div class="team card"><h3 class="team-title">RWB team <span class="small muted">for help or emergencies</span></h3>
            ${team.map(m => `<div class="row member-row team-row">${lvFace(m, 'avatar sm')}
                <div class="grow"><div class="who">${name(m)} ${roleBadge(m)} ${lvTag(m)}</div><div class="meta">${esc(m.phone ? m.phone.replace(/(\d{5})(\d{5})/, '$1 $2') : '')}${m.vrn ? ` · ${esc(m.vrn)}` : ''}${m.avg_kmpl ? ` · <b class="kmpl-tag">${kmplTxt(m.avg_kmpl)}</b>` : ''}</div></div>
                ${m.phone ? `<a class="icon-btn call" href="tel:+91${esc(m.phone)}" aria-label="Call ${esc(firstName(m))}">${ICON_PHONE}</a><a class="icon-btn wa-btn" href="${waTo(m.phone)}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(firstName(m))}">${ICON_WA}</a>` : ''}</div>`).join('')}</div>` : '')
        + `<div class="chips" id="cf" style="margin-bottom:10px">${Object.entries(CREW_F(all)).map(([k, v]) => `<button class="chip" data-f="${k}" aria-pressed="${(state.crewFilter || 'all') === k}">${v}</button>`).join('')}</div>
        <input class="search" type="search" id="cq" placeholder="${isMod() ? 'Search name, bike number or place' : 'Search members by name'}" value="${esc(state.crewSearch || '')}" aria-label="Search members">
        <p class="small muted" id="ccount" style="margin:-4px 0 10px"></p><div class="list" id="cl"></div><button class="btn ghost block section" id="cmore" hidden>Show more</button>`;
    let limit = 50;
    const draw = () => {
        const q = (state.crewSearch || '').trim().toLowerCase(), qv = vrnKey(q);
        const f = state.crewFilter || 'all', inF = m => f === 'all' || (f === 'app' ? m.on_app : !m.on_app);
        const pool = (q || f !== 'all' ? all : others).filter(inF);   /* while searching or filtering, the team is included too */
        const hits = pool.filter(m => !q || [m.full_name, m.nickname, m.bike, m.locality].some(v => (v || '').toLowerCase().includes(q)) || (qv.length >= 2 && [m.vrn, ...(m.bikes || []).map(b => b.vrn)].some(v => vrnKey(v).includes(qv))));
        $('#ccount').textContent = q ? `${hits.length} found${isMod() && qv.length >= 4 && !hits.length ? '. That bike isn\'t registered with RWB.' : ''}` : f === 'app' ? `${hits.length} members on the app` : f === 'noapp' ? `${hits.length} members not on the app yet` : `${all.length} members in RWB`;
        $('#cl').innerHTML = hits.slice(0, limit).map(m => `<div class="card row member-row">${lvFace(m, 'avatar sm')}
            <div class="grow"><div class="who">${name(m)} ${lvTag(m)} ${roleBadge(m)}${m.on_app ? ' <span class="badge ok">On app</span>' : ''}</div>
            <div class="meta">${m.avg_kmpl ? `<b class="kmpl-tag">${kmplTxt(m.avg_kmpl)}</b> · ` : ''}${esc([m.bike, m.locality].filter(Boolean).join(', ') || 'RWB member')}</div></div>
            ${m.vrn ? `<span class="vrn${m.vrn_verified ? ' ok' : ''}" title="${m.vrn_verified ? 'VRN verified by RWB' : ''}">${esc(qv.length >= 2 && !vrnKey(m.vrn).includes(qv) ? ((m.bikes || []).find(b => vrnKey(b.vrn).includes(qv))?.vrn || m.vrn) : m.vrn)}${m.vrn_verified ? ' ✓' : ''}</span>` : ''}</div>`).join('') || (q ? '<div class="card empty">No one matches.</div>' : '');
        $('#cmore').hidden = hits.length <= limit;
    };
    $('#cq').oninput = e => { state.crewSearch = e.target.value; limit = 50; draw(); };
    $('#cf').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; state.crewFilter = b.dataset.f; limit = 50; $('#cf').querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); };
    $('#cmore').onclick = () => { limit += 100; draw(); };
    draw();
}
/* Home: VRN check and Challan check side by side (Bodhi, Dec 3 2026); each opens its own sheet */
const CHALLAN_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M6 3.5h9l3.5 3.5v13.5H6zM15 3.5V7h3.5M9 11h6.5M9 14.5h4"/><path d="M14.5 17.8l1.4 1.4 2.8-2.8"/></svg>';
const VRN_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="ac" x="2.5" y="7" width="19" height="10" rx="2"/><rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M6 12h3M11 12h2.5M15.5 12H18"/></svg>';
const homeChecks = () => `<section class="hc-row" aria-label="Checks">
    <button type="button" class="card hc-tile" data-act="vrn-sheet"><span class="hc-ico">${VRN_ICO}</span><span class="grow"><b>VRN check</b><em>Is this rider in RWB?</em></span></button>
    <button type="button" class="card hc-tile" data-act="challan"><span class="hc-ico">${CHALLAN_ICO}</span><span class="grow"><b>Challan check</b><em>${challanSub()}</em></span>${challanDue() ? '<i class="dot"></i>' : ''}</button></section>`;
/* Challan check (Dec 3 2026). India has no free challan API: Parivahan and West Bengal's Sanjog show challans only after
   a captcha (Sanjog also asks the chassis number). So the app keeps the rider's bikes ready: tap one → its number is
   copied and the official site opens; paste, type the captcha, done. When each bike was last checked stays on the
   phone (`rwb-challan`), and Home shows a dot when a bike wasn't checked for 30+ days. Nothing goes to Supabase. */
const CHALLAN_SITES = [['parivahan', 'Parivahan e-Challan', 'All India', 'https://echallan.parivahan.gov.in/index/accused-challan'],
    ['sanjog', 'Sanjog', 'West Bengal Police', 'https://sanjog.wb.gov.in/']];
const challanLog = () => { try { return JSON.parse(localStorage.getItem('rwb-challan') || '{}'); } catch { return {}; } };
const challanBikes = () => bikeList().filter(b => vrnKey(b.vrn).length >= 6);
const challanDue = () => { const l = challanLog(); return challanBikes().some(b => !l[vrnKey(b.vrn)] || Date.now() - l[vrnKey(b.vrn)] > 30 * 864e5); };
function challanSub() { const l = challanLog(), t = challanBikes().map(b => l[vrnKey(b.vrn)] || 0);
    if (!t.length) return 'Fines on your bikes'; const old = Math.min(...t);
    if (!old) return 'Fines on your bikes'; const d = Math.floor((Date.now() - old) / 864e5);
    return d < 1 ? 'Checked today' : `Checked ${d} day${d === 1 ? '' : 's'} ago`; }
const vrnPretty = v => { const k = vrnKey(v).toUpperCase(), m = k.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/); return m ? [m[1], m[2].padStart(2, '0'), m[3], m[4]].filter(Boolean).join(' ') : k; };
function challanSheet() {
    const draw = () => { const l = challanLog(), bikes = challanBikes();
        return `<div class="ch-sheet">
        ${bikes.length ? `<p class="st-title">Your bikes</p><div class="group ch-bikes">${bikes.map(b => { const k = vrnKey(b.vrn), t = l[k];
            return `<div class="ch-bike"><span class="ch-plate">${esc(vrnPretty(b.vrn))}</span><span class="grow"><b>${esc(b.name)}</b><small>${t ? 'Checked ' + fmtDayMonth(new Date(t).toISOString().slice(0, 10)) : 'Not checked yet'}</small></span>
                <span class="ch-go">${CHALLAN_SITES.map(([id, n]) => `<button type="button" class="btn sm${id === 'parivahan' ? '' : ' ghost'}" data-ch="${id}" data-v="${esc(k)}">${n === 'Parivahan e-Challan' ? 'Parivahan' : n}</button>`).join('')}</span></div>`; }).join('')}</div>`
            : '<div class="card empty"><b>No bike number yet</b>Add your VRN in Me → My bikes.</div>'}
        <p class="st-title">Another vehicle</p>
        <form class="row ch-other" style="gap:8px"><input name="v" autocapitalize="characters" autocomplete="off" placeholder="WB 02 AB 1234" aria-label="Vehicle number" style="flex:1"><button class="btn" data-ch="parivahan">Check</button></form>
        <div class="ch-how"><span>1</span>Number copied<span>2</span>Paste it on the site<span>3</span>Type the captcha</div>
        <p class="small muted ch-pay">Pay only on these official sites. Ignore SMS links asking you to pay a challan.</p></div>`; };
    const go = (site, v) => { const s = CHALLAN_SITES.find(x => x[0] === site); const num = vrnKey(v).toUpperCase();
        navigator.clipboard?.writeText(num).catch(() => {});
        const l = challanLog(); l[vrnKey(v)] = Date.now();
        try { localStorage.setItem('rwb-challan', JSON.stringify(l)); } catch { /* ignore */ }
        const tile = document.querySelector('.hc-tile[data-act=challan]'); if (tile) { tile.querySelector('em').textContent = challanSub(); tile.querySelector('.dot')?.toggleAttribute('hidden', !challanDue()); }
        toast(`${vrnPretty(num)} copied. Paste it on ${s[1]}`);
        window.open(s[3], '_blank', 'noopener'); };
    const bind = body => {
        body.querySelectorAll('.ch-bikes [data-ch]').forEach(b => b.onclick = () => { go(b.dataset.ch, b.dataset.v); body.innerHTML = draw(); bind(body); });
        const f = body.querySelector('.ch-other'); f.onsubmit = e => { e.preventDefault(); const v = f.v.value; if (vrnKey(v).length < 6) return toast('Type the full vehicle number, e.g. WB 02 AB 1234', true); go('parivahan', v); };
    };
    openSheet('Challan check', draw(), bind);
}
/* VRN check on Home: members learn only "member or not"; admins and coordinators also see who it is */
const vrnCheckCard = () => `<form class="card vrn-check" id="vcf"><b>🔎 VRN check</b><span class="small muted">Spotted a Ronin? See if the rider is in RWB.</span>
    <div class="row" style="gap:8px;margin-top:8px"><input name="v" autocapitalize="characters" autocomplete="off" placeholder="WB 02 AB 1234" aria-label="Vehicle number" style="flex:1"><button class="btn">Check</button></div><div id="vcr" class="vcr" hidden></div></form>`;
function bindVrnCheck() {
    const vcf = $('#vcf'); if (!vcf) return;
    vcf.onsubmit = e => {
        e.preventDefault(); const v = e.target.v.value, out = $('#vcr');
        if (vrnKey(v).length < 6) return toast('Type the full bike number, e.g. WB 02 AB 1234', true);
        busy(e.submitter, async () => {
            const info = isMod() ? null : await api.vrnInfo?.(v).catch(() => null);   /* members: name partly hidden + area */
            const yes = info ? !!info.member : await api.vrnCheck(v), key = vrnKey(v);
            const owns = x => vrnKey(x.vrn) === key || (x.member_bikes || x.bikes || []).some(b => vrnKey(b.vrn) === key);
            let who = '', full = null;
            if (yes && isAdmin()) { const all = await api.admin.members().catch(() => state.adminMembers || []); state.adminMembers = all; full = all.find(x => !isGone(x) && owns(x)); }   /* always fresh */
            else if (yes && isMod()) { const dir = state.dir ??= teamFirst(await api.directory().catch(() => [])); const m = dir.find(owns); if (m) who = m.full_name; }
            out.hidden = false; out.className = 'vcr ' + (yes ? 'yes' : 'no');
            out.innerHTML = !yes ? '<b>❌ Naah. Not an RWB Member.</b><span>Approach the rider politely and let them know about RWB (Ronin Warriors of Bengal) or simply ask them to visit <a href="https://roninwb.in" target="_blank" rel="noopener">roninwb.in</a></span>'
                : full ? vrnAdminCard(full, key) : `<b>✅ Yeah! RWB Member.</b>${who ? `<span>${esc(who)}</span>` : ''}${info?.name ? `<span class="vc-who"><b>${esc(info.name)}</b>${info.area ? ` · ${esc(info.area)}` : ''}</span>${info.full ? '' : '<span class="small muted">Name partly hidden for the rider\'s privacy.</span>'}` : ''}`;
            out.insertAdjacentHTML('afterbegin', '<button type="button" class="vcr-x" aria-label="Close">✕</button>');
            out.querySelector('.vcr-x').onclick = () => { out.hidden = true; out.innerHTML = ''; vcf.reset(); };
            const op = out.querySelector('[data-x=vc-open]'); if (op) op.onclick = () => memberSheet(full);
            if (!yes && isAdmin()) out.insertAdjacentHTML('beforeend', vrnLookup(v.toUpperCase().replace(/[^A-Z0-9]/g, ''), 'Not in RWB, but you can still see who it\'s registered to.'));
            const vb = out.querySelector('[data-x=vc-verify]');
            if (vb && full) vb.onclick = () => { const slot = vrnKey(full.vrn) === key ? 1 : (full.member_bikes || []).find(b => vrnKey(b.vrn) === key)?.slot;
                if (!slot) return; busy(vb, async () => { await api.admin.setVrnVerified(full.id, slot, true); if (slot === 1) full.vrn_verified = true; else (full.member_bikes.find(b => b.slot === slot) || {}).verified = true;
                    state.dir = null; toast('VRN marked as verified'); out.innerHTML = vrnAdminCard(full, key); out.insertAdjacentHTML('afterbegin', '<button type="button" class="vcr-x" aria-label="Close">✕</button>');
                    out.querySelector('.vcr-x').onclick = () => { out.hidden = true; out.innerHTML = ''; vcf.reset(); }; const o2 = out.querySelector('[data-x=vc-open]'); if (o2) o2.onclick = () => memberSheet(full); }); };
        });
    };
}
/* admins: everything about the rider whose VRN was checked */
function vrnAdminCard(m, key) {
    const bike = vrnKey(m.vrn) === key ? { slot: 1, vrn: m.vrn, model: m.bike, verified: m.vrn_verified } : (m.member_bikes || []).find(b => vrnKey(b.vrn) === key) || {};
    const row = (k, v) => v ? `<div><span class="muted">${k}</span><span>${v}</span></div>` : '';
    return `<b>✅ Yeah! RWB Member.</b>
        <div class="vc-who">${face(m, 'avatar sm')}<span class="grow"><b>${esc(m.full_name)}</b>${m.nickname ? ` <span class="muted">“${esc(m.nickname)}”</span>` : ''}<span class="small muted">${m.user_id ? 'On the app' : 'Not on the app yet'}${m.role !== 'member' ? ' · ' + esc(ROLE[m.role] || m.role) : ''}</span></span></div>
        <div class="vc-facts">
            ${row('Bike', esc([bike.model || (bike.slot === 1 ? m.bike : ''), bike.slot > 1 ? `bike ${bike.slot}` : 'main bike'].filter(Boolean).join(' · ')))}
            ${row('VRN', `<span class="vrn${bike.verified ? ' ok' : ''}">${esc(bike.vrn || '')}</span> ${bike.verified ? '✓ verified' : 'not verified yet'}`)}
            ${row('WhatsApp', esc(m.phone || ''))}${row('Alternative', esc(m.alt_phone || ''))}
            ${row('Locality', esc(m.locality || ''))}${row('Hometown', esc(m.hideout || ''))}
            ${row('Blood group', esc(m.blood_group || ''))}${row('Emergency', esc(m.emergency_phone || ''))}
            ${row('Birthday', m.dob ? fmtDayMonth(m.dob) : '')}${row('Member since', m.joined_at ? fmtDate(String(m.joined_at).slice(0, 10)) : '')}
            ${row('T&C', tncOk(m) ? 'Agreed' : m.tnc_agreed === false ? 'Does not agree' : 'Not agreed yet')}
        </div>
        <div class="btns" style="margin-top:10px">${m.phone ? `<a class="btn sm ghost" href="tel:+91${esc(m.phone)}">📞 Call</a><a class="btn sm wa" href="${waTo(m.phone)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<button type="button" class="btn sm" data-x="vc-open">Open profile</button></div>
        ${vrnLookup(String(bike.vrn || key).toUpperCase().replace(/[^A-Z0-9]/g, ''), `Check that the owner name matches <b>${esc(m.full_name)}</b>.`, bike.slot ? { verified: !!bike.verified } : null)}`;
}
/* admins: the 3 VRN lookup sites (same as in approvals), right under a VRN check result */
const vrnLookup = (vrn, hint, ver = null) => `<div class="vc-sites"><b class="vc-sub">Check this VRN</b>${vrnSites(vrn, hint)}
    ${ver ? (ver.verified ? '<p class="small muted" style="margin-top:8px">✓ This VRN is already marked as verified.</p>' : '<button type="button" class="btn sm block" data-x="vc-verify" style="margin-top:10px">✓ Name matches: mark VRN verified</button>') : ''}</div>`;
const SHARE_OPTS = [['vrn', 'VRN and bike numbers', 'Your registration numbers'], ['bike', 'Bike model', 'e.g. TVS Ronin 225'], ['locality', 'Locality', 'The area you live in'], ['mileage', 'Average mileage', 'In the member list']];
const ICON_PHONE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';
const ICON_WA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z"/></svg>';

/* =================== Boot =================== */
/* the app is ready: let the intro finish (tap skips it), then fade it out */
function hideBoot() {
    const b = document.getElementById('boot'); if (!b || b.dataset.out) return;
    b.dataset.out = '1';
    const go = () => { if (b.classList.contains('out')) return; b.classList.add('out'); setTimeout(() => b.remove(), 600); };
    window.hideBootNow = go;
    const end = window.INTRO_END ?? (window.BOOT_T || 0) + 900;
    setTimeout(go, Math.max(0, end - performance.now()));
}
/* ---------- Works offline (offline.js): a small pill shows when there's no internet or changes are waiting ---------- */
function initOffline() {
    const pill = document.createElement('button'); pill.id = 'net-pill'; pill.type = 'button'; pill.hidden = true; document.body.append(pill);
    let pending = 0;
    const plural = n => `${n} change${n === 1 ? '' : 's'}`;
    const draw = () => {
        const off = !navigator.onLine;
        pill.hidden = !(off || pending) || !state.me;
        pill.className = off ? 'off' : 'sync';
        pill.innerHTML = `<i aria-hidden="true"></i>${off ? `Offline${pending ? ` · ${plural(pending)} waiting` : ''}` : `Syncing ${plural(pending)}…`}`;
    };
    pill.onclick = () => toast(navigator.onLine ? 'Sending your changes to RWB…'
        : 'No internet. You can still see your saved data, and log fuel, services, reminders and parts. They sync by themselves once you\'re back online.');
    api.offline.pending().then(n => { pending = n; draw(); }).catch(() => {});
    window.addEventListener('rwb-outbox', e => { pending = e.detail.count; draw(); });
    window.addEventListener('offline', draw);
    window.addEventListener('online', () => { draw(); if (state.me && !$('dialog#sheet[open]')) render(); });
    window.addEventListener('rwb-synced', e => {
        const { done, failed } = e.detail;
        if (failed.length) toast(`${failed.length === 1 ? 'A change' : plural(failed.length)} couldn't be saved: ${failed[0]}`, true);
        else if (done) toast(`✓ ${plural(done)} synced`);
        Object.assign(state, { services: null, fuel: null, ride: null, docs: null, reminders: undefined });
        if (state.me && !$('dialog#sheet[open]')) render();
    });
    new MutationObserver(draw).observe(document.getElementById('tabbar'), { attributes: true, attributeFilter: ['hidden'] });
    draw();
}
/* Fast start (Nov 28 2026): the first boot shows the data saved on the phone at once (offline.js) and checks the
   internet behind it; if anything changed, the screen is redrawn once with the new answers (no second download). */
let firstBoot = true, bootRoute = '';
const FRESH_KEYS = { services: null, fuel: null, bdays: null, listings: null, homeListings: null, news: null, docs: null, reminders: undefined, odoAuto: undefined, myBikes: null, ride: null, evd: null, board: null, dir: null, gps: null, pookieBoard: null };
window.addEventListener('rwb-fresh', e => {
    const names = e.detail?.names || [];
    const still = !$('dialog#sheet[open]') && location.hash === bootRoute && (window.scrollY || 0) < 80 && !document.body.classList.contains('blocked');
    Object.assign(state, FRESH_KEYS);
    if (still) return api.offline.redraw(() => boot()).catch(() => {});
    if (names.includes('me') && state.me) api.me().then(m => { if (m) state.me = m; }).catch(() => {});
    if (names.includes('linkAccount')) api.linkAccount().then(st => { if (st !== 'member' && state.me) location.reload(); }).catch(() => {});
});
async function boot() {
    const fastNow = firstBoot && !!api.offline; firstBoot = false;
    if (fastNow) { api.offline.fastStart(); bootRoute = location.hash; }
    try {
        /* an old RWB Android app: must install the new build first. The Play Store check is slow (it asks Google Play),
           so the Play copy opens at once and the blocker shows over it only if Play really has a newer version. */
        if (NATIVE && !state.playChecked && (await nativeInfo()).channel === 'play') { state.playChecked = true; nativeOutdated().then(o => o && nativeBlocker()).catch(() => {}); }
        else if (!state.playChecked && await nativeOutdated()) return nativeBlocker();
        const androidWeb = !NATIVE && /android/i.test(navigator.userAgent);
        if (androidWeb && !JOIN_MODE) return nativeBlocker(true);   /* Android browser: use the RWB Android app (iPhone stays on the web app); joining from roninwb.in/join works in the browser */
        const sess = await api.session();
        if (!sess) return viewSignIn();
        const status = await api.linkAccount();
        if (androidWeb && status === 'member') { try { sessionStorage.removeItem('rwb-join'); } catch { /* ignore */ } return nativeBlocker(true); }
        if (status === 'moved') {   /* an admin changed their RWB email: this Google account is signed out */
            await api.signOut().catch(() => {});
            viewSignIn();
            const note = document.createElement('div'); note.className = 'warn'; note.style.marginTop = '12px';
            note.innerHTML = '<b>Your RWB email was changed.</b> An RWB admin changed the email on your membership, so this Google account no longer opens the RWB App. Sign in with your new email. Everything you saved is still there.';
            app.querySelector('.signin')?.appendChild(note);
            return;
        }
        if (status !== 'member') {   /* not a member: in someone's RWB FAM, or joining with an invite code? */
            const fam = ['not_found', 'rejected', 'pending', 'hold'].includes(status) ? await api.famMe().catch(() => null) : null;   /* a join request doesn't stop RWB FAM */
            if (fam) return bootFam(fam);
            if (status === 'not_found' && famCodeSaved()) return famJoinScreen(sess);
            return viewAccess(status, sess);
        }
        state.fam = null; delete document.body.dataset.fam;
        state.me = await api.me();
        { const back = takeReturn(); if (back && !location.hash.startsWith(back)) history.replaceState(history.state, '', back); }   /* back from Android's settings */
        api.settings().then(v => { state.settings = { ...(v || {}) }; if (!isAdmin()) delete state.settings.wa_group_link; }).catch(() => { state.settings = {}; });
        await load.news(true);
        await render();
        if (!state.movedCheck) {   /* coming back to the app: was their email changed meanwhile? (at most every 10 min) */
            state.movedCheck = Date.now();
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState !== 'visible' || Date.now() - state.movedCheck < 600000) return;
                state.movedCheck = Date.now();
                api.linkAccount().then(st => { if (st === 'moved') location.reload(); }).catch(() => {});
            });
        }
        if (!trk.resumed) { trk.resumed = true; resumeShare(); if (NATIVE) { nativePushOn(false).catch(() => {}); setTimeout(carLink, 3000); setTimeout(nativeUpdateAsk, 2500); if (sharing()) setTimeout(() => RwbTrack()?.perms?.().then(p => notifCheck({ notif: p?.notifications })).catch(() => {}), 1500); } else setTimeout(appPromo, 1500); setTimeout(rateAsk, 4000); }
    } catch (e) {
        tabbar.hidden = true;
        const off = !navigator.onLine || /offline|internet/i.test(e.message || '');
        app.innerHTML = `<section class="signin"><img src="icons/app-icon-256.webp" alt=""><div><h1>${off ? 'You\'re offline' : 'Can\'t connect'}</h1><p class="lead">${off ? 'Connect to the internet once, and the RWB App keeps your data on this phone so it opens without internet next time.' : esc(e.message || 'Please check your internet connection.')}</p></div><button class="btn block" onclick="location.reload()">Try again</button></section>`;
    } finally { hideBoot(); if (fastNow) { bootRoute = location.hash; api.offline.fastDone(); } }
}


/* =================== Track: live location on rides, SOS, Track Warriors =================== */
/* Sharing: the phone sends its position adaptively (often while moving, rarely when stopped) and keeps the screen awake.
   Inside the RWB Android app the native background plugin is used instead, so it keeps going with the screen locked.
   View: a map of everyone sharing (refreshed every 15 s while it's open). SOS: an urgent alert to the RWB team. */
const LEAFLET = 'vendor/leaflet/';   /* Leaflet 1.9.4 (BSD-2), bundled with the app */
const TRACK_KEY = 'rwb-track';
const TRACK_NOTE_MAX = 60;
const TRACK_HOURS = [[1, '1 hour'], [4, '4 hours'], [8, '8 hours'], [12, 'Until I stop']];
const trk = { watch: null, native: null, last: null, sent: null, sentAt: 0, until: 0, event: null, lock: null, tick: null, map: null, L: null, markers: new Map(), sosMarkers: new Map(), data: null, poll: null, fitted: false, filter: null };
const NativeGeo = () => Native('BackgroundGeolocation');
const trackSaved = () => { try { return JSON.parse(localStorage.getItem(TRACK_KEY) || 'null'); } catch { return null; } };
const trackSave = v => { try { v ? localStorage.setItem(TRACK_KEY, JSON.stringify(v)) : localStorage.removeItem(TRACK_KEY); } catch { /* ignore */ } };
const sharing = () => trk.until > Date.now();
const distM = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
    return 2 * R * Math.asin(Math.sqrt(Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2)); };
const leftTxt = until => { const m = Math.max(0, Math.round((until - Date.now()) / 6e4)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m} min left`; };
const mapsLink = p => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
const posOf = p => ({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0), spd: p.coords.speed ?? null, hdg: p.coords.heading ?? null, t: p.timestamp || Date.now() });

/* one GPS fix (asks for permission the first time) */
function gpsFix(maxAge = 15000) {
    return new Promise((ok, no) => {
        if (!('geolocation' in navigator)) return no(new Error('This phone can\'t share its location.'));
        navigator.geolocation.getCurrentPosition(p => ok(posOf(p)), e => no(geoError(e)), { enableHighAccuracy: true, timeout: 20000, maximumAge: maxAge });
    });
}
function geoError(e) {
    if (e?.code === 1) { setTimeout(locationHelp, 50); return new Error('Location permission is off for the RWB App'); }
    if (e?.code === 3) return new Error('No GPS signal yet. Step into the open and try again.');
    return new Error(e?.message || 'Could not get your location');
}
function locationHelp() {
    openSheet('Allow location', `<p class="small" style="margin-bottom:10px">Track needs your location. It's off for the RWB App right now.</p>
        <ol class="small help-steps"><li>Open your phone's <b>Settings → Apps</b> (or <b>Chrome → Site settings</b>).</li><li>Find <b>RWB</b> (or <b>roninwb.in</b>) → <b>Permissions → Location</b>.</li><li>Choose <b>Allow</b> (or <b>Allow while using the app</b>), then come back and tap Share again.</li></ol>
        <p class="small muted" style="margin-top:10px">Also turn on <b>Location / GPS</b> in the quick settings.</p>`);
}

/* the screen stays awake while sharing (browsers pause GPS when the screen goes off) */
async function keepAwake(on) {
    try {
        if (on && !trk.lock && 'wakeLock' in navigator && document.visibilityState === 'visible') { trk.lock = await navigator.wakeLock.request('screen'); trk.lock.addEventListener('release', () => { trk.lock = null; }); }
        if (!on && trk.lock) { await trk.lock.release(); trk.lock = null; }
    } catch { /* not supported */ }
}

/* send a position when it matters: every 5 s while riding, 20 s when crawling, 60 s when stopped */
function onFix(p) {
    trk.last = p;
    if (!sharing() || trk.svc) return;   /* the RWB Track service sends positions itself */
    const now = Date.now(), gap = now - trk.sentAt, moved = trk.sent ? distM(trk.sent, p) : Infinity;
    const fast = (p.spd ?? 0) > 3, every = fast ? 5000 : 20000, far = fast ? 20 : 30;
    if ((moved >= far && gap >= every) || gap >= 60000 || (!trk.sent && p.acc <= 100)) sendFix(p);
}
async function sendFix(p) {
    trk.sent = p; trk.sentAt = Date.now();
    try { const r = await api.trackPing(p.lat, p.lng, p.acc, p.spd, p.hdg); if (r === 'stopped') stopShare(true); }
    catch { /* offline: the next fix goes */ }
}
function startWatch() {
    stopWatch();
    const nat = trk.svc ? null : NativeGeo();
    if (trk.svc) {   /* the RWB Track service does all the GPS work (one GPS user = less battery); its last fix is read when needed */
    } else if (nat) {   /* the RWB Android app: keeps going with the screen locked (a notification shows while it runs) */
        nat.addWatcher({ backgroundTitle: 'RWB is sharing your location', backgroundMessage: 'Tap to open the RWB App. Stop sharing in Track.', requestPermissions: true, stale: false, distanceFilter: 25 },
            (loc, err) => { if (err) { if (err.code === 'NOT_AUTHORIZED') locationHelp(); return; } if (loc) onFix({ lat: loc.latitude, lng: loc.longitude, acc: Math.round(loc.accuracy || 0), spd: loc.speed ?? null, hdg: loc.bearing ?? null, t: loc.time || Date.now() }); })
            .then(id => { trk.native = id; }).catch(() => {});
    } else if ('geolocation' in navigator) {
        trk.watch = navigator.geolocation.watchPosition(p => onFix(posOf(p)), e => { if (e.code === 1) { stopShare(); locationHelp(); } }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 60000 });
        keepAwake(true);
    }
    clearInterval(trk.tick);
    trk.tick = setInterval(() => {   /* heartbeat + the time limit */
        if (!sharing()) return stopShare();
        if (trk.svc) { svcCheck(); return trackBadge(); }
        if (trk.last && Date.now() - trk.sentAt > 60000) sendFix(trk.last);
        trackBadge();
    }, 30000);
    trackBadge();
}
function stopWatch() {
    if (trk.watch != null) { navigator.geolocation.clearWatch(trk.watch); trk.watch = null; }
    if (trk.native != null) { NativeGeo()?.removeWatcher({ id: trk.native }).catch(() => {}); trk.native = null; }
    clearInterval(trk.tick); keepAwake(false);
}
/* Location switched off on the phone: the RWB Android app asks "Turn on location?" (the usual Android pop-up) */
async function locationOn() {
    if (!NATIVE) return true;
    try { const r = await RwbTrack()?.ensureLocation(); return r ? !!r.on : true; } catch { return true; }   /* older app: carry on */
}
/* a position fast: a precise GPS fix if it comes quickly, else the phone's quick estimate, so Share never waits long */
function quickStartFix() {
    return new Promise((ok, no) => {
        if (!('geolocation' in navigator)) return no(new Error('This phone can\'t share its location.'));
        let done = false; const fin = (f, v) => { if (!done) { done = true; f(v); } };
        navigator.geolocation.getCurrentPosition(p => fin(ok, posOf(p)), e => {
            if (e?.code === 1) return fin(no, geoError(e));
            navigator.geolocation.getCurrentPosition(p => fin(ok, posOf(p)), e2 => fin(no, e2?.code === 1 ? geoError(e2) : new Error('Can\'t find your location. Check that Location is on, then try again.')), { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
        }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
    });
}
/* Google Play's "prominent disclosure": shown BEFORE Android asks for location */
const LOC_DISCLOSURE = `<div class="loc-disclosure"><b>📍 How RWB uses your location</b><p class="small">RWB collects your <b>location</b> to share your live position with the RWB members on the Track map, with your RWB FAM and with the RWB team for <b>SOS</b>, <b>even when the app is closed or not in use</b>. This happens <b>only while you share</b> (you pick 1, 4 or 8 hours, or until you stop) and stops when you tap Stop. Your location is never sold or used for ads.</p></div>`;
function locDisclosure() {
    return new Promise(res => {
        let done = false; const fin = v => { if (!done) { done = true; res(v); } };
        openSheet('Location for Track', `${LOC_DISCLOSURE}
            <p class="small" style="margin:12px 0">Next, Android asks for your location. Choose <b>While using the app</b>, then on the next screen choose <b>Allow all the time</b>, so sharing keeps going with the screen off.</p>
            <button class="btn block" data-x="go">Continue</button><button class="btn ghost block" data-x="no" style="margin-top:8px">Not now</button>`, body => {
            body.querySelector('[data-x=go]').onclick = () => { fin(true); closeSheet(); };
            body.querySelector('[data-x=no]').onclick = () => { fin(false); closeSheet(); };
        });
        sheet.addEventListener('close', () => fin(false), { once: true });
    });
}
/* RWB Android app, before sharing: the notice, Android's location pop-up and the notifications pop-up (so the
   "RWB is sharing your location" notification shows). Returns { ok, bg }: ok false only if location was refused;
   bg true when "Allow all the time" should be asked AFTER sharing has started (that page is in Android's settings,
   and Android can restart the app when you come back from it, so sharing must already be running by then). */
async function nativeTrackPerms() {
    const T = RwbTrack(); if (!NATIVE || !T?.perms) return { ok: true, bg: false };
    let p = await T.perms().catch(() => null); if (!p) return { ok: true, bg: false };
    const needFg = !p.fine && !p.coarse;
    let askBg = !p.background; try { askBg = askBg && (needFg || Date.now() - Number(localStorage.getItem('rwb-bg-asked') || 0) > 3 * 864e5); } catch { /* ignore */ }
    if (needFg || askBg) {
        const go = await locDisclosure();
        if (!go) return { ok: !needFg, bg: false };
        try { localStorage.setItem('rwb-bg-asked', String(Date.now())); } catch { /* ignore */ }
        if (needFg) { p = await T.askLocation().catch(() => p); if (!p.fine && !p.coarse) return { ok: false, bg: false }; }
    }
    if (!p.notifications) p = await T.askNotifications().catch(() => p) || p;
    return { ok: true, bg: askBg && !p.background, notif: p.notifications !== false };
}
/* opening one of Android's settings pages: remember where we were, so coming back (even if Android restarted the
   app) lands on the Track map instead of the home page */
const RETURN_KEY = 'rwb-return';
function markReturn(hash = '#track') { try { localStorage.setItem(RETURN_KEY, JSON.stringify({ hash, at: Date.now() })); } catch { /* ignore */ } }
function takeReturn() {
    try { const v = JSON.parse(localStorage.getItem(RETURN_KEY) || 'null'); localStorage.removeItem(RETURN_KEY); return v && Date.now() - v.at < 15 * 6e4 ? v.hash : null; } catch { return null; }
}
/* after sharing started: "Allow all the time" (Android 11+ opens RWB's location page), then back to the map */
async function bgAfterShare(perm) {
    const T = RwbTrack(); if (!perm?.bg || !T?.askBackground) return notifCheck(perm);
    const ok = await new Promise(res => {
        openSheet('One more step', `<p class="small" style="margin-bottom:12px">You're sharing now ✅. To keep it going with the screen off for the whole ride, Android's next screen asks about location: choose <b>Allow all the time</b>, then come back to RWB.</p>
            <button class="btn block" data-x="go">Open</button><button class="btn ghost block" data-x="no" style="margin-top:8px">Later</button>`, body => {
            body.querySelector('[data-x=go]').onclick = () => { res(true); closeSheet(); };
            body.querySelector('[data-x=no]').onclick = () => { res(false); closeSheet(); };
        });
        sheet.addEventListener('close', () => res(false), { once: true });
    });
    if (!ok) return notifCheck(perm);
    markReturn('#track');
    await T.askBackground().catch(() => {});
    try { localStorage.removeItem(RETURN_KEY); } catch { /* ignore */ }
    if (location.hash !== '#track') location.hash = '#track'; else refreshTrack();
    if (sharing() && trk.svc) svcCheck();
    notifCheck(perm);
}
/* notifications turned off (or the pop-up refused twice, so Android won't show it again): the sharing notification
   can't show, so say how to turn them on */
async function notifCheck(perm) {
    if (!perm || perm.notif !== false) return;
    try { if (Date.now() - Number(localStorage.getItem('rwb-notif-tip') || 0) < 864e5) return; localStorage.setItem('rwb-notif-tip', String(Date.now())); } catch { /* ignore */ }
    openSheet('Turn on notifications', `<p class="small" style="margin-bottom:12px">Notifications are off for RWB, so the <b>"RWB is sharing your live location"</b> notification can't show (and you won't get SOS alerts). Sharing still works.</p>
        <p class="small" style="margin-bottom:12px">Tap <b>Open settings</b> → <b>Notifications</b> → turn them <b>on</b>, then come back.</p>
        <button class="btn block" data-x="go">Open settings</button><button class="btn ghost block" data-x="no" style="margin-top:8px">Later</button>`, body => {
        body.querySelector('[data-x=go]').onclick = () => { markReturn('#track'); RwbTrack()?.settings().catch(() => {}); closeSheet(); };
        body.querySelector('[data-x=no]').onclick = () => closeSheet();
    });
}
async function startShare(hours, eventId = null, note = '') {
    const wasOn = sharing(), perm = await nativeTrackPerms();
    if (!perm.ok) throw new Error('RWB needs your location to share it. Tap Share again and allow location.');
    if (!(await locationOn())) throw new Error('Location is off. Turn on Location to share your live location.');
    try { localStorage.removeItem(STOP_KEY); } catch { /* ignore */ }
    const p = await quickStartFix();
    note = String(note || '').replace(/\s+/g, ' ').trim().slice(0, TRACK_NOTE_MAX);
    const until = await api.trackStart(p.lat, p.lng, p.acc, hours, eventId, note);
    trk.until = Date.parse(until) || Date.now() + hours * 36e5; if (!wasOn) trk.myTop = 0; trk.event = eventId; trk.note = note; trk.sent = p; trk.sentAt = Date.now(); trk.last = p;
    trk.svc = false; let svc = null;
    if (await hasSvc()) svc = await svcStart().catch(e => { svcErr = String(e?.message || e); toast(`Background sharing couldn't start: ${svcErr}. Sharing works while the app is open.`, true); return null; });
    trackSave({ until: trk.until, event: eventId, note, svc: trk.svc });
    startWatch();
    toast(`You're sharing your live location 📍 ${hours >= 12 ? 'until you stop' : 'for ' + TRACK_HOURS.find(h => h[0] === hours)[1]}`);
    if (perm.bg || perm.notif === false) setTimeout(() => bgAfterShare(perm), 700);
    else if (svc && (svc.battery === false || svc.bgLocation === false)) setTimeout(() => batteryAsk(), 900);
}
/* stopping is instant on the phone; the server is told in the background (tried again until it works) */
const STOP_KEY = 'rwb-track-stop';
function stopSend(tries = 0) {
    if (sharing()) { try { localStorage.removeItem(STOP_KEY); } catch { /* ignore */ } return; }   /* sharing again since: nothing to stop */
    api.trackStop().then(() => { try { localStorage.removeItem(STOP_KEY); } catch { /* ignore */ } if (location.hash.startsWith('#track')) refreshTrack(); })
        .catch(() => { if (tries < 5) setTimeout(() => stopSend(tries + 1), 3000 * (tries + 1)); });
}
/* the phone's sharing service already stopped (e.g. Stop on the notification): make sure the server knows too.
   (The service's own stop message can be lost when Android closes the app straight after.) */
function stopTell() { try { localStorage.setItem(STOP_KEY, '1'); } catch { /* ignore */ } stopSend(); }
let selfCheckAt = 0;
async function staleSelf(d) {
    const me = !sharing() && NATIVE && (d.riders || []).find(r => r.me);
    if (!me || Date.now() - selfCheckAt < 60e3) return; selfCheckAt = Date.now();
    let st; try { st = await RwbTrack().status(); } catch { return; }
    /* this phone stopped sharing after the share the map still shows (not a share started on another phone) */
    if (!st.running && st.stopped && st.stopped >= (st.started || 0) && (!me.since || Date.parse(me.since) <= st.stopped)) stopTell();
}
async function stopShare(quiet = false, endNav = false) {
    const was = sharing() || trackSaved();
    trk.until = 0; trk.event = null; trackSave(null); stopWatch(); trackBadge();
    trk.ridesAt = 0; setTimeout(() => { if (location.hash.startsWith('#track')) loadRides(true); }, 4000);   /* the ride just ended shows under Recent rides */
    /* endNav: the rider's own Stop sharing also ends directions on the phone and bike screen (Bodhi, 3 Dec 2026) */
    if (trk.svc || svcOk || endNav) RwbTrack()?.stop(endNav ? { nav: true } : undefined).catch(() => {}); trk.svc = false;
    if (endNav) setTimeout(() => { try { dirPill(); } catch { /* ignore */ } }, 600);
    if (!quiet && was) { try { localStorage.setItem(STOP_KEY, '1'); } catch { /* ignore */ } stopSend(); toast('Stopped sharing your location'); }
    if (location.hash.startsWith('#track')) {
        if (trk.data) { trk.data.riders = trk.data.riders.filter(r => !r.me); }   /* off the map straight away */
        refreshTrack();
    }
}
/* a stop that didn't reach the server (no signal): sent when the app opens again */
setTimeout(() => { try { if (localStorage.getItem(STOP_KEY) && !sharing() && state.me) stopSend(); } catch { /* ignore */ } }, 4000);
/* after reopening the app: carry on sharing if the time isn't up */
function resumeShare() {
    const s = trackSaved(); if (!s) { carAdopt(); return; }
    if (s.until <= Date.now()) { trackSave(null); return; }
    trk.until = s.until; trk.event = s.event || null; trk.note = s.note || ''; trk.svc = !!s.svc; startWatch();
    if (!trk.svc && NATIVE) hasSvc().then(ok => ok && svcStart().then(() => { trackSave({ ...s, svc: true }); }).catch(e => { svcErr = String(e?.message || e); })).catch(() => {});
    if (trk.svc) svcCheck(); else gpsFix(60000).then(sendFix).catch(() => {});
}
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    { const back = takeReturn(); if (back && state.me && !location.hash.startsWith(back)) location.hash = back; }
    if (!sharing() && NATIVE && state.me) carAdopt();
    if (NATIVE && (state.me || state.fam)) carLink();
    if (sharing() && trk.svc) { if (trk.watch == null) startWatch(); svcCheck(); }
    else if (sharing()) { keepAwake(true); if (trk.watch == null && trk.native == null) startWatch(); gpsFix(20000).then(sendFix).catch(() => {}); }
    if (location.hash.startsWith('#track')) refreshTrack();
});
/* ---------- RWB Track service (RWB Android app from build 2.0.x with the service): shares with the screen off ---------- */
const RwbTrack = () => Native('RwbTrack');
let svcOk = null, svcErr = '';
async function hasSvc() {
    if (!NATIVE) return false; if (svcOk !== null) return svcOk;
    try { await RwbTrack().status(); svcOk = true; } catch { svcOk = false; }
    return svcOk;
}
async function svcStart() {
    const key = await api.trackToken();      /* a sharing key that works only while you share (setup file 46) */
    const r = await RwbTrack().start({ url: C.SUPABASE_URL, anon: C.SUPABASE_ANON_KEY, key, until: trk.until });
    trk.svc = true; return r;
}
/* ---------- Android Auto (Play build with RwbTrack.car + setup file 114) ----------
   The car screen is native: it gets its own key once per Google account (the WebView's sign-in can't reach it).
   Sharing started from the car runs the same background service: the app picks it up here. */
async function carLink() {
    const T = RwbTrack(); if (!NATIVE || !T) return;
    try {
        const st = await T.car({}), uid = await api.myId();
        if (!uid) return;
        if (!(st?.has && st.uid === uid)) {
            const key = await api.trackCarKey();
            await T.car({ url: C.SUPABASE_URL, anon: C.SUPABASE_ANON_KEY, key, uid });
        }
        /* used on an Android Auto screen: Google's navigation terms, once (the car screen can't show them) */
        if (st?.used && st.terms === false && !carLink.asked) { carLink.asked = true; await T.navTerms(); }
    } catch { /* older app build, or file 114 not run yet: the car screen asks to sign in */ }
}
function carUnlink() {
    if (!NATIVE) return;
    RwbTrack()?.car({ clear: true }).then(r => r?.old && api.trackCarDrop(r.old)).catch(() => {});
}
async function carAdopt() {
    if (!NATIVE || sharing()) return;
    let st; try { st = await RwbTrack().status(); } catch { return; }
    if (!st?.running || !(st.until > Date.now()) || sharing()) return;
    trk.until = st.until; trk.svc = true;
    trackSave({ until: trk.until, event: null, note: '', svc: true });
    startWatch();
    if (location.hash.startsWith('#track')) refreshTrack();
}
/* the service stopped (phone restarted it, killed it…) but the time isn't up: start it again */
let svcBusy = false;
async function svcCheck() {
    if (!trk.svc || svcBusy || !sharing()) return; svcBusy = true;
    try {
        const st = await RwbTrack().status();
        if (st.lat && st.fix) trk.last = { lat: +st.lat, lng: +st.lng, acc: st.acc || null, t: st.fix };
        if (!st.running) {
            if (st.stopped && st.stopped >= (st.started || 0)) { await stopShare(true); stopTell(); toast(/notification/.test(st.why || '') ? 'You stopped sharing from the notification' : /directions/.test(st.why || '') ? 'Ride ended: directions and sharing are off' : 'Sharing stopped'); }
            else await svcStart();   /* Android stopped it: start again */
        }
    } catch { /* ignore */ } finally { svcBusy = false; }
}
/* on the Track screen: is the background sharing healthy? (last GPS fix, last position sent, last problem) */
async function svcHealth() {
    let st; try { st = await RwbTrack().status(); } catch { return; }
    if (!trk.svc) {   /* sharing only while the app is open: say so, with a button to start the background service */
        const el = $('#trk-health') || (() => { const e = document.createElement('p'); e.id = 'trk-health'; e.className = 'small trk-health'; $('#trk-status')?.after(e); return e; })();
        el.innerHTML = `🟠 Background sharing <b>off</b>: sharing pauses when the screen is off.${svcErr ? `<br><span class="warn">${esc(svcErr)}</span>` : ''} · <button class="linkish" data-act="trk-svc">Turn on</button> · <button class="linkish" data-act="trk-report">Track report</button>`;
        actions['trk-svc'] = async () => { try { await svcStart(); svcErr = ''; trackSave({ until: trk.until, event: trk.event, note: trk.note, svc: true }); toast('Background sharing is on 📍'); refreshTrack(); } catch (e) { svcErr = String(e?.message || e); toast(`Couldn't start: ${svcErr}`, true); svcHealth(); } };
        actions['trk-report'] = () => trackReport();
        return;
    }
    if (st.lat && st.fix) trk.last = { lat: +st.lat, lng: +st.lng, acc: st.acc || null, t: st.fix };
    const el = $('#trk-health') || (() => { const e = document.createElement('p'); e.id = 'trk-health'; e.className = 'small trk-health'; $('#trk-status')?.after(e); return e; })();
    const ago = ms => !ms ? 'never' : Date.now() - ms < 90e3 ? `${Math.max(1, Math.round((Date.now() - ms) / 1000))} s ago` : `${Math.round((Date.now() - ms) / 6e4)} min ago`;
    const ok = st.running && st.sent && Date.now() - st.sent < 150e3;
    el.innerHTML = `${ok ? '🟢' : '🟠'} Background sharing ${st.running ? 'on' : '<b>stopped</b>'} · sent ${ago(st.sent)} · GPS ${ago(st.fix)}${st.acc ? ` (±${st.acc} m)` : ''}${st.error ? `<br><span class="warn">${esc(st.error)}</span>` : ''}${st.battery && st.bgLocation ? '' : ' · <button class="linkish" data-act="trk-batt">Make Track unstoppable</button>'}`;
    actions['trk-batt'] = () => batteryAsk(true);
    if (!el.querySelector('[data-act=trk-report]')) el.insertAdjacentHTML('beforeend', ' · <button class="linkish" data-act="trk-report">Track report</button>');
    actions['trk-report'] = () => trackReport();
    if (!st.running) svcCheck();
}
/* Report a MotoMart post, or anything else, to the RWB team (the Grievance Officer's queue, setup file 55) */
const REPORT_REASONS = {
    listing: ['Scam or fraud', 'Stolen, fake or illegal item', 'Wrong or misleading details', 'Abusive or offensive', 'Nudity or sexual content', 'Someone else\'s photos or details', 'Other'],
    other: ['Abuse, threats or harassment', 'Impersonation or fake profile', 'Nudity or sexual content', 'Morphed or fake photo of a person', 'My private details shared without consent', 'Scam or fraud', 'Something isn\'t working', 'Other']
};
function reportSheet(kind, ref = '', label = '') {
    const rs = REPORT_REASONS[kind] || REPORT_REASONS.other;
    openSheet(kind === 'listing' ? 'Report this post' : 'Report a problem', `<form id="rpf">
        ${label ? `<p class="small muted" style="margin-bottom:10px">${esc(label)}</p>` : ''}
        <fieldset><legend>What's wrong?</legend>${rs.map((r, i) => `<label class="check-row"><input type="radio" name="reason" value="${esc(r)}"${i ? '' : ' required'}><span>${esc(r)}</span></label>`).join('')}</fieldset>
        <label>Details <span class="muted small">${kind === 'listing' ? '(optional)' : '(who or what, where in the app, when)'}</span><textarea name="details" rows="3" maxlength="1000" placeholder="${kind === 'listing' ? 'Anything that helps the admins check' : 'e.g. a member\'s profile photo, a Track note, a MotoMart post'}"></textarea></label>
        <p class="small muted">Only the RWB team sees your report and your name. We reply within 24 hours and sort it out within 7 days; nudity, sexual content, impersonation or a morphed photo is removed within 2 hours. Grievance Officer: Sayantan Sarkar, <a href="mailto:ronin.warriors.bengal@gmail.com?subject=Grievance">ronin.warriors.bengal@gmail.com</a>. In danger? Call <a href="tel:112"><b>112</b></a>.</p>
        <button class="btn block">Send report</button></form>`, body => {
        const f = body.querySelector('#rpf');
        f.onsubmit = e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f));
            if (!d.reason) return toast('Choose what\'s wrong', true);
            if (kind !== 'listing' && !String(d.details || '').trim()) return toast('Add a few details so the admins can find it', true);
            busy(f.querySelector('button.btn'), async () => { await api.report(kind, ref, label, d.reason, d.details); closeSheet(); toast('Thanks. The RWB team will look into it 🙏'); }); };
    });
}
document.addEventListener('click', e => {
    const b = e.target.closest('[data-report]'); if (!b) return;
    e.preventDefault(); reportSheet(b.dataset.report, b.dataset.ref || '', b.dataset.label || '');
});
/* Me → Delete my account (Google Play asks every app with accounts to offer this) */
document.addEventListener('click', async e => {
    const b = e.target.closest('[data-del-acct]'); if (!b) return;
    const fam = isFam();
    if (!await confirmBox(fam ? 'Delete your RWB FAM account?\n\nYou will no longer see your rider on Track or RWB updates. Your rider can invite you again later.'
        : 'Delete your RWB App account?\n\nYou leave RWB, and your app account, service records, bills, fuel log and documents are deleted. This can\'t be undone (an admin can add you back as a member).')) return;
    const typed = prompt('Type DELETE to confirm'); if (String(typed || '').trim().toUpperCase() !== 'DELETE') return toast('Not deleted');
    busy(b, async () => { stopShare(true); await api.deleteMyAccount(); toast('Your account is deleted. Ride safe!'); setTimeout(() => api.signOut(), 1200); });
});
/* the last 150 Track events from the phone, to send to the RWB team if sharing stops with the screen off */
async function trackReport() {
    let st = {}, lg = ''; try { st = await RwbTrack().status(); lg = (await RwbTrack().log()).log || ''; } catch { return toast('Update the RWB app to get a Track report', true); }
    const text = `RWB Track report · ${new Date().toLocaleString('en-IN')}\nApp build ${await Native('App')?.getInfo?.().then(i => i.version + ' (' + i.build + ')').catch(() => '?') || '?'} · service ${trk.svc ? 'on' : 'OFF'}${svcErr ? ' (' + svcErr + ')' : ''} · battery ${st.battery ? 'unrestricted' : 'RESTRICTED'} · location ${st.bgLocation ? 'all the time' : 'only while using'} · ${navigator.userAgent.replace(/.*Android/, 'Android').slice(0, 60)}\n\n${lg || '(no events yet)'}`;
    try { if (navigator.share) { await navigator.share({ title: 'RWB Track report', text }); return; } } catch { /* cancelled */ }
    try { await navigator.clipboard.writeText(text); toast('Track report copied: paste it in WhatsApp to the RWB team'); } catch { toast('Could not copy the report', true); }
}
/* two phone settings make Track unstoppable: no battery restrictions, and location "Allow all the time" */
async function batteryAsk(force = false) {
    try { if (!force && Date.now() - Number(localStorage.getItem('rwb-batt-asked') || 0) < 3 * 864e5) return; localStorage.setItem('rwb-batt-asked', String(Date.now())); } catch { /* ignore */ }
    let st = {}; try { st = await RwbTrack().status(); } catch { /* ignore */ }
    if (!force && st.battery && st.bgLocation) return;
    const item = (ok, title, how, x, btn) => `<div class="trk-set${ok ? ' ok' : ''}"><span class="ts-ico">${ok ? '✅' : '⚠️'}</span><span class="grow"><b>${title}</b><span class="small muted">${how}</span></span>${ok ? '' : `<button class="btn sm" data-x="${x}">${btn}</button>`}</div>`;
    openSheet('Make Track unstoppable', `${LOC_DISCLOSURE}
        <p class="small" style="margin-bottom:12px">Two phone settings keep your live location going with the screen off, the app minimised or swiped away, for the whole ride.</p>
        ${item(st.battery, 'Battery: no restrictions', 'So the phone never pauses RWB to save battery.', 'allow', 'Allow')}
        ${item(st.bgLocation, 'Location: Allow all the time', 'Settings → Permissions → Location → <b>Allow all the time</b>. Only used while you share.', 'always', 'Open settings')}
        <ol class="small help-steps" style="margin-top:14px"><li>Samsung: also Settings → Battery → Background usage limits → add RWB to <b>Never sleeping apps</b>.</li><li>Xiaomi, Redmi, Poco, Realme, Oppo, Vivo, OnePlus: Settings → Apps → RWB → Battery → <b>No restrictions</b>, and turn on <b>Autostart</b>.</li></ol>
        <button class="btn ghost block" data-x="later" style="margin-top:10px">Done</button>`, body => {
        body.querySelector('[data-x=allow]')?.addEventListener('click', () => { markReturn(location.hash || '#track'); RwbTrack()?.battery().catch(() => {}); closeSheet(); });
        body.querySelector('[data-x=always]')?.addEventListener('click', () => { markReturn(location.hash || '#track'); RwbTrack()?.settings().catch(() => {}); closeSheet(); });
        body.querySelector('[data-x=later]').onclick = () => closeSheet();
    });
}
/* ---------- old RWB Android apps: a blocker that can't be skipped ---------- */
/* Builds before 106 (2.0.6) don't have the new background Track service or the new icon. versionCode = 100 + build number. */
const MIN_NATIVE_BUILD = 106;
/* the newest published build: download/latest.json is written by the build robot together with the new app file */
let latestBuild = null, latestAt = 0;
async function newestBuild() {
    if (latestBuild && Date.now() - latestAt < 30 * 6e4) return latestBuild;
    try { const r = await fetch(`https://roninwb.in/download/latest.json?v=${Date.now()}`, { cache: 'no-store' }); const j = await r.json(); if (j.build) { latestBuild = Number(j.build); latestAt = Date.now(); } } catch { /* offline: use what we know */ }
    return Math.max(latestBuild || 0, MIN_NATIVE_BUILD);
}
/* the Google Play Store listing (set PLAY_LIVE once the app is public on the Play Store) */
const PLAY_LIVE = true, PLAY_URL = 'https://play.google.com/store/apps/details?id=in.roninwb.twa';
/* which RWB Android app this is: "play" (from the Play Store) or "web" (the APK from roninwb.in) */
let nativeInfoP = null;
/* Dec 7 2026: a call that ran before the plugin list existed failed, the 'web' answer was kept, and every Play copy showed
   "RWB is now on Google Play". A failed check is never kept now, and the Play-or-APK blocker only trusts a real answer. */
const nativeInfo = () => nativeInfoP ??= (async () => {
    for (let i = 0; i < 3; i++) { try { const r = await RwbTrack().info(); if (r?.channel) return r; } catch { /* try again */ } await new Promise(ok => setTimeout(ok, 300)); }
    nativeInfoP = null; return { channel: 'web', failed: true };
})();
async function nativeOutdated() {
    if (!NATIVE) return false;
    { const ni = await nativeInfo(); if (PLAY_LIVE && !ni.failed && ni.channel !== 'play') return true; }   /* the old APK copy: move to the Play Store version */
    if ((await nativeInfo()).channel === 'play') {
        /* Play Store app: only when the Play Store actually has the newer version (it can take a day to be approved) */
        try { const r = await RwbTrack().playUpdate({ start: false }); return !!r?.available; } catch { return false; }
    }
    try { const i = await Native('App').getInfo(); const b = Number(i.build); if (b) return b < await newestBuild(); } catch { /* ignore */ }
    return !(await hasSvc());
}
/* back in the app after a while: a new build may have come out meanwhile */
async function updateCheck() { if (NATIVE && !document.body.classList.contains('blocked') && await nativeOutdated()) nativeBlocker(); }
async function nativeBlocker(web = false) {
    const play = !web && NATIVE && (await nativeInfo()).channel === 'play';
    if (play) return playBlocker();
    if (!web && NATIVE && PLAY_LIVE) { if ((await nativeInfo()).failed) return; return moveToPlayBlocker(); }
    if (web && PLAY_LIVE) return playGetBlocker();
    tabbar.hidden = true; document.body.dataset.route = 'gate'; document.body.classList.add('blocked');
    const html = `<div class="blocker" role="alertdialog" aria-modal="true" aria-labelledby="blk-h"><div class="blk-card">
        <img src="icons/app-icon-256.webp" alt="" class="blk-logo">
        <p class="blk-kicker">${web ? 'RWB Android app' : 'RWB App'}</p>
        <h1 id="blk-h">${web ? 'Get the RWB app' : 'New Update Available'}</h1>
        ${web ? `<p>On Android, RWB works through the <b>RWB Android app</b>. <b>Track</b> (live location with the screen off) and <b>RWB FAM</b> only work there.</p>
        <ol class="blk-steps">
            <li>Remove the RWB web app: press and hold its icon on your home screen → <b>Uninstall</b> / <b>Remove</b>.</li>
            <li>Tap <b>Download the RWB app</b> below.</li>
            <li>Open the downloaded file and tap <b>Install</b> (allow installs from Chrome if Android asks).</li>
            <li>Open <b>RWB</b> and sign in with Google.</li>
        </ol>` : `<p>Click to update. The new version downloads; open it and tap <b>Update</b>.</p>
        <ol class="blk-steps">
            <li>Tap <b>Update now</b> below.</li>
            <li>When the download finishes, open it and tap <b>Update</b> (allow installs if Android asks).</li>
            <li>Open RWB again. You stay signed in.</li>
        </ol>`}
        <button class="btn block" data-x="get">${web ? '⬇ Download the RWB app' : '⬇ Update now'}</button>
        <p class="small muted" style="margin-top:12px">${web ? 'On iPhone? Open roninwb.in/app in Safari.' : 'Download didn\'t start? Open <b>roninwb.in/get</b> in Chrome.'} Your RWB account, records and settings stay safe.</p>
    </div></div>`;
    app.innerHTML = html;
    const bind = () => app.querySelector('[data-x=get]')?.addEventListener('click', () => {
        if (web) { const a = document.createElement('a'); a.href = apkUrl(); a.download = 'RWB-App.apk'; document.body.append(a); a.click(); a.remove(); return; }
        const url = apkUrl();   /* straight to the newest app file: Android shows it as an update */
        (Native('Browser')?.open({ url }) || Promise.reject()).catch(() => { location.href = url; });
    });
    bind();
    /* keep it on screen whatever happens */
    new MutationObserver(() => { if (!app.querySelector('.blocker')) { app.innerHTML = html; bind(); } tabbar.hidden = true; }).observe(app, { childList: true, subtree: false });
    addEventListener('hashchange', () => { if (!app.querySelector('.blocker')) { app.innerHTML = html; bind(); } }, true);
}
/* Play Store app: Google's own update screen; the Play Store page if that can't open */
function playBlocker() {
    keepBlocker(`<div class="blocker" role="alertdialog" aria-modal="true" aria-labelledby="blk-h"><div class="blk-card">
        <img src="icons/app-icon-256.webp" alt="" class="blk-logo"><p class="blk-kicker">RWB App</p>
        <h1 id="blk-h">New Update Available</h1>
        <p>A new version of RWB is on the Google Play Store. Tap <b>Update now</b>: it takes a moment and you stay signed in.</p>
        <button class="btn block" data-x="get">⬆ Update now</button>
        <p class="small muted" style="margin-top:12px">Your RWB account, records and settings stay safe.</p></div></div>`, async () => {
        try { const r = await RwbTrack().playUpdate({ start: true }); if (r?.started) return; } catch { /* fall back */ }
        RwbTrack()?.openStore().catch(() => { location.href = PLAY_URL; });
    });
}
/* the old APK copy (from roninwb.in), now that RWB is on the Play Store: Android can't put the Play copy over the APK
   (they're signed differently), so the old app is uninstalled first. Accounts and records are online, nothing is lost. */
function moveToPlayBlocker() {
    keepBlocker(`<div class="blocker" role="alertdialog" aria-modal="true" aria-labelledby="blk-h"><div class="blk-card">
        <img src="icons/app-icon-256.webp" alt="" class="blk-logo"><p class="blk-kicker">RWB App</p>
        <h1 id="blk-h">RWB is now on Google Play</h1>
        <p>This copy of RWB won't get updates any more. Move to the Google Play version in a minute:</p>
        <ol class="blk-steps"><li>Tap <b>Open Google Play</b> below.</li>
            <li>Go to your home screen, press and hold the <b>RWB</b> icon and tap <b>Uninstall</b>.</li>
            <li>Back in the Play Store, tap <b>Install</b>. Open RWB and sign in with Google.</li></ol>
        <button class="btn block" data-x="get">▶ Open Google Play</button>
        <p class="small muted" style="margin-top:12px">Your RWB account, records and settings are saved online and stay safe.</p></div></div>`, () => {
        (RwbTrack()?.openStore?.() || Promise.reject()).catch(() => (Native('Browser')?.open({ url: PLAY_URL }) || Promise.reject()).catch(() => { location.href = PLAY_URL; }));
    });
}
/* Android browser, once RWB is on the Play Store: install it from there */
function playGetBlocker() {
    keepBlocker(`<div class="blocker" role="alertdialog" aria-modal="true" aria-labelledby="blk-h"><div class="blk-card">
        <img src="icons/app-icon-256.webp" alt="" class="blk-logo"><p class="blk-kicker">RWB Android app</p>
        <h1 id="blk-h">Get RWB on Google Play</h1>
        <p>On Android, RWB works through the <b>RWB app from the Google Play Store</b>. <b>Track</b> and <b>RWB FAM</b> only work there.</p>
        <ol class="blk-steps"><li>Remove the RWB web app if it's on your home screen (press and hold its icon → <b>Remove</b>).</li>
            <li>Tap <b>Get it on Google Play</b> below and tap <b>Install</b>.</li><li>Open <b>RWB</b> and sign in with Google.</li></ol>
        <button class="btn block" data-x="get">▶ Get it on Google Play</button>
        <p class="small muted" style="margin-top:12px">On iPhone? Open roninwb.in/app in Safari. Your RWB account, records and settings stay safe.</p></div></div>`, () => { location.href = PLAY_URL; });
}
function keepBlocker(html, go) {
    tabbar.hidden = true; document.body.dataset.route = 'gate'; document.body.classList.add('blocked');
    const show = () => { app.innerHTML = html; app.querySelector('[data-x=get]')?.addEventListener('click', go); };
    show();
    new MutationObserver(() => { if (!app.querySelector('.blocker')) show(); tabbar.hidden = true; }).observe(app, { childList: true, subtree: false });
    addEventListener('hashchange', () => { if (!app.querySelector('.blocker')) show(); }, true);
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
}
/* an older RWB Android app (without the Track service): ask to update once per visit */
async function nativeUpdateAsk() {
    if (!NATIVE || (await nativeInfo()).channel === 'play' || await hasSvc()) return;   /* the Play Store app only ever updates through Play */
    try { if (sessionStorage.getItem('rwb-native-update')) return; sessionStorage.setItem('rwb-native-update', '1'); } catch { /* ignore */ }
    const el = document.createElement('div'); el.className = 'promo'; el.setAttribute('role', 'dialog');
    el.innerHTML = `<div class="promo-card"><span class="promo-ico">🚀</span><h2>Update the RWB app</h2>
        <p>The new version keeps <b>Track sharing with your screen off</b> for the whole ride.</p>
        <button class="btn block" data-x="get">Download the update</button>
        <p class="small muted">Open the file when it's downloaded and tap <b>Update</b>. Your account stays signed in.</p>
        <button class="btn ghost block" data-x="later">Later</button></div>`;
    el.addEventListener('click', e => { const x = e.target.closest('[data-x]')?.dataset.x; if (e.target === el || x === 'later') el.remove();
        if (x === 'get') { el.remove(); (Native('Browser')?.open({ url: apkUrl() }) || Promise.reject()).catch(() => { location.href = apkUrl(); }); } });
    document.body.append(el);
}
/* the middle Track button lights up (spinning green ring + dot) while ANYONE is sharing on Track, so everyone opening the app sees
   a ride is live. The count comes from track_live_count (file 85, a few bytes): on open, on coming back to the app, every 2 min while visible,
   and whenever the Track map loads its riders. Your own sharing lights it at once. */
var liveRide = { n: 0, at: 0 };   /* var: doRender may run before this line */
function trackBadge() { document.getElementById('track-tab')?.classList.toggle('live', sharing() || (liveRide?.n || 0) > 0); }
async function liveCheck(force) {
    if (!liveRide || !state.me || document.hidden || (!force && Date.now() - liveRide.at < 110e3)) return;
    liveRide.at = Date.now();
    try { liveRide.n = Number(await api.trackLiveCount()) || 0; } catch { /* offline: keep the last answer */ }
    trackBadge();
}
setInterval(() => liveCheck(), 120e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) liveCheck(); });

/* ---------- the middle button: Share / View / SOS ---------- */
document.getElementById('track-tab')?.addEventListener('click', e => { e.preventDefault(); if (!state.me) return; if (isFam()) { if (location.hash.startsWith('#track')) refreshTrack(); else location.hash = '#track'; } else trackMenu(); });
function trackMenu() {
    const on = sharing();
    openSheet('Track', `<div class="trk-menu">
        <button type="button" class="trk-opt share${on ? ' on' : ''}" data-x="share"><span class="trk-ico">${on ? '🟢' : '📍'}</span><b>${on ? 'Sharing live' : 'Share'}</b><small>${on ? esc(leftTxt(trk.until)) + ' · tap to stop or change' : 'Share your live location'}</small></button>
        <button type="button" class="trk-opt view" data-x="view"><span class="trk-ico">🗺️</span><b>View</b><small>See riders live on the map</small></button>
        <button type="button" class="trk-opt sos${mySos() ? ' on' : ''}" data-x="sos"><span class="trk-ico">🆘</span><b>${mySos() ? 'SOS sent' : 'SOS'}</b><small>${mySos() ? 'Tap to cancel or see it' : 'Alert the RWB team with your location'}</small></button></div>`, body => {
        body.querySelector('[data-x=share]').onclick = () => shareSheet();
        body.querySelector('[data-x=view]').onclick = () => { closeSheet(); location.hash = '#track'; };
        body.querySelector('[data-x=sos]').onclick = () => sosSheet();
    });
}
/* RWB events on right now (from 3 hours before the start to 3 hours after the end) */
const eventsNow = () => { const t = Date.now(); return (state.evd?.events || []).filter(e => e.status === 'live' && t >= Date.parse(e.starts_at) - 3 * 36e5
    && t <= (e.ends_at ? Date.parse(e.ends_at) : Date.parse(e.starts_at) + 12 * 36e5) + 3 * 36e5); };
function shareSheet(eventId = null, eventTitle = '') {
    const on = sharing();
    openSheet(on ? 'Sharing your location' : 'Share live location', `${on ? `<div class="trk-live"><span class="dot"></span><span class="grow"><b>You're sharing live</b><span class="small muted">${esc(leftTxt(trk.until))}${trk.event ? ' · for an event ride' : ''}</span></span></div>
            <button class="btn danger block" data-x="stop" style="margin:12px 0 18px">Stop sharing</button><p class="small muted" style="margin-bottom:8px">Or share for:</p>` : `<p class="small muted" style="margin-bottom:12px">Every RWB member on the app can see you on the Track map while you share, and gets a notification that you've started riding.${eventTitle ? ` You'll show as riding <b>${esc(eventTitle)}</b>.` : ''}</p>`}
        <div class="trk-evpick" id="trk-evpick" hidden></div>
        ${navHas('navSet') ? '<div class="rt-list trk-rt" id="trk-rt"></div>' : ''}
        <label class="trk-note">Add a note <span class="muted small">(optional)</span><input id="trk-note" maxlength="${TRACK_NOTE_MAX}" placeholder="e.g. towards Simlipal!" value="${esc(on ? trk.note || '' : '')}" autocomplete="off"><small class="hint"><span id="trk-note-n">${on ? (trk.note || '').length : 0}</span>/${TRACK_NOTE_MAX} · shows next to your name on the map</small></label>
        <div class="trk-hours">${TRACK_HOURS.map(([h, t]) => `<button type="button" class="chip" data-h="${h}">${t}</button>`).join('')}</div>
        ${NativeGeo() ? '<p class="small muted" style="margin-top:12px">Keeps sharing with the screen locked. A small notification shows while it runs.</p>'
            : '<p class="small muted trk-tip" style="margin-top:12px">💡 Keep the RWB App open on your phone mount: we keep the screen awake. If you lock the phone or switch apps, sharing pauses until you come back. Plug in a charger for long rides.</p>' + (/android/i.test(navigator.userAgent) ? '<p class="small" style="margin-top:8px">📲 <a href="' + apkUrl() + '"><b>Get the RWB Android app</b></a> to keep sharing with the screen locked.</p>' : '')}`, body => {
        body.querySelector('[data-x=stop]')?.addEventListener('click', () => { closeSheet(); stopShare(false, true); });
        const note = body.querySelector('#trk-note'); note.oninput = () => { body.querySelector('#trk-note-n').textContent = note.value.length; };
        /* riding an RWB event that's on now? pick it, so you show under it on the map (Going to one picks it for you) */
        let pick = eventId ?? (on ? trk.event : null);
        const evBox = body.querySelector('#trk-evpick'), drawEv = () => {
            const list = eventsNow(); if (pick && !list.some(e => e.id === pick)) { const e = (state.evd?.events || []).find(x => x.id === pick); if (e) list.unshift(e); }
            if (!list.length || isFam()) { evBox.hidden = true; return; }
            if (pick == null && !on) { const going = list.find(e => state.evd?.mine?.[e.id]?.status === 'going'); if (going) pick = going.id; }
            evBox.hidden = false;
            evBox.innerHTML = `<p class="small muted">Riding an RWB event?</p><div class="trk-evs"><button type="button" class="chip" aria-pressed="${!pick}" data-ev="">No event</button>${list.map(e => `<button type="button" class="chip" aria-pressed="${e.id === pick}" data-ev="${e.id}">🏍️ ${esc(e.title)}</button>`).join('')}</div>`;
            evBox.querySelectorAll('[data-ev]').forEach(c => c.onclick = () => { pick = c.dataset.ev ? Number(c.dataset.ev) : null; drawEv(); });
        };
        drawEv(); if (!isFam()) loadEvents().then(() => { if (evBox.isConnected) drawEv(); }).catch(() => {});
        /* Ride to… (Android Auto Part 1): where you're riding, ready for the bike screen */
        const rtBox = body.querySelector('#trk-rt');
        if (rtBox) RT().navGet().then(r => {
            if (!rtBox.isConnected) return;
            const d = r?.dest, back = () => shareSheet(eventId, eventTitle);
            rtBox.innerHTML = d ? `<div class="rt-row rt-set"><span class="rt-ic">${PIN_ICON}</span><button type="button" class="rt-tx rt-open" data-x="rt"><b>Ride to ${esc(d.name)}</b><small>${d.routeVia && Date.now() - (d.routeAt || 0) < RT_FRESH ? `via ${esc(d.routeVia)} · ` : ''}${NO_CAR ? 'Change' : 'Ready for your bike screen · Change'}</small></button><button type="button" class="rt-x" data-x="rtx" aria-label="Remove">✕</button></div>`
                : `<button type="button" class="rt-row" data-x="rt"><span class="rt-ic">${RT_ICON}</span><span class="rt-tx"><b>Ride to…</b><small>Pick where you're riding</small></span></button>`;
            rtBox.querySelector('[data-x=rt]').onclick = () => rideToSheet(back);
            const x = rtBox.querySelector('[data-x=rtx]'); if (x) x.onclick = () => RT().navClear({}).catch(() => {}).then(back);
            if (d && !on && !note.value) { note.value = `towards ${d.name}`.slice(0, TRACK_NOTE_MAX); note.oninput(); }
        }).catch(() => { rtBox.remove(); });
        body.querySelectorAll('[data-h]').forEach(b => b.onclick = () => busy(b, async () => {
            await startShare(Number(b.dataset.h), pick, note.value); closeSheet();
            if (!location.hash.startsWith('#track') && !location.hash.startsWith('#events/')) location.hash = '#track'; else refreshTrack();
        }));
    });
}

/* ---------- SOS: press and hold, so it can't go by accident ---------- */
/* my open SOS (so the SOS button shows "Cancel SOS" instead of sending another) */
const SOS_KEY = 'rwb-my-sos';
const mySos = () => { try { const v = JSON.parse(localStorage.getItem(SOS_KEY) || 'null'); return v && Date.now() - v.at < 24 * 36e5 ? v : null; } catch { return null; } };
const setMySos = v => { try { v ? localStorage.setItem(SOS_KEY, JSON.stringify(v)) : localStorage.removeItem(SOS_KEY); } catch { /* ignore */ } };
function sosSentSheet(s) {
    openSheet('SOS', `<div class="sos-sent"><span class="sos-pulse">🆘</span><b>SOS sent</b><span class="small">${esc(timeAgo(new Date(s.at).toISOString()))}. Every RWB admin and coordinator got an urgent alert with your location.</span></div>
        <button class="btn block" data-x="map" style="margin-top:14px">🗺️ See it on the map</button>
        <button class="btn ghost block sos-cancel" data-x="cancel" style="margin-top:10px">✅ Cancel SOS · I'm safe</button>
        <p class="small muted" style="margin:14px 0 8px">In danger right now? Call <a href="tel:112"><b>112</b></a> (emergency).</p>
        <div id="sos-admins" class="small muted"></div>`, body => {
        body.querySelector('[data-x=map]').onclick = () => { closeSheet(); location.hash = '#track/sos'; };
        body.querySelector('[data-x=cancel]').onclick = e => busy(e.currentTarget, async () => {
            await api.trackSosResolve(s.id); setMySos(null); closeSheet(); toast("SOS cancelled. The RWB team is told you're safe.");
            if (location.hash.startsWith('#track')) refreshTrack();
        });
        sosAdmins(body);
    });
}
function sosAdmins(body) {
    api.rwbAdmins().then(list => { const el = body.querySelector('#sos-admins'); if (el) el.innerHTML = list.length ? `<div class="group">${list.slice(0, 6).map(a => `<div class="bike-row"><span class="grow"><b>${esc(firstName(a))}</b></span><a class="btn sm ghost" href="tel:+91${esc(a.phone)}">📞 Call</a></div>`).join('')}</div>` : ''; }).catch(() => {});
}
function sosSheet() {
    const open = mySos(); if (open) return sosSentSheet(open);
    openSheet('SOS', `<p class="small" style="margin-bottom:14px">Sends an <b>urgent alert with your location</b> to every RWB admin and coordinator. Use it only in a real emergency.</p>
        <button type="button" class="sos-hold" id="sos-hold"><span class="sos-fill"></span><b>Hold for 2 seconds</b><small>to send SOS</small></button>
        <p class="small muted" style="margin:14px 0 8px">In danger right now? Call <a href="tel:112"><b>112</b></a> (emergency).</p>
        <div id="sos-admins" class="small muted">Loading the RWB team…</div>`, body => {
        const b = body.querySelector('#sos-hold'); let t = null;
        const go = () => { b.classList.remove('holding'); b.disabled = true; b.querySelector('b').textContent = 'Sending…'; sendSos().then(ok => { if (!ok) { b.disabled = false; b.querySelector('b').textContent = 'Hold for 2 seconds'; } }); };
        const down = e => { e.preventDefault(); if (b.disabled) return; b.classList.add('holding'); navigator.vibrate?.(30); t = setTimeout(go, 2000); };
        const up = () => { clearTimeout(t); b.classList.remove('holding'); };
        b.addEventListener('pointerdown', down); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, up));
        b.addEventListener('contextmenu', e => e.preventDefault());
        sosAdmins(body);
    });
}
/* the fastest good position: the background service's last fix, the app's, the phone's cached one, then a quick network fix */
async function quickFix() {
    if (trk.svc) { try { const st = await RwbTrack().status(); if (st.lat && st.fix && Date.now() - st.fix < 180000) return { lat: +st.lat, lng: +st.lng, acc: st.acc || null, t: st.fix }; } catch { /* ignore */ } }
    if (trk.last && Date.now() - trk.last.t < 120000) return trk.last;
    return new Promise((ok, no) => {
        if (!('geolocation' in navigator)) return no(new Error('This phone can\'t share its location.'));
        navigator.geolocation.getCurrentPosition(p => ok(posOf(p)), () => gpsFix(30000).then(ok, no), { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 });
    });
}
async function sendSos() {
    let p; try { p = await quickFix(); } catch (e) { toast(e.message, true); return false; }
    let id; try { id = await api.trackSos(p.lat, p.lng, p.acc); }
    catch (e) { toast(e.message || 'SOS not sent. Call an admin.', true); return false; }
    setMySos({ id, at: Date.now() });
    navigator.vibrate?.([200, 100, 200]);
    toast('🆘 SOS sent to the RWB team with your location');
    sosSentSheet(mySos());
    /* a sharper position follows (updates the same SOS, no second alert) */
    if (!p.acc || p.acc > 40) gpsFix(0).then(q => api.trackSos(q.lat, q.lng, q.acc)).catch(() => {});
    return true;
}

/* ---------- the map ---------- */
let leafletReady = null;
function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    return leafletReady ??= new Promise((ok, no) => {
        const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = LEAFLET + 'leaflet.min.css'; document.head.append(css);
        const s = document.createElement('script'); s.src = LEAFLET + 'leaflet.min.js'; s.onload = () => ok(window.L); s.onerror = () => { leafletReady = null; no(new Error('The map could not load. Check your internet.')); }; document.head.append(s);
    });
}
const darkMode = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
/* map styles: Clean (CARTO, has a real night map), Street (OpenStreetMap), Satellite (Esri + place names) */
const TRK_STYLE_KEY = 'rwb-trk-style';
const TRK_STYLES = [['street', 'Street', 'Every lane and landmark'], ['clean', 'Clean', 'Softer colours, a proper night map'], ['satellite', 'Satellite', 'Real photos from above']];
const trkStyle = () => { try { const s = localStorage.getItem(TRK_STYLE_KEY); return TRK_STYLES.some(x => x[0] === s) ? s : 'street'; } catch { return 'street'; } };
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ESRI = n => `https://server.arcgisonline.com/ArcGIS/rest/services/${n}/MapServer/tile/{z}/{y}/{x}`;
function trkTiles(L, map, st = trk) {
    (st.tiles || []).forEach(t => map.removeLayer(t)); st.tiles = [];
    const s = trkStyle(), dark = darkMode(), add = (url, o) => st.tiles.push(L.tileLayer(url, { maxZoom: 19, ...o }).addTo(map));
    if (s === 'satellite') {
        add(ESRI('World_Imagery'), { maxNativeZoom: 18, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' });
        add(ESRI('Reference/World_Boundaries_and_Places'), { maxNativeZoom: 18, className: 'trk-labels' });
    } else if (s === 'clean') {
        if (dark) { add(ESRI('Canvas/World_Dark_Gray_Base'), { maxNativeZoom: 16, attribution: 'Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors' }); add(ESRI('Canvas/World_Dark_Gray_Reference'), { maxNativeZoom: 16 }); }
        else add(ESRI('World_Street_Map'), { maxNativeZoom: 18, attribution: 'Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors' });
    } else add('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { className: dark ? 'trk-tiles-dark' : '', attribution: OSM_ATTR });
    map.getContainer().dataset.style = s;
}
function layersSheet() {
    const g = pmCan(), curG = trk.nmap ? pmStyle() : null, curL = trk.nmap ? null : trkStyle();
    const card = (k, t, sub, on, kind) => `<button type="button" class="trk-style${on ? ' on' : ''}" data-${kind}="${k}"><span class="ts-prev ${kind === 'g' ? 'g-' + k : k}"></span><b>${t}</b><small>${sub}</small></button>`;
    const classic = `<div class="trk-styles">${TRK_STYLES.map(([k, t, sub]) => card(k, t, sub, k === curL, 'l')).join('')}</div>`;
    openSheet('Map style', g ? `<p class="st-title">Google Maps</p><div class="trk-styles">${PM_STYLES.map(([k, t, sub]) => card(k, t, sub, k === curG, 'g')).join('')}</div><p class="st-title">Classic map</p>${classic}` : classic, body => {
        body.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { try { localStorage.setItem(PM_KEY, b.dataset.g); } catch { /* ignore */ } closeSheet();
            if (trk.nmap) pmQuiet(PMAP('style', { style: pmStyle(), dark: darkMode() })); else { pm.failed = false; viewTrack(); } });
        body.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { try { localStorage.setItem(TRK_STYLE_KEY, b.dataset.l); if (g) localStorage.setItem(PM_KEY, 'classic'); } catch { /* ignore */ } closeSheet();
            if (trk.nmap) viewTrack(); else if (trk.map) trkTiles(trk.L, trk.map); });
    });
}

/* ---------- Ride to… (Android Auto Part 1, Dec 2026; Play build with RwbTrack.placeSearch) ----------
   Pick where to ride: search (Google Places, called by the Android side with the app's key, no Supabase egress),
   Share → RWB from Google Maps / WhatsApp, or Recent. The place then waits 6 h for the bike screen (Start card there),
   or opens in Google Maps on the phone. Every search box asks the server for a pass first (file 115, monthly cap). */
const rtDemo = () => { try { return !NATIVE && localStorage.getItem('rwb-demo-rideto') === '1'; } catch { return false; } };   /* browser preview of the screens */
const navHas = m => rtDemo() || (NATIVE && !!(window.Capacitor?.PluginHeaders || []).find(h => h.name === 'RwbTrack')?.methods?.some(x => x.name === m));
/* phone-only builds (android-app/android-auto.txt = off, Dec 7 2026: out on Play while Google reviews the car screen) have
   no bike screen: RwbTrack.info() says car:false, so "bike screen" buttons and lines hide. Older builds don't say: car. */
let NO_CAR = false;
const bikeHas = m => navHas(m) && !NO_CAR;
const RT_DEMO = [{ placeId: 'd1', name: 'Gangtok', addr: 'Sikkim', m: 586000, lat: 27.3314, lng: 88.6138 }, { placeId: 'd2', name: 'Gangtok MG Marg', addr: 'Gangtok, Sikkim', m: 587000, lat: 27.3289, lng: 88.6122 },
    { placeId: 'd3', name: 'Ganga Sagar', addr: 'Sagar Island, West Bengal', m: 98000, lat: 21.6355, lng: 88.0753 }];
const rtStore = { dest: null, recent: [{ name: 'Digha Sea Beach', addr: 'Digha, West Bengal', lat: 21.6266, lng: 87.5074 }, { name: 'Mandarmani', addr: 'Purba Medinipur, West Bengal', lat: 21.6633, lng: 87.6939 }] };
const RT = () => rtDemo() ? {
    navGet: async () => ({ ...rtStore }), navClear: async () => { rtStore.dest = null; },
    navSet: async p => { rtStore.dest = p; rtStore.recent = [p, ...rtStore.recent.filter(x => x.name !== p.name)].slice(0, 10); return { ok: true }; },
    navPlan: async p => { rtStore.dest = p; return { ok: true }; }, navPhone: async p => toast(`RWB directions to ${p.name} would open here`), navNow: async () => ({ on: false }), navParse: async ({ text }) => planParse(text) || { none: true },
    placeSearch: async ({ q }) => { await new Promise(r => setTimeout(r, 300)); return { list: RT_DEMO.filter(x => x.name.toLowerCase().includes(q.toLowerCase().slice(0, 3))) }; },
    placePick: async ({ placeId }) => RT_DEMO.find(x => x.placeId === placeId), placeFind: async () => RT_DEMO[0],
    placeText: async ({ q }) => { await new Promise(r => setTimeout(r, 300)); return { list: RT_DEMO.map(x => ({ ...x, type: 'city' })).filter(x => x.name.toLowerCase().includes(q.toLowerCase().slice(0, 3))) }; },
    placeNearby: async ({ cat }) => { await new Promise(r => setTimeout(r, 300)); const n = RT_CATS.find(c => c[0] === cat)?.[1] || 'Place';
        return { list: [['HP', 900], ['Indian Oil', 1800], ['Bharat Petroleum', 3200]].map(([b, m], i) => ({ placeId: 'n' + i, name: cat === 'fuel' ? b + ' petrol pump' : `${n} ${i + 1}`, addr: 'Salt Lake, Kolkata', lat: 22.58 + i / 100, lng: 88.41, m, type: cat })) }; },
    navShared: async () => ({}), mapsNav: async () => toast('Google Maps would open here'), addListener: async () => {},
    navRoutes: async ({ lat, lng }) => { await new Promise(r => setTimeout(r, 400)); const o = { lat: 22.5726, lng: 88.3639 }, m0 = distM(o, { lat, lng });
        const bend = (k, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, w = Math.sin(Math.PI * t) * k; return [o.lat + (lat - o.lat) * t + (lng - o.lng) * w, o.lng + (lng - o.lng) * t - (lat - o.lat) * w]; });
        return { olat: o.lat, olng: o.lng, routes: [[0.04, 'NH 10', 'Best route', 1.18, 1.3], [-0.12, 'NH 12 and NH 10', null, 1.27, 1.32], [0.22, 'SH 2', null, 1.36, 1.5]]
            .map(([k, via, label, fm, ft], i) => ({ token: 'demo' + i, via, label, m: Math.round(m0 * fm), s: Math.round(m0 * fm / 1000 * 60 * ft), pts: bend(k) })) }; },
} : RwbTrack();
const rto = { token: null, q: '', seq: 0, timer: 0 };
const NAV_WHY = { month: 'RWB search is resting for this month.', off: 'RWB search is resting for now.', rider: "That's today's RWB search limit.",
    signin: 'Sign in again to search.', key: 'Search needs the latest RWB app from Google Play.', net: 'No internet right now.' };
const RT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8-8-2z"/></svg>';
const PIN_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-7.6 7-13a7 7 0 10-14 0c0 5.4 7 13 7 13z"/><circle cx="12" cy="9" r="2.5"/></svg>';
const CLOCK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
/* Google-Maps-style search (Dec 5 2026, Bodhi): a picture for each kind of place, and categories nearby */
const RT_SVG = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const RT_KIND = {
    fuel: RT_SVG('M19.77 7.23l.01-.01-3.72-3.72L15 4.56l2.11 2.11c-.94.36-1.61 1.26-1.61 2.33 0 1.38 1.12 2.5 2.5 2.5.36 0 .69-.08 1-.21v7.21c0 .55-.45 1-1 1s-1-.45-1-1V14c0-1.1-.9-2-2-2h-1V5c0-1.1-.9-2-2-2H6c-1.1 0-2 .9-2 2v16h10v-7.5h1.5v5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V9c0-.69-.28-1.32-.73-1.77zM12 10H6V5h6v5zm6 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z'),
    food: RT_SVG('M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z'),
    cafe: RT_SVG('M20 3H4v10c0 2.21 1.79 4 4 4h6c2.21 0 4-1.79 4-4v-3h2c1.11 0 2-.9 2-2V5c0-1.11-.89-2-2-2zm0 5h-2V5h2v3zM2 21h18v-2H2v2z'),
    hotel: RT_SVG('M7 13c1.66 0 3-1.34 3-3S8.66 7 7 7s-3 1.34-3 3 1.34 3 3 3zm12-6h-8v7H3V5H1v15h2v-3h18v3h2v-9c0-2.21-1.79-4-4-4z'),
    service: RT_SVG('M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z'),
    hospital: RT_SVG('M19 3H5c-1.1 0-1.99.9-1.99 2L3 19c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-1 11h-4v4h-4v-4H6v-4h4V6h4v4h4v4z'),
    atm: RT_SVG('M11 17h2v-1h1c.55 0 1-.45 1-1v-3c0-.55-.45-1-1-1h-3v-1h4V8h-2V7h-2v1h-1c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1h3v1H9v2h2v1zm9-13H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4V6h16v12z'),
    parking: RT_SVG('M13 3H6v18h4v-6h3c3.31 0 6-2.69 6-6s-2.69-6-6-6zm.2 8H10V7h3.2c1.1 0 2 .9 2 2s-.9 2-2 2z'),
    city: RT_SVG('M15 11V5l-3-3-3 3v2H3v14h18V11h-6zm-8 8H5v-2h2v2zm0-4H5v-2h2v2zm0-4H5V9h2v2zm6 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V9h2v2zm0-4h-2V5h2v2zm6 12h-2v-2h2v2zm0-4h-2v-2h2v2z'),
};
const RT_CATS = [['fuel', 'Petrol pumps'], ['food', 'Food'], ['cafe', 'Tea & coffee'], ['hotel', 'Hotels'], ['service', 'Bike service'], ['hospital', 'Hospitals'], ['atm', 'ATMs'], ['parking', 'Parking']];
const rtKindIcon = k => RT_KIND[k] || PIN_ICON;
const rtHere = () => { const p = trk.vfix || trk.last; return p ? { lat: p.lat, lng: p.lng } : {}; };
const rtDist = p => { const h = trk.vfix || trk.last; return h && p?.lat != null ? distTxt(distM(h, p)) : ''; };
async function rtPass() {
    if (rto.token) return true;
    let r; try { r = await api.navSearchPass(); } catch (e) { r = { ok: false, why: /fetch|network|internet/i.test(e?.message || '') ? 'net' : 'fail' }; }
    if (!r?.ok) { rto.why = r?.why || 'fail'; return false; }
    rto.token = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`); rto.why = null; return true;
}
async function rideToSheet(after) {
    let saved = {}; try { saved = await RT().navGet(); } catch { /* older build */ }
    const recent = (saved.recent || []).filter(p => p.lat != null).slice(0, 8), dest = saved.dest;
    rto.q = ''; rto.seq++;
    const row = (p, i, kind) => `<button type="button" class="rt-row" data-${kind}="${i}"><span class="rt-ic">${kind === 'r' ? CLOCK_ICON : PIN_ICON}</span><span class="rt-tx"><b>${esc(p.name || 'Place')}</b><small>${esc([rtDist(p), p.addr].filter(Boolean).join(' · '))}</small></span></button>`;
    const canNear = navHas('placeNearby');
    openSheet('Ride to', `<div class="rt-search"><span class="rt-ic">${RT_ICON}</span><input id="rt-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search a place, town or address" aria-label="Search a place"></div>
        ${canNear ? `<div class="rt-cats" role="group" aria-label="Nearby">${RT_CATS.map(([k, t]) => `<button type="button" class="rt-cat" data-cat="${k}"><span class="rt-cic">${RT_KIND[k]}</span>${esc(t)}</button>`).join('')}</div>` : ''}
        <div id="rt-res" class="rt-list" aria-live="polite"></div>
        ${linkBox()}
        ${dest ? `<p class="st-title">${NO_CAR ? 'Saved place' : 'Ready for your bike screen'}</p><div class="rt-list">${row(dest, 0, 'd')}</div>` : ''}
        ${recent.length ? `<p class="st-title">Recent</p><div class="rt-list">${recent.map((p, i) => row(p, i, 'r')).join('')}</div>` : ''}`, body => {
        const q = body.querySelector('#rt-q'), res = body.querySelector('#rt-res');
        const box = bindLinkBox(body, p => rideToCard({ name: p.name, addr: p.addr || '', lat: p.lat, lng: p.lng, ...(p.placeId || p.place_id ? { placeId: p.placeId || p.place_id } : {}) }, after));
        let list = [];
        const draw = (msg, gm) => {
            res.innerHTML = msg ? `<p class="small muted rt-msg">${esc(msg)}${gm ? ` <button type="button" class="linkish" data-gm>Search in Google Maps</button>` : ''}</p>`
                : list.map((p, i) => `<button type="button" class="rt-row" data-p="${i}"><span class="rt-ic rt-k">${rtKindIcon(p.type)}</span><span class="rt-tx"><b>${esc(p.name)}</b><small>${esc(p.addr || '')}</small></span>${p.m != null ? `<span class="rt-m">${esc(distTxt(p.m))}</span>` : ''}</button>`).join('');
            res.querySelector('[data-gm]')?.addEventListener('click', () => RT().mapsNav({ q: q.value.trim() }).catch(() => {}));
        };
        const cats = body.querySelector('.rt-cats');
        const run = async (again, how) => {   /* how: undefined = typing (suggestions), 'full' = Search pressed, {cat} = Nearby */
            const text = q.value.trim(), my = ++rto.seq;
            const full = how === 'full' && navHas('placeText'), cat = how?.cat;
            if (cats) cats.hidden = !!text && !cat;
            body.querySelectorAll('.rt-cat').forEach(b => b.classList.toggle('on', b.dataset.cat === cat));
            if (!cat && isLinkish(text)) { list = []; draw(''); box.use(text); return; }   /* a link typed in the search box: no Google search */
            if (!cat && text.length < (full ? 2 : 3)) { list = []; draw(''); return; }
            res.innerHTML = SKEL(3);
            if (!await rtPass()) { if (my === rto.seq) draw(NAV_WHY[rto.why] || "Search isn't working right now.", rto.why !== 'signin'); return; }
            try {
                const here = rtHere();
                if (cat && here.lat == null && rtDemo()) { draw('Turn on location to see places near you.'); return; }
                const r = cat ? await RT().placeNearby({ cat, token: rto.token, ...here })
                    : full ? await RT().placeText({ q: text, token: rto.token, ...here })
                    : await RT().placeSearch({ q: text, token: rto.token, ...here });
                if (my !== rto.seq) return;
                list = r?.list || []; draw(list.length ? '' : 'No places found. Try another name.');
            } catch (e) {
                if (my !== rto.seq) return;
                if (e?.code === 'limit' && !again) { rto.token = null; return run(true, how); }
                if (e?.code === 'here') { draw('Turn on location to see places near you.'); return; }
                draw((NAV_WHY[e?.code] || "Search isn't working right now.") + (isAdmin() && e?.message ? ` (${e.message})` : ''), true);
            }
        };
        q.addEventListener('input', () => { clearTimeout(rto.timer); rto.timer = setTimeout(run, 450); });
        q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(rto.timer); run(false, 'full'); q.blur(); } });
        cats?.addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (!b) return; q.value = ''; clearTimeout(rto.timer); run(false, { cat: b.dataset.cat }); });
        body.addEventListener('click', async e => {
            const b = e.target.closest('.rt-row'); if (!b) return;
            if (b.dataset.r != null) return rideToCard(recent[+b.dataset.r], after);
            if (b.dataset.d != null) return rideToCard(dest, after);
            const p = list[+b.dataset.p]; if (!p) return;
            if (p.lat != null) { rto.token = null; return rideToCard({ name: p.name, addr: p.addr, lat: p.lat, lng: p.lng, placeId: p.placeId }, after); }   /* full search / nearby: already has its place */
            b.classList.add('busy');
            try { const place = await RT().placePick({ placeId: p.placeId, name: p.name, addr: p.addr || '', token: rto.token }); rto.token = null; rideToCard(place, after); }
            catch (err) { b.classList.remove('busy'); rto.token = null; toast(NAV_WHY[err?.code] || "Couldn't open that place. Try again", true); }
        });
        setTimeout(() => q.focus(), 60);
    });
}
/* ---------- Pick a route (Android Auto Part 2, Dec 2026; Play build with RwbTrack.navRoutes) ----------
   2–3 motorcycle routes to the place (Google Routes API, called by the Android side with the app's key, no Supabase
   egress), drawn on a small map, picked with a tap. The picked route's token goes with the place to the bike screen
   (navSet), which follows it. Every call asks the server for a pass first (file 116: Google gives 7,000 free a month).
   Tokens are for one start point and time: the bike screen works the routes out again after 30 min or 2 km. */
const RT_FRESH = 30 * 6e4;
const RT_WHY = { month: 'Route choice is resting this month.', off: 'Route choice is resting for now.', rider: "That's today's route choice limit.",
    signin: 'Sign in again to pick routes.', here: 'Turn on location to see routes.', net: 'No internet right now.', key: 'Update the RWB app from Google Play to pick routes.', none: 'Google found no motorcycle route.' };
function polyDecode(str) {
    const out = []; let i = 0, lat = 0, lng = 0;
    const next = () => { let b, sh = 0, r = 0; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32 && i < str.length); return r & 1 ? ~(r >> 1) : r >> 1; };
    try { while (i < str.length) { lat += next(); lng += next(); out.push([lat / 1e5, lng / 1e5]); } } catch { /* broken line: keep what we have */ }
    return out;
}
/* Google's best route isn't locked in (no token): directions stay free to follow live traffic. Another route = the rider's choice, kept. */
const rtBest = r => !!r && (r.best === true || r.label === 'Best route');
async function rtRoutes(p) {
    let pass; try { pass = await api.navRoutePass(); } catch (e) { pass = { ok: false, why: /fetch|network|internet/i.test(e?.message || '') ? 'net' : 'fail' }; }
    if (!pass?.ok) { const e = new Error(pass?.why || 'fail'); e.code = pass?.why || 'fail'; throw e; }
    const o = rtHere();
    const r = await RT().navRoutes({ lat: p.lat, lng: p.lng, placeId: p.placeId || '', ...(o.lat != null ? { olat: o.lat, olng: o.lng } : {}) });
    return { origin: r?.olat != null ? { lat: r.olat, lng: r.olng } : null, routes: (r?.routes || []).map(x => ({ ...x, pts: x.pts || polyDecode(x.poly || '') })) };
}
/* one place: its routes, then ready for the bike screen, or Google Maps on this phone */
function rideToCard(p, after) {
    if (!p || p.lat == null) return;
    const d = rtDist(p), canRoute = navHas('navRoutes');
    openSheet('Ride to', `<div class="rt-card"><span class="rt-big">${PIN_ICON}</span><div><h3>${esc(p.name || 'Place')}</h3>${p.addr ? `<p class="small muted">${esc(p.addr)}</p>` : ''}${d ? `<p class="small">${esc(d)} away (straight line)</p>` : ''}</div></div>
        ${canRoute ? `<div class="rt-routes"><p class="st-title">Pick a route</p><div class="rt-rbody">${SKEL(2)}</div></div>` : ''}
        <div class="rt-acts">${navHas('navPhone') ? `<button type="button" class="btn" data-x="phone">${RT_ICON} Start ride</button>` : ''}${NO_CAR && navHas('navPhone') ? '' : `<button type="button" class="btn${navHas('navPhone') ? ' ghost' : ''}" data-x="bike">Send to bike screen</button>`}
        ${navHas('navPhone') ? '' : '<button type="button" class="btn ghost" data-x="gm">Google Maps on this phone</button>'}</div>`, body => {
        let routes = [], sel = 0, origin = null, lines = [];
        const box = body.querySelector('.rt-rbody');
        const note = msg => { box.innerHTML = `<p class="small muted rt-msg">${esc(msg)} Google will pick the route when you start.</p>`; };
        const paint = () => {
            const on = getComputedStyle(document.documentElement).getPropertyValue('--orange').trim() || '#f0712f';
            lines.forEach((l, i) => { l.setStyle({ color: i === sel ? on : '#8c8c8c', weight: i === sel ? 6 : 4, opacity: i === sel ? 1 : 0.75 }); if (i === sel && l._path) l.bringToFront(); });
            box.querySelectorAll('[data-i]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.i === sel)));
        };
        const draw = async () => {
            box.innerHTML = `<div class="rt-rmap" aria-hidden="true"></div><div class="rt-rlist" role="radiogroup" aria-label="Routes">${routes.map((r, i) => `<button type="button" class="rt-route" role="radio" aria-pressed="${i === sel}" data-i="${i}"><span class="rt-rdot"></span><span class="rt-tx"><b>${durTxt(r.s * 1000)} <span class="rt-km">· ${distTxt(r.m)}</span></b><small>${esc([r.via ? 'via ' + r.via : 'Route ' + (i + 1), r.label].filter(Boolean).join(' · '))}</small></span></button>`).join('')}</div>`;
            box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { sel = +b.dataset.i; paint(); });
            let L; try { L = trk.L || await loadLeaflet(); } catch { box.querySelector('.rt-rmap').remove(); return; }
            const el = box.querySelector('.rt-rmap'); if (!el?.isConnected) return;
            const map = L.map(el, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
            const bounds = L.latLngBounds(routes.flatMap(r => r.pts).concat([[p.lat, p.lng]]));
            map.fitBounds(bounds, { padding: [18, 18] });   /* the map needs a view before lines can be drawn */
            trkTiles(L, map, {});
            lines = routes.map((r, i) => L.polyline(r.pts, { interactive: true }).on('click', () => { sel = i; paint(); }).addTo(map));
            if (origin) L.circleMarker([origin.lat, origin.lng], { radius: 6, color: '#fff', weight: 2, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(map);
            L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#e53935', fillOpacity: 1 }).addTo(map);
            paint();
            const fit = () => { if (!el.isConnected) return; map.invalidateSize(); map.fitBounds(bounds, { padding: [18, 18] }); };
            fit(); setTimeout(fit, 260);
        };
        if (canRoute) rtRoutes(p).then(r => {
            if (!box.isConnected) return;
            routes = r.routes; origin = r.origin;
            if (!routes.length) return note(RT_WHY.none);
            const was = p.routeVia ? routes.findIndex(x => x.via === p.routeVia) : -1; if (was > 0) sel = was;   /* the one picked before */
            draw();
        }).catch(e => { if (box.isConnected) note((RT_WHY[e?.code] || "Couldn't get routes right now.") + (isAdmin() && e?.message && !RT_WHY[e?.code] ? ` (${e.message})` : '')); });
        const bikeB = body.querySelector('[data-x=bike]'); if (bikeB) bikeB.onclick = async () => {
            const r = routes[sel];
            const route = r?.token ? { routeToken: r.token, routeBest: rtBest(r), routeText: `${durTxt(r.s * 1000)} · ${distTxt(r.m)}${r.via ? ' · via ' + r.via : ''}`, routeVia: r.via || '', routePoly: r.poly || '', routeM: r.m || 0, routeS: r.s || 0,
                ...(origin ? { routeLat: origin.lat, routeLng: origin.lng } : {}), routeAt: Date.now() } : {};
            try { await RT().navSet({ name: p.name, addr: p.addr || '', lat: p.lat, lng: p.lng, placeId: p.placeId || '', ...route }); }
            catch { return toast("Couldn't save it. Update the RWB app from Google Play", true); }
            toast(r?.via ? `Ready: via ${r.via}. Open RWB on your bike screen and tap Start` : 'Ready: open RWB on your bike screen and tap Start');
            if (after) after(); else closeSheet();
        };
        body.querySelector('[data-x=gm]')?.addEventListener('click', () => { RT().mapsNav({ lat: p.lat, lng: p.lng }).catch(() => {}); closeSheet(); });
        body.querySelector('[data-x=phone]')?.addEventListener('click', () => { const r = routes[sel];
            phoneGo({ name: p.name, lat: p.lat, lng: p.lng, placeId: p.placeId || '', routeToken: rtBest(r) ? '' : r?.token || '' }); });
    });
}
/* Share → RWB (Google Maps place, WhatsApp location, geo: link): open the Ride to card */
async function navSharedCheck() {
    if (!navHas('navShared') || !(state.me || state.fam)) return;
    let r; try { r = await RT().navShared(); } catch { return; }
    if (!r || !Object.keys(r).length) return;
    if (!location.hash.startsWith('#track')) location.hash = '#track';
    await new Promise(ok => setTimeout(ok, 500));
    const after = !isFam() && !sharing() ? () => shareSheet() : null;   /* then straight on to sharing, with the place picked */
    if (r.lat != null) return rideToCard(r, after);
    if (r.q && await rtPass()) {
        try { const p = await RT().placeFind({ q: r.q, token: rto.token, ...rtHere() }); rto.token = null; if (p?.lat != null) return rideToCard({ ...p, name: r.name || p.name }, after); } catch { rto.token = null; }
    }
    toast(r.q ? `Couldn't find "${r.q.slice(0, 40)}". Try Ride to → Search` : "RWB couldn't find a place in what you shared", true);
}

/* ---------- "Back to directions" (Dec 3 2026): RWB's phone directions run in their own window (minimized to a corner,
   or closed while the voice keeps going); this pill over every screen brings them back ---------- */
async function dirPill() {
    if (document.hidden || !NATIVE || !navHas('navNow')) return;
    let r; try { r = await RT().navNow(); } catch { return; }
    let el = document.getElementById('dir-pill');
    if (!r?.on || r.lat == null) { if (el) el.hidden = true; return; }
    if (!el) {
        el = document.createElement('button'); el.id = 'dir-pill'; el.type = 'button';
        el.onclick = () => { const d = el._d; if (d) RT().navPhone({ name: d.name, lat: d.lat, lng: d.lng }).catch(() => toast('Couldn\'t open directions', true)); };
        document.body.append(el);
    }
    el._d = r;
    el.innerHTML = `<span class="dp-ico"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 21 3l-8 18-2-8-8-2z"/></svg></span><span class="dp-t"><b>Back to directions</b><small>${esc(r.name || 'Your ride')}</small></span>`;
    el.hidden = false;
}
/* Bike screen ↔ phone in step (Dec 5 2026, Bodhi): directions started on the bike screen also open on the phone the
   moment the RWB app is in front (once per trip; Back/Minimize keeps them in the corner, "Back to directions" returns). */
const navSeen = new Set();
async function navFollowCar(r) {
    if (!r) { try { r = await RT().navNow(); } catch { return; } }
    dirPill();
    if (!r?.on || !r.car || r.shown || r.lat == null || document.hidden || navSeen.has(r.trip)) return;
    if (document.querySelector('dialog[open]') || !(state.me || state.fam)) return;   /* never over a sheet the rider is using */
    navSeen.add(r.trip);
    RT().navPhone({ name: r.name, lat: r.lat, lng: r.lng }).catch(() => {});
}
setTimeout(() => {
    if (!NATIVE) return;
    if (navHas('navNow')) {
        try { RwbTrack().addListener('navState', r => navFollowCar(r)); } catch { /* older build */ }
        document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => navFollowCar(), 800); });
        navFollowCar();
    }
    dirPill();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirPill(); setTimeout(dirPill, 1500); } });
    setInterval(dirPill, 20000);
}, 2500);

/* ---------- what each rider is doing right now ---------- */
const kmhOf = r => (r.spd != null && r.spd >= 0 ? r.spd * 3.6 : null);
const durTxt = ms => { const m = Math.max(1, Math.round(ms / 6e4)); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : `${m} min`; };
function rState(r) {
    const now = Date.now(), age = now - Date.parse(r.at);
    if (age > SIG_STALE) return { k: 'stale', txt: `Last seen ${timeAgo(r.at)}` };
    const kmh = kmhOf(r), still = r.moved_at ? now - Date.parse(r.moved_at) : 0;
    if (kmh != null && kmh >= 4 && still < 150000) return { k: 'move', kmh: Math.round(kmh), txt: `${Math.round(kmh)} km/h` };
    return { k: 'stop', txt: still > 150000 ? `Stopped · ${durTxt(still)}` : 'Stopped' };
}
const evName = r => r.event || (r.event_id ? (state.evd?.events || []).find(e => e.id === r.event_id)?.title : '') || '';
const rideKm = r => (r.ride_km > 0 ? `${Number(r.ride_km).toLocaleString('en-IN', { maximumFractionDigits: 1 })} km` : '');
const avgKmh = r => {   /* file 88: distance ÷ time spent moving (hidden when it can't be right, e.g. a ride already going when file 88 ran) */
    if (!r || !(r.move_s >= 60) || !(r.ride_km > 0.2)) return null;
    const v = r.ride_km / (r.move_s / 3600), top = r.top_spd ? r.top_spd * 3.6 : 0;
    return v > 150 || (top && Math.round(v) > Math.round(top)) ? null : Math.round(v);   /* the average can never beat the top speed (file 103) */
};
const distTxt = m => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);

const TI = {   /* small line icons for the map buttons */
    layers: '<svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c.5-3.6 3-5.6 6-5.6s5.5 2 6 5.6"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.4c2.6.1 4.2 1.8 4.5 4.6"/></svg>',
    me: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.6" class="fill"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>',
    shrink: '<svg viewBox="0 0 24 24"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>', minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>'
};
function riderIcon(L, r, sos = false, dim = false) {
    const st = sos ? { k: 'sos' } : rState(r), pic = r.avatar ? `<img src="${esc(r.avatar)}" alt="" onerror="this.remove()">` : '';
    const arrow = st.k === 'move' && r.hdg != null ? `<b class="trk-hdg" style="--h:${Math.round(r.hdg)}deg"></b>` : '';
    const label = sos ? 'SOS' : esc(rName(r));
    const html = `<div class="trk-pin ${st.k}${r.me ? ' me' : ''}${sos ? ' sos' : ''}${dim ? ' dim' : ''}"><span class="trk-ring">${arrow}<span class="trk-face">${pic}<i>${esc(initials({ full_name: r.name }))}</i></span></span><em>${label}${st.k === 'move' && !isFam() ? `<small>${st.kmh}</small>` : ''}</em></div>`;
    return { html, icon: () => L.divIcon({ className: 'trk-pin-wrap', iconSize: [56, 62], iconAnchor: [28, 26], html }) };
}
async function viewTrack() {
    const param = state.param || '';
    trk.filter = /^e\d+$/.test(param) ? Number(param.slice(1)) : null;
    if (isFam()) trk.filter = null;
    app.innerHTML = top('Track') + `<section class="trk-wrap">
        <div class="trk-map-box" id="trk-box"><div id="trk-map" class="trk-map"></div>
            <div class="trk-chips" id="trk-chips"></div>
            <div class="trk-fab"><button type="button" class="tf" data-act="trk-full" aria-label="Full screen" id="trk-fullb">${TI.full}</button><button type="button" class="tf" data-act="trk-layers" aria-label="Map style">${TI.layers}</button>
                <button type="button" class="tf" data-act="trk-team" aria-label="Call the RWB team">${TI.phone}</button>${isFam() ? '' : '<button type="button" class="tf sos" data-act="trk-sos" aria-label="SOS">SOS</button>'}
                <span class="tf-zoom"><button type="button" class="tf" data-act="trk-zin" aria-label="Zoom in">${TI.plus}</button><button type="button" class="tf" data-act="trk-zout" aria-label="Zoom out">${TI.minus}</button></span>
                <button type="button" class="tf" data-act="trk-fit" aria-label="Show everyone">${TI.fit}</button><button type="button" class="tf me" data-act="trk-me" aria-label="Centre on me" id="trk-meb">${TI.me}</button></div>
            <div class="trk-hud" id="trk-hud" hidden></div>
            <div class="trk-follow" id="trk-follow" hidden></div>
            <div class="trk-signal" id="trk-signal" role="status" hidden></div>
        </div>
        <div class="trk-bar">
            <div class="trk-status" id="trk-status"></div>
            <div class="trk-actions"${isFam() ? ' hidden' : ''}><button class="btn" data-act="trk-share" id="trk-share"></button><button class="btn sos-btn" data-act="trk-sos">🆘 SOS</button></div>
        </div>
        <div class="trk-stats" id="trk-stats"></div>
        <div id="trk-list" class="trk-list">${SKEL(3)}</div>
        <div id="trk-rides" class="trk-list trk-rides"></div></section>`;
    actions = { 'trk-share': () => shareSheet(trk.filter, trk.filter ? (state.evd?.events || []).find(e => e.id === trk.filter)?.title : ''), 'trk-sos': () => sosSheet(), 'trk-team': () => teamSheet(),
        'trk-all': () => setFilter(null), 'trk-ev': el => setFilter(Number(el.dataset.e)), 'trk-rider': el => openRider(el.dataset.k), 'trk-fit': () => { trkFollow(null); fitAll(true); }, 'trk-tile': el => trkTile(el.dataset.t),
        'trk-me': () => centreMe(), 'trk-layers': () => layersSheet(), 'trk-full': () => trkFull(), 'trk-zin': () => trk.map?.zoomIn(), 'trk-zout': () => trk.map?.zoomOut(),
        'trk-unfollow': () => trkFollow(null), 'trk-play': el => ridePlay(Number(el.dataset.r) || null, Number(el.dataset.e) || null, el.dataset.s || null) };
    $('#trk-box').addEventListener('click', e => {   /* full screen: the box sits outside the page, so its buttons need their own listener */
        if (app.contains(e.currentTarget)) return;
        const el = e.target.closest('[data-act]'), fn = el && actions[el.dataset.act]; if (fn) { e.preventDefault(); fn(el); }
    });
    trk.fullAt = 0; trk.posAt = 0; trk.listAt = 0; trk.noPos = false;
    trk.fitted = false; trk.sosFocused = false; trk.focus = null; trk.follow = null; trk.only = null; trk.markers.clear(); trk.sosMarkers.clear(); trk.map = null; trk.meDot = null; trk.plans = null; trk.planSig = ''; trk.tiles = []; document.querySelectorAll('body > .trk-map-box').forEach(b => b.remove()); trk.boxHome = null; document.body.classList.remove('trk-full-on');
    trk.nmap = false;
    if (pmWant()) { try { await pmStart(); } catch (e) { pm.failed = true; console.warn('Google map', e); } }   /* Google's map (Play build), else Leaflet */
    if (!trk.nmap) pmStop();
    if (!$('#trk-map')) return;
    let L = null; if (!trk.nmap) try { L = trk.L = await loadLeaflet(); } catch (e) { $('#trk-map').innerHTML = `<p class="warn" style="margin:16px">${esc(e.message)}</p>`; }
    if (L && $('#trk-map')) {
        const map = trk.map = L.map('trk-map', { zoomControl: false, attributionControl: true, zoomSnap: 0.5 }).setView([22.5726, 88.3639], 11);
        map.attributionControl.setPrefix(false); map.attributionControl.setPosition('bottomright');
        trkTiles(L, map);
        map.on('dragstart', () => { if (trk.follow) trkFollow(null); });
    }
    if (!isFam()) loadEvents().then(() => { if (location.hash.startsWith('#track')) refreshTrack(true); }).catch(() => {});
    await refreshTrack();
    viewWatch(true);
    clearInterval(trk.poll);
    trk.poll = setInterval(trkTick, 5000);
    clearInterval(trk.sigTick);
    trk.sigTick = setInterval(() => { if (!location.hash.startsWith('#track')) return clearInterval(trk.sigTick); trackSignal(); hud(); }, 7000);
}
function setFilter(id) {
    trk.filter = id || null; trk.fitted = false; trk.only = null; trk.listAt = 0;
    history.replaceState(history.state, '', id ? `#track/e${id}` : '#track');
    refreshTrack(true);
}
/* full-screen map (the phone's Back button or the button again closes it) */
function trkFull(on) {
    const box = $('#trk-box'); if (!box) return;
    on = on ?? !box.classList.contains('full');
    /* moved to <body> while full screen: the screen's own entrance effect would otherwise keep it inside the page */
    if (on && !trk.boxHome) { trk.boxHome = document.createComment('trk-box'); box.before(trk.boxHome); document.body.append(box); }
    if (!on && trk.boxHome) { trk.boxHome.isConnected ? trk.boxHome.replaceWith(box) : box.remove(); trk.boxHome = null; }
    box.classList.toggle('full', on); document.body.classList.toggle('trk-full-on', on);
    const b = $('#trk-fullb'); if (b) { b.innerHTML = on ? TI.shrink : TI.full; b.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen'); }
    setTimeout(() => trk.map?.invalidateSize(), 30);
}
addEventListener('hashchange', () => { if (!location.hash.startsWith('#track')) { if (trk.boxHome) trkFull(false); document.body.classList.remove('trk-full-on'); viewWatch(false); pmStop(); } });
document.addEventListener('visibilitychange', () => { if (location.hash.startsWith('#track') && trk.map) viewWatch(document.visibilityState === 'visible'); });

/* ---------- your own position on the map, live speed (only while the Track screen is open) ---------- */
async function viewWatch(on) {
    if (!on || !('geolocation' in navigator)) { if (trk.vw != null) { navigator.geolocation.clearWatch(trk.vw); trk.vw = null; } return; }
    if (trk.vw != null) return;
    if (!NATIVE && !trk.vfix) {   /* don't pop the browser's location question just for looking at the map */
        try { const p = await navigator.permissions?.query({ name: 'geolocation' }); if (p && p.state !== 'granted') return; } catch { /* unknown: carry on */ }
    }
    trk.vw = navigator.geolocation.watchPosition(p => onViewFix(posOf(p)), () => {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
}
function onViewFix(p) {
    const prev = trk.vfix; let spd = p.spd;
    if ((spd == null || Number.isNaN(spd)) && prev) { const dt = (p.t - prev.t) / 1000; if (dt > 0.5 && dt < 20) spd = distM(prev, p) / dt; }
    p.kmh = spd != null && p.acc <= 60 ? spd * 3.6 : null;
    if (p.kmh != null && p.kmh < 3) p.kmh = 0;
    if (sharing() && p.kmh) trk.myTop = Math.max(trk.myTop || 0, p.kmh);
    trk.vfix = p; onFix(p);
    if (!prev && trk.data) refreshTrack(true);   /* first fix: distances in the list */
    drawMe(); hud();
    if (trk.follow === 'me' && trk.map) trk.map.panTo([p.lat, p.lng], { animate: true, duration: 0.4 });
}
function drawMe() {
    if (trk.nmap) return pmMe();
    const L = trk.L, map = trk.map, p = trk.vfix; if (!L || !map || !p) return;
    const mine = trk.data?.riders.find(r => r.me), mk = mine && trk.markers.get(mine.id);
    if (mk) mk.setLatLng([p.lat, p.lng]);   /* sharing: your pin follows your phone, not the last sent spot */
    if (!trk.meDot) {
        trk.meAcc = L.circle([p.lat, p.lng], { radius: p.acc || 30, className: "trk-acc", color: "#3b82f6", weight: 1, opacity: .35, fillOpacity: .12, interactive: false }).addTo(map);
        trk.meDot = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'trk-me-wrap', iconSize: [22, 22], iconAnchor: [11, 11], html: '<span class="trk-me-dot"></span>' }), interactive: false, zIndexOffset: 400 }).addTo(map);
    }
    trk.meDot.setLatLng([p.lat, p.lng]); trk.meAcc.setLatLng([p.lat, p.lng]).setRadius(Math.min(p.acc || 30, 300));
    trk.meDot.getElement()?.classList.toggle('hide', !!mk); trk.meAcc.getElement?.()?.classList.toggle('hide', !!mk);
}
function hud() {
    const el = $('#trk-hud'); if (!el) return;
    const p = trk.vfix, fresh = p && Date.now() - p.t < 30000;
    if (!fresh || isFam()) { el.hidden = true; return; }
    const mine = trk.data?.riders.find(r => r.me);
    el.hidden = false;
    el.innerHTML = `<span class="hud-spd"><b>${p.kmh == null ? '–' : Math.round(p.kmh)}</b><small>km/h</small></span><span class="hud-sub">${sharing()
        ? `<span class="dot"></span>${mine && rideKm(mine) ? `${rideKm(mine)} this ride` : 'Live'}${avgKmh(mine) ? ` · avg ${avgKmh(mine)}` : ''}`
        : 'Your speed'}${p.acc > 60 ? ' · weak GPS' : ''}</span>`;
}
async function centreMe() {
    const map = trk.map; if (!map) return;
    const b = $('#trk-meb');
    if (trk.follow === 'me') { trkFollow(null); return; }
    let p = trk.vfix && Date.now() - trk.vfix.t < 30000 ? trk.vfix : null;
    if (!p) { b?.classList.add('busy'); try { p = await gpsFix(10000); onViewFix(p); viewWatch(true); } catch (e) { toast(e.message, true); return; } finally { b?.classList.remove('busy'); } }
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 16), { animate: true });
    trkFollow('me');
}
/* keep the map on you or on one rider as they move; dragging the map stops it */
function trkFollow(who) {
    trk.follow = who;
    if (trk.nmap) pmQuiet(PMAP('follow', { k: who && who !== 'me' ? 'r' + who : '' }));
    $('#trk-meb')?.classList.toggle('on', who === 'me');
    const el = $('#trk-follow'); if (!el) return;
    const r = who && who !== 'me' ? trk.data?.riders.find(x => x.id === who) : null;
    el.hidden = !r;
    if (r) el.innerHTML = `<span>Following <b>${esc(rName(r))}</b></span><button type="button" data-act="trk-unfollow" aria-label="Stop following">✕</button>`;
}
async function refreshTrack(redraw, light) {
    if (!$('#trk-status')) return;
    let d = trk.data;
    if (!redraw || !d) { try { d = await api.trackView(); trkClock(d.riders || [], d.now ? Date.parse(d.now) : 0); const gone = (trk.data?.riders || []).some(r => !(d.riders || []).some(x => x.id === r.id)); trk.data = d; trk.fullAt = Date.now(); loadRides(gone); liveRide.n = (d.riders || []).length; liveRide.at = Date.now(); trackBadge(); } catch (e) { $('#trk-status').innerHTML = `<span class="warn small">${esc(e.message)}</span>`; if ($('#trk-list .skel')) $('#trk-list').innerHTML = ''; return; } }
    if (!$('#trk-status')) return;
    const f = trk.filter, onEv = r => f && r.event_id === f;
    const ev = f ? (state.evd?.events || []).find(e => e.id === f) || { title: d.riders.find(onEv)?.event || 'this ride' } : null;
    const rider = d.fam ? d.riders.find(r => r.mine) : null, famNm = esc(realFirst(state.fam?.member));
    if (NATIVE && sharing()) svcHealth();
    if (!d.fam) staleSelf(d);
    if (!d.fam) { const mine = d.sos.find(x => x.me); if (mine) setMySos({ id: mine.id, at: Date.parse(mine.at) || Date.now() }); else setMySos(null); }
    const sosB = app.querySelector('[data-act=trk-sos]'); if (sosB) sosB.textContent = mySos() ? '🆘 SOS sent · Cancel' : '🆘 SOS';
    const moving = d.riders.filter(r => rState(r).k === 'move');
    $('#trk-status').innerHTML = d.fam ? `<span class="small muted">${rider ? `<b>${famNm}</b> is sharing live${d.riders.length > 1 ? ` · ${d.riders.length - 1} more on the same ride` : ''}` : `${famNm} isn't sharing a live location right now. You'll see them here when they share on Track.`}${d.sos.length ? ' · <b class="sos-txt">SOS</b>' : ''}</span>`
        : `${sharing() ? `<span class="trk-live-pill"><span class="dot"></span>You're live · ${esc(leftTxt(trk.until))}</span>` : ''}${d.sos.length ? `<b class="sos-txt small">${d.sos.length} SOS</b>` : ''}${d.riders.length ? '' : '<span class="small muted">No one is sharing right now</span>'}`;
    const sb = $('#trk-share'); if (sb) sb.textContent = sharing() ? '🟢 Sharing · Stop / change' : '📍 Share my location';
    /* the event chips on the map: everyone, then every event someone is riding */
    const evs = new Map(); d.riders.forEach(r => { if (r.event_id) { const x = evs.get(r.event_id) || { id: r.event_id, title: evName(r), n: 0 }; x.n++; evs.set(r.event_id, x); } });
    if (f && !evs.has(f)) evs.set(f, { id: f, title: ev?.title || 'Ride', n: 0 });
    const chips = $('#trk-chips');
    if (chips) chips.innerHTML = d.fam || (!evs.size && !d.riders.length) ? '' : `<button type="button" class="tc${f ? '' : ' on'}" data-act="trk-all">Everyone <b>${d.riders.length}</b></button>${[...evs.values()].map(x => `<button type="button" class="tc ev${x.id === f ? ' on' : ''}" data-act="trk-ev" data-e="${x.id}">🏍️ ${esc(x.title || 'Event ride')} <b>${x.n}</b></button>`).join('')}`;
    /* numbers at a glance */
    const group = f ? d.riders.filter(onEv) : d.riders;
    let spread = 0; if (f && group.length > 1) group.forEach((a, i) => group.slice(i + 1).forEach(b => { spread = Math.max(spread, distM(a, b)); }));
    const ga = group.map(avgKmh).filter(Boolean), gm = group.filter(r => rState(r).k === 'move');
    const avg = ga.length ? Math.round(ga.reduce((s, v) => s + v, 0) / ga.length) : gm.length ? Math.round(gm.reduce((s, r) => s + kmhOf(r), 0) / gm.length) : 0;
    /* the tiles are buttons (Bodhi, 7 Dec 2026): riders live = fit everyone; on the move / on RWB events = show only those
       (map + list, tap again for everyone; one event on = open that ride); a ride's tiles fit the ride */
    if (trk.only && !d.riders.some(trkOnly())) trk.only = null;
    const tile = (v, l, t) => `<button type="button" class="ts tbtn${trk.only && trk.only === t ? ' on' : ''}" data-act="trk-tile" data-t="${t}"${trk.only === t ? ' aria-pressed="true"' : ''}><b>${v}</b><small>${l}</small></button>`;
    const stats = $('#trk-stats');
    if (stats) stats.innerHTML = !d.riders.length ? '' : f
        ? tile(group.length, 'on this ride', 'ride') + tile(group.length > 1 ? distTxt(spread) : '–', 'group spread', 'ride') + tile(avg ? avg : '–', 'avg km/h', 'ride')
        : tile(d.riders.length, d.riders.length === 1 ? 'rider live' : 'riders live', 'all') + tile(moving.length, 'on the move', 'move') + tile(d.riders.filter(r => r.event_id).length, 'on RWB events', 'event');
    /* the list: SOS, you, this ride's riders, then the closest */
    const here = trk.vfix || trk.last, near = r => (here ? distM(here, r) : 0);
    const sorted = [...d.riders].sort((a, b) => (b.me - a.me) || (!!b.mine - !!a.mine) || ((onEv(b) ? 1 : 0) - (onEv(a) ? 1 : 0)) || (here ? near(a) - near(b) : a.name.localeCompare(b.name)));
    const row = r => { const st = r.sos ? { k: 'sos' } : rState(r), en = !r.sos && evName(r), km = !r.sos && rideKm(r);
        return `<button class="trk-row ${st.k}${f && !r.sos && !onEv(r) ? ' dim' : ''}" data-act="trk-rider" data-k="${r.k}"><span class="tr-face">${face({ full_name: r.name, avatar_url: r.avatar }, 'avatar sm')}</span>
        <span class="grow"><b class="tr-name">${r.sos ? '🆘 ' : ''}${esc(rName(r))}${r.me ? ' <span class="muted">(you)</span>' : r.mine ? ' <span class="muted">(your rider)</span>' : ''}</b>
            ${en ? `<span class="tr-ev">🏍️ ${esc(en)}</span>` : ''}${r.note && !r.sos ? `<span class="trk-note-txt">“${esc(r.note)}”</span>` : ''}
            <span class="tr-meta">${r.sos ? 'SOS ' + timeAgo(r.at) : [st.k === 'move' ? (isFam() ? 'Moving' : '') : st.txt, here && !r.me ? distTxt(near(r)) + ' away' : '', km ? km + ' ridden' + (avgKmh(r) ? ` · avg ${avgKmh(r)} km/h` : '') : ''].filter(Boolean).join(' · ') || 'Live'}</span></span>
        ${st.k === 'move' && !isFam() ? `<span class="tr-spd"><b>${st.kmh}</b><small>km/h</small></span>` : '<span class="chev">›</span>'}</button>`; };
    const sosRows = d.sos.map(s => row({ ...s, k: 's' + s.id, sos: true })).join('');
    const only = trkOnly();
    const mainRows = sorted.filter(r => (!f || r.me || onEv(r)) && only(r)).map(r => row({ ...r, k: 'r' + r.id })).join('');
    const otherRows = f ? sorted.filter(r => !r.me && !onEv(r)).map(r => row({ ...r, k: 'r' + r.id })).join('') : '';
    if (!light || Date.now() - trk.listAt > 15000 || !$('#trk-list .trk-row')) { trk.listAt = Date.now();   /* quick refreshes (every 5 s) redraw the list only every 15 s */
    $('#trk-list').innerHTML = sosRows + (mainRows || (f ? '<p class="small muted trk-empty">No one is sharing for this ride yet.</p>' : trk.only === 'move' ? '<p class="small muted trk-empty">No one is moving right now.</p>' : '')) + (otherRows ? `<h3 class="trk-sub">Also riding now</h3>${otherRows}` : ''); }
    drawMarkers(d.riders, d.sos);
    drawPlans(d);
    drawMe(); hud();
    if (trk.follow && trk.follow !== 'me' && trk.map && !d.riders.some(x => x.id === trk.follow)) trkFollow(null);
    if (!trk.fitted && trk.map) { trk.fitted = true; fitAll(false); }
    if (state.param === 'sos' && d.sos[0] && trk.map && !trk.sosFocused) { trk.sosFocused = true; trk.map.setView([d.sos[0].lat, d.sos[0].lng], 15); }
    if (d.staff) alertNewSos(d.sos);
    trackSignal();
}
const kmAway = r => distTxt(distM(trk.vfix || trk.last, r)) + ' away';
function drawMarkers(riders, sos) {
    if (trk.nmap) return void pmPins(riders, sos);
    const L = trk.L, map = trk.map; if (!L || !map) return;
    const sync = (store, list, isSos) => {
        const keep = new Set();
        list.forEach(r => { const k = r.id; keep.add(k); let m = store.get(k);
            const ic = riderIcon(L, r, isSos, !isSos && trk.filter && r.event_id !== trk.filter && !r.me);
            const z = isSos ? 1000 : r.me ? 500 : trk.filter && r.event_id === trk.filter ? 300 : 0;
            if (!m) { m = L.marker([r.lat, r.lng], { icon: ic.icon(), zIndexOffset: z }).addTo(map); m.on('click', () => openRider((isSos ? 's' : 'r') + r.id)); m._h = ic.html; store.set(k, m); }
            else { if (m._h !== ic.html) { m.setIcon(ic.icon()); m._h = ic.html; } m.setZIndexOffset(z); }
            /* pins glide to the new spot (and on along the road for a few seconds) instead of jumping */
            if (isSos) m.setLatLng([r.lat, r.lng]);
            else if (r.me && trk.vfix) m._tgt = null;
            else { m._tgt = { lat: r.lat, lng: r.lng, spd: r.spd, hdg: r.hdg, at: Date.parse(r.at) || Date.now(), mv: rState(r).k === 'move' };
                if (distM(m.getLatLng(), r) > 3000) m.setLatLng([r.lat, r.lng]); } });
        [...store.keys()].forEach(k => { if (!keep.has(k)) { map.removeLayer(store.get(k)); store.delete(k); } });
    };
    sync(trk.markers, riders, false); sync(trk.sosMarkers, sos, true);
    trkGlide();
}
/* the server's clock vs the phone's: times are moved onto the phone's clock, so "moving" / "no signal" stay right */
function trkClock(riders, serverNow) {
    const sk = serverNow ? serverNow - Date.now() : 0; if (Math.abs(sk) < 5000) return;
    riders.forEach(r => ['at', 'moved_at'].forEach(k => { if (r[k]) r[k] = new Date(Date.parse(r[k]) - sk).toISOString(); }));
}
/* every 5 s while the map is open: just the positions (tiny); the full list once a minute or when someone joins / leaves */
async function trkTick() {
    if (!location.hash.startsWith('#track')) { viewWatch(false); clearInterval(trk.poll); return; }
    if (document.visibilityState !== 'visible' || trk.ticking || !trk.data) return;
    const now = Date.now(), moving = trk.data.riders.some(r => rState(r).k === 'move');
    trk.ticking = true;
    try {
        if (now - trk.fullAt >= 60000 || (trk.noPos && now - trk.fullAt >= 15000)) { await refreshTrack(); return; }
        if (trk.noPos || (!moving && now - trk.posAt < 20000)) return;   /* nobody moving: every 20 s is plenty */
        let res; try { res = await api.trackPos(); } catch (e) { if (/could not find|function|schema/i.test(e.message || '')) trk.noPos = true; return; }
        trk.posAt = Date.now(); applyPos(res);
    } finally { trk.ticking = false; }
}
function applyPos(res) {
    const d = trk.data; if (!d || !Array.isArray(res?.p) || !$('#trk-status')) return;
    const ids = new Set(res.p.map(p => p[0]));
    if (ids.size !== d.riders.length || d.riders.some(r => !ids.has(r.id))) { refreshTrack(); return; }
    const by = new Map(d.riders.map(r => [r.id, r])), iso = s => new Date(s * 1000).toISOString();
    res.p.forEach(([id, lat, lng, spd, hdg, at, mv, km, ms]) => Object.assign(by.get(id), { lat, lng, spd, hdg, at: iso(at), moved_at: iso(mv), ride_km: km, move_s: ms }));
    trkClock(res.p.map(p => by.get(p[0])), res.now ? res.now * 1000 : 0);
    refreshTrack(true, true);
}
/* the pins slide smoothly to each new position and carry on along the road (speed + direction) for up to 10 s */
function trkGlide() {
    if (trk.raf || trk.nmap) return;   /* Google's map glides the pins itself */
    let last = 0;
    const step = ts => {
        trk.raf = null;
        if (!trk.map || !location.hash.startsWith('#track') || document.visibilityState !== 'visible') return;
        const k = 1 - Math.exp(-(last ? Math.min(ts - last, 400) : 50) / 650), now = Date.now(); last = ts;
        let more = false;
        trk.markers.forEach(m => {
            const t = m._tgt; if (!t) return;
            let lat = t.lat, lng = t.lng;
            const age = (now - t.at) / 1000;
            if (t.mv && t.spd >= 2 && t.hdg != null && age > 0) {
                const s = Math.min(age, 10) * t.spd, h = t.hdg * Math.PI / 180;
                lat += s * Math.cos(h) / 111320; lng += s * Math.sin(h) / (111320 * Math.cos(t.lat * Math.PI / 180));
                if (age < 10) more = true;
            }
            const c = m.getLatLng(), dl = lat - c.lat, dg = lng - c.lng;
            if (Math.abs(dl) < 3e-7 && Math.abs(dg) < 3e-7) return;
            more = true; m.setLatLng([c.lat + dl * k, c.lng + dg * k]);
        });
        if (trk.follow && trk.follow !== 'me' && ts - (trk.panAt || 0) > 1000) { const m = trk.markers.get(trk.follow); if (m) { trk.panAt = ts; trk.map.panTo(m.getLatLng(), { animate: true, duration: 0.9 }); } }
        if (more) next();
    };
    /* battery (Nov 26 2026): ~12 steps a second on a timer, so the phone isn't woken for every screen refresh (60–120 a second);
       a pin moves about a pixel per step at street zoom, which still looks smooth */
    const next = () => { trk.raf = setTimeout(() => requestAnimationFrame(step), 80); };
    trk.raf = requestAnimationFrame(step);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && location.hash.startsWith('#track')) trkGlide(); });

/* ---------- ride lines: rides that ended in the last 24 hours, played back on a map (file 88) ---------- */
const PLAY_I = '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" class="fill"/></svg>';
const PAUSE_I = '<svg viewBox="0 0 24 24"><path d="M8 5h3v14H8zM13 5h3v14h-3z" class="fill"/></svg>';
const CLOSE_I = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const TRASH_I = '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
const SAVE_I = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg>';
const SAVED_I = '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10"/></svg>';
/* Saved rides (Nov 27 2026): "Save to phone" in playback keeps the ride's lines on this phone only (IndexedDB 'rwb-rides',
   one copy per member, never sent anywhere, not cleared by the 7-day clean-up or by signing out). Plays back offline. */
let ridesDbP = null;
const ridesDb = () => ridesDbP ??= new Promise(res => { try { const r = indexedDB.open('rwb-rides', 1); r.onupgradeneeded = () => r.result.createObjectStore('rides');
    r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
const rideOwner = () => String(state.me?.id || 'x') + '|';
async function ridesTx(mode, fn) {
    const db = await ridesDb(); if (!db) throw new Error('This phone doesn’t allow saving rides in the app.');
    return new Promise((ok, no) => { const t = db.transaction('rides', mode), q = fn(t.objectStore('rides')); let out;
        if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => ok(out); t.onerror = () => no(t.error || new Error('Could not save on this phone (storage full?)')); });
}
const savedRideGet = key => ridesTx('readonly', st => st.get(rideOwner() + key)).catch(() => null);
const savedRidePut = rec => ridesTx('readwrite', st => st.put(rec, rideOwner() + rec.key));
const savedRideDel = key => ridesTx('readwrite', st => st.delete(rideOwner() + key));
const savedRideAll = () => ridesTx('readonly', st => st.getAll(IDBKeyRange.bound(rideOwner(), rideOwner() + '\uffff')))
    .then(a => (a || []).sort((x, y) => Date.parse(y.ended_at) - Date.parse(x.ended_at))).catch(() => []);
const topKmh = () => 0;   /* top speed is never shown (Bodhi, Nov 29 2026: it demotivated riders); avgKmh still uses top_spd to drop impossible averages */
const LINE_COLORS = ['#f57d43', '#3b82f6', '#22c55e', '#e11d48', '#a855f7', '#eab308', '#06b6d4', '#ec4899', '#84cc16', '#6366f1', '#14b8a6', '#f43f5e'];
const hmTxt = t => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const clockTxt = t => { const d = new Date(t), y = new Date(); y.setDate(y.getDate() - 1);
    const hm = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? hm : d.toDateString() === y.toDateString() ? 'Yesterday ' + hm : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + hm; };
async function loadRides(force) {
    if (!$('#trk-rides')) return;   /* RWB FAM get their rider's rides (file 94) */
    if (!force && trk.rides && Date.now() - trk.ridesAt < 120000) return drawRides();
    if (trk.ridesBusy) return; trk.ridesBusy = true;
    try { trk.rides = await api.trackRidesToday(); trk.ridesAt = Date.now(); } catch { trk.rides = trk.rides || []; } finally { trk.ridesBusy = false; }
    trk.saved = await savedRideAll();
    drawRides();
}
const rideMeta = (r, when) => [rideKm({ ride_km: r.km }), avgKmh({ ride_km: r.km, move_s: r.move_s, top_spd: r.top_spd }) ? `avg ${avgKmh({ ride_km: r.km, move_s: r.move_s, top_spd: r.top_spd })}` : '',
    when].filter(Boolean).join(' · ');
const dayTxt = t => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
function drawRides() {
    const box = $('#trk-rides'); if (!box) return;
    const list = trk.rides || [], saved = trk.saved || [];
    if (!list.length && !saved.length) { box.innerHTML = ''; return; }
    const evs = new Map(), items = [];
    list.forEach(r => { if (r.event_id) { const g = evs.get(r.event_id) || { id: r.event_id, title: r.event, rides: [] }; g.rides.push(r); evs.set(r.event_id, g); }
        else items.push({ t: Date.parse(r.ended_at), html: `<button class="trk-row ride" data-act="trk-play" data-r="${r.id}"><span class="tr-face">${face({ full_name: r.name, avatar_url: r.avatar }, 'avatar sm')}</span>
            <span class="grow"><b class="tr-name">${esc(rName(r))}${r.me ? ' <span class="muted">(you)</span>' : ''}</b><span class="tr-meta">${rideMeta(r, hmTxt(Date.parse(r.ended_at)))}</span></span>
            <span class="tr-play">${PLAY_I}</span></button>` }); });
    evs.forEach(g => { const t = Math.max(...g.rides.map(r => Date.parse(r.ended_at))), n = g.rides.length;
        items.push({ t, html: `<button class="trk-row ride ev" data-act="trk-play" data-e="${g.id}"><span class="tr-face">${faceStack(g.rides.slice(0, 3).map(r => ({ full_name: r.name, avatar_url: r.avatar })), n - 3)}</span>
            <span class="grow"><b class="tr-name">🏍️ ${esc(g.title || 'Event ride')}</b><span class="tr-meta">${n} ${n === 1 ? 'rider' : 'riders'} · ${hmTxt(t)}</span></span>
            <span class="tr-play">${PLAY_I}</span></button>` }); });
    items.sort((a, b) => b.t - a.t);
    /* 48 hours of rides (file 110): grouped by day, 8 at a time */
    const show = items.slice(0, trk.ridesN || 8), day = t => { const d = new Date(t), y = new Date(); y.setDate(y.getDate() - 1);
        return d.toDateString() === new Date().toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
    let last = '', html = '';
    show.forEach(i => { const d = day(i.t); if (d !== last) { html += `<h3 class="trk-sub">${d === 'Today' ? 'Recent rides · Today' : d}</h3>`; last = d; } html += i.html; });
    html += items.length > show.length ? `<button type="button" class="btn ghost block" data-x="more-rides">Show more</button>` : '';
    /* rides kept on this phone */
    const sv = saved.slice(0, trk.savedN || 5);
    if (sv.length) html += `<h3 class="trk-sub">Saved on this phone</h3>` + sv.map(s => { const one = s.lines.length === 1 ? s.lines[0] : null;
        return `<button class="trk-row ride${one ? '' : ' ev'}" data-act="trk-play" data-s="${esc(s.key)}"><span class="tr-face">${one ? face({ full_name: one.name, avatar_url: one.avatar }, 'avatar sm') : faceStack(s.lines.slice(0, 3).map(r => ({ full_name: r.name, avatar_url: r.avatar })), s.lines.length - 3)}</span>
            <span class="grow"><b class="tr-name">${one ? esc(rName(one)) : '🏍️ ' + esc(s.title || 'Event ride')}</b><span class="tr-meta">${one ? rideMeta(one, dayTxt(Date.parse(s.ended_at))) : `${s.lines.length} riders · ${dayTxt(Date.parse(s.ended_at))}`}</span></span>
            <span class="tr-play">${PLAY_I}</span></button>`; }).join('')
        + (saved.length > sv.length ? `<button type="button" class="btn ghost block" data-x="more-saved">Show more</button>` : '');
    box.innerHTML = html;
    box.querySelector('[data-x=more-rides]')?.addEventListener('click', () => { trk.ridesN = (trk.ridesN || 8) + 8; drawRides(); });
    box.querySelector('[data-x=more-saved]')?.addEventListener('click', () => { trk.savedN = (trk.savedN || 5) + 10; drawRides(); });
}
async function ridePlay(rid, eid, skey) {
    let L; try { L = trk.L || await loadLeaflet(); } catch (e) { toast(e.message, true); return; }
    const key = skey || (eid ? 'e' + eid : 'r' + rid), kept = await savedRideGet(key);
    if (kept) { eid = kept.event_id || null; rid = eid ? null : kept.lines[0]?.id; }
    const live = eid ? (trk.rides || []).find(r => r.event_id === eid) : (trk.rides || []).find(r => r.id === rid);
    const info = live || (kept && { event: kept.title, name: kept.title, started_at: kept.started_at, ended_at: kept.ended_at });
    const lay = gdOverlay('trk-play', 'Ride playback'), el = lay.el;
    el.innerHTML = `<div class="tp-top"><button type="button" class="tf" data-x="close" aria-label="Close">${CLOSE_I}</button>
        <span class="tp-title grow"><b>${esc(eid ? info?.event || 'Event ride' : info?.name ? rName(info) : 'Ride')}</b><small>${info ? clockTxt(Date.parse(info.started_at)) + ' – ' + hmTxt(Date.parse(info.ended_at)) : ''}</small></span><span class="tp-save"></span><span class="tp-del"></span></div>
        <div class="tp-map"></div><div class="tp-panel">${SKEL(1)}</div>`;
    el.querySelector('[data-x=close]').onclick = () => gdClose();
    trk.lines ??= new Map();
    let lines = kept?.lines || trk.lines.get(key);
    if (!lines) { try { lines = await api.trackRideLines(rid, eid); trk.lines.set(key, lines); } catch (e) { if (gdLayer === lay) el.querySelector('.tp-panel').innerHTML = `<p class="warn small">${esc(e.message)}</p>`; return; } }
    if (gdLayer !== lay) return;
    lines = (lines || []).filter(x => x.pts?.length >= 2);
    if (!lines.length) { el.querySelector('.tp-panel').innerHTML = '<p class="small muted">This ride is no longer available.</p>'; return; }
    /* each rider: times on one clock, distance so far at every point */
    const R = lines.map((x, i) => { const ts = x.pts.map(p => (x.t0 + p[2]) * 1000), ll = x.pts.map(p => [p[0], p[1]]), cum = [0];
        for (let j = 1; j < ll.length; j++) cum.push(cum[j - 1] + distM({ lat: ll[j - 1][0], lng: ll[j - 1][1] }, { lat: ll[j][0], lng: ll[j][1] }));
        return { ...x, ts, ll, cum, color: LINE_COLORS[i % LINE_COLORS.length] }; });
    const T0 = Math.min(...R.map(r => r.ts[0])), T1 = Math.max(...R.map(r => r.ts.at(-1))), span = Math.max(T1 - T0, 1000);
    const SPEEDS = [30, 60, 120, 300, 600];
    const st = { t: T0, play: false, speed: SPEEDS.find(s => span / s <= 90000) || 600, focus: R.length === 1 ? R[0] : null, raf: null, last: 0, drawAt: 0 };
    const mine = R.find(r => r.me), canDel = live && !isFam() && (mine || (isAdmin() && R.length === 1));
    /* Save to phone: a copy of this ride on this phone (no server, never deleted after 48 hours) */
    const saveBox = el.querySelector('.tp-save');
    let isKept = !!kept;
    const saveBtn = () => { saveBox.innerHTML = `<button type="button" class="tf${isKept ? ' on' : ''}" data-x="save" aria-label="${isKept ? 'Saved on this phone' : 'Save to phone'}">${isKept ? SAVED_I : SAVE_I}</button>`;
        saveBox.querySelector('button').onclick = saveTap; };
    const saveTap = async () => {
        try {
            if (isKept) {
                if (!await confirmBox('Remove this ride from your phone?' + (live ? '' : ' It can’t be brought back.'))) return;
                await savedRideDel(key); isKept = false; toast('Removed from your phone');
            } else {
                const t0 = Math.min(...lines.map(x => Date.parse(x.started_at))), t1 = Math.max(...lines.map(x => Date.parse(x.ended_at)));
                await savedRidePut({ key, saved_at: new Date().toISOString(), event_id: eid || null, title: eid ? info?.event || lines[0]?.event || 'Event ride' : lines[0]?.name ? rName(lines[0]) : 'Ride',
                    started_at: new Date(t0).toISOString(), ended_at: new Date(t1).toISOString(), lines });
                isKept = true; toast('Saved on your phone');
            }
            saveBtn(); trk.saved = await savedRideAll(); drawRides();
        } catch (er) { toast(er.message || 'Could not save on this phone', true); }
    };
    /* Save to phone: only your own ride, or an event ride you were on (with everyone on it); RWB FAM: what they can play (their rider's) (Bodhi, Nov 29 2026) */
    if (isKept || isFam() || mine) saveBtn();
    if (canDel) el.querySelector('.tp-del').innerHTML = `<button type="button" class="tf" data-x="del" aria-label="Delete ride">${TRASH_I}</button>`;
    const map = L.map(el.querySelector('.tp-map'), { zoomControl: false, attributionControl: true, zoomSnap: 0.5 });
    map.attributionControl.setPrefix(false); const tl = { tiles: [] }; trkTiles(L, map, tl);
    R.forEach(r => {
        r.base = L.polyline(r.ll, { color: r.color, weight: 4, opacity: 0.3, interactive: false }).addTo(map);
        r.prog = L.polyline([], { color: r.color, weight: 5, opacity: 0.95, interactive: false }).addTo(map);
        r.mk = L.marker(r.ll[0], { interactive: false, icon: L.divIcon({ className: 'tp-pin-wrap', iconSize: [34, 34], iconAnchor: [17, 17],
            html: `<span class="tp-pin" style="--c:${r.color}">${face({ full_name: r.name, avatar_url: r.avatar }, 'avatar xs')}</span>` }) }).addTo(map);
    });
    map.fitBounds(R.flatMap(r => r.ll), { padding: [30, 30], maxZoom: 15 });
    lay.cleanup.push(() => { cancelAnimationFrame(st.raf); map.remove(); });
    const panel = el.querySelector('.tp-panel');
    panel.innerHTML = `${R.length > 1 ? `<div class="tp-legend">${R.map((r, i) => `<button type="button" class="tp-chip" data-i="${i}" style="--c:${r.color}"><i></i>${esc(rName(r))}<small></small></button>`).join('')}</div>` : ''}
        <div class="tp-stats"></div>
        <div class="tp-ctrl"><button type="button" class="tp-pp" data-x="pp" aria-label="Play">${PLAY_I}</button><input type="range" class="tp-range" min="0" max="1000" value="0" aria-label="Ride time"><button type="button" class="tp-spd" data-x="spd">${st.speed}×</button></div>`;
    const range = panel.querySelector('.tp-range'), pp = panel.querySelector('[data-x=pp]');
    /* where a rider is at time t */
    const at = (r, t) => {
        if (t <= r.ts[0]) return { i: 0, f: 0, pos: r.ll[0], kmh: 0, km: 0, on: t >= r.ts[0] };
        if (t >= r.ts.at(-1)) { const n = r.ts.length - 1; return { i: n, f: 0, pos: r.ll[n], kmh: 0, km: r.cum[n] / 1000, done: true, on: true }; }
        let lo = 0, hi = r.ts.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.ts[m] <= t) lo = m; else hi = m; }
        const f = (t - r.ts[lo]) / Math.max(1, r.ts[hi] - r.ts[lo]), a = r.ll[lo], b = r.ll[hi];
        return { i: lo, f, pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], kmh: r.pts[hi][3], km: (r.cum[lo] + (r.cum[hi] - r.cum[lo]) * f) / 1000, on: true };
    };
    const tile = (v, l, c) => `<span class="ts${c ? ' ' + c : ''}"><b>${v}</b><small>${l}</small></span>`;
    const draw = full => {
        const t = st.t, now = performance.now(), lines2 = now - st.drawAt > 150 || full; if (lines2) st.drawAt = now;
        const P = R.map(r => { const p = at(r, t); r.mk.setLatLng(p.pos); r.mk.getElement()?.classList.toggle('off', !p.on); r.mk.getElement()?.classList.toggle('done', !!p.done);
            if (lines2) r.prog.setLatLngs([...r.ll.slice(0, p.i + 1), p.pos]);
            const dim = st.focus && st.focus !== r; r.mk.setZIndexOffset(st.focus === r ? 1000 : 0); r.base.setStyle({ opacity: dim ? 0.12 : 0.3 }); r.prog.setStyle({ opacity: dim ? 0.3 : 0.95 });
            return p; });
        range.value = Math.round((t - T0) / span * 1000);
        if (R.length > 1) panel.querySelectorAll('.tp-chip').forEach((c, i) => { c.classList.toggle('on', st.focus === R[i]); c.querySelector('small').textContent = P[i].on && !P[i].done && P[i].kmh && !isFam() ? P[i].kmh + ' km/h' : P[i].done ? '🏁' : ''; });
        const f = st.focus, fp = f && P[R.indexOf(f)];
        let spread = 0; const onRoad = R.map((r, i) => ({ r, p: P[i] })).filter(x => x.p.on && !x.p.done);
        if (!f) onRoad.forEach((a, i) => onRoad.slice(i + 1).forEach(b => { spread = Math.max(spread, distM({ lat: a.p.pos[0], lng: a.p.pos[1] }, { lat: b.p.pos[0], lng: b.p.pos[1] })); }));
        const hm = new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).split(' ');
        panel.querySelector('.tp-stats').innerHTML = tile(hm[0], hm[1] || 'time') + (f
            ? (isFam() ? '' : tile(fp.on && !fp.done ? fp.kmh : 0, 'km/h')) + tile(fp.km.toFixed(1), `of ${Math.max(Number(f.km) || 0, (f.cum?.at(-1) || 0) / 1000).toFixed(1)} km`) + tile(avgKmh({ ride_km: f.km, move_s: f.move_s, top_spd: f.top_spd }) || '–', 'avg km/h')
            : tile(onRoad.length, 'on the road') + tile(onRoad.length > 1 ? distTxt(spread) : '–', 'group spread') + tile(R.length, 'riders'));
    };
    const loop = ts => {
        st.raf = null; if (!st.play || gdLayer !== lay) return;
        const dt = st.last ? Math.min(ts - st.last, 200) : 16; st.last = ts;
        st.t = Math.min(T1, st.t + dt * st.speed);
        draw();
        if (st.t >= T1) { setPlay(false); return; }
        st.raf = requestAnimationFrame(loop);
    };
    const setPlay = on => { st.play = on; pp.innerHTML = on ? PAUSE_I : PLAY_I; pp.setAttribute('aria-label', on ? 'Pause' : 'Play');
        if (on) { if (st.t >= T1) st.t = T0; st.last = 0; st.raf ??= requestAnimationFrame(loop); } else { cancelAnimationFrame(st.raf); st.raf = null; draw(true); } };
    pp.onclick = () => setPlay(!st.play);
    range.oninput = () => { st.t = T0 + span * range.value / 1000; draw(true); };
    panel.querySelector('[data-x=spd]').onclick = e => { st.speed = SPEEDS[(SPEEDS.indexOf(st.speed) + 1) % SPEEDS.length]; e.currentTarget.textContent = st.speed + '×'; };
    panel.querySelectorAll('.tp-chip').forEach(c => c.onclick = () => { const r = R[c.dataset.i]; st.focus = st.focus === r ? null : r; draw(true); if (st.focus) map.fitBounds(r.ll, { padding: [30, 30], maxZoom: 15 }); });
    el.querySelector('[data-x=del]')?.addEventListener('click', async e => {
        const r = mine || R[0], btn = e.currentTarget;
        if (!await confirmBox(mine ? 'Delete your line from this ride? It can’t be brought back.' : `Delete ${rName(r)}'s ride line?`)) return;
        busy(btn, async () => { await api.trackRideDelete(r.id); trk.lines.clear(); trk.rides = (trk.rides || []).filter(x => x.id !== r.id); drawRides(); gdClose(); toast('Ride line deleted'); });
    });
    draw(true);
    setTimeout(() => { map.invalidateSize(); setPlay(true); }, 250);
}

/* the tile filter: 'move' = riders on the move, 'event' = riders on any RWB event, null = everyone */
const trkOnly = () => trk.only === 'move' ? r => rState(r).k === 'move' : trk.only === 'event' ? r => !!r.event_id : () => true;
function trkTile(t) {
    const d = trk.data; if (!d) return;
    trkFollow(null);
    if (t === 'all' || t === 'ride') { trk.only = null; trk.listAt = 0; refreshTrack(true); fitAll(true); return; }
    const evIds = [...new Set(d.riders.filter(r => r.event_id).map(r => r.event_id))];
    if (t === 'event' && evIds.length === 1) { trk.only = null; setFilter(evIds[0]); return; }   /* one ride on: open it, like its chip */
    if (!d.riders.some(t === 'move' ? r => rState(r).k === 'move' : r => !!r.event_id)) return;
    trk.only = trk.only === t ? null : t; trk.listAt = 0;
    refreshTrack(true); fitAll(true);
}
function fitAll(animate) {
    const map = trk.map, d = trk.data; if (!map || !d) return;
    const group = trk.filter ? d.riders.filter(r => r.event_id === trk.filter) : d.riders.filter(trkOnly());
    const pts = [...(group.length ? group : d.riders), ...d.sos].map(r => [r.lat, r.lng]);
    const here = trk.vfix || trk.last; if (here && (!trk.filter || !group.length)) pts.push([here.lat, here.lng]);
    if (!pts.length) { gpsFix(60000).then(p => { trk.last = p; map.setView([p.lat, p.lng], 13); }).catch(() => {}); return; }
    if (pts.length === 1) map.setView(pts[0], 14, { animate }); else map.fitBounds(pts, { paddingTopLeft: [30, 70], paddingBottomRight: [70, 40], maxZoom: 15, animate });
}
function openRider(k) {
    const d = trk.data; if (!d) return;
    const r = k[0] === 's' ? d.sos.find(s => 's' + s.id === k) : d.riders.find(x => 'r' + x.id === k); if (!r) return;
    const sos = k[0] === 's', mine = r.me, st = sos ? null : rState(r), en = !sos && evName(r), here = trk.vfix || trk.last;
    if (!sos && !mine) { trk.focus = r.id; trackSignal(); }
    trk.map?.setView([r.lat, r.lng], Math.max(trk.map.getZoom(), 15));
    const stat = (v, l) => `<span class="rs"><b>${v}</b><small>${l}</small></span>`;
    openSheet(sos ? '🆘 SOS' : rName(r), `<div class="vc-who" style="margin-bottom:12px">${face({ full_name: r.name, avatar_url: r.avatar }, 'avatar')}<span class="grow"><b>${esc(rName(r))}</b>${isMod() && r.name && r.name !== rName(r) ? ` <span class="muted">${esc(r.name)}</span>` : ''}
        <span class="small muted">${sos ? 'Sent SOS ' + timeAgo(r.at) : `<span class="rs-state ${st.k}">${st.k === 'move' ? 'Moving' : st.k === 'stop' ? st.txt : 'Signal lost'}</span> · updated ${timeAgo(r.at)}${r.acc ? ' · ±' + Math.round(r.acc) + ' m' : ''}`}</span></span></div>
        ${en ? `<a class="rs-ev" href="#events/${r.event_id}">🏍️ <span class="grow"><small>Riding</small><b>${esc(en)}</b></span>›</a>` : ''}
        ${r.note && !sos ? `<p class="trk-note-txt big">“${esc(r.note)}”</p>` : ''}
        ${sos ? '' : `<div class="rs-grid">${isFam() ? '' : stat(st.k === 'move' ? st.kmh : 0, 'km/h now')}${stat(avgKmh(r) || '–', 'avg km/h')}
            ${stat(rideKm(r) || '0 km', 'this ride')}${stat(r.since ? durTxt(Date.now() - Date.parse(r.since)).replace(' h', 'h').replace(' min', 'm') : '–', r.until && Date.parse(r.until) - Date.now() <= 11 * 36e5 ? 'till ' + new Date(r.until).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : 'sharing for')}${stat(here && !mine ? distTxt(distM(here, r)) : '–', mine ? 'that’s you' : 'from you')}</div>`}
        <div class="btns rs-btns">${r.phone ? `<a class="btn" href="tel:+91${esc(r.phone)}">📞 Call</a>` : ''}${navHas('navPhone') && !mine ? '<button class="btn ghost" data-x="dir">🧭 Directions</button>' : `<a class="btn ghost" href="https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}" target="_blank" rel="noopener">🧭 Directions</a>`}${!sos && !mine ? `<button class="btn ghost" data-x="follow">${trk.follow === r.id ? '✓ Following' : '🎯 Follow'}</button>` : ''}</div>
        ${sos && (mine || d.staff) ? `<button class="btn ${mine ? '' : 'ghost'} block" data-x="safe" style="margin-top:12px">${mine ? "✅ I'm safe now" : '✅ Mark as resolved'}</button>` : ''}`, body => {
        body.querySelector('[data-x=safe]')?.addEventListener('click', e => busy(e.currentTarget, async () => { await api.trackSosResolve(r.id); closeSheet(); toast('SOS closed. The RWB team is told.'); refreshTrack(); }));
        body.querySelector('[data-x=dir]')?.addEventListener('click', () => { closeSheet(); RT().navPhone({ name: rName(r), lat: r.lat, lng: r.lng, rider: sos ? 0 : r.id }).catch(() => toast("Couldn't open directions", true)); });
        body.querySelector('[data-x=follow]')?.addEventListener('click', () => { closeSheet(); trkFollow(trk.follow === r.id ? null : r.id); if (trk.follow) trk.map?.setView([r.lat, r.lng], Math.max(trk.map.getZoom(), 15)); });
    });
}

/* ---------- SOS alarm for the RWB team: a loud 10-second siren while the app is open ---------- */
let sirenCtx = null;
function siren(seconds = 10) {
    try {
        sirenCtx ??= new (window.AudioContext || window.webkitAudioContext)(); const ctx = sirenCtx; ctx.resume?.();
        const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
        o.type = 'sawtooth'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.1);
        for (let i = 0; i < seconds * 2; i++) { o.frequency.setValueAtTime(650, t + i * 0.5); o.frequency.linearRampToValueAtTime(1350, t + i * 0.5 + 0.45); }
        g.gain.setValueAtTime(0.35, t + seconds - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + seconds);
    } catch { /* no audio */ }
    navigator.vibrate?.([800, 300, 800, 300, 800, 300, 800, 300, 800, 300, 800]);
}
/* unlock audio on the first tap, so the siren can play later */
addEventListener('pointerdown', () => { if (!sirenCtx && isMod()) { try { sirenCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* ignore */ } } }, { once: true });
const seenSos = () => { try { return JSON.parse(localStorage.getItem('rwb-sos-seen') || '[]'); } catch { return []; } };
function alertNewSos(list) {
    const seen = seenSos(), fresh = list.filter(s => !s.me && !seen.includes(s.id) && Date.now() - Date.parse(s.at) < 30 * 6e4);
    if (!fresh.length) return;
    try { localStorage.setItem('rwb-sos-seen', JSON.stringify([...seen, ...fresh.map(s => s.id)].slice(-50))); } catch { /* ignore */ }
    sosAlarm(rName(fresh[0]), fresh[0].id);
}
function sosAlarm(name, id) {
    siren(10);
    document.querySelector('.sos-alarm')?.remove();
    const el = document.createElement('div'); el.className = 'sos-alarm'; el.setAttribute('role', 'alertdialog');
    el.innerHTML = `<b>🆘 SOS</b><span>${esc(name || 'A rider')} needs help</span><div class="btns"><button class="btn" data-x="see">See on map</button><button class="btn ghost" data-x="ok">Dismiss</button></div>`;
    el.querySelector('[data-x=see]').onclick = () => { el.remove(); sirenCtx?.suspend?.().then(() => sirenCtx.resume()); location.hash = '#track/sos'; trk.sosFocused = false; };
    el.querySelector('[data-x=ok]').onclick = () => el.remove();
    document.body.append(el);
    if (id) try { localStorage.setItem('rwb-sos-seen', JSON.stringify([...seenSos(), id].slice(-50))); } catch { /* ignore */ }
}
/* an SOS push arrived while the app is open (the service worker passes it on) */
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'sos' && state.me && isMod()) sosAlarm(String(e.data.title || '').replace(/^🆘 SOS: /, '')); });

/* ---------- Events: ride live ---------- */
function rideLive(e) {
    const s = Date.parse(e.starts_at), en = Date.parse(e.ends_at || e.starts_at) + (e.ends_at ? 0 : 6 * 36e5);
    if (e.status !== 'live' || Date.now() < s - 6 * 36e5 || Date.now() > en + 6 * 36e5) return '';
    const mine = sharing() && trk.event === e.id;
    if (isFam()) return `<section class="section"><h2>Ride live</h2><div class="card trk-event"><p class="small muted" style="margin-bottom:10px">See your rider and the group on the map while they share their live location for this ride.</p>
        <a class="btn" href="#track">🗺️ See on map</a></div></section>`;
    return `<section class="section"><h2>Ride live</h2><div class="card trk-event">
        <p class="small muted" style="margin-bottom:10px">Share your live location for this ride so the group and the RWB team can see where everyone is.</p>
        <div class="btns"><button class="btn" data-act="evt-track-share">${mine ? '🟢 Sharing · Stop / change' : '📍 Share for this ride'}</button><a class="btn ghost" href="#track/e${e.id}">🗺️ See riders on map</a></div></div></section>`;
}


/* ---------- Ride to an RWB event (Android Auto Part 3, Dec 2026, files 117 + 118) ----------
   One destination per event (no stops: Bodhi, 2 Dec 2026): events.ride_plan = {dest, link?, by, at}, set by the team
   (event_ride_plan). An event with only a map link (e.map_url) still works: the link is read on the phone (the Play
   build follows short links), and when a team member opens the event in the app the place is saved as its plan by
   itself, so the bike screen offers it too. Riders: Start ride on phone (RWB's own turn-by-turn, NavActivity), On the
   bike screen (navPlan), Google Maps only when the build has neither. */
const planOf = e => e?.ride_plan?.dest ? e.ride_plan : null;
const FLAG_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>';
const destCache = {};
const destUrl = p => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.lat + ',' + p.lng)}${p.place_id ? '&destination_place_id=' + encodeURIComponent(p.place_id) : ''}&travelmode=two-wheeler`;
/* where the event ride goes: the plan, else its map link read now ({name, lat, lng, place_id?, addr?} or null) */
async function eventDest(e) {
    const p = planOf(e); if (p && (!p.link || p.link === e.map_url || !e.map_url)) return p.dest;
    if (!e.map_url) return p?.dest || null;
    const key = e.map_url; if (destCache[key] !== undefined) return destCache[key] || p?.dest || null;
    let r = null;
    if (navHas('navParse')) { try { r = await RT().navParse({ text: e.map_url }); } catch { r = null; } }
    if (!r || r.lat == null) r = planParse(e.map_url) || r;
    if ((!r || r.lat == null) && r?.q && navHas('placeSearch') && await rtPass()) {
        try { const f = await RT().placeFind({ q: r.q, token: rto.token, ...rtHere() }); rto.token = null; if (f?.lat != null) r = f; } catch { rto.token = null; }
    }
    const d = r?.lat != null ? planPt({ ...r, name: e.location || r.name || e.title }) : null;
    destCache[key] = d || null;
    return d || p?.dest || null;
}
/* a team member opening the event: a map link without a plan (or a changed link) becomes the plan, quietly */
async function planFromLink(e) {
    if (!isMod() || isFam() || !e.map_url || e.status !== 'live' || evtPast(e) || planFromLink.busy) return;
    const p = planOf(e); if (p && (!p.link || p.link === e.map_url)) return;
    planFromLink.busy = true;
    try { const d = await eventDest(e); if (!d) return;
        e.ride_plan = await api.eventRidePlan(e.id, { dest: d, link: e.map_url }); loadEvents(true).catch(() => {});
        if (location.hash === '#events/' + e.id) render(); }
    catch { /* older server: the link still works when tapped */ } finally { planFromLink.busy = false; }
}
function ridePlanSec(e) {
    const p = planOf(e), fam = isFam(), mod = isMod() && !fam, past = evtPast(e), live = e.status === 'live';
    const edit = mod && live && !past, has = p || e.map_url;
    if (!has) return edit ? `<section class="section"><div class="evt-whohead"><h2>Ride to</h2></div><button class="card tap rp-empty" data-act="plan-edit"><span class="rt-ic">${RT_ICON}</span><span class="rt-tx"><b>Set where the ride goes</b><small>Riders get directions in the RWB app</small></span><span class="chev">›</span></button></section>` : '';
    if (!live || past) return '';
    const d = p?.dest || { name: e.location || 'Event location' };
    const phone = !fam && navHas('navPhone'), bike = !fam && bikeHas('navPlan');
    return `<section class="section"><div class="evt-whohead rp-head"><h2>Ride to</h2>${edit ? `<button class="btn sm ghost" data-act="plan-edit">${p ? 'Change' : 'Set'}</button>` : ''}</div>
        <div class="card rp-card"><div class="rp-dest"><span class="rp-n end">${FLAG_ICON}</span><span class="rt-tx"><b>${esc(d.name)}</b>${d.addr ? `<small>${esc(d.addr)}</small>` : ''}</span></div>
            ${routeRow(e, p, edit)}
            <div class="rp-acts">${phone ? '<button class="btn" data-act="plan-phone">Start ride on phone</button>' : ''}${bike ? `<button class="btn${phone ? ' ghost' : ''}" data-act="plan-bike">On the bike screen</button>` : ''}
            ${phone ? '' : `<button class="btn${bike ? ' ghost' : ''}" data-act="plan-gm">Google Maps</button>`}${mod ? '<button class="btn ghost" data-act="plan-share">Share</button>' : ''}</div>
        </div></section>`;
}
const destOr = async e => { const d = await eventDest(e); if (!d) toast("Couldn't find the place in this event's map link", true); return d; };
async function planBike(e) {
    const d = await destOr(e); if (!d) return;
    try { await RT().navPlan({ name: d.name, addr: d.addr || '', lat: d.lat, lng: d.lng, placeId: d.place_id || '', event: e.id, title: 'RWB ride: ' + d.name, planAt: e.ride_plan?.at || '', ...planVia(e, d) }); }
    catch { return toast("Couldn't save it. Update the RWB app from Google Play", true); }
    toast('Ready: open RWB on your bike screen and tap Start');
    if (!sharing()) shareSheet(e.id, e.title);
}
async function planPhone(e) {
    const d = await destOr(e); if (!d) return;
    phoneGo({ name: d.name, lat: d.lat, lng: d.lng, placeId: d.place_id || '', ...planVia(e, d) }, e);
}
async function planGm(e) { const d = await destOr(e); if (d) window.open(destUrl(d), '_blank', 'noopener'); }
/* RWB's turn-by-turn on this phone; not sharing yet? one tap shares your live location for the ride too */
function phoneGo(p, e = null) {
    const go = () => { closeSheet(); RT().navPhone(p).catch(() => toast("Couldn't open directions. Update the RWB app from Google Play", true)); };
    if (sharing() || isFam()) return go();
    openSheet('Start ride', `<div class="rt-card"><span class="rt-big">${PIN_ICON}</span><div><h3>${esc(p.name)}</h3>${rtDist(p) ? `<p class="small">${esc(rtDist(p))} away (straight line)</p>` : ''}</div></div>
        <label class="switch rp-share">Share my live location on Track${e ? ' for this ride' : ''}<input type="checkbox" id="rp-sh" checked></label>
        <div class="rt-acts" style="margin-top:14px"><button type="button" class="btn" data-x="go">Start ride on phone</button></div>`, body => {
        body.querySelector('[data-x=go]').onclick = ev => busy(ev.currentTarget, async () => {
            if (body.querySelector('#rp-sh').checked) { try { await startShare(12, e?.id ?? null, `towards ${p.name}`.slice(0, TRACK_NOTE_MAX)); } catch (er) { toast(er.message || "Couldn't start sharing", true); } }
            go();
        });
    });
}
function planShare(e) {
    const p = planOf(e), d = p?.dest;
    const text = `🧭 *${e.title}*\n🗓 ${evtWhen(e)}\n🏁 Ride to ${d?.name || e.location || ''}${d ? `\n🗺 ${destUrl(d)}` : e.map_url ? `\n🗺 ${e.map_url}` : ''}\n\n👉 Directions in the RWB App: https://roninwb.in/app/#events/${e.id}`;
    openWA(waShare(text));
}
/* a pasted link or "lat, lng" read on the phone (browsers and older builds; the Play build also follows short links) */
function planParse(text) {
    const t = String(text || '').trim(); if (!t) return null;
    const num = (a, b) => { const lat = +a, lng = +b; return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null; };
    let u = t; try { u = decodeURIComponent(t); } catch { /* keep as typed */ }
    const m = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/[?&](?:q|query|destination|daddr|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || u.match(/geo:(-?\d+\.\d+),(-?\d+\.\d+)/)
        || u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || u.match(/(-?\d{1,2}\.\d{3,})\s*,\s*\+?(-?\d{1,3}\.\d{3,})/);
    const ll = m && num(m[1], m[2]); if (!ll) return null;
    const pl = u.match(/\/place\/([^/@?]+)/), first = t.split('\n').map(x => x.trim()).find(x => x && !/^(https?:|geo:)/i.test(x) && !/^-?\d+\.\d+\s*,/.test(x));
    return { ...ll, name: (pl ? pl[1].replace(/\+/g, ' ') : first || '').slice(0, 80) };
}
const planPt = p => ({ name: (p.name || 'Place').slice(0, 80), lat: p.lat, lng: p.lng, ...(p.placeId || p.place_id ? { place_id: p.placeId || p.place_id } : {}), ...(p.addr ? { addr: p.addr } : {}) });
/* the team: pick (or change / remove) where the ride goes */
function planEditor(e) {
    const old = planOf(e);
    planFind(old ? 'Change where the ride goes' : 'Where the ride goes', place => busy(null, async () => {
        const plan = await api.eventRidePlan(e.id, { dest: planPt(place) });
        e.ride_plan = plan; await loadEvents(true).catch(() => {}); closeSheet(); toast('Saved: riders get directions to ' + plan.dest.name);
        if (location.hash === '#events/' + e.id) render();
    }), closeSheet, old ? async () => { if (!await confirmBox('Remove where the ride goes? Riders keep the event map link.')) return;
        await busy(null, async () => { await api.eventRidePlan(e.id, null); e.ride_plan = null; await loadEvents(true).catch(() => {}); closeSheet(); toast('Removed'); render(); }); } : null);
}
/* ---------- The ride's route (Bodhi, 3 Dec 2026, file 121): the team picks the road, every rider follows it ----------
   The team picks one of Google's motorcycle routes from a start point (their location or a place they search). Saved
   with the plan: 1–3 points on that road (with the riding direction there) + the line, simplified. Each rider's
   directions (phone and bike screen) pass through the points still ahead of them, so everyone rides the team's road
   from wherever they start; no point = Google picks. Older app builds ignore it. */
const planVia = (e, d) => { const r = planOf(e)?.route; if (!r?.via?.length || planOf(e).dest !== d) return {};
    return { via: r.via.map(v => ({ name: 'On the RWB route', lat: v.lat, lng: v.lng, via: true, ...(v.h != null ? { h: v.h } : {}) })), routeVia: r.text || '', routePoly: r.poly || '' }; };
function polyEncode(pts) {
    let out = '', pl = 0, pg = 0;
    const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
    pts.forEach(([la, ln]) => { const a = Math.round(la * 1e5), b = Math.round(ln * 1e5); out += enc(a - pl) + enc(b - pg); pl = a; pg = b; });
    return out;
}
const llOf = p => ({ lat: p[0], lng: p[1] });
const bearing = (a, b) => { const r = x => x * Math.PI / 180, y = Math.sin(r(b.lng - a.lng)) * Math.cos(r(b.lat)),
    x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(r(b.lng - a.lng)); return Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360); };
/* the route as saved: a few points on it (at even distances, with the direction there) + a lighter line */
function routeSave(r) {
    const pts = r.pts || [], cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distM(llOf(pts[i - 1]), llOf(pts[i])));
    const total = cum[cum.length - 1] || 0, n = total < 40e3 ? 1 : total < 150e3 ? 2 : 3, via = [];
    for (let k = 1; k <= n && pts.length > 2; k++) {
        const want = total * k / (n + 1); let i = cum.findIndex(c => c >= want); if (i < 1) i = 1;
        let j = i; while (j < pts.length - 1 && cum[j] - cum[i] < 120) j++;   /* ~120 m on: the riding direction */
        via.push({ lat: +pts[i][0].toFixed(6), lng: +pts[i][1].toFixed(6), h: bearing(llOf(pts[i]), llOf(pts[j])) });
    }
    const step = Math.max(1, Math.ceil(pts.length / 300)), thin = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    let poly = polyEncode(thin); if (poly.length > 6000) poly = '';
    return { via, text: r.via || '', m: Math.round(r.m || total), s: Math.round(r.s || 0), ...(poly ? { poly } : {}) };
}
function routeRow(e, p, edit) {
    const r = p?.route;
    if (!r && !(edit && p && navHas('navRoutes'))) return '';
    const txt = r ? (r.text ? 'via ' + r.text : 'Route set by the RWB team') : 'Google picks the best route';
    const sub = r ? [r.m ? distTxt(r.m) : '', r.s ? durTxt(r.s * 1000) : '', r.from?.name && r.from.name !== 'Start point' ? 'from ' + r.from.name : ''].filter(Boolean).join(' · ') : '';
    return `<div class="rp-route"><span class="rp-n">${RT_ICON}</span><button type="button" class="rt-tx rp-rtx" ${r ? 'data-act="plan-rmap"' : 'disabled'}><b>${esc(txt)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>
        ${edit && navHas('navRoutes') ? `<button class="btn sm ghost" data-act="plan-route">${r ? 'Change route' : 'Pick route'}</button>` : ''}</div>`;
}
/* the saved route on a map (anyone) */
async function routeMapSheet(e) {
    const p = planOf(e), r = p?.route; if (!r) return;
    openSheet('The ride\'s route', `<div class="rt-rmap rp-rmap" aria-hidden="true"></div><p class="small muted" style="margin-top:8px">${esc([r.text ? 'via ' + r.text : '', r.m ? distTxt(r.m) : '', r.s ? durTxt(r.s * 1000) : '', r.from?.name && r.from.name !== 'Start point' ? 'from ' + r.from.name : ''].filter(Boolean).join(' · '))}</p>`, async body => {
        let L; try { L = trk.L || await loadLeaflet(); } catch { return; }
        const el = body.querySelector('.rp-rmap'); if (!el?.isConnected) return;
        const pts = r.poly ? polyDecode(r.poly) : [], map = L.map(el, { zoomControl: false, scrollWheelZoom: false });
        const all = pts.concat([[p.dest.lat, p.dest.lng]], r.from ? [[r.from.lat, r.from.lng]] : [], r.via.map(v => [v.lat, v.lng]));
        const fit = () => { if (!el.isConnected) return; map.invalidateSize(); map.fitBounds(L.latLngBounds(all), { padding: [18, 18] }); };
        fit(); trkTiles(L, map, {});
        const on = getComputedStyle(document.documentElement).getPropertyValue('--orange').trim() || '#f0712f';
        if (pts.length) L.polyline(pts, { color: on, weight: 6 }).addTo(map);
        if (r.from) L.circleMarker([r.from.lat, r.from.lng], { radius: 6, color: '#fff', weight: 2, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(map);
        L.circleMarker([p.dest.lat, p.dest.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#e53935', fillOpacity: 1 }).addTo(map);
        setTimeout(fit, 260);
    });
}
/* the team: pick the route from a start point (their location, or a place) */
function routeEditor(e, from = null) {
    const p = planOf(e); if (!p) return;
    from ||= p.route?.from || null;   /* null = where I am now */
    openSheet('Pick the ride\'s route', `<div class="rp-from"><span class="rp-n">${PIN_ICON}</span><span class="rt-tx"><small>Start from</small><b>${esc(from?.name || 'My location')}</b></span><button type="button" class="btn sm ghost" data-x="from">Change</button></div>
        <div class="rt-routes"><div class="rt-rbody">${SKEL(2)}</div></div>
        <div class="rt-acts"><button type="button" class="btn" data-x="save" disabled>Save this route</button>${p.route ? '<button type="button" class="btn ghost" data-x="clear">Let Google pick</button>' : ''}</div>`, body => {
        let routes = [], sel = 0, origin = null, lines = [];
        const box = body.querySelector('.rt-rbody'), save = body.querySelector('[data-x=save]');
        const note = msg => { box.innerHTML = `<p class="small muted rt-msg">${esc(msg)}</p>`; };
        const paint = () => {
            const on = getComputedStyle(document.documentElement).getPropertyValue('--orange').trim() || '#f0712f';
            lines.forEach((l, i) => { l.setStyle({ color: i === sel ? on : '#8c8c8c', weight: i === sel ? 6 : 4, opacity: i === sel ? 1 : 0.75 }); if (i === sel && l._path) l.bringToFront(); });
            box.querySelectorAll('[data-i]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.i === sel)));
        };
        const draw = async () => {
            box.innerHTML = `<div class="rt-rmap" aria-hidden="true"></div><div class="rt-rlist" role="radiogroup" aria-label="Routes">${routes.map((r, i) => `<button type="button" class="rt-route" role="radio" aria-pressed="${i === sel}" data-i="${i}"><span class="rt-rdot"></span><span class="rt-tx"><b>${durTxt(r.s * 1000)} <span class="rt-km">· ${distTxt(r.m)}</span></b><small>${esc([r.via ? 'via ' + r.via : 'Route ' + (i + 1), r.label].filter(Boolean).join(' · '))}</small></span></button>`).join('')}</div>`;
            box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { sel = +b.dataset.i; paint(); });
            save.disabled = false;
            let L; try { L = trk.L || await loadLeaflet(); } catch { box.querySelector('.rt-rmap').remove(); return; }
            const el = box.querySelector('.rt-rmap'); if (!el?.isConnected) return;
            const map = L.map(el, { zoomControl: false, scrollWheelZoom: false });
            const bounds = L.latLngBounds(routes.flatMap(r => r.pts).concat([[p.dest.lat, p.dest.lng]]));
            map.fitBounds(bounds, { padding: [18, 18] }); trkTiles(L, map, {});
            lines = routes.map((r, i) => L.polyline(r.pts, { interactive: true }).on('click', () => { sel = i; paint(); }).addTo(map));
            if (origin) L.circleMarker([origin.lat, origin.lng], { radius: 6, color: '#fff', weight: 2, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(map);
            L.circleMarker([p.dest.lat, p.dest.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#e53935', fillOpacity: 1 }).addTo(map);
            paint();
            const fit = () => { if (!el.isConnected) return; map.invalidateSize(); map.fitBounds(bounds, { padding: [18, 18] }); };
            setTimeout(fit, 260);
        };
        (async () => {
            let pass; try { pass = await api.navRoutePass(); } catch (er) { pass = { ok: false, why: /fetch|network|internet/i.test(er?.message || '') ? 'net' : 'fail' }; }
            if (!pass?.ok) return note(RT_WHY[pass?.why] || "Couldn't get routes right now.");
            const o = from || rtHere();
            const res = await RT().navRoutes({ lat: p.dest.lat, lng: p.dest.lng, placeId: p.dest.place_id || '', ...(o.lat != null ? { olat: o.lat, olng: o.lng } : {}) });
            if (!box.isConnected) return;
            origin = res?.olat != null ? { lat: res.olat, lng: res.olng } : null;
            routes = (res?.routes || []).map(x => ({ ...x, pts: x.pts || polyDecode(x.poly || '') })).filter(x => x.pts.length > 1);
            if (!routes.length) return note(RT_WHY.none);
            const was = p.route?.text ? routes.findIndex(x => x.via === p.route.text) : -1; if (was > 0) sel = was;
            draw();
        })().catch(er => { if (box.isConnected) note((RT_WHY[er?.code] || "Couldn't get routes right now.") + (isAdmin() && er?.message && !RT_WHY[er?.code] ? ` (${er.message})` : '')); });
        body.querySelector('[data-x=from]').onclick = () => planFind('Where the ride starts', place => routeEditor(e, planPt(place)), () => routeEditor(e, from),
            from ? () => routeEditor(e, { name: 'My location', mine: true }) : null);
        save.onclick = ev => busy(ev.currentTarget, async () => {
            const r = routes[sel]; if (!r) return;
            const st = from && !from.mine ? from : origin ? { name: 'Start point', ...origin } : null;
            const route = { ...routeSave(r), ...(st ? { from: { name: st.name, lat: st.lat, lng: st.lng } } : {}) };
            const plan = await api.eventRidePlan(e.id, { dest: p.dest, ...(p.link ? { link: p.link } : {}), route });
            e.ride_plan = plan; await loadEvents(true).catch(() => {}); closeSheet();
            if (!plan?.route) toast("The route couldn't be saved yet (server update pending)", true); else toast('Saved: riders follow this route');
            if (location.hash === '#events/' + e.id) render();
        });
        body.querySelector('[data-x=clear]')?.addEventListener('click', ev => busy(ev.currentTarget, async () => {
            const plan = await api.eventRidePlan(e.id, { dest: p.dest, ...(p.link ? { link: p.link } : {}) });
            e.ride_plan = plan; await loadEvents(true).catch(() => {}); closeSheet(); toast('Google will pick the route');
            if (location.hash === '#events/' + e.id) render();
        }));
    });
}
/* "Or enter a Google Maps link" (Bodhi, 7 Dec 2026): in Ride to, an event's destination and the route's start point.
   A Google Maps link (long or maps.app.goo.gl short: the Play build follows those), a WhatsApp location or "22.57, 88.36";
   the place's name can be fixed before it's used. A link pasted into a search box goes here too (no Google search spent). */
const isLinkish = t => /^(https?:\/\/|geo:)|goo\.gl\/|share\.google\/|google\.[a-z.]+\/maps/i.test(t) || /^-?\d{1,2}\.\d{3,}\s*,\s*\+?-?\d{1,3}\.\d{3,}$/.test(t);
const linkBox = (canSearch = true) => `<p class="st-title">${canSearch ? 'Or enter' : 'Enter'} a Google Maps link</p>
        <div class="rp-paste"><input class="rp-link" type="text" inputmode="url" autocomplete="off" placeholder="Google Maps link, WhatsApp location or 22.57, 88.36" aria-label="Google Maps link or location"><button type="button" class="btn sm" data-x="use">Use</button></div>
        <div class="rp-gotbox"></div>`;
function bindLinkBox(body, done) {
    const got = body.querySelector('.rp-gotbox'), link = body.querySelector('.rp-link'), useB = body.querySelector('[data-x=use]');
    const confirmPlace = p => {   /* a place from a link: the name can be fixed before it's used */
        got.innerHTML = `<div class="rp-got"><label class="small muted">Name<input id="rp-name" maxlength="80" value="${esc(p.name && p.name !== 'Shared place' ? p.name : '')}" placeholder="e.g. Netarhat"></label>
            <p class="small muted">${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}${rtDist(p) ? ' · ' + esc(rtDist(p)) + ' away' : ''}</p><button type="button" class="btn block" data-x="ok">Use this place</button></div>`;
        const nm = got.querySelector('#rp-name');
        got.querySelector('[data-x=ok]').onclick = () => { const n = nm.value.trim(); if (!n) { nm.focus(); return toast('Give the place a name', true); } done({ ...p, name: n }); };
        if (!nm.value) nm.focus();
        got.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const use = text => busy(useB, async () => {
        text = (text ?? link.value).trim(); if (!text) { link.focus(); return; }
        link.value = text;
        let r = null;
        if (navHas('navParse')) { try { r = await RT().navParse({ text }); } catch { r = null; } }
        if (!r || r.lat == null) r = planParse(text) || r;
        if (r?.lat != null) return confirmPlace(r);
        if (r?.q && navHas('placeSearch') && await rtPass()) {
            try { const p = await RT().placeFind({ q: r.q, token: rto.token, ...rtHere() }); rto.token = null; if (p?.lat != null) return confirmPlace({ ...p, name: r.name || p.name }); } catch { rto.token = null; }
        }
        got.innerHTML = `<p class="small muted rt-msg">${/goo\.gl|share\.google/i.test(text) && !navHas('navParse') ? 'Short links work in the RWB app from Google Play. Here, open the link and copy the long one, or type the place as 22.57, 88.36.' : "Couldn't find a place in that. Try a Google Maps link or 22.57, 88.36."}</p>`;
    });
    useB.onclick = () => use();
    link.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); use(); } });
    link.addEventListener('paste', () => setTimeout(() => use(), 60));   /* pasting is enough: no need to tap Use */
    return { use };
}
/* find one place: search (Play build: Google Places, file 115 passes) or enter a Google Maps link / WhatsApp location / "lat, lng" */
function planFind(title, done, back, remove = null) {
    const canSearch = navHas('placeSearch');
    rto.q = ''; rto.seq++;
    openSheet(title, `${canSearch ? `<div class="rt-search"><span class="rt-ic">${RT_ICON}</span><input id="rp-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search a place, town or address" aria-label="Search a place"></div><div id="rp-res" class="rt-list" aria-live="polite"></div>` : ''}
        ${linkBox(canSearch)}
        ${remove ? '<button type="button" class="btn ghost block" data-x="rm" style="margin-top:14px">Remove</button>' : ''}`, body => {
        body.querySelector('[data-x=rm]')?.addEventListener('click', remove);
        const box = bindLinkBox(body, done);
        if (!canSearch) return;
        const q = body.querySelector('#rp-q'), res = body.querySelector('#rp-res'); let list = [];
        const draw = msg => { res.innerHTML = msg ? `<p class="small muted rt-msg">${esc(msg)}</p>` : list.map((p, i) => `<button type="button" class="rt-row" data-p="${i}"><span class="rt-ic">${PIN_ICON}</span><span class="rt-tx"><b>${esc(p.name)}</b><small>${esc([p.m != null ? distTxt(p.m) : '', p.addr].filter(Boolean).join(' · '))}</small></span></button>`).join(''); };
        const run = async again => {
            const text = q.value.trim(), my = ++rto.seq;
            if (isLinkish(text)) { list = []; draw(''); box.use(text); return; }   /* a link typed in the search box: no Google search */
            if (text.length < 3) { list = []; draw(''); return; }
            res.innerHTML = SKEL(2);
            if (!await rtPass()) { if (my === rto.seq) draw(NAV_WHY[rto.why] || "Search isn't working right now. Paste a map link instead."); return; }
            try { const r = await RT().placeSearch({ q: text, token: rto.token, ...rtHere() }); if (my !== rto.seq) return; list = r?.list || []; draw(list.length ? '' : 'No places found. Try another name.'); }
            catch (er) { if (my !== rto.seq) return; if (er?.code === 'limit' && !again) { rto.token = null; return run(true); } draw((NAV_WHY[er?.code] || "Search isn't working right now.") + (isAdmin() && er?.message ? ` (${er.message})` : '')); }
        };
        q.addEventListener('input', () => { clearTimeout(rto.timer); rto.timer = setTimeout(run, 450); });
        q.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(rto.timer); run(); } });
        res.addEventListener('click', async ev => {
            const b = ev.target.closest('[data-p]'); if (!b) return; const p = list[+b.dataset.p]; if (!p) return;
            b.classList.add('busy');
            try { const place = await RT().placePick({ placeId: p.placeId, name: p.name, addr: p.addr || '', token: rto.token }); rto.token = null; done(place); }
            catch (er) { b.classList.remove('busy'); rto.token = null; toast(NAV_WHY[er?.code] || "Couldn't open that place. Try again", true); }
        });
        setTimeout(() => q.focus(), 60);
    });
}
/* Track map: a flag where each RWB event ride on now is going (someone riding it / I'm Going), or the picked event's */
function drawPlans(d) {
    const L = trk.L, map = trk.map; if (!map || (!L && !trk.nmap)) return;
    const live = (state.evd?.events || []).filter(e => planOf(e) && eventsNow().includes(e));
    const riding = new Set((d.riders || []).map(r => r.event_id).filter(Boolean));
    const show = trk.filter ? live.filter(e => e.id === trk.filter) : live.filter(e => riding.has(e.id) || state.evd?.mine?.[e.id]);
    const sig = JSON.stringify(show.map(e => [e.id, e.ride_plan.at]));
    if (sig === trk.planSig) return;
    trk.planSig = sig;
    if (trk.nmap) return void pmPlans(show);
    if (trk.plans) { map.removeLayer(trk.plans); trk.plans = null; }
    if (!show.length) return;
    const g = trk.plans = L.layerGroup().addTo(map);
    show.forEach(e => { const p = planOf(e).dest;
        L.marker([p.lat, p.lng], { zIndexOffset: 200, keyboard: false, icon: L.divIcon({ className: 'rp-pin-wrap', iconSize: [28, 28], iconAnchor: [14, 14], html: `<span class="rp-pin end">${FLAG_ICON}</span>` }) })
            .bindTooltip(`${esc(p.name)} · ${esc(e.title)}`, { direction: 'top', offset: [0, -12] }).addTo(g); });
}

/* ---------- Google's map on the phone's Track screen (Android Auto Part 4, Dec 2026; Play build with RwbTrack.pmap) ----------
   The Android app draws a real Google map (free on phones; PhoneMap.java) BEHIND this page and the page leaves the Track
   map box see-through (html.nmap), so every button, sheet and list stays the web app's own. We tell the app where the
   box is and which parts of it are our buttons ("holes": taps there stay on the page, everything else drives the map),
   and send the pins as pictures drawn here (same look as before; each look once). Rider data is what Track already
   loads (no new egress). Leaflet stays for browsers, older builds, any map error, the "Classic map" choice and playback.
   trk.map is then a small stand-in (pmFacade) with the few Leaflet calls the Track code uses. */
const PM_KEY = 'rwb-gmap-style';   /* map | terrain | satellite | classic (= the old Leaflet map) */
const PM_STYLES = [['map', 'Map', 'Google Maps, dark at night'], ['terrain', 'Terrain', 'Hills, valleys and roads'], ['satellite', 'Satellite', 'Real photos with road names']];
const pm = { on: false, ready: false, failed: false, heard: false, sent: new Set(), img: new Map(), av: new Map(), zoom: 11, seq: 0, sig: '', raf: 0, obs: [], dot: null, log: [] };
const pmDemo = () => { try { return !NATIVE && localStorage.getItem('rwb-demo-gmap') === '1'; } catch { return false; } };   /* browser check of the page side */
const pmPick = () => { try { return localStorage.getItem(PM_KEY) || 'map'; } catch { return 'map'; } };
const pmStyle = () => (PM_STYLES.some(x => x[0] === pmPick()) ? pmPick() : 'map');
const pmCan = () => pmDemo() || (NATIVE && navHas('pmap'));
const pmWant = () => pmCan() && pmPick() !== 'classic' && !pm.failed;
function PMAP(op, o = {}) {
    if (pmDemo()) { window.__pm = pm; pm.log.push([op, o]); if (pm.log.length > 300) pm.log.shift(); if (op === 'show') setTimeout(() => pmEvent({ ev: 'ready' }), 30); return Promise.resolve({}); }
    return RwbTrack().pmap({ op, ...o });
}
/* the page's background colour as #rrggbb (the app paints it around the map) */
function pmBg() {
    try { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim() || '#0b0908'; return /^#[0-9a-f]{6}$/i.test(c.fillStyle) ? c.fillStyle : '#0b0908'; }
    catch { return '#0b0908'; }
}
function pmEvent(e) {
    if (!e || !trk.nmap) return;
    if (e.ev === 'ready') { pm.ready = true; pmSync(); }
    else if (e.ev === 'tap' && /^[rs]\d+$/.test(e.k || '')) openRider(e.k);
    else if (e.ev === 'drag') { if (trk.follow) trkFollow(null); }
    else if (e.ev === 'cam' && e.zoom > 0) pm.zoom = e.zoom;
    else if (e.ev === 'need') { (e.keys || []).forEach(k => pm.sent.delete(k)); trk.planSig = ''; if (trk.data) { drawMarkers(trk.data.riders, trk.data.sos); drawPlans(trk.data); } }
}
const pmLL = ll => (Array.isArray(ll) ? { lat: ll[0], lng: ll[1] } : { lat: ll.lat, lng: ll.lng });
const pmQuiet = p => p.catch(() => {});
function pmFacade() {
    return { nmap: true, getZoom: () => pm.zoom,
        setView(ll, z, o) { if (z != null) pm.zoom = z; pmQuiet(PMAP('cam', { kind: 'set', ...pmLL(ll), zoom: z ?? null, anim: !!pm.ready && o?.animate !== false })); return this; },
        panTo(ll) { pmQuiet(PMAP('cam', { kind: 'pan', ...pmLL(ll) })); return this; },
        zoomIn() { pmQuiet(PMAP('cam', { kind: 'zin' })); return this; }, zoomOut() { pmQuiet(PMAP('cam', { kind: 'zout' })); return this; },
        fitBounds(pts, o) { pmQuiet(PMAP('cam', { kind: 'fit', pts: pts.map(p => (Array.isArray(p) ? p : [p.lat, p.lng])), max: o?.maxZoom ?? 18, anim: !!o?.animate })); return this; },
        invalidateSize() { pmSync(); return this; }, getContainer: () => $('#trk-map') || document.createElement('div'), removeLayer() { return this; }, on() { return this; } };
}
async function pmStart() {
    if (!pm.heard && !pmDemo()) { pm.heard = true; try { await RwbTrack().addListener('pmap', pmEvent); } catch { /* events are a nicety */ } }
    document.documentElement.classList.add('nmap');
    pm.sent.clear(); pm.sig = ''; pm.dot = null; pm.zoom = 11; pm.ready = pm.on && pm.ready;
    trk.nmap = true;   /* before 'show': its ready event can come back at once */
    await PMAP('show', { bg: pmBg(), style: pmStyle(), dark: darkMode(), lat: 22.5726, lng: 88.3639, zoom: 11 });
    pm.on = true;
    if (!trk.nmap || !location.hash.startsWith('#track') || !$('#trk-map')) { pmStop(); return; }   /* the rider moved on meanwhile */
    trk.map = pmFacade();
    pmWatch(); pmSync(); setTimeout(pmSync, 260); setTimeout(pmSync, 700);
}
function pmStop() {
    const was = pm.on || document.documentElement.classList.contains('nmap');
    pm.on = false; pm.ready = false; trk.nmap = false;
    pm.obs.forEach(f => f()); pm.obs = [];
    document.documentElement.classList.remove('nmap');
    if (was) pmQuiet(PMAP('hide'));
}
/* the page tells the app where the map box is and which bits of it are our buttons; again whenever any of that changes */
function pmWatch() {
    pm.obs.forEach(f => f()); pm.obs = [];
    const box = $('#trk-box'); if (!box) return;
    const on = () => pmSync(), root = document.documentElement, chips = $('#trk-chips');
    const ro = new ResizeObserver(on); ro.observe(box); ro.observe(document.body);
    const mo = new MutationObserver(on);
    mo.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    mo.observe(document.body, { childList: true });                              /* overlays, the full-screen box */
    mo.observe(sheet, { attributes: true, attributeFilter: ['open'] });
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });          /* nav-wait, gd-locked */
    chips?.addEventListener('scroll', on, { passive: true }); addEventListener('resize', on);
    app.addEventListener('animationend', on); app.addEventListener('transitionend', on);
    pm.obs.push(() => { ro.disconnect(); mo.disconnect(); chips?.removeEventListener('scroll', on); removeEventListener('resize', on); app.removeEventListener('animationend', on); app.removeEventListener('transitionend', on); });
}
function pmSync() {
    if (!trk.nmap || pm.raf) return;
    pm.raf = requestAnimationFrame(() => {
        pm.raf = 0;
        const el = $('#trk-map'), box = $('#trk-box'); if (!trk.nmap || !el || !box) return;
        const r = el.getBoundingClientRect(), fixed = box.classList.contains('full'), strip = $('#trk-chips')?.getBoundingClientRect();
        const n = v => Math.round(v * 10) / 10;
        const holes = [...box.querySelectorAll('.tc, .tf, .trk-follow, .trk-signal')].filter(e => !e.closest('[hidden]') && e.getClientRects().length).map(e => {
            const q = e.getBoundingClientRect(); let x1 = q.left, x2 = q.right;
            if (strip && e.classList.contains('tc')) { x1 = Math.max(x1, strip.left); x2 = Math.min(x2, strip.right); }
            return [n(x1 - r.left), n(q.top - r.top), n(x2 - x1), n(q.height)]; }).filter(q => q[2] > 0 && q[3] > 0);
        const hud = $('#trk-hud'), pb = hud && !hud.hidden ? Math.max(0, Math.round(r.bottom - hud.getBoundingClientRect().top + 2)) : 0;
        const block = !!(sheet.open || gdLayer || document.querySelector('dialog[open]') || document.documentElement.classList.contains('nav-wait'));
        const o = { x: n(r.left + (fixed ? 0 : scrollX)), y: n(r.top + (fixed ? 0 : scrollY)), w: n(r.width), h: n(r.height), fixed, holes, block, pb };
        const sig = JSON.stringify(o); if (sig === pm.sig) return;
        pm.sig = sig; pmQuiet(PMAP('rect', o));
    });
}
/* ---- the pins, drawn here as pictures (the old map's look) ---- */
const PM_W = 100, PM_H = 76, PM_CY = 32;
function pmAvatar(url) {
    if (!url) return Promise.resolve(null);
    if (!pm.av.has(url)) pm.av.set(url, new Promise(ok => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); setTimeout(() => ok(null), 6000); i.src = url; }));
    return pm.av.get(url);
}
function pmCache(key, make) {
    if (pm.img.has(key)) return pm.img.get(key);
    const p = make().catch(() => null); pm.img.set(key, p);
    if (pm.img.size > 300) pm.img.delete(pm.img.keys().next().value);
    return p;
}
const PM_RING = { move: '#22c55e', stop: '#f59e0b', stale: '#9ca3af', sos: '#dc2626' };
function pmPinImg(look) {
    return pmCache(JSON.stringify(look), async () => {
        const s = Math.min(3, Math.max(1, Math.round(devicePixelRatio || 2))), cv = document.createElement('canvas');
        cv.width = PM_W * s; cv.height = PM_H * s;
        const c = cv.getContext('2d'); c.scale(s, s);
        const cx = PM_W / 2, cy = PM_CY, ring = look.me && look.k !== 'sos' ? (getComputedStyle(document.documentElement).getPropertyValue('--orange').trim() || '#e8662e') : PM_RING[look.k] || PM_RING.stop;
        const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
        if (look.dim) c.globalAlpha = 0.45;
        if (look.hdg != null) {   /* the direction arrow round the face */
            c.save(); c.translate(cx, cy); c.rotate(look.hdg * Math.PI / 180); c.fillStyle = look.me ? ring : '#22c55e';
            c.beginPath(); c.moveTo(0, -30); c.lineTo(-6, -21); c.lineTo(6, -21); c.closePath(); c.fill(); c.restore();
        }
        c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 6; c.shadowOffsetY = 3;
        c.beginPath(); c.arc(cx, cy, 20, 0, 7); c.fillStyle = '#1f1d1b'; c.fill(); c.restore();
        const img = await pmAvatar(look.av);
        c.save(); c.beginPath(); c.arc(cx, cy, 17.5, 0, 7); c.clip();
        if (img) { if (look.k === 'stale') c.filter = 'grayscale(.7)'; const w = img.naturalWidth || 1, h = img.naturalHeight || 1, k = 35 / Math.min(w, h); c.drawImage(img, cx - w * k / 2, cy - h * k / 2, w * k, h * k); c.filter = 'none'; }
        else { c.fillStyle = '#fff'; c.font = `700 12px ${font}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(look.ini || '?', cx, cy + 0.5); }
        c.restore();
        c.beginPath(); c.arc(cx, cy, 18.5, 0, 7); c.lineWidth = 3; c.strokeStyle = ring; c.stroke();
        /* the name (and km/h) under the face */
        c.font = `700 9.5px ${font}`;
        let name = look.name || ''; const room = look.kmh != null ? 62 : 84;
        while (name.length > 1 && c.measureText(name).width > room) name = name.slice(0, -2) + '…';
        const tw = c.measureText(name).width; c.font = `800 9px ${font}`;
        const sw = look.kmh != null ? c.measureText(String(look.kmh)).width + 6 : 0, w = tw + (sw ? sw + 4 : 0) + 12, x = cx - w / 2, y = cy + 23;
        c.save(); c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = 4; c.shadowOffsetY = 1.5; c.fillStyle = '#fff';
        c.beginPath(); c.roundRect ? c.roundRect(x, y, w, 15, 6) : c.rect(x, y, w, 15); c.fill(); c.restore();
        c.fillStyle = '#111'; c.font = `700 9.5px ${font}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(name, x + 6, y + 8);
        if (sw) { const bx = x + 6 + tw + 4; c.fillStyle = '#16a34a'; c.beginPath(); c.roundRect ? c.roundRect(bx, y + 2.5, sw, 10, 3) : c.rect(bx, y + 2.5, sw, 10); c.fill();
            c.fillStyle = '#fff'; c.font = `800 9px ${font}`; c.fillText(String(look.kmh), bx + 3, y + 8); }
        try { return cv.toDataURL('image/png'); }
        catch { return look.av ? pmPinImg({ ...look, av: '' }) : null; }   /* a face picture that can't be copied: initials instead */
    });
}
function pmFlagImg() {
    return pmCache('flag', async () => {
        const s = Math.min(3, Math.max(1, Math.round(devicePixelRatio || 2))), cv = document.createElement('canvas'); cv.width = cv.height = 32 * s;
        const c = cv.getContext('2d'); c.scale(s, s);
        c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 6; c.shadowOffsetY = 2; c.beginPath(); c.arc(16, 16, 13, 0, 7); c.fillStyle = '#e53935'; c.fill(); c.restore();
        c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke();
        c.save(); c.translate(8, 8); c.scale(16 / 24, 16 / 24); c.lineWidth = 2.6; c.lineCap = c.lineJoin = 'round'; c.stroke(new Path2D('M5 21V4M5 4h11l-2 4 2 4H5')); c.restore();
        return cv.toDataURL('image/png');
    });
}
async function pmPins(riders, sos) {
    const my = ++pm.seq, f = trk.filter;
    const items = await Promise.all([...sos.map(r => [r, true]), ...riders.map(r => [r, false])].map(async ([r, isSos]) => {
        const st = isSos ? { k: 'sos' } : rState(r), own = !isSos && r.me && trk.vfix;
        const look = { k: st.k, me: !!r.me, dim: !!(!isSos && f && r.event_id !== f && !r.me), name: isSos ? 'SOS' : rName(r), kmh: st.k === 'move' && !isFam() ? st.kmh : null,
            hdg: st.k === 'move' && r.hdg != null ? (Math.round(r.hdg / 10) * 10) % 360 : null, ini: initials({ full_name: r.name }), av: r.avatar || '' };
        const it = { k: (isSos ? 's' : 'r') + r.id, lat: own ? trk.vfix.lat : r.lat, lng: own ? trk.vfix.lng : r.lng, key: JSON.stringify(look), ax: 0.5, ay: PM_CY / PM_H,
            z: isSos ? 1000 : r.me ? 500 : f && r.event_id === f ? 300 : 0, glide: !isSos && !own, spd: r.spd ?? -1, hdg: r.hdg ?? null, at: Date.parse(r.at) || Date.now(), mv: st.k === 'move' };
        if (!pm.sent.has(it.key)) { const icon = await pmPinImg(look); if (icon) it.icon = icon; }
        return it;
    }));
    if (my !== pm.seq || !trk.nmap) return;
    const fresh = items.filter(it => it.icon).map(it => it.key); fresh.forEach(k => pm.sent.add(k));
    PMAP('pins', { group: 'r', list: items }).catch(() => fresh.forEach(k => pm.sent.delete(k)));
}
function pmMe() {
    const p = trk.vfix, mine = trk.data?.riders.find(r => r.me), dot = !(mine && p);   /* sharing: your own pin follows the phone instead of the blue dot */
    if (pm.dot !== dot) { pm.dot = dot; pmQuiet(PMAP('opts', { dot })); }
    if (mine && p) pmQuiet(PMAP('move', { k: 'r' + mine.id, lat: p.lat, lng: p.lng }));
}
async function pmPlans(show) {
    const icon = pm.sent.has('flag') ? null : await pmFlagImg();
    const list = show.map(e => { const p = planOf(e).dest; return { k: 'p' + e.id, lat: p.lat, lng: p.lng, key: 'flag', ax: 0.5, ay: 0.5, z: 200, tap: false, title: `${p.name} · ${e.title}`, ...(icon ? { icon } : {}) }; });
    if (!trk.nmap) return;
    if (icon) pm.sent.add('flag');
    PMAP('pins', { group: 'p', list }).catch(() => { pm.sent.delete('flag'); trk.planSig = ''; });
}
/* a page reload inside the app (new version) never leaves the map behind */
setTimeout(() => { if (NATIVE && navHas('pmap')) pmQuiet(PMAP('hide')); }, 0);

/* =================== RWB FAM: up to 3 family members per RWB member =================== */
/* A member shares an invite (link + code). Family members sign in with any Google account and get a simple, read-only RWB App:
   their rider's odometer and live location (when shared on Track), RWB events, admin announcements, members and the VRN check.
   They can turn RWB FAM off at any time (nothing is shown then) and alert the admins if they were added without their consent. */
const FAM_MAX = 3;
const isFam = () => state.me?.role === 'fam';
const famOn = () => isFam() && state.fam?.approved !== false && state.fam?.active !== false;
const FAM_ROUTES = ['home', 'track', 'events', 'me', 'news', 'crew', 'members', 'videos', 'guides', 'gallery'];
const FAM_CODE_KEY = 'rwb-fam-code';
const FAM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ac" d="M12 21.2s-2.6-1.6-2.6-3.3a1.4 1.4 0 0 1 2.6-.7 1.4 1.4 0 0 1 2.6.7c0 1.7-2.6 3.3-2.6 3.3z"/><circle cx="8" cy="7.5" r="2.6"/><circle cx="16.5" cy="8.5" r="2.1"/><path d="M3.5 19c.4-3.4 2.2-5.6 4.5-5.6s4.1 2.2 4.5 5.6M13.4 14.6c.8-.9 1.8-1.4 3.1-1.4 2 0 3.5 1.7 3.9 4.6"/><path d="M12 21.2s-2.6-1.6-2.6-3.3a1.4 1.4 0 0 1 2.6-.7 1.4 1.4 0 0 1 2.6.7c0 1.7-2.6 3.3-2.6 3.3z"/></svg>';
const famCodeNorm = c => { const t = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return t ? 'RWB-' + t.replace(/^RWB/, '').slice(0, 8) : ''; };
const famCodeSaved = () => { try { return localStorage.getItem(FAM_CODE_KEY) || ''; } catch { return ''; } };
const famLink = code => `https://roninwb.in/fam/?c=${encodeURIComponent(code)}${playOnly() ? '&p=1' : ''}`;
/* roninwb.in/app/?fam=RWB-XXXX (from the invite page): remember the code until the person signs in */
(() => { try { const u = new URL(location.href), c = u.searchParams.get('fam'); if (!c) return;
    localStorage.setItem(FAM_CODE_KEY, famCodeNorm(c)); u.searchParams.delete('fam'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch { /* ignore */ } })();

/* signed in, not a member, but in someone's RWB FAM */
async function bootFam(f) {
    state.fam = f;
    state.me = { role: 'fam', full_name: f.full_name, phone: f.phone, address: f.address, email: f.email, avatar_url: null, notify: {} };
    document.body.dataset.fam = famOn() ? '1' : 'off';
    try { localStorage.removeItem(FAM_CODE_KEY); } catch { /* ignore */ }
    if (famOn()) await load.news(true); else state.news = [];
    await render();
    if (!trk.resumed) { trk.resumed = true; if (NATIVE) nativePushOn(false).catch(() => {}); else setTimeout(appPromo, 1500); }
}
async function famReload() { state.fam = await api.famMe(); state.news = null; state.evd = null; state.board = null; state.dir = null; await bootFam(state.fam); }
function famView(name) {
    if (name === 'me') return viewFamMe;
    if (!famOn()) return viewFamOff;
    return name === 'home' ? viewFamHome : ROUTES[name];
}

/* ---------- joining with an invite code ---------- */
function famJoinScreen(sess, code = famCodeSaved()) {
    tabbar.hidden = true; document.body.dataset.route = 'gate';
    app.innerHTML = `${demoBar()}<section class="signin fam-join"><img src="icons/app-icon-256.webp" alt="">
        <div><h1>Join RWB FAM</h1><p class="lead">An RWB member invited you to their family circle in the RWB App.</p></div>
        <form class="card na-card" id="fj" novalidate>
            <label>Invite code<input name="code" autocapitalize="characters" autocomplete="off" placeholder="RWB-XXXX" value="${esc(code)}" required></label>
            <p class="small fam-who" id="fj-who" hidden></p>
            <label>Your name<input name="name" autocomplete="name" maxlength="80" value="${esc(sess.name || '')}" required></label>
            <label>Mobile number <span class="muted small">(optional)</span><input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="98300 11111"></label>
            <label>Address <span class="muted small">(optional)</span><textarea name="address" rows="2" maxlength="300" placeholder="Area, city"></textarea></label>
            <div class="fam-remember"><b>🔑 Remember this Google account</b><span>${esc(sess.email)}</span><span class="small muted">You'll sign in with it every time. If you forget it, only the RWB member who invited you can help.</span></div>
            <label class="check-row"><input type="checkbox" name="agree"><span>I have read and agree to the <button type="button" class="linkish" data-x="tnc">RWB Terms &amp; Conditions</button> and <a href="../privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>
            <button class="btn block" data-x="join">Join RWB FAM</button>
        </form>
        <button class="btn ghost block" data-x="out">Use a different Google account</button></section>`;
    const f = $('#fj'), who = $('#fj-who');
    const look = async () => { const c = famCodeNorm(f.code.value); if (c.length < 8) { who.hidden = true; return; }
        const r = await api.famInviteInfo(c).catch(() => null); who.hidden = false;
        who.innerHTML = !r ? '<span class="warn">That code isn\'t valid. Check it with the person who invited you.</span>' : r.left > 0 ? `✓ Invited by <b>${esc(r.name)}</b>` : `<span class="warn">${esc(r.name)}'s RWB FAM is full (3 of 3).</span>`; };
    f.code.addEventListener('change', look); f.code.addEventListener('blur', look); if (code) look();
    app.querySelector('[data-x=tnc]').onclick = () => openSheet('RWB Terms & Conditions', tncDoc());
    app.querySelector('[data-x=out]').onclick = () => api.signOut();
    f.onsubmit = e => {
        e.preventDefault(); const c = famCodeNorm(f.code.value), ph = f.phone.value.replace(/\D/g, '').slice(-10);
        if (c.length < 8) return toast('Enter the invite code, e.g. RWB-K7Q2', true);
        if (f.name.value.trim().length < 2) return toast('Please enter your name', true);
        if (f.phone.value.trim() && ph.length !== 10) return toast('Enter a 10-digit mobile number, or leave it empty', true);
        if (!f.agree.checked) return toast('Please agree to the Terms & Conditions and Privacy Policy', true);
        busy(f.querySelector('[data-x=join]'), async () => { await api.famJoin(c, f.name.value.trim(), ph, f.address.value.trim(), true); toast('Welcome to RWB FAM 🧡'); boot(); });
    };
}

/* ---------- FAM: Home ---------- */
/* RWB FAM Home (Nov 28 2026, family feedback): only the rider and four big buttons. Updates, VRN check,
   guides and the website are in the menu behind the RWB logo (famMenu); events, gallery and Warriorboards are in the bottom bar. */
const FAM_MENU_ICO = '<svg viewBox="0 0 24 24"><path d="M5 8h14M5 12h14M5 16h14"/></svg>';
async function viewFamHome() {
    const f = state.fam, m = f.member || {}, first = firstName(m), ph = String(m.phone || '').replace(/\D/g, '').slice(-10);
    firstNotifAsk();
    let pushAsk = false; try { pushAsk = NATIVE ? !localStorage.getItem(FCM_KEY) && !localStorage.getItem('rwb-push-dismissed') : pushSupported() && Notification.permission === 'default' && !localStorage.getItem('rwb-push-dismissed'); } catch { /* ignore */ }
    const I = { pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/></svg>',
        msg: '<svg viewBox="0 0 24 24"><path d="M4.5 19.5l1.2-3.6A8 8 0 1 1 8.6 18.6z"/><path d="M9 10.5h6M9 13.5h4"/></svg>',
        call: '<svg viewBox="0 0 24 24"><path d="M6.6 3.8h2.6l1.4 4.1-1.9 1.3a11 11 0 0 0 6.1 6.1l1.3-1.9 4.1 1.4v2.6a2 2 0 0 1-2.1 2A16.5 16.5 0 0 1 4.6 5.9a2 2 0 0 1 2-2.1z"/></svg>',
        team: '<svg viewBox="0 0 24 24"><path d="M12 3.5l7 2.6v5.2c0 4.4-3 8-7 9.2-4-1.2-7-4.8-7-9.2V6.1z"/><path d="M9.2 12l2 2 3.6-3.8"/></svg>' };
    app.innerHTML = top(`Hi, ${firstName(state.me)}`) + `
        <section class="card fam-rider fam-rider2">
            <div class="row">${face(m, 'avatar lg')}<span class="grow"><span class="small muted">Your RWB rider</span><b>${esc(m.full_name ? firstName(m) : 'RWB member')}</b>
                <span class="small muted">${esc(m.bike || 'Motorcycle')}${m.odo ? ` · ${Number(m.odo).toLocaleString('en-IN')} km` : ''}</span></span></div>
        </section>
        ${pushAsk ? `<div class="banner"><span class="b-ico">${ICON.bell}</span><span class="grow">Get important RWB announcements as notifications</span><button class="btn sm" data-act="push-on">Turn on</button><button class="icon-btn" data-act="push-later" aria-label="Not now">✕</button></div>` : ''}
        <nav class="fam-acts" aria-label="Your rider">
            <a class="fam-act main" href="#track"><span>${I.pin}</span><b>Track ${esc(first)}</b></a>
            ${ph ? `<a class="fam-act" href="${waTo(ph)}" target="_blank" rel="noopener"><span>${I.msg}</span><b>Message ${esc(first)}</b></a>
            <a class="fam-act" href="tel:+91${ph}"><span>${I.call}</span><b>Call ${esc(first)}</b></a>` : ''}
            <button type="button" class="fam-act wide" data-act="fam-team"><span>${I.team}</span><b>Call RWB Coordinator</b></button>
        </nav>`;
    actions = {
        'fam-team': () => famTeamSheet(),
        'push-on': b => busy(b, async () => { await enablePush(); toast('Notifications are on'); render(); }),
        'push-later': () => { try { localStorage.setItem('rwb-push-dismissed', '1'); } catch { /* ignore */ } render(); }
    };
}
/* the RWB team a family member can call: admins and coordinators (file 100: fam_team) */
/* the RWB team's numbers (coordinators first): RWB FAM's "Call RWB Coordinator" and the Track map's phone button */
const famTeamSheet = () => teamSheet();
async function teamSheet() {
    const list = await api.famTeam().catch(() => api.joinHelpAdmins().then(l => l.map(a => ({ ...a, role: 'admin' }))).catch(() => []));
    const f = state.fam || {}, rider = f.member?.full_name ? realFirst(f.member) : 'an RWB rider';
    const hi = a => isFam() ? `Hi ${a.first_name}, I'm ${f.full_name || 'family of an RWB rider'}, ${rider}'s family (RWB FAM). `
        : `Hi ${a.first_name}, it's ${state.me ? realFirst(state.me) : 'an RWB rider'} from RWB. `;
    const role = r => r === 'coordinator' ? 'RWB Coordinator' : 'RWB Admin';
    /* members (Bodhi, 3 Dec 2026): riders on my RWB event first (file 120 gives their numbers), then admins, then coordinators;
       RWB FAM keep coordinators first ("Call RWB Coordinator") */
    if (!isFam()) list.sort((a, b) => (a.role === 'coordinator') - (b.role === 'coordinator'));
    const myEv = !isFam() && (trk.data?.riders || []).find(r => r.me)?.event;
    const mates = myEv ? (trk.data.riders || []).filter(r => !r.me && r.event === myEv && r.phone).sort((a, b) => rName(a).localeCompare(rName(b))) : [];
    const seen = new Set(mates.map(r => ph10(r.phone)));
    const team = list.filter(a => !seen.has(ph10(a.phone)));
    const mateRows = mates.map(r => `<div class="bike-row"><span class="g-ico">🏍️</span><span class="grow"><b>${esc(rName(r))}</b><span class="small muted">On your ride · ${esc(myEv)}</span></span>
            <a class="btn sm wa" href="${waTo(r.phone)}" target="_blank" rel="noopener">WhatsApp</a><a class="btn sm" href="tel:+91${esc(String(r.phone).slice(-10))}">Call</a></div>`).join('');
    openSheet(mates.length ? 'Call riders and RWB' : 'Call or WhatsApp RWB', `<div class="group fam-team"><div class="bike-row"><span class="g-ico">🚨</span><span class="grow"><b>Emergency 112</b><span class="small muted">Police, ambulance, fire</span></span><a class="btn sm danger-fill" href="tel:112">Call</a></div>${mateRows}${team.length ? team.map(a => `<div class="bike-row"><span class="g-ico">🛡️</span><span class="grow"><b>${esc(a.first_name)}</b><span class="small muted">${role(a.role)}</span></span>
            <a class="btn sm wa" href="${waTo(a.phone, hi(a))}" target="_blank" rel="noopener">WhatsApp</a><a class="btn sm" href="tel:+91${esc(String(a.phone).slice(-10))}">Call</a></div>`).join('') : mates.length ? '' : '<p class="small muted" style="padding:12px">Could not load the RWB team right now.</p>'}</div>`);
}
/* everything else for RWB FAM: tap the RWB logo */
function famMenu() {
    const row = (href, ico, t, sub) => `<a href="${href}" data-x="go"><span class="g-ico">${ico}</span><span class="grow"><b>${t}</b><span class="small muted">${sub}</span></span>${ICON.chev}</a>`;
    openSheet('RWB', `<div class="group fam-menu">
        ${row('#news', '📣', 'Important updates', 'News from the RWB team')}
        <a href="#" data-x="vrn"><span class="g-ico">🔎</span><span class="grow"><b>VRN check</b><span class="small muted">Is this rider in RWB?</span></span>${ICON.chev}</a>
        ${row('#guides', HELP_ICON, 'Guides', 'How to use the app')}
        <a href="https://roninwb.in" target="_blank" rel="noopener"><span class="g-ico">${ICON.globe}</span><span class="grow"><b>roninwb.in</b><span class="small muted">The RWB website</span></span>${ICON.out}</a>
        </div>`, body => {
        body.querySelectorAll('[data-x=go]').forEach(a => a.onclick = () => closeSheet());
        body.querySelector('[data-x=vrn]').onclick = e => { e.preventDefault(); openSheet('VRN check', vrnCheckCard(), () => bindVrnCheck()); };
    });
}
/* FAM turned off: nothing is shown */
function viewFamOff() {
    const gone = state.fam?.active === false;
    app.innerHTML = top('RWB') + `<div class="card empty fam-off"><span class="fam-off-ico">${FAM_ICON}</span>
        <b>${gone ? 'RWB FAM is paused' : 'RWB FAM is turned off'}</b>${gone ? 'The RWB member who invited you is no longer active in RWB, so nothing is shared with you right now.' : 'You turned off RWB FAM, so you can\'t see any rider, location or event. Turn it back on any time in Me → RWB FAM.'}
        <p style="margin-top:14px"><a class="btn sm" href="#me">Open Me</a></p></div>`;
    actions = {};
}

/* ---------- FAM: Me ---------- */
function viewFamMe() {
    const f = state.fam, m = f.member || {}, theme = getTheme();
    const row = (k, v) => `<div><span class="muted">${k}</span><span class="rt">${esc(v || '–')}</span></div>`;
    app.innerHTML = top('Me') + `
        <section class="profile">${face(state.me, 'avatar xl')}
            <div class="grow"><h2>${esc(f.full_name)}</h2><p class="muted">RWB FAM</p></div>
            <button class="btn sm ghost" data-act="edit">Edit</button></section>
        <div class="group kv">${row('Name', f.full_name)}${row('Contact', f.phone ? f.phone.replace(/(\d{5})(\d{5})/, '$1 $2') : '')}${row('Address', f.address)}${row('Google account', f.email)}</div>

        <h2 class="group-title">RWB FAM</h2>
        <div class="group"><div class="bike-row fam-by">${face(m, 'avatar')}<span class="grow"><span class="small muted">Added by</span><b>${esc(m.full_name ? firstName(m) : 'An RWB member')}</b><span class="small muted">${f.created_at ? 'Since ' + fmtDate(String(f.created_at).slice(0, 10)) : ''}</span></span></div>
            <label class="toggle-row"><span class="grow">${f.approved ? 'RWB FAM is on' : 'RWB FAM is off'}<span class="small muted">${f.approved ? `You can see ${esc(firstName(m))}'s live location when shared, odometer and RWB events` : 'Nothing is shared with you. Turn on to see it again.'}</span></span><span class="switch-only"><input type="checkbox" id="fam-ok"${f.approved ? ' checked' : ''}></span></label></div>

        <h2 class="group-title">Follow RWB</h2>${followRwb()}

        <h2 class="group-title">Terms & Conditions</h2>
        <div class="group"><div class="bike-row"><span class="g-ico">📜</span><span class="grow"><b>You agree to the RWB T&C</b><span class="small muted">When you joined RWB FAM${f.created_at ? ', ' + fmtDate(String(f.created_at).slice(0, 10)) : ''}</span></span><button class="btn sm ghost" data-act="rules">Read</button></div></div>

        <h2 class="group-title">Appearance</h2>
        <div class="seg" role="radiogroup" aria-label="Theme">${[['light', 'Light'], ['dark', 'Dark'], ['system', 'Auto']].map(([k, l]) => `<button role="radio" aria-selected="${theme === k}" aria-checked="${theme === k}" data-act="theme" data-t="${k}">${l}</button>`).join('')}</div>

        <h2 class="group-title">Notifications</h2>
        <div class="card" id="notif-card"><p id="push-state">Checking…</p><div id="push-btn" style="margin-top:10px"></div></div>
        <p class="small muted" style="margin:8px 4px 0">You get important RWB announcements only.</p>

        <h2 class="group-title">App</h2>
        <div class="group">
            <a href="../privacy.html" target="_blank" rel="noopener"><span class="g-ico">${ICON.shield}</span><span class="grow"><b>Privacy</b></span>${ICON.out}</a>${navHas('licenses') ? `<button data-act="licenses"><span class="g-ico">${ICON.book}</span><span class="grow"><b>Open-source licences</b></span>${ICON.chev}</button>` : ''}
            <button data-report="other"><span class="g-ico">🚩</span><span class="grow"><b>Report a problem</b><span class="small muted">Something wrong, unsafe or abusive in the app? Tell the RWB team</span></span></button>
            <button data-act="out" class="danger-row"><span class="grow"><b>Sign out</b></span></button>
            <button data-del-acct class="danger-row"><span class="grow"><b>Delete my account</b><span class="small muted">Deletes your RWB App account and what you added in the app</span></span></button>
        </div>
        <p class="small muted" style="text-align:center;margin-top:24px">RWB App · RWB FAM</p>`;
    actions = {
        rules: () => openSheet('RWB Terms & Conditions', tncDoc() + '<p class="small muted" style="margin-top:16px">You agreed to these when you joined RWB FAM. To stop, turn RWB FAM off or ask the member who invited you to remove you.</p>'),
        out: async () => { await disablePush(true).catch(() => {}); api.signOut(); },
        theme: el => { setTheme(el.dataset.t); app.querySelectorAll('[data-act=theme]').forEach(b => { const on = b === el; b.setAttribute('aria-selected', on); b.setAttribute('aria-checked', on); }); },
        'push-on': b => busy(b, async () => { await enablePush(); toast('Notifications are on'); drawPushState(); }),
        'push-off': b => busy(b, async () => { await disablePush(); toast('Notifications are off on this phone'); drawPushState(); }),
        edit: () => openSheet('My details', `<form id="ff">
            <label>Name<input name="name" maxlength="80" required value="${esc(f.full_name)}"></label>
            <label>Contact number<input name="phone" type="tel" inputmode="numeric" placeholder="98300 11111" value="${esc(f.phone || '')}"></label>
            <label>Address<textarea name="address" rows="2" maxlength="300">${esc(f.address || '')}</textarea></label>
            <button class="btn block">Save</button></form>`, body => {
            const ff = body.querySelector('#ff');
            ff.onsubmit = e => { e.preventDefault(); const ph = ff.phone.value.replace(/\D/g, '').slice(-10);
                if (ff.phone.value.trim() && ph.length !== 10) return toast('Enter a 10-digit number, or leave it empty', true);
                busy(e.submitter, async () => { await api.famUpdate(ff.name.value.trim(), ph, ff.address.value.trim()); closeSheet(); toast('Saved'); await famReload(); }); };
        })
    };
    $('#fam-ok').onchange = async e => {
        const on = e.target.checked;
        try { await api.famSetApproved(on); } catch (err) { e.target.checked = !on; return toast(err.message, true); }
        await famReload();
        if (on) toast('RWB FAM is on again'); else famAlertAsk(m);
    };
    drawPushState();
}
/* after turning RWB FAM off: tell the admins? */
function famAlertAsk(m) {
    openSheet('RWB FAM is off', `<p style="margin-bottom:14px">Do you want to alert the RWB Admins about this member adding you to RWB FAM without your consent/knowledge?</p>
        <div class="fam-by bike-row" style="margin-bottom:14px">${face(m, 'avatar')}<span class="grow"><b>${esc(m.full_name ? firstName(m) : 'RWB member')}</b><span class="small muted">Added you to RWB FAM</span></span></div>
        <button class="btn danger block" data-x="msg">Message the RWB Admins</button><button class="btn ghost block" data-x="no" style="margin-top:8px">Cancel</button>`, body => {
        body.querySelector('[data-x=no]').onclick = () => closeSheet();
        body.querySelector('[data-x=msg]').onclick = e => busy(e.currentTarget, async () => {
            const r = await api.famAlert().catch(() => 'sent');
            const list = await api.joinHelpAdmins().catch(() => []), me = state.fam;
            const msg = a => `Hi ${a.first_name}, I'm ${me.full_name}${me.phone ? ' (' + me.phone + ')' : ''}. ${m.full_name || 'An RWB member'} added me to their RWB FAM without my consent/knowledge. I've turned it off in the RWB App. Please look into it.`;
            openSheet('Admins alerted', `<p class="small" style="margin-bottom:10px">${r === 'already' ? 'The RWB Admins were already alerted today.' : '✓ The RWB Admins got an alert in the app.'} You can also WhatsApp an admin:</p>
                <div class="group">${list.length ? list.map(a => `<div class="bike-row"><span class="g-ico">🛡️</span><span class="grow"><b>${esc(a.first_name)}</b><span class="small muted">RWB admin</span></span>
                    <a class="btn sm wa" target="_blank" rel="noopener" href="${waTo(a.phone, msg(a))}">WhatsApp</a></div>`).join('') : '<p class="small muted" style="padding:12px">Could not load the admins right now.</p>'}</div>`);
        });
    });
}

/* ---------- members: my RWB FAM (Home → FAM) ---------- */
async function famSheet() {
    let d; try { d = await api.myFam(); } catch (e) { return toast(/function|schema/i.test(e.message) ? 'RWB FAM is coming soon' : e.message, true); }
    const list = d.fam || [], max = d.max || FAM_MAX, full = list.length >= max, me = state.me;
    const msg = `Hi! 🧡 I've added you to my RWB FAM in the RWB App (Ronin Warriors of Bengal).\n\nYou'll see where I am when I share my live location on rides, my bike's odometer, RWB events and important updates.\n\n1️⃣ Open ${famLink(d.code)}\n2️⃣ Sign in with any Google account (remember which one!)\n3️⃣ Enter my code: *${d.code}*\n\n– ${firstName(me)}`;
    openSheet('RWB FAM', `<div class="fam-intro"><span class="fam-intro-ico">${FAM_ICON}</span><p><b>Keep your family in the loop.</b> Invite up to ${max} family members. On the RWB App they see your live location when you share it on Track (and riders on the same event ride), your odometer, RWB events and important announcements.</p></div>
        <p class="small muted" style="margin:10px 0">They can message or call you and the RWB team, and see who's going to RWB events. They can't see expenses, MotoMart, Service, Mileage or other riders' phone numbers, and they can't share or send SOS.</p>
        <h3 class="group-title" style="margin-top:6px">Your FAM <span class="small muted" style="text-transform:none;letter-spacing:0">${list.length} of ${max}</span></h3>
        <div class="group" id="fam-list">${list.length ? list.map(x => `<div class="bike-row">${face(x, 'avatar sm')}<span class="grow"><b>${esc(x.full_name)}</b><span class="small muted">${x.phone ? esc(x.phone.replace(/(\d{5})(\d{5})/, '$1 $2')) + ' · ' : ''}joined ${fmtDate(String(x.created_at).slice(0, 10))}${x.approved === false ? ' · <b class="warn">turned off by them</b>' : ''}</span></span>
            <button class="btn sm ghost" data-rm="${x.id}" data-n="${esc(x.full_name)}">Remove</button></div>`).join('') : '<p class="small muted" style="padding:14px">No one yet. Share your invite below.</p>'}</div>
        ${full ? `<p class="small muted" style="margin-top:12px">Your RWB FAM is full (${max} of ${max}). Remove someone to invite another person; the invite link and code stop working while it's full.</p>` : `
        <h3 class="group-title">Invite</h3>
        <ol class="small help-steps"><li>Send your invite on WhatsApp or SMS.</li><li>They open the link: Android gets the RWB app, iPhone uses the web app.</li><li>They sign in with any Google account and enter your code.</li></ol>
        <div class="fam-code"><span class="small muted">Your invite code</span><b>${esc(d.code)}</b></div>
        <p class="small muted" style="margin:8px 0 12px">Tell them to remember the Google account they use. If they forget it, only you can help them.</p>
        <div class="btns"><button class="btn wa" data-x="wa">WhatsApp</button><a class="btn ghost" href="sms:?&body=${encodeURIComponent(msg.replace(/\*/g, ''))}">SMS</a><button class="btn ghost" data-x="copy">Copy</button></div>`}
        ${isMod() ? '<button class="btn ghost block" data-x="all" style="margin-top:16px">👨‍👩‍👧 See all RWB FAM members</button>' : ''}`, body => {
        body.querySelector('[data-x=wa]')?.addEventListener('click', () => openWA(waShare(msg)));
        body.querySelector('[data-x=copy]')?.addEventListener('click', () => { navigator.clipboard?.writeText(msg.replace(/\*/g, '')).then(() => toast('Invite copied'), () => toast(famLink(d.code))); });
        body.querySelector('[data-x=all]')?.addEventListener('click', () => famAdminSheet());
        body.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if (await confirmBox(`Remove ${b.dataset.n} from your RWB FAM? They lose access straight away.`)) busy(b, async () => { await api.removeFam(Number(b.dataset.rm)); toast('Removed'); famSheet(); }); });
    });
}

/* ---------- admins and coordinators: every RWB FAM member ---------- */
async function famAdminSheet() {
    let list; try { list = state.famAll = await api.adminFamList(); } catch (e) { return toast(e.message, true); }
    const card = famAdminCard;
    openSheet(`RWB FAM (${list.length})`, `<p class="small muted" style="margin-bottom:10px">Family members invited by RWB members (up to 3 each). ${isAdmin() ? 'You can remove anyone.' : 'Only admins can remove someone.'}</p>
        ${list.length > 4 ? '<input class="search" type="search" id="fam-q" placeholder="Search name, number or member" aria-label="Search RWB FAM">' : ''}
        <div class="list" id="fam-all">${list.length ? list.map(card).join('') : '<div class="card empty"><b>No RWB FAM members yet</b>Members invite family from Home → FAM.</div>'}</div>`, body => {
        const q = body.querySelector('#fam-q'); if (q) q.oninput = () => { const t = q.value.trim().toLowerCase(); body.querySelectorAll('.fam-adm').forEach(c => c.hidden = !!t && !c.dataset.q.includes(t)); };
        bindFamRemove(body, famAdminSheet);
    });
}
function bindFamRemove(body, after) {
    body.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if (await confirmBox(`Remove ${b.dataset.n} from RWB FAM? They lose access straight away.`)) busy(b, async () => { await api.removeFam(Number(b.dataset.rm)); state.famAll = null; toast('Removed'); after(); }); });
}
function famAdminCard(x) {
    return `<div class="card fam-adm${x.approved === false ? ' off' : ''}" data-q="${esc([x.full_name, x.phone, x.email, x.member?.full_name, x.member?.nickname].join(' ').toLowerCase())}">
        <div class="row">${face(x, 'avatar sm')}<span class="grow"><b>${esc(x.full_name)}</b><span class="small muted">FAM of <b>${esc(x.member?.full_name || '–')}</b>${x.member?.nickname ? ` “${esc(x.member.nickname)}”` : ''}</span></span>
            ${x.approved === false ? '<span class="badge">Turned off</span>' : '<span class="badge ok">On</span>'}</div>
        ${x.alerted_at ? `<p class="small warn" style="margin-top:8px">⚠️ Says they were added without consent (${timeAgo(x.alerted_at)})</p>` : ''}
        <dl class="facts small" style="margin:10px 0 0">${x.phone ? `<dt>Contact</dt><dd><a href="tel:+91${esc(x.phone)}">${esc(x.phone)}</a> · <a href="${waTo(x.phone)}" target="_blank" rel="noopener">WhatsApp</a></dd>` : ''}
            <dt>Google</dt><dd>${esc(x.email || '–')}</dd>${x.address ? `<dt>Address</dt><dd>${esc(x.address)}</dd>` : ''}<dt>Joined</dt><dd>${fmtDate(String(x.created_at).slice(0, 10))}</dd>
            ${x.member?.phone ? `<dt>Member</dt><dd><a href="tel:+91${esc(x.member.phone)}">${esc(x.member.phone)}</a></dd>` : ''}</dl>
        ${isAdmin() ? `<button class="btn sm danger" data-rm="${x.id}" data-n="${esc(x.full_name)}" style="margin-top:10px">Remove from RWB FAM</button>` : ''}</div>`;
}

/* ---------- Track: "don't panic" while a rider's location isn't updating ---------- */
/* 13 openers × 16 lines; stepping both together runs through 203 different messages before repeating */
const SIG_OPEN = ["Don't panic.", "Don't worry.", 'Stay calm.', 'No need to worry.', 'All okay.', 'Relax.', 'Hang tight.', 'Take a breath.', 'Nothing to fear.', 'Keep calm.', 'Just a signal gap.', 'This happens on rides.', 'Patience, please.'];
const SIG_LINE = ['{n} is facing poor signal.', '{n} is passing through a low-network area.', "{n}'s phone is looking for a network.", '{n} may be on a stretch with weak coverage.',
    "The pin moves again once {n}'s phone finds signal.", '{n} is probably riding through a no-signal zone.', "Mobile networks are patchy here. {n}'s pin will catch up.", '{n} might be in a forest or ghat section with no towers.',
    "Weak signal on {n}'s route right now.", "{n}'s phone sends the location as soon as it can.", 'Hills and forests often block the signal. {n} will show up again soon.', '{n} could be at a stop with the phone tucked away.',
    'The last known spot is on the map. {n} should reappear soon.', "Rural roads often lose network. {n}'s pin will refresh.", '{n} is likely between towers. Updates resume on their own.', 'A weak network or battery saver can pause updates for a while.'];
const SIG_COUNT = 203;
const signalMsg = (i, n) => `${SIG_OPEN[i % 13]} ${SIG_LINE[i % 16].replaceAll('{n}', n)}`;
const SIG_STALE = 3 * 6e4;
function trackSignal() {
    const el = $('#trk-signal'), d = trk.data; if (!el || !d) return;
    const r = isFam() ? d.riders.find(x => x.mine) : trk.focus ? d.riders.find(x => x.id === trk.focus && !x.me) : null;
    const stale = r && Date.now() - Date.parse(r.at) > SIG_STALE;
    if (!stale || trk.sigHidden === r.id + '@' + r.at) { el.hidden = true; return; }
    trk.sigI = ((trk.sigI ?? Math.floor(Math.random() * SIG_COUNT)) + 1) % SIG_COUNT;
    el.hidden = false;
    el.innerHTML = `<span class="sig-ico" aria-hidden="true">📶</span><span class="grow"><b>${esc(signalMsg(trk.sigI, rName(r)))}</b><span class="small">Last update ${timeAgo(r.at)}</span></span><button type="button" class="icon-btn" aria-label="Hide">✕</button>`;
    el.querySelector('button').onclick = () => { trk.sigHidden = r.id + '@' + r.at; el.hidden = true; };
}

/* =================== Inside the RWB Android app (Capacitor) =================== */
/* a roninwb.in/app link opened the app: an RWB FAM invite (?fam=CODE) and/or a screen (#events/12) */
function appLink(url) {
    try { const u = new URL(url), c = u.searchParams.get('fam');
        if (c) { localStorage.setItem(FAM_CODE_KEY, famCodeNorm(c)); if (!state.me) boot(); else if (!isFam()) toast('You\'re already signed in as an RWB member. Sign out to join RWB FAM with another Google account.'); }
        if (u.hash.length > 1) location.hash = u.hash;
    } catch { /* ignore */ }
}
/* The Android app opens this same web app; these bits use the phone's own features there:
   notifications through Firebase (with the SOS siren channel), Google sign-in through the browser,
   the Back button, links to WhatsApp / phone / Maps, and background location for Track. */
const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const nativePlugins = {};
if (NATIVE) nativeInfo().then(i => { if (i?.car === false) NO_CAR = true; }).catch(() => {});
if (NATIVE) nativeInfo().then(i => { PLAY_APP = i?.channel === 'play'; }).catch(() => {});
function Native(name) { if (!NATIVE) return null; try { return nativePlugins[name] ??= capRegister(name); } catch (e) { console.error(e); return null; } }
const FCM_KEY = 'rwb-fcm';
/* RWB Android app: right after the first sign-in, Android asks "Allow RWB to send you notifications?" once */
function firstNotifAsk() {
    if (!NATIVE) return;
    try { if (localStorage.getItem('rwb-notif-first')) return; localStorage.setItem('rwb-notif-first', '1'); } catch { return; }
    setTimeout(() => nativePushOn(true).then(ok => {
        if (!ok) return; try { localStorage.setItem('rwb-push-dismissed', '1'); } catch { /* ignore */ }
        if (!location.hash || location.hash.startsWith('#home')) render();
    }).catch(() => {}), 700);
}
async function nativePushOn(ask = true) {
    const P = Native('PushNotifications'); if (!P) return false;
    let st = await P.checkPermissions();
    if (st.receive !== 'granted' && ask) st = await P.requestPermissions();
    if (st.receive !== 'granted') { if (ask) throw new Error('Notifications are off for the RWB app: Settings → Apps → RWB → Notifications → Allow.'); return false; }
    await P.createChannel({ id: 'rwb', name: 'RWB updates', description: 'Events, announcements, MotoMart and more', importance: 4, visibility: 1, vibration: true }).catch(() => {});
    await P.createChannel({ id: 'sos', name: 'SOS alerts', description: 'A rider needs help (10-second siren)', importance: 5, visibility: 1, vibration: true, sound: 'sos.wav', lights: true, lightColor: '#FF0000' }).catch(() => {});
    await P.register();
    return true;
}
if (NATIVE) try {
    document.documentElement.classList.add('native-app');
    const P = Native('PushNotifications'), App = Native('App');
    P.addListener('registration', t => { try { localStorage.setItem(FCM_KEY, t.value); } catch { /* ignore */ } if (state.me) api.saveFcm(t.value).catch(() => {}); });
    P.addListener('pushNotificationActionPerformed', a => { const u = a.notification?.data?.url; if (u && u.startsWith('#')) location.hash = u; });
    P.addListener('pushNotificationReceived', n => {   /* arrived while the app is open */
        const d = n.data || {};
        if (d.sos === '1' && isMod()) sosAlarm(String(n.title || d.title || '').replace(/^🆘 SOS: /, ''));
        else if (n.title || d.title) toast(n.title || d.title);
        load.news?.(true).catch(() => {});
    });
    App.addListener('appUrlOpen', async e => {
        const url = e.url || '';
        if (url.startsWith('in.roninwb.twa://auth')) {
            try { await api.finishNativeSignIn(url); Native('Browser').close().catch(() => {}); } catch (err) { toast(err.message || 'Sign-in failed', true); }
        } else if (url.startsWith('https://roninwb.in/app')) appLink(url);
    });
    App.getLaunchUrl?.().then(r => { if (r?.url?.startsWith('https://roninwb.in/app')) appLink(r.url); }).catch(() => {});
    App.addListener('backButton', ({ canGoBack }) => {
        const cf = document.querySelector('dialog.cfm[open]'); if (cf) return cf.close('no');   /* an "Are you sure?" card: Back = No */
        if (document.body.classList.contains('blocked')) return App.minimizeApp();
        if (gdLayer) return gdClose();   /* a photo, video or PDF open full screen: back closes it (on Home it used to close the app) */
        if (document.querySelector('dialog#sheet[open]')) return closeSheet();
        if (Date.now() - sheetClosedAt < 600) return;   /* the phone's Back already closed the sheet itself: don't also leave the screen */
        if (document.body.classList.contains('trk-full-on')) return trkFull(false);   /* full-screen Track map: back shrinks it */
        if (document.querySelector('.mm-search')) return closeMmSearch();   /* MotoMart search open: back closes it */
        if (document.querySelector('.sos-alarm')) return document.querySelector('.sos-alarm').remove();
        const h = location.hash.slice(1).split('/')[0];
        if (h && h !== 'home') { if (canGoBack) history.back(); else location.hash = '#home'; } else App.minimizeApp();
    });
    App.addListener('resume', () => { updateCheck(); });
    /* Ride to…: a place shared to RWB (Google Maps, WhatsApp location) */
    if (navHas('navShared')) {
        RwbTrack().addListener('navShared', () => navSharedCheck()).catch?.(() => {});
        let tries = 0; const first = setInterval(() => { if (state.me || state.fam || ++tries > 40) { clearInterval(first); navSharedCheck(); } }, 750);
    }
    App.addListener('resume', () => { if (sharing() && trk.svc) svcCheck(); else if (sharing()) gpsFix(30000).then(sendFix).catch(() => {}); });
    /* links that leave the app (WhatsApp, phone, Google Maps, Instagram…) open in their own apps */
    document.addEventListener('click', e => {
        const a = e.target.closest('a[href]'); if (!a) return;
        const href = a.href, external = /^(tel|mailto|sms|whatsapp|intent|geo|upi):/i.test(href) || (/^https?:/i.test(href) && new URL(href).host !== location.host);
        if (a.target === '_blank' || external) { e.preventDefault(); location.href = href; }
    }, true);
    window.open = url => { if (url) location.href = url; return null; };
} catch (e) { console.error('Android app setup', e); }


/* =================== "Get the new app" pop-ups (web version only) =================== */
/* Android in the browser or the old app: the new RWB Android app (Track in the background, SOS siren).
   iPhone: a friendly note that the web app is the iPhone app, and Track works while the screen is on. */
const APK_BASE = 'https://roninwb.in/download/RWB-App.apk';
/* always the newest build: a fresh ?v= on every link, so no phone, browser or cache hands out an older copy */
const apkUrl = () => `${APK_BASE}?v=${Date.now()}`;
const APK_URL = APK_BASE;
function appPromo() {
    if (NATIVE || document.querySelector('.promo')) return;
    const android = /android/i.test(navigator.userAgent), ios = isIOS();
    if (!android && !ios) return;
    const key = android ? 'rwb-promo-android' : 'rwb-promo-ios';
    try { if (android ? sessionStorage.getItem(key) : Date.now() - Number(localStorage.getItem(key) || 0) < 7 * 864e5) return; } catch { /* ignore */ }
    const seen = () => { try { android ? sessionStorage.setItem(key, '1') : localStorage.setItem(key, String(Date.now())); } catch { /* ignore */ } };
    const el = document.createElement('div'); el.className = 'promo'; el.setAttribute('role', 'dialog');
    el.innerHTML = android ? `<div class="promo-card"><span class="promo-ico">🚀</span><h2>RWB is on Google Play</h2>
            <p>Get the <b>RWB Android app</b>: <b>Live Track keeps going with the screen locked</b>, a real SOS siren and faster notifications.</p>
            <a class="btn block" href="${PLAY_URL}" data-x="get">▶ Get it on Google Play</a>
            <button class="btn ghost block" data-x="later">Later</button></div>`
        : `<div class="promo-card"><span class="promo-ico">🙈</span><h2>Oops, no funds!</h2>
            <p>An iPhone app costs ₹8,000 a year and RWB runs on pure passion. 🧡</p>
            <p>So this <b>is</b> your RWB App on iPhone: everything works here, and <b>Live Track works while your screen is on</b>.</p>
            <button class="btn block" data-x="later">Ride on 🏍️</button></div>`;
    el.addEventListener('click', e => { const x = e.target.closest('[data-x]')?.dataset.x; if (e.target === el || x === 'later' || x === 'get') { seen(); if (x !== 'get') e.preventDefault(); el.remove(); } });
    document.body.append(el);
}
/* "Rate Us" card (Nov 26 2026, Bodhi's choice): Play Store copy only. First ask 12 h after the app is first opened, then
   every 12 h (on open or coming back to the app) until the rider taps "Rate now", which opens RWB's Play page. The app
   can't see whether they really rated, so tapping Rate is taken as done. Same Rate button for everyone (Play policy: no
   rewards, no "do you like it?" filter). Not over the Track screen, a blocker, a sheet or another card.
   Test in a browser: localStorage['rwb-rate-test']='1' (shows it on every open). */
const RATE_KEY = 'rwb-rate', RATE_GAP = 12 * 36e5;
async function rateAsk() {
    let test = false; try { test = localStorage.getItem('rwb-rate-test') === '1'; } catch { /* ignore */ }
    if (!test && (!NATIVE || (await nativeInfo()).channel !== 'play')) return;
    if (!state.me || document.hidden || document.body.classList.contains('blocked') || document.body.dataset.route === 'track'
        || document.querySelector('.promo, dialog[open]')) return;
    let s = {}; try { s = JSON.parse(localStorage.getItem(RATE_KEY) || '{}') || {}; } catch { /* ignore */ }
    const save = () => { try { localStorage.setItem(RATE_KEY, JSON.stringify(s)); } catch { /* ignore */ } };
    if (s.done) return;
    if (!test) {
        if (!s.first) { s.first = Date.now(); save(); return; }
        if (Date.now() - Math.max(s.first, s.last || 0) < RATE_GAP) return;
    }
    s.last = Date.now(); save();
    const el = document.createElement('div'); el.className = 'promo rate-ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-labelledby', 'rate-h');
    el.innerHTML = `<div class="promo-card"><img src="icons/app-icon-256.webp" alt="" class="rate-ico" width="64" height="64">
        <h2 id="rate-h">Rate Us</h2><div class="rate-stars" aria-hidden="true">★★★★★</div>
        <p>Rate RWB on Google Play.</p>
        <button class="btn block" data-x="rate">Rate now</button>
        <button class="btn ghost block" data-x="later">Later</button></div>`;
    el.addEventListener('click', e => { const x = e.target.closest('[data-x]')?.dataset.x;
        if (e.target !== el && !x) return;
        el.remove();
        if (x === 'rate') { s.done = Date.now(); save();
            (RwbTrack()?.openStore?.() || Promise.reject()).catch(() => (Native('Browser')?.open({ url: PLAY_URL }) || Promise.reject()).catch(() => { location.href = PLAY_URL; })); } });
    document.body.append(el);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(rateAsk, 2500); });
/* =================== Pookie bubble: floats gently; drag it anywhere with a finger, it sticks to the nearest side =================== */
(function pookieDrag() {
    const fab = document.getElementById('pookie-fab'); if (!fab) return;
    const KEY = 'rwb-pookie-pos', M = 12;
    const SIZE = 54;   /* the bubble's size: measured sizes are 0 while it's hidden (loading, sign-in) */
    const bounds = () => {
        const W = document.documentElement.clientWidth || innerWidth, H = window.visualViewport?.height || innerHeight;
        const tab = document.getElementById('tabbar'), tr = tab && !tab.hidden ? tab.getBoundingClientRect() : null;
        const tb = tr && tr.height ? Math.min(tr.top, H) : H - 84;
        const minY = 76;
        return { minY, maxY: Math.max(minY + 20, tb - SIZE - 14), maxX: Math.max(M, W - SIZE - M) };
    };
    const place = (x, y) => { const b = bounds(); fab.style.left = Math.min(Math.max(M, x), b.maxX) + 'px'; fab.style.top = Math.min(Math.max(b.minY, y), b.maxY) + 'px'; fab.style.right = 'auto'; fab.style.bottom = 'auto'; };
    const restore = () => {
        let p = null; try { p = JSON.parse(localStorage.getItem(KEY)); } catch { /* ignore */ }
        if (!p) { fab.removeAttribute('style'); return; }
        const b = bounds(); place(p.side === 'left' ? M : b.maxX, b.minY + p.y * (b.maxY - b.minY));
    };
    let start = null, moved = false;
    fab.addEventListener('pointerdown', e => {
        const r = fab.getBoundingClientRect(); start = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top }; moved = false;
        fab.setPointerCapture(e.pointerId);
    });
    fab.addEventListener('pointermove', e => {
        if (!start) return;
        if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
        if (!moved) { moved = true; fab.classList.add('dragging'); }
        place(e.clientX - start.dx, e.clientY - start.dy);
    });
    const end = () => {
        if (!start) return; start = null;
        if (!moved) return;
        fab.classList.remove('dragging'); fab.classList.add('snapping');
        const r = fab.getBoundingClientRect(), b = bounds(), side = r.left + r.width / 2 < innerWidth / 2 ? 'left' : 'right';
        place(side === 'left' ? M : b.maxX, r.top);
        const y = (Math.min(Math.max(b.minY, r.top), b.maxY) - b.minY) / Math.max(1, b.maxY - b.minY);
        try { localStorage.setItem(KEY, JSON.stringify({ side, y: Math.round(y * 1000) / 1000 })); } catch { /* ignore */ }
        setTimeout(() => fab.classList.remove('snapping'), 320);
    };
    fab.addEventListener('pointerup', end); fab.addEventListener('pointercancel', end);
    /* a drag is not a tap */
    fab.addEventListener('click', e => { if (moved) { e.preventDefault(); moved = false; } });
    /* re-check the spot whenever the screen or the bottom bar changes, so it can never sit off-screen */
    const later = () => requestAnimationFrame(() => requestAnimationFrame(restore));
    addEventListener('resize', later); window.visualViewport?.addEventListener('resize', later);
    addEventListener('orientationchange', later); addEventListener('pageshow', later);
    addEventListener('hashchange', () => setTimeout(restore, 60));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') later(); });
    const tabEl = document.getElementById('tabbar'); if (tabEl) new MutationObserver(later).observe(tabEl, { attributes: true, attributeFilter: ['hidden'] });
    restore();
})();

(async () => {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
        const hadSW = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
        /* a new version just installed (the app opens from the phone's saved copy, sw.js): switch to it at once if the
           rider has only just opened the app, otherwise quietly the next time the app goes to the background */
        let reloaded = false;
        const swap = () => { if (reloaded || $('dialog#sheet[open]')) return false; reloaded = true; location.reload(); return true; };
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!hadSW || reloaded) return;
            if (performance.now() < 8000 && swap()) return;
            const later = () => { if (document.visibilityState === 'hidden' && swap()) document.removeEventListener('visibilitychange', later); };
            document.addEventListener('visibilitychange', later);
        });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}); });
    }
    try { api = await createApi(); }
    catch { app.innerHTML = `<section class="signin"><h1>Can't load</h1><p class="lead">Please check your internet connection.</p><button class="btn block" onclick="location.reload()">Try again</button></section>`; return; }
    if (location.hash === '#install') { history.replaceState(history.state, '', location.pathname); setTimeout(installSheet, 1200); }
    if (api.offline) initOffline();
    api.onAuthChange(ev => { if (ev === 'SIGNED_OUT') { carUnlink(); trk.until = 0; trackSave(null); stopWatch(); trk.resumed = false; if (trk.svc) RwbTrack()?.stop().catch(() => {}); trk.svc = false; } chat.msgs = null; chat.left = null; Object.assign(state, { me: null, fam: null, services: null, fuel: null, bdays: null, adminMembers: null, listings: null, homeListings: null, news: null, board: null, dir: null }); delete document.body.dataset.fam; if (ev === 'SIGNED_OUT') history.replaceState(history.state, '', location.pathname); boot(); });
    boot();
})();
