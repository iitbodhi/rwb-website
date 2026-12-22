/* RWB — events.js: rides from the RWB App (public details only); the old Google Sheet is the backup.
   Fills #dist (the green distance board: days to go instead of km), and on rides.html #events-up and #events-past. */
const todayYMD = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
function eventState(row) {
    const today = todayYMD(), start = row.eventdate, end = row.enddate || start;
    if (!start) return 'upcoming';
    return end < today ? 'past' : start > today ? 'upcoming' : 'live';
}
/* Events from the RWB App (times shown in India time) */
function appEventRows(list) {
    const ist = (d, o) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...o });
    const ymd = d => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const hm = d => ist(d, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
    const chip = d => ({ m: ist(d, { month: 'short' }).toUpperCase(), d: ist(d, { day: 'numeric' }), w: ist(d, { weekday: 'short' }).toUpperCase() });
    const rows = list.map(e => {
        const s = new Date(e.starts_at), en = e.ends_at ? new Date(e.ends_at) : null, multi = !!en && ymd(en) !== ymd(s);
        const days = multi ? Math.round((new Date(ymd(en)) - new Date(ymd(s))) / 864e5) + 1 : 1;
        return { id: e.id, cover: e.cover_url || '', title: e.title, description: e.description || '', location: e.location || '', tag: e.tag || '',
            d1: chip(s), d2: multi ? chip(en) : null, days,
            when: multi ? `${ist(s, { weekday: 'short' })} ${hm(s)} → ${ist(en, { weekday: 'short' })} ${hm(en)}` : en ? `${hm(s)} – ${hm(en)}` : hm(s),
            eventdate: ymd(s), enddate: en ? ymd(en) : '', totalslots: e.capacity || '', filledslots: e.taken || 0 };
    });
    return sortEvents(rows);
}
/* upcoming first (soonest on top), then past (newest on top) */
function sortEvents(rows) {
    const today = todayYMD(), over = r => (r.enddate || r.eventdate || '') < today;
    return rows.sort((a, b) => over(a) - over(b) || (over(a) ? (b.eventdate || '').localeCompare(a.eventdate || '') : (a.eventdate || '').localeCompare(b.eventdate || '')));
}
/* backup: rows from the old events sheet (eventdate, enddate, time, title, location, description, tag, totalslots, filledslots) */
function sheetEventRows(csvText) {
    const ymd = v => { const m = String(v || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/) || String(v || '').match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
        if (!m) return ''; const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]]; return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; };
    const chip = v => { const d = new Date(v + 'T12:00:00'); return { m: d.toLocaleString('en-IN', { month: 'short' }).toUpperCase(), d: String(d.getDate()), w: d.toLocaleString('en-IN', { weekday: 'short' }).toUpperCase() }; };
    return sortEvents(parseCSV(csvText).filter(r => r.title).map(r => {
        const s = ymd(r.eventdate || r.event_date || r.date), en = ymd(r.enddate || r.end_date), multi = !!s && !!en && en > s;
        return { title: r.title, description: r.description || r.desc || '', location: r.location || '', tag: r.tag || '', when: r.time || '',
            d1: s ? chip(s) : { m: r.month || '', d: r.day || '', w: '' }, d2: multi ? chip(en) : null,
            days: multi ? Math.round((new Date(en) - new Date(s)) / 864e5) + 1 : 1,
            eventdate: s, enddate: multi ? en : '', totalslots: r.totalslots || r.total_slots || '', filledslots: r.filledslots || r.filled_slots || 0 };
    }));
}
const loadAppEvents = () => fetch(CONFIG.APP_SUPABASE_URL + '/rest/v1/rpc/public_events', { method: 'POST', headers: { apikey: CONFIG.APP_SUPABASE_KEY, Authorization: 'Bearer ' + CONFIG.APP_SUPABASE_KEY, 'Content-Type': 'application/json' }, body: '{}' })
    .then(r => { if (!r.ok) throw 0; return r.json(); }).then(appEventRows);

/* "ODR to Giridih (26.12.26)" -> "ODR to Giridih"; the part after | is the series name */
const evName = t => String(t).split('|')[0].replace(/\s*\(\d[\d.\/ -]+\)\s*$/, '').trim();
const evText = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
const cover = r => /^https:\/\/cdn\.jsdelivr\.net\//.test(r.cover || '') || window.RWB_PREVIEW ? r.cover : '';
const daysTo = r => Math.round((new Date(r.eventdate) - new Date(todayYMD())) / 864e5);
const nice = (ymd, o) => new Date(ymd + 'T12:00:00').toLocaleDateString('en-IN', o);
const span = r => { const a = nice(r.eventdate, { weekday: 'short', day: 'numeric', month: 'short' }); return r.d2 ? `${a} to ${nice(r.enddate, { weekday: 'short', day: 'numeric', month: 'short' })}` : a; };
const away = r => { if (r.state === 'live') return ['Today', '']; const d = daysTo(r); return d === 1 ? ['1', 'day'] : [d, 'days']; };

