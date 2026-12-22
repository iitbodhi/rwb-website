/* RWB — home.js: the strip of riders that slides past as you scroll */
$('#slide').innerHTML = [4, 0, 3, 13, 9, 11, 2, 14].map(i => WARRIORS[i]).filter(Boolean).map(w => `<img src="${w.photo}" alt="${esc(w.nickname || w.name)}" width="560" height="700" loading="lazy" decoding="async" draggable="false">`).join('');
/* old address roninwb.in/#join: straight to the last stop of the ride */
if (location.hash === '#join') { const r = $('#ride'); scrollTo(0, r.offsetTop + r.offsetHeight - innerHeight); }
