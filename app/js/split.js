/* The money maths behind an event's Expenses (28 Dec 2026). No screens here, so it can be tested on its own: node tools/tests/split.test.mjs
   Everything is in whole paise, never in decimals. Three rules that must always hold:
   1. the shares of an expense add up to exactly its amount;
   2. everyone's balances add up to exactly zero;
   3. recording a payment changes only the "A pays B" line it belongs to. */
export const paise = v => Math.round(Number(v) * 100);
export const alive = exps => exps.filter(x => !x.deleted_at);

/* who bears how much of an expense → [[user, paise], …]. split = [{u, w}]: w is a number of shares ("Equally", 2 with a guest)
   or, for every uneven split, the person's exact paise (they add up to the amount, so older copies of the app agree). */
export function sharesOf(x) {
    const amt = paise(x.amount), W = x.split.reduce((a, s) => a + Number(s.w), 0);
    if (W === amt) return x.split.map(s => [s.u, Number(s.w)]);
    let given = 0; const out = x.split.map(s => { const p = Math.floor(amt * Number(s.w) / W); given += p; return [s.u, p]; });
    for (let i = 0; given < amt; i = (i + 1) % out.length) { out[i][1]++; given++; }     /* leftover paise, one each */
    return out;
}
/* who paid it → [[user, paise], …] */
export const paidOf = x => x.payers?.length ? x.payers.map(p => [p.u, Number(p.a)]) : [[x.paid_by, paise(x.amount)]];

/* + = gets money back, − = owes */
export function balancesOf(exps) {
    const bal = new Map(), add = (u, v) => bal.set(u, (bal.get(u) || 0) + v);
    for (const x of exps) { for (const [u, p] of paidOf(x)) add(u, p); for (const [u, p] of sharesOf(x)) add(u, -p); }
    return bal;
}
/* fewest payments: the biggest debtor pays the biggest creditor, again and again */
export function settleUp(bal) {
    const cr = [...bal].filter(([, v]) => v > 0).map(([u, v]) => ({ u, v })), dr = [...bal].filter(([, v]) => v < 0).map(([u, v]) => ({ u, v: -v })), out = [];
    const big = (a, b) => b.v - a.v || (String(a.u) < String(b.u) ? -1 : 1);
    while (cr.length && dr.length) {
        cr.sort(big); dr.sort(big);
        const c = cr[0], d = dr[0], amt = Math.min(c.v, d.v);
        out.push({ from: d.u, to: c.u, amt });
        c.v -= amt; d.v -= amt;
        if (!c.v) cr.shift(); if (!d.v) dr.shift();
    }
    return out;
}
const at = t => t ? new Date(t).getTime() : 0;
/* when the costs last changed: an expense added, edited (money only), deleted or brought back */
export const costsAt = exps => Math.max(0, ...exps.filter(x => x.kind !== 'settlement').map(x => Math.max(at(x.created_at), at(x.changed_at), at(x.deleted_at))));

/* Who pays whom. The plan is made ONCE, when the costs last changed (with the payments made until then), and every payment
   after that only shrinks its own line. So "Mark paid" never moves anybody else's line; only a new, changed or deleted
   expense makes a new plan. A payment off the plan (more than asked, or to somebody else) is put right in place, touching
   as few lines as possible: the one who got too much passes it on. */
export function settlePlan(all) {
    const t0 = costsAt(all), exps = alive(all), early = x => x.kind !== 'settlement' || at(x.created_at) <= t0;
    const plan = settleUp(balancesOf(exps.filter(early)));
    const line = (a, b) => plan.find(t => t.amt > 0 && t.from === a && t.to === b);
    const owe = (a, b, amt) => {      /* a owes b this much more; two opposite lines cancel out */
        const back = line(b, a); if (back) { const m = Math.min(back.amt, amt); back.amt -= m; amt -= m; }
        if (!amt) return;
        const t = line(a, b); if (t) t.amt += amt; else plan.push({ from: a, to: b, amt });
    };
    const late = exps.filter(x => !early(x)).sort((a, b) => at(a.created_at) - at(b.created_at) || a.id - b.id);
    for (const s of late) {
        const a = s.paid_by, b = s.split[0].u; let left = paise(s.amount);
        const t = line(a, b); if (t) { const m = Math.min(left, t.amt); t.amt -= m; left -= m; }
        while (left > 0) {
            const own = plan.filter(q => q.amt > 0 && q.from === a).sort((p, q) => q.amt - p.amt)[0];      /* a still owes c: b pays c instead */
            const due = !own && plan.filter(q => q.amt > 0 && q.to === b).sort((p, q) => q.amt - p.amt)[0];  /* d still owes b: d pays a instead */
            const q = own || due; if (!q) { owe(b, a, left); break; }
            const m = Math.min(left, q.amt); q.amt -= m; left -= m;
            if (own) owe(b, q.to, m); else owe(q.from, a, m);
        }
    }
    return plan.filter(t => t.amt > 0);
}