function drawDist(events) {
    const box = $('#dist'); if (!box) return;
    const next = events.filter(e => e.state !== 'past').slice(0, 4);
    if (!next.length) { box.innerHTML = '<p>The next ride is being planned. Follow us on Instagram to hear first.</p>'; return; }
    box.innerHTML = next.map(r => { const [n, w] = away(r); return `<a href="rides.html#ride-${esc(r.id || '')}"><b>${esc(evName(r.title))}</b><span class="num">${n}${w ? `<small>${w}</small>` : ''}</span><i>${esc(span(r))}</i></a>`; }).join('');
    const line = $('#next-line');
    if (line) { const r = next[0], [n, w] = away(r); line.textContent = `Next up: ${evName(r.title)}, ${r.state === 'live' ? 'today' : `in ${n} ${w}`}. Breakfast runs, Sunday Highs and long tours fill the rest.`; }
}
function slots(r) {
    const total = +(r.totalslots || 0), left = Math.max(0, total - +(r.filledslots || 0)); if (!total) return '';
    return `<p class="slots"><b>${left ? `${left} of ${total} slots left` : 'All slots taken'}</b><span><i style="width:${Math.round(Math.min(1, 1 - left / total) * 100)}%"></i></span></p>`;
}
function actions(r) {
    if (r.state === 'past') return '';
    const full = r.totalslots && +r.filledslots >= +r.totalslots;
    return `<div class="get">${r.id ? `<a class="btn" href="app/#events/${esc(r.id)}">I’m going</a>` : ''}${full ? '' : `<a class="btn line" href="${CONFIG.INSTAGRAM_DM_URL}" target="_blank" rel="noopener">Not a member? Ask us</a>`}</div>`;
}
const facts = r => `<p class="ev-facts">${esc(span(r))}${r.when ? `<br>${esc(r.when)}` : ''}${r.location ? `<br>${esc(r.location)}` : ''}</p>`;
function drawRides(events) {
    const up = $('#events-up'), past = $('#events-past'); if (!up) return;
    const next = events.filter(e => e.state !== 'past'), old = events.filter(e => e.state === 'past');
    up.innerHTML = next.length ? next.map(r => `<article class="ev" id="ride-${esc(r.id || '')}">
        ${cover(r) ? `<img class="ev-pic" src="${esc(cover(r))}" alt="" loading="lazy" width="1280" height="720" draggable="false">` : ''}
        <div class="ev-in"><h3>${esc(evName(r.title))}</h3>${facts(r)}${slots(r)}
        ${r.description ? `<details><summary>Ride plan</summary><div class="ev-desc">${evText(r.description)}</div></details>` : ''}${actions(r)}</div></article>`).join('')
        : '<p>Nothing on the calendar yet. New rides show here as soon as the team posts them.</p>';
    past.innerHTML = old.map(r => `<li class="roll-row"><button type="button" data-i="${events.indexOf(r)}"><b>${esc(evName(r.title))}</b><span>${esc(nice(r.eventdate, { day: 'numeric', month: 'short', year: 'numeric' }))}</span></button></li>`).join('');
    $('#past').hidden = !old.length;
    past.onclick = e => { const b = e.target.closest('button'); if (!b) return; const r = events[b.dataset.i];
        openDialog(`${cover(r) ? `<img class="ev-pic" src="${esc(cover(r))}" alt="">` : ''}<div class="ev-in"><h3>${esc(evName(r.title))}</h3>${facts(r)}${r.description ? `<div class="ev-desc">${evText(r.description)}</div>` : ''}</div>`, 'ev-dialog'); };
    if (/^#ride-/.test(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
loadAppEvents()
    .catch(() => fetchCSV(CONFIG.EVENTS_SHEET_URL).then(sheetEventRows))   /* backup: the old sheet */
    .then(rows => { const events = rows.filter(r => r.title).map(r => ({ ...r, state: eventState(r) })); drawDist(events); drawRides(events); })
    .catch(() => { ['#dist', '#events-up'].forEach(s => { const b = $(s); if (b) b.innerHTML = '<p>The ride list didn’t load. Check your connection and open this page again.</p>'; }); });
