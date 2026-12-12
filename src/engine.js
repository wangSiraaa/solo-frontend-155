// ============================================================================
// 木偶剧团巡演车 —— 核心计算引擎（纯 JS，无 DOM 依赖）
//
// 领域模型
// ---------------------------------------------------------------------------
// 托运单（order）: { i, S, E, Q }
//   S 起站, E 到站, Q 件数.
// 车在某站离站时的载量 = 已经装上、尚未卸下的件数之和。
// 「同站先卸再装」「到站卸净」「同站起到的货不上车」：
//   一张单只在其「离站区间」[S, E) 内占用载量。
//   - E == S 表示同站起讫，不上车（不占任何站）。
//   - E >  S 表示自 S 站装车，离站 S..E-1 均载货，到 E 站卸净。
// 载额 cap；「刚好满车可以走」：载量 == cap 合法，超过 cap（> cap）才算超载。
// 「核图按原始托运逐站清点」：对每站累加占用区间的件数得到离站载量。
// 峰值并列取最早站；首个超载站另报；全程无超载标「全程可走」。
// ============================================================================

export const SHORT_STATIONS = 512;
export const LONG_STATIONS = 65536; // 站号 0..65535
export const LONG_ORDERS = 4096;
export const CAPACITY = 12;
export const MOD_COUNT = 384; // 现场改单笔数
export const MOD_STRIDE = 29; // 每笔向后数 29 号
export const MOD_PERIOD = 121; // 笔序 % 121
export const MOD_BASE_SPAN = 24; // 起站之后 24 站

// ---------------------------------------------------------------------------
// 长线原始托运单：第一单 0→15，此后起讫各后移 16 站；件数循环 10,11,12。
//   order i: S = 16i, E = 16i+15, Q = 10 + (i % 3)
// ---------------------------------------------------------------------------
export function makeLongBase() {
  const out = new Array(LONG_ORDERS);
  for (let i = 0; i < LONG_ORDERS; i++) {
    out[i] = { i, S: 16 * i, E: 16 * i + 15, Q: 10 + (i % 3) };
  }
  return out;
}

// ---------------------------------------------------------------------------
// 改单台账：第 j 笔（j 从 0 起）
//   target = (29 * j) mod 4096（越过末号绕回）
//   j % 3 == 0      : 到站缩回起站 (E = S)        —— 同站，不上车
//   否则            : E = S + 24 + (j % 121)
//                     若 E 超过线路末端 (E > 65535) 统一在 65536 卸货
//   j % 4 == 0      : 件数换成 12
// 只改到站 / 件数，不改起站；返回相对原始单的“本笔”目标新状态。
// ---------------------------------------------------------------------------
export function modSpec(j) {
  const target = (MOD_STRIDE * j) % LONG_ORDERS;
  return { j, target, shrink: j % 3 === 0, q12: j % 4 === 0 };
}

// 依据原始单与本笔规格，求出第 j 笔作用后的 {E,Q}（S 不变）。
export function modResult(baseOrder, j) {
  const S = baseOrder.S;
  let E;
  if (j % 3 === 0) {
    E = S; // 缩回起站
  } else {
    E = S + MOD_BASE_SPAN + (j % MOD_PERIOD);
    if (E > LONG_STATIONS - 1) E = LONG_STATIONS; // 超过末端统一 65536 卸
  }
  let Q = baseOrder.Q;
  if (j % 4 === 0) Q = CAPACITY;
  return { E, Q };
}

// 对全部原始单顺序施加 MOD_COUNT 笔改单，返回「生效单」数组（原单不改）。
// 同时返回每笔改单记录（旧/新状态），供预演与审计。
export function applyMods(base, count = MOD_COUNT) {
  const eff = base.map((o) => ({ ...o }));
  const log = new Array(count);
  for (let j = 0; j < count; j++) {
    const { target } = modSpec(j);
    const cur = eff[target];
    const before = { S: cur.S, E: cur.E, Q: cur.Q };
    const nr = modResult(base[target], j);
    cur.E = nr.E;
    cur.Q = nr.Q;
    log[j] = { j, target, before, after: { S: cur.S, E: cur.E, Q: cur.Q } };
  }
  return { effective: eff, log };
}

// ---------------------------------------------------------------------------
// 参考实现（核图）：逐站累加离站载量。返回 Int32Array(loads) 与统计。
//   peak         : 最大离站载量
//   earliestPeak : 峰值并列时取最早站
//   firstOver    : 首个 > cap 的站，无则 -1（全程可走）
// ---------------------------------------------------------------------------
export function bruteLoads(orders, stations = LONG_STATIONS) {
  const loads = new Int32Array(stations);
  for (const o of orders) addOrderToLoads(loads, o);
  return loads;
}

export function addOrderToLoads(loads, o) {
  const n = loads.length;
  if (o.E <= o.S) return; // 同站 / 空区间不上车
  const s = o.S < 0 ? 0 : o.S;
  const e = o.E > n ? n : o.E;
  for (let x = s; x < e; x++) loads[x] += o.Q;
}

