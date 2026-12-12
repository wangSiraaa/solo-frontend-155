// ============================================================================
// 数据集：短线（512 站，逐站点数）与长线（65536 站，4096 单，384 笔改单）
// 全部确定性生成；基单（原单）只读、不被改单改动。
// ============================================================================
import {
  makeLongBase, applyMods, makeShortBase, bruteLoads, loadsStats,
  SHORT_STATIONS, LONG_STATIONS, CAPACITY,
} from './engine.js';

export const SHORT_SEED = 2;

let cache = {
  longBase: null,
  longMod: null, // { effective, log }
  shortBase: null,
  loads: {}, // key `${line}:${variant}`
  stats: {},
};

export function shortOrders() {
  if (!cache.shortBase) cache.shortBase = makeShortBase(SHORT_SEED);
  return cache.shortBase;
}

export function longBaseOrders() {
  if (!cache.longBase) cache.longBase = makeLongBase();
  return cache.longBase;
}

export function longModified() {
  if (!cache.longMod) cache.longMod = applyMods(longBaseOrders());
  return cache.longMod;
}

export const LINES = {
  short: { key: 'short', name: '短线', stations: SHORT_STATIONS, cap: CAPACITY },
  long: { key: 'long', name: '长线', stations: LONG_STATIONS, cap: CAPACITY },
};

export const VARIANTS = {
  base: { key: 'base', name: '未改单', desc: '原始托运单' },
  mod: { key: 'mod', name: '改单后', desc: '384 笔改单生效' },
};

export function ordersFor(line, variant) {
  if (line === 'short') return shortOrders();
  return variant === 'mod' ? longModified().effective : longBaseOrders();
}

export function loadsFor(line, variant) {
  const key = `${line}:${variant}`;
  if (!cache.loads[key]) {
    const stations = LINES[line].stations;
    cache.loads[key] = bruteLoads(ordersFor(line, variant), stations);
  }
  return cache.loads[key];
}

export function statsFor(line, variant) {
  const key = `${line}:${variant}`;
  if (!cache.stats[key]) {
    cache.stats[key] = loadsStats(loadsFor(line, variant), LINES[line].cap);
  }
  return cache.stats[key];
}

// 站点明细：该站「卸下」「装上」「同站不上车」与离站载量。
export function stationDetail(line, variant, s) {
  const orders = ordersFor(line, variant);
  const stations = LINES[line].stations;
  let unload = [];
  let load = [];
  let sameStation = [];
  let unloadQty = 0;
  let loadQty = 0;
  for (const o of orders) {
    if (o.E === s && o.S !== s) {
      unload.push(o);
      unloadQty += o.Q;
    }
    if (o.S === s && o.E !== s) {
      load.push(o);
      loadQty += o.Q;
    }
    if (o.S === s && o.E === s) {
      sameStation.push(o);
    }
  }
  const loads = loadsFor(line, variant);
  const departing = s >= 0 && s < stations ? loads[s] : 0;
  return {
    station: s,
    departing,
    unload,
    load,
    sameStation,
    unloadQty,
    loadQty,
    cap: LINES[line].cap,
  };
}

export function clearDataCache() {
  cache = { longBase: null, longMod: null, shortBase: null, loads: {}, stats: {} };
}