/* integer shares of amt by integer weights; the odd paise go to the biggest remainders */
function apportion(amt, ws) {
    const A = BigInt(amt), W = ws.reduce((a, w) => a + BigInt(w), 0n);
    const out = ws.map((w, i) => { const n = A * BigInt(w); return { i, p: Number(n / W), r: n % W }; });
    let left = amt - out.reduce((a, o) => a + o.p, 0);
    for (const o of [...out].sort((a, b) => (a.r < b.r ? 1 : a.r > b.r ? -1 : a.i - b.i))) { if (left <= 0) break; if (ws[o.i]) { o.p++; left--; } }
    return out.map(o => o.p);
}
/* The Add expense form → what to save. people = [{u, w, on, v}]: w = 1 (2 with a guest), on = ticked, v = what was typed ('' = nothing).
   → { split, how, shares: Map(user → paise), left (paise or hundredths of a percent still to place), err } */
export const MODES = ['equal', 'exact', 'percent', 'shares', 'extra'];
export function buildSplit(mode, amt, people) {
    const on = people.filter(p => p.on), num = p => String(p.v ?? '').trim() === '' ? null : Math.round(Number(p.v) * 100);
    const fail = (err, left = 0, shares = new Map()) => ({ err, left, shares });
    if (!on.length) return fail('Pick at least one person');
    if (!(amt > 0)) return fail('Enter the amount');
    if (on.some(p => num(p) != null && !(num(p) >= 0))) return fail('Please check the numbers');
    let ps;
    if (mode === 'equal') {
        const split = on.map(p => ({ u: p.u, w: p.w }));
        return { split, how: null, left: 0, shares: new Map(sharesOf({ amount: amt / 100, split })) };
    }
    const typed = on.reduce((a, p) => a + (num(p) ?? 0), 0), blank = on.filter(p => num(p) == null), bw = blank.reduce((a, p) => a + p.w, 0);
    if (mode === 'exact' || mode === 'extra') {
        /* exact: what was typed, the rest is shared by those left empty. extra: everything typed on top of an equal split of the rest */
        const rest = amt - typed, sharing = mode === 'exact' ? blank : on;
        if (rest < 0) return fail('over', rest);
        if (rest > 0 && !sharing.length) return fail('left', rest, new Map(on.map(p => [p.u, num(p)])));
        const r = rest ? apportion(rest, on.map(p => sharing.includes(p) ? p.w : 0)) : on.map(() => 0);
        ps = on.map((p, i) => (num(p) ?? 0) + r[i]);
    } else if (mode === 'percent') {
        const rest = 10000 - typed;
        if (rest < 0) return fail('over', rest);
        if (rest > 0 && !blank.length) return fail('left', rest);
        ps = apportion(amt, on.map(p => num(p) == null ? rest * p.w : num(p) * (bw || 1)));
    } else {
        const ws = on.map(p => num(p) ?? p.w * 100);
        if (!ws.some(Boolean)) return fail('Give at least one share');
        ps = apportion(amt, ws);
    }
    const shares = new Map(on.map((p, i) => [p.u, ps[i]])), split = on.map((p, i) => ({ u: p.u, w: ps[i] })).filter(s => s.w > 0);
    return { split, how: { m: mode, v: Object.fromEntries(on.map(p => [p.u, String(p.v ?? '').trim()])) }, left: 0, shares };
}