export function loadsStats(loads, cap = CAPACITY) {
  let peak = -Infinity;
  let earliestPeak = -1;
  let firstOver = -1;
  for (let x = 0; x < loads.length; x++) {
    const v = loads[x];
    if (v > peak) {
      peak = v;
      earliestPeak = x;
    }
    if (firstOver < 0 && v > cap) firstOver = x;
  }
  return {
    peak: peak === -Infinity ? 0 : peak,
    earliestPeak,
    firstOver,
    passable: firstOver < 0,
  };
}

// 直接从订单数组求统计（参考实现的便捷入口）。
export function bruteStats(orders, stations = LONG_STATIONS, cap = CAPACITY) {
  return loadsStats(bruteLoads(orders, stations), cap);
}

// ===========================================================================
// 计法一：分层汇总（线段树，细站余量逐段纳入上级汇总）
//   - rangeAdd(l, r, d)           : 跨站改运，向上更新多层 O(log n)
//   - max 即整条线路的全程峰值     : 直接翻到根 O(1)
//   - earliestPeak()              : 由根向下优先走左子树 O(log n)
//   - firstOver()                 : 由根向下找首个 > cap 的站 O(log n)
// 节点 max 已经包含本节点 lazy，因此 max[根] 即真实全局峰值。
// ===========================================================================
export class SegmentTree {
  constructor(stations, cap = CAPACITY) {
    this.n = stations;
    this.cap = cap;
    this.mx = new Int32Array(4 * stations);
    this.lz = new Int32Array(4 * stations);
  }

  build(loads) {
    this.mx.fill(0);
    this.lz.fill(0);
    this._build(1, 0, this.n, loads);
    return this;
  }

  _build(node, l, r, loads) {
    if (r - l === 1) {
      this.mx[node] = loads[l];
      return;
    }
    const m = (l + r) >> 1;
    this._build(node << 1, l, m, loads);
    this._build((node << 1) | 1, m, r, loads);
    this.mx[node] = Math.max(this.mx[node << 1], this.mx[(node << 1) | 1]);
  }

  rangeAdd(l, r, d) {
    if (r <= l || d === 0) return;
    if (l < 0) l = 0;
    if (r > this.n) r = this.n;
    if (r <= l) return;
    this._add(1, 0, this.n, l, r, d);
  }

  _add(node, nl, nr, l, r, d) {
    if (r <= nl || nr <= l) return;
    if (l <= nl && nr <= r) {
      this.mx[node] += d;
      this.lz[node] += d;
      return;
    }
    const m = (nl + nr) >> 1;
    this._add(node << 1, nl, m, l, r, d);
    this._add((node << 1) | 1, m, nr, l, r, d);
    this.mx[node] =
      this.lz[node] + Math.max(this.mx[node << 1], this.mx[(node << 1) | 1]);
  }

  peak() {
    return this.mx[1];
  }

  earliestPeak() {
    const target = this.mx[1];
    if (target === 0) return 0;
    let node = 1;
    let l = 0;
    let r = this.n;
    let acc = 0;
    while (r - l > 1) {
      acc += this.lz[node];
      const m = (l + r) >> 1;
      const left = node << 1;
      // 左子树真实最大 = 祖先累计 lazy(acc) + mx[left]
      if (acc + this.mx[left] === target) {
        node = left;
        r = m;
      } else {
        node = left | 1;
        l = m;
      }
    }
    return l;
  }

  // 首个离站载量 > cap 的站；无则 -1。
  firstOver() {
    const cap = this.cap;
    if (this.mx[1] <= cap) return -1;
    let node = 1;
    let l = 0;
    let r = this.n;
    let acc = 0;
    while (r - l > 1) {
      acc += this.lz[node];
      const m = (l + r) >> 1;
      const left = node << 1;
      if (acc + this.mx[left] > cap) {
        node = left;
        r = m;
      } else {
        node = left | 1;
        l = m;
      }
    }
    return l;
  }

  stats() {
    return {
      peak: this.mx[1],
      earliestPeak: this.earliestPeak(),
      firstOver: this.firstOver(),
      passable: this.mx[1] <= this.cap ? true : this.firstOver() < 0,
    };
  }
}

// 用一条订单的旧贡献/新贡献做差量维护（供改单复用）。
export function applyOrderDelta(struct, oldOrder, newOrder) {
  if (oldOrder) {
    if (oldOrder.E > oldOrder.S) {
      struct.rangeAdd(oldOrder.S, Math.min(oldOrder.E, struct.n), -oldOrder.Q);
    }
  }
  if (newOrder) {
    if (newOrder.E > newOrder.S) {
      struct.rangeAdd(newOrder.S, Math.min(newOrder.E, struct.n), newOrder.Q);
    }
  }
}

