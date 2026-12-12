// ============================================================================
// 现场记录（LiveRecord）—— 同一份订单状态同时驱动两种计法
//   · 线段树 SegmentTree  : 分层汇总, 全程峰值 O(1), 跨站改运 O(log n)
//   · 区块 BlockIndex     : 分组局部记账, 整组挂起, 首超逐组比较再进组核站
// 支持穿插: 改旧单 setOrder() 与 领新笺 addOrder() 都同步落到两种计法。
// ============================================================================
import {
  bruteLoads, bruteStats, SegmentTree, BlockIndex, applyOrderDelta,
  modResult, LONG_ORDERS, MOD_COUNT,
} from './engine.js';

export class LiveRecord {
  constructor(orders, stations, cap = 12, blockSize = 512) {
    this.stations = stations;
    this.cap = cap;
    this.orders = orders.map((o) => ({ ...o }));
    this.seg = new SegmentTree(stations, cap).build(bruteLoads(this.orders, stations));
    this.blk = new BlockIndex(stations, cap, blockSize).build(bruteLoads(this.orders, stations));
  }

  // 改旧单：只改到站/件数，起站不变（调用方决定 E/Q）
  setOrder(i, E, Q) {
    const old = this.orders[i];
    if (!old) return null;
    const nw = { i: old.i, S: old.S, E, Q };
    applyOrderDelta(this.seg, old, nw);
    applyOrderDelta(this.blk, old, nw);
    this.orders[i] = nw;
    return nw;
  }

  // 领新笺：追加一张新托运单，两种计法同步纳入
  addOrder(o) {
    const nw = { i: this.orders.length, S: o.S, E: o.E, Q: o.Q };
    this.orders.push(nw);
    applyOrderDelta(this.seg, null, nw);
    applyOrderDelta(this.blk, null, nw);
    return nw;
  }

  stats() {
    return this.seg.stats();
  }
  blockStats() {
    return this.blk.stats();
  }

  // 三法对账：线段树 / 区块 / 逐站暴力, 三项统计须完全一致。
  reconcile() {
    const brute = bruteStats(this.orders, this.stations, this.cap);
    const seg = this.seg.stats();
    const blk = this.blk.stats();
    const same = (a) =>
      a.peak === brute.peak &&
      a.earliestPeak === brute.earliestPeak &&
      a.firstOver === brute.firstOver;
    return { brute, seg, blk, match: same(seg) && same(blk) };
  }
}

// ---------------------------------------------------------------------------
// 改单簿预演 / 计时
//   每笔: 改托运开始 → 峰值 / 最早峰站 / 首超站 三项备好。
//   两种计法都更新, 三项从两种计法各取一遍（确保都跟得上）。
// ---------------------------------------------------------------------------
function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function runModBookOnce(base, stations, cap = 12, blockSize = 512) {
  const eff = base.map((o) => ({ ...o }));
  const loads = bruteLoads(eff, stations);
  const seg = new SegmentTree(stations, cap).build(loads);
  const blk = new BlockIndex(stations, cap, blockSize).build(loads);
  const n = Math.min(MOD_COUNT, base.length);
  const steps = new Array(n);

  const t0 = now();
  for (let j = 0; j < n; j++) {
    const target = (29 * j) % LONG_ORDERS;
    const old = eff[target];
    const nr = modResult(base[target], j);
    const nw = { i: old.i, S: old.S, E: nr.E, Q: nr.Q };
    // 两种计法同步更新
    applyOrderDelta(seg, old, nw);
    applyOrderDelta(blk, old, nw);
    eff[target] = nw;
    // 三项备好（两种计法各取一遍）
    const peak = seg.peak();
    const earliestPeak = seg.earliestPeak();
    const firstOver = seg.firstOver();
    const bPeak = blk.peak();
    const bEarliest = blk.earliestPeak();
    const bFirst = blk.firstOver();
    steps[j] = { j, target, peak, earliestPeak, firstOver, bPeak, bEarliest, bFirst };
  }
  const ms = now() - t0;
  return { ms, steps, effective: eff, seg, blk };
}

export function measureModBook(base, stations, cap = 12, blockSize = 512, runs = 3) {
  runModBookOnce(base, stations, cap, blockSize); // 预演一遍
  const times = [];
  let last = null;
  for (let r = 0; r < runs; r++) {
    last = runModBookOnce(base, stations, cap, blockSize);
    times.push(last.ms);
  }
  const sorted = [...times].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return { median, times, last };
}
