// LiveRecord（两种计法同步）与改单簿预演的单测。
import { LiveRecord, runModBookOnce, measureModBook } from '../src/live.js';
import { makeLongBase, bruteStats, modResult, LONG_STATIONS, MOD_COUNT } from '../src/engine.js';

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.error('FAIL:', m)); };

const base = makeLongBase();

// 1. 逐笔改单，采样对账（线段树 / 区块 / 逐站暴力 三法一致）
{
  const rec = new LiveRecord(base, LONG_STATIONS, 12, 512);
  let allMatch = true;
  for (let j = 0; j < MOD_COUNT; j++) {
    const target = (29 * j) % 4096;
    const r = modResult(base[target], j);
    rec.setOrder(target, r.E, r.Q);
    if (j % 31 === 0 || j === MOD_COUNT - 1) {
      const rc = rec.reconcile();
      if (!rc.match) { allMatch = false; console.error('mismatch at', j, rc); }
    }
  }
  ok(allMatch, '逐笔改单三法对账一致');
  const fin = rec.reconcile();
  ok(fin.brute.peak === 35 && fin.brute.earliestPeak === 32384 && fin.brute.firstOver === 256, '最终统计 35@32384 首超256');

  // 2. 穿插领新笺后仍对账
  rec.addOrder({ S: 100, E: 180, Q: 5 });
  rec.addOrder({ S: 30000, E: 30100, Q: 11 });
  const rc2 = rec.reconcile();
  ok(rc2.match, '穿插领新笺后对账一致');
  ok(rc2.brute.peak === 44 && rc2.brute.firstOver === 100, '领新笺后峰值/首超更新');
}

// 3. 预演：每笔两法三项一致
{
  const one = runModBookOnce(base, LONG_STATIONS);
  const last = one.steps[one.steps.length - 1];
  ok(last.peak === 35 && last.earliestPeak === 32384 && last.firstOver === 256, '预演末笔三项正确');
  ok(one.steps.every((s) => s.peak === s.bPeak && s.earliestPeak === s.bEarliest && s.firstOver === s.bFirst),
    '预演每笔两法一致');
}

// 4. 计时：三测中位 < 12ms
{
  const meas = measureModBook(base, LONG_STATIONS);
  console.log('  median ms:', meas.median.toFixed(3), ' times:', meas.times.map((t) => t.toFixed(3)).join(' / '));
  ok(meas.median < 12, '改单簿中位 < 12ms');
}

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail ? 1 : 0);