// ===========================================================================
// 计法二：分组建账（区块分解，长线分给几组场务局部记账）
//   - 整块覆盖的改运「一笔挂起」：只改该块的 lazy，O(1)
//   - 局部覆盖：落到块内逐站改，再重算块内最大值
//   - firstOver()：先比较各组 (块) 最大值，进组再核到具体站
// val[s] 为不含块 lazy 的基值；块的真实逐站值 = val[s] + lazy[b]
// ===========================================================================
export class BlockIndex {
  constructor(stations, cap = CAPACITY, blockSize = 512) {
    this.n = stations;
    this.cap = cap;
    this.bs = blockSize;
    this.nb = Math.ceil(stations / blockSize);
    this.val = new Int32Array(stations);
    this.lazy = new Int32Array(this.nb);
    this.mx = new Int32Array(this.nb);
  }

  build(loads) {
    this.val.set(loads);
    this.lazy.fill(0);
    for (let b = 0; b < this.nb; b++) this._recalc(b);
    return this;
  }

  _recalc(b) {
    const s0 = b * this.bs;
    const s1 = Math.min(this.n, s0 + this.bs);
    let m = -Infinity;
    for (let s = s0; s < s1; s++) if (this.val[s] > m) m = this.val[s];
    this.mx[b] = m === -Infinity ? 0 : m + this.lazy[b];
  }

  rangeAdd(l, r, d) {
    if (r <= l || d === 0) return;
    if (l < 0) l = 0;
    if (r > this.n) r = this.n;
    if (r <= l) return;
    let b0 = Math.floor(l / this.bs);
    let b1 = Math.floor((r - 1) / this.bs);
    if (b0 === b1) {
      for (let s = l; s < r; s++) this.val[s] += d;
      this._recalc(b0);
      return;
    }
    // 首块（部分）
    const e0 = (b0 + 1) * this.bs;
    for (let s = l; s < e0; s++) this.val[s] += d;
    this._recalc(b0);
    // 末块（部分）
    const s1 = b1 * this.bs;
    for (let s = s1; s < r; s++) this.val[s] += d;
    this._recalc(b1);
    // 中间整块：一笔挂起
    for (let b = b0 + 1; b < b1; b++) {
      this.lazy[b] += d;
      this.mx[b] += d;
    }
  }

  peak() {
    let m = -Infinity;
    for (let b = 0; b < this.nb; b++) if (this.mx[b] > m) m = this.mx[b];
    return m === -Infinity ? 0 : m;
  }

  earliestPeak() {
    const target = this.peak();
    for (let b = 0; b < this.nb; b++) {
      if (this.mx[b] !== target) continue;
      const s0 = b * this.bs;
      const s1 = Math.min(this.n, s0 + this.bs);
      const lz = this.lazy[b];
      for (let s = s0; s < s1; s++) if (this.val[s] + lz === target) return s;
    }
    return 0;
  }

  firstOver() {
    const cap = this.cap;
    for (let b = 0; b < this.nb; b++) {
      if (this.mx[b] <= cap) continue; // 先比较各组
      const s0 = b * this.bs;
      const s1 = Math.min(this.n, s0 + this.bs);
      const lz = this.lazy[b]; // 进组核到站
      for (let s = s0; s < s1; s++) if (this.val[s] + lz > cap) return s;
    }
    return -1;
  }

  stats() {
    return {
      peak: this.peak(),
      earliestPeak: this.earliestPeak(),
      firstOver: this.firstOver(),
      passable: this.peak() <= this.cap,
    };
  }
}

// ===========================================================================
// 短线（512 站）数据集：确定性伪随机，保留并列峰值 / 超载 / 同站空单。
// 站数固定 512，逐站点数。
// ---------------------------------------------------------------------------
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function makeShortBase(seed) {
  const rnd = lcg(seed);
  const orders = [];
  const count = 120;
  let i = 0;
  for (; i < count; i++) {
    const s = Math.floor(rnd() * 470);
    const len = 2 + Math.floor(rnd() * 14);
    const e = Math.min(SHORT_STATIONS, s + len);
    const q = 2 + Math.floor(rnd() * 6);
    orders.push({ i, S: s, E: e, Q: q });
  }
  // 12 张同站起讫单（不上车，用于校验规则）
  for (let k = 0; k < 12; k++, i++) {
    const s = 20 + Math.floor(rnd() * 450);
    orders.push({ i, S: s, E: s, Q: 3 + Math.floor(rnd() * 5) });
  }
  return orders;
}

// 在若干种子中挑选同时具备「并列峰值」「超载」「同站空单」的短线数据集。
export function pickShortSeed() {
  for (let seed = 1; seed <= 5000; seed++) {
    const st = bruteStats(makeShortBase(seed), SHORT_STATIONS);
    if (st.passable) continue;
    const loads = bruteLoads(makeShortBase(seed), SHORT_STATIONS);
    let ties = 0;
    for (let x = 0; x < SHORT_STATIONS; x++) if (loads[x] === st.peak) ties++;
    if (ties >= 2 && st.firstOver > 3 && st.firstOver < 300) {
      return { seed, st, ties };
    }
  }
  return null;
}
