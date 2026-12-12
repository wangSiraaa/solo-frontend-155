import {
  makeLongBase, applyMods, bruteLoads, bruteStats, loadsStats,
  SegmentTree, BlockIndex, applyOrderDelta, makeShortBase, pickShortSeed,
  LONG_STATIONS, SHORT_STATIONS, CAPACITY, MOD_COUNT,
} from '../src/engine.js';

let pass=0, fail=0;
function ok(c,m){ if(c){pass++;} else {fail++; console.error('FAIL:',m);} }
function eq(a,b,m){ ok(a===b, `${m} (got ${a}, want ${b})`); }

const base = makeLongBase();
const { effective, log } = applyMods(base);
const stO = bruteStats(base, LONG_STATIONS);
const stM = bruteStats(effective, LONG_STATIONS);
console.log('original long:', stO);
console.log('modified long:', stM);
eq(stO.peak, 12, 'orig peak 12');
eq(stO.earliestPeak, 32, 'orig earliestPeak 32');
eq(stO.passable, true, 'orig passable');
eq(stM.peak, 35, 'mod peak 35');
eq(stM.earliestPeak, 32384, 'mod earliestPeak 32384');
eq(stM.firstOver, 256, 'mod firstOver 256');
eq(log.length, MOD_COUNT, 'log length 384');
eq(JSON.stringify(base)===JSON.stringify(makeLongBase()), true, 'base not mutated');

const z = log.filter(l=>l.j%3===0);
ok(z.every(l=>l.after.E===l.after.S), 'every j%3==0 shrinks E==S');
const ne = log.filter(l=>l.j%3!==0);
ok(ne.every(l=>l.after.E===l.before.S+24+(l.j%121) || l.after.E===LONG_STATIONS), 'extend rule');
ok(log.filter(l=>l.j%4===0).every(l=>l.after.Q===12), 'q12 rule');
ok(new Set(log.map(l=>l.target)).size===384, 'all 384 targets distinct');

const loads = bruteLoads(effective, LONG_STATIONS);
const seg = new SegmentTree(LONG_STATIONS).build(loads);
const bs = seg.stats();
eq(bs.peak, stM.peak, 'seg peak');
eq(bs.earliestPeak, stM.earliestPeak, 'seg earliestPeak');
eq(bs.firstOver, stM.firstOver, 'seg firstOver');

const blk = new BlockIndex(LONG_STATIONS, CAPACITY, 512).build(loads);
const kbs = blk.stats();
eq(kbs.peak, stM.peak, 'blk peak');
eq(kbs.earliestPeak, stM.earliestPeak, 'blk earliestPeak');
eq(kbs.firstOver, stM.firstOver, 'blk firstOver');

function rng(seed){let s=seed>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
for (let trial=0; trial<3; trial++){
  const r = rng(9000+trial);
  const N = 200 + Math.floor(r()*100);
  const cap = 12;
  const m = 60;
  const ords = [];
  for (let i=0;i<m;i++){
    const s = Math.floor(r()*N);
    const e = Math.min(N, s + Math.floor(r()*30));
    ords.push({i, S:s, E:e, Q: 1+Math.floor(r()*8)});
  }
  const L0 = new Int32Array(N);
  for(const o of ords) for(let x=o.S;x<o.E;x++) L0[x]+=o.Q;
  const t = new SegmentTree(N, cap).build(L0);
  const b = new BlockIndex(N, cap, 16).build(L0);
  const cur = ords.map(o=>({...o}));
  for(let step=0; step<80; step++){
    const idx = Math.floor(r()*m);
    const old = {...cur[idx]};
    const nS = old.S;
    const nE = Math.min(N, nS + Math.floor(r()*40));
    const nQ = 1+Math.floor(r()*8);
    const nw = {i: idx, S: nS, E: nE, Q: nQ};
    cur[idx]=nw;
    applyOrderDelta(t, old, nw);
    applyOrderDelta(b, old, nw);
    if(step%7===0 || step===79){
      const L = new Int32Array(N);
      for(const o of cur) for(let x=o.S;x<o.E;x++) L[x]+=o.Q;
      const ref = loadsStats(L, cap);
      const ts = t.stats();
      const bstats = b.stats();
      eq(ts.peak, ref.peak, `T${trial} step${step} seg peak`);
      eq(ts.earliestPeak, ref.earliestPeak, `T${trial} step${step} seg ep`);
      eq(ts.firstOver, ref.firstOver, `T${trial} step${step} seg fo`);
      eq(bstats.peak, ref.peak, `T${trial} step${step} blk peak`);
      eq(bstats.earliestPeak, ref.earliestPeak, `T${trial} step${step} blk ep`);
      eq(bstats.firstOver, ref.firstOver, `T${trial} step${step} blk fo`);
    }
  }
}

const pick = pickShortSeed();
console.log('short pick:', pick);
ok(!!pick, 'found a short seed');
if(pick){
  const so = makeShortBase(pick.seed);
  const st = bruteStats(so, SHORT_STATIONS);
  const L = bruteLoads(so, SHORT_STATIONS);
  const sSeg = new SegmentTree(SHORT_STATIONS).build(L).stats();
  const sBlk = new BlockIndex(SHORT_STATIONS, CAPACITY, 64).build(L).stats();
  eq(sSeg.peak, st.peak, 'short seg peak==brute');
  eq(sBlk.earliestPeak, st.earliestPeak, 'short blk ep==brute');
  eq(sSeg.firstOver, st.firstOver, 'short seg fo==brute');
  eq(st.passable, false, 'short has overload');
  const noop = so.filter(o=>o.E===o.S).length;
  eq(noop, 12, 'short has 12 same-station no-ops');
}

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail?1:0);
