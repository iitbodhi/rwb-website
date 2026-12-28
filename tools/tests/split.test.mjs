/* node tools/tests/split.test.mjs : thousands of made-up rides through app/js/split.js */
import assert from 'node:assert/strict';
import { sharesOf, balancesOf, settlePlan, buildSplit, paidOf, paise, alive, MODES } from '../../app/js/split.js';
let seed = 42; const R = n => (seed = seed * 48271 % 2147483647) % n;
const key = t => t.from + '>' + t.to, planBal = plan => { const b = new Map(); for (const t of plan) { b.set(t.to, (b.get(t.to) || 0) + t.amt); b.set(t.from, (b.get(t.from) || 0) - t.amt); } return b; };
const same = (rows, plan) => { const a = balancesOf(alive(rows)), b = planBal(plan); assert.equal([...a.values()].reduce((x, y) => x + y, 0), 0);
    for (const u of new Set([...a.keys(), ...b.keys()])) assert.equal(a.get(u) || 0, b.get(u) || 0); };
let built = 0, pays = 0;
for (let k = 0; k < 4000; k++) {
    const us = Array.from({ length: 2 + R(12) }, (_, i) => 'u' + i), rows = []; let t = 1e12, id = 1;
    const add = x => rows.push({ id: id++, created_at: new Date(t += 1000).toISOString(), ...x });
    const cost = () => { const amt = 1 + R(R(4) ? 300000 : 99999999), mode = MODES[R(5)], ps = us.map(u => ({ u, w: 1 + (R(6) === 0), on: R(5) > 0, v: '' }));
        for (const p of ps) if (R(3) === 0) p.v = mode === 'percent' ? String(R(2500) / 100) : mode === 'shares' ? String(R(400) / 100) : String(R(Math.ceil(amt / 6) + 1) / 100);
        const b = buildSplit(mode, amt, ps); if (b.err) return null; built++;
        const x = { kind: 'expense', amount: amt / 100, split: b.split, how: b.how, paid_by: us[R(us.length)] };
        if (R(4) === 0 && amt > 1) { const a = 1 + R(amt - 1), o = us.find(u => u !== x.paid_by); x.payers = [{ u: x.paid_by, a }, { u: o, a: amt - a }]; }
        assert.equal(sharesOf(x).reduce((a, s) => a + s[1], 0), amt); assert.equal(paidOf(x).reduce((a, s) => a + s[1], 0), amt);
        assert.ok(b.split.every(s => Number.isInteger(s.w) && s.w > 0)); assert.deepEqual(new Map(sharesOf(x)), new Map([...b.shares].filter(s => s[1] || b.split.some(q => q.u === s[0]))));
        return x; };
    for (let i = 0; i < 1 + R(8); i++) { const x = cost(); if (x) add(x); }
    same(rows, settlePlan(rows));
    /* everyone pays in a random order, sometimes in parts: only that line may change, and it ends at zero */
    for (let guard = 0; guard < 80; guard++) {
        const p = settlePlan(rows); if (!p.length) break;
        const l = p[R(p.length)], amt = R(3) === 0 ? 1 + R(l.amt) : l.amt;
        add({ kind: 'settlement', amount: amt / 100, paid_by: l.from, split: [{ u: l.to, w: 1 }] }); pays++;
        const q = settlePlan(rows), want = p.map(x => ({ ...x, amt: x === l ? x.amt - amt : x.amt })).filter(x => x.amt);
        assert.deepEqual(q, want); same(rows, q);
        if (R(25) === 0) { const x = cost(); if (x) { add(x); same(rows, settlePlan(rows)); } }
        if (R(25) === 0) { add({ kind: 'settlement', amount: (1 + R(50000)) / 100, paid_by: us[0], split: [{ u: us[1], w: 1 }] }); same(rows, settlePlan(rows)); }   /* off the plan */
        if (R(30) === 0) { rows[R(rows.length)].deleted_at = new Date(t += 1000).toISOString(); same(rows, settlePlan(rows)); }
    }
}
/* the menu case: ₹1,000 dinner for 4, one ate for ₹120 */
let b = buildSplit('exact', 100000, ['a', 'b', 'c', 'd'].map(u => ({ u, w: 1, on: true, v: u === 'a' ? '120' : '' })));
assert.deepEqual([...b.shares.values()], [12000, 29334, 29333, 29333]);
assert.equal(buildSplit('exact', 10000, [{ u: 'a', w: 1, on: true, v: '60' }, { u: 'b', w: 1, on: true, v: '30' }]).left, 1000);
assert.equal(buildSplit('percent', 10000, [{ u: 'a', w: 1, on: true, v: '60' }, { u: 'b', w: 1, on: true, v: '50' }]).err, 'over');
console.log(`all good: ${built} expenses, ${pays} payments`);
