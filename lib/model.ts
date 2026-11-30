import { buildFarmSteps } from './farm.ts';

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConfig {
  version: string;
  shrinkage_weight: number;
  min_category_samples: number;
  multiple_min: number;
  multiple_max: number;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
}

export const MODEL_CONFIG: ModelConfig = {
  version: 'emp-shrink-v1',
  shrinkage_weight: 6,
  min_category_samples: 3,
  multiple_min: 0.05,
  multiple_max: 1.5,
  growth_floor: -60,
  growth_cap: 120,
  growth_weight: 0.5,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
};

export interface CategoryMultiple {
  category: string;
  sample_count: number;
  raw_median: number | null;
  multiple: number;
  uses_market_fallback: boolean;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number;
  age_known: boolean;
  is_watchlist: boolean;
  multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface LiveTokenRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
  change_7d: number | null;
  mcap_tvl_ratio: number | null;
}

export interface RadarPayload {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConfig;
  market_median: number;
  calibrated_protocol_count: number;
  total_protocols: number;
  watchlist_count: number;
  board_count: number;
  below_floor_count: number;
  live_token_total: number;
  watchlist: string[];
  category_multiples: CategoryMultiple[];
  rows: BoardRow[];
  live: LiveTokenRow[];
}

const MS_PER_DAY = 86_400_000;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function computeAgeDays(asOf: string, listedAt: string | null): { ageDays: number; known: boolean } {
  if (listedAt === null) return { ageDays: 0, known: false };
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(listedMs)) return { ageDays: 0, known: false };
  return { ageDays: Math.max(0, Math.floor((asOfMs - listedMs) / MS_PER_DAY)), known: true };
}

export function parseSnapshot(jsonText: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Snapshot input is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Snapshot root must be a JSON object');
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(obj.as_of)) {
    throw new Error('Snapshot missing valid as_of date');
  }
  if (typeof obj.source !== 'string') {
    throw new Error('Snapshot missing source string');
  }
  if (typeof obj.floor_usd !== 'number' || !Number.isSafeInteger(obj.floor_usd) || obj.floor_usd <= 0) {
    throw new Error('Snapshot missing valid positive integer floor_usd');
  }
  if (!Array.isArray(obj.protocols)) {
    throw new Error('Snapshot missing protocols array');
  }
  if (!Array.isArray(obj.watchlist) || obj.watchlist.some((s) => typeof s !== 'string')) {
    throw new Error('Snapshot missing watchlist string array');
  }

  const protocols: SnapshotProtocol[] = obj.protocols.map((item, idx) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new Error(`Protocol entry ${idx} is not an object`);
    }
    const p = item as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new Error(`Protocol entry ${idx} missing slug, name, or finite tvl_usd`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });

  return {
    as_of: obj.as_of,
    source: obj.source,
    floor_usd: obj.floor_usd,
    protocols,
    watchlist: obj.watchlist as string[],
  };
}

/**
 * Calibrates market median and shrinkage-adjusted category multiples purely from snapshot
 * protocols that have a positive recorded market cap and TVL.
 */
export function calibrateMultiples(
  protocols: SnapshotProtocol[],
  cfg: ModelConfig = MODEL_CONFIG,
): {
  marketMedian: number;
  calibratedCount: number;
  byCategory: Map<string, CategoryMultiple>;
  list: CategoryMultiple[];
} {
  const calibrated = protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const allRatios = calibrated.map((p) => p.mcap_usd! / p.tvl_usd);
  const rawMarketMedian = median(allRatios);
  const marketMedian = clamp(rawMarketMedian, cfg.multiple_min, cfg.multiple_max);

  const grouped = new Map<string, number[]>();
  for (const p of calibrated) {
    if (p.category === null) continue;
    const list = grouped.get(p.category) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    grouped.set(p.category, list);
  }

  const allCategories = new Set<string>();
  for (const p of protocols) {
    if (p.category !== null) allCategories.add(p.category);
  }

  const byCategory = new Map<string, CategoryMultiple>();
  for (const cat of [...allCategories].sort()) {
    const samples = grouped.get(cat) ?? [];
    const n = samples.length;
    const rawCatMed = n > 0 ? median(samples) : null;
    const usesFallback = n < cfg.min_category_samples || rawCatMed === null;
    const rawMult = usesFallback
      ? marketMedian
      : (n * rawCatMed + cfg.shrinkage_weight * rawMarketMedian) / (n + cfg.shrinkage_weight);
    const mult = clamp(rawMult, cfg.multiple_min, cfg.multiple_max);
    byCategory.set(cat, {
      category: cat,
      sample_count: n,
      raw_median: rawCatMed,
      multiple: mult,
      uses_market_fallback: usesFallback,
    });
  }

  const list = [...byCategory.values()].sort(
    (a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0),
  );

  return {
    marketMedian: rawMarketMedian,
    calibratedCount: calibrated.length,
    byCategory,
    list,
  };
}

export function hasRecordedToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

export function isCleanBelowFloorPreToken(p: SnapshotProtocol, floorUsd: number): boolean {
  if (hasRecordedToken(p)) return false;
  if (p.tvl_usd >= floorUsd) return false;
  if (p.category === 'CEX') return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_OR_STAKED.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  multiple: number,
  cfg: ModelConfig = MODEL_CONFIG,
): {
  ageDays: number;
  ageKnown: boolean;
  growthMult: number;
  maturityMult: number;
  impliedValueUsd: number;
} {
  const { ageDays, known } = computeAgeDays(asOf, p.listed_at);
  const rawGrowth = p.change_7d ?? 0;
  const clampedGrowth = clamp(rawGrowth, cfg.growth_floor, cfg.growth_cap);
  const growthMult = 1 + (clampedGrowth / 100) * cfg.growth_weight;
  const maturityMult =
    cfg.maturity_floor + (Math.min(ageDays, cfg.maturity_days) / cfg.maturity_days) * cfg.maturity_range;
  const impliedValueUsd = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult));
  return {
    ageDays,
    ageKnown: known,
    growthMult,
    maturityMult,
    impliedValueUsd,
  };
}

export function buildRadar(snapshot: Snapshot, cfg: ModelConfig = MODEL_CONFIG): {
  board: BoardRow[];
  radar: RadarPayload;
} {
  const { marketMedian, calibratedCount, byCategory, list: categoryMultiples } = calibrateMultiples(
    snapshot.protocols,
    cfg,
  );
  const clippedMarket = clamp(marketMedian, cfg.multiple_min, cfg.multiple_max);
  const watchlistSet = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

  const selected = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) selected.set(slug, p);
  }

  const belowFloor = snapshot.protocols
    .filter((p) => !selected.has(p.slug) && isCleanBelowFloorPreToken(p, snapshot.floor_usd))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, 220);

  for (const p of belowFloor) selected.set(p.slug, p);

  const scored = [...selected.values()].map((p) => {
    const multiple = p.category !== null ? (byCategory.get(p.category)?.multiple ?? clippedMarket) : clippedMarket;
    const s = scoreProtocol(p, snapshot.as_of, multiple, cfg);
    const isWatchlist = watchlistSet.has(p.slug);
    const farmSteps = buildFarmSteps({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: s.ageDays,
      is_watchlist: isWatchlist,
    });
    return { p, multiple, s, isWatchlist, farmSteps };
  });

  scored.sort(
    (a, b) =>
      b.s.impliedValueUsd - a.s.impliedValueUsd ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );

  const board: BoardRow[] = scored.map((item, idx) => ({
    rank: idx + 1,
    slug: item.p.slug,
    name: item.p.name,
    category: item.p.category,
    chains: item.p.chains,
    tvl_usd: item.p.tvl_usd,
    change_7d: item.p.change_7d,
    listed_at: item.p.listed_at,
    age_days: item.s.ageDays,
    age_known: item.s.ageKnown,
    is_watchlist: item.isWatchlist,
    multiple: item.multiple,
    growth_multiplier: item.s.growthMult,
    maturity_multiplier: item.s.maturityMult,
    implied_value_usd: item.s.impliedValueUsd,
    farm_steps: item.farmSteps,
  }));

  const allLive = snapshot.protocols.filter((p) => hasRecordedToken(p));
  const live: LiveTokenRow[] = [...allLive]
    .sort(
      (a, b) =>
        (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) ||
        b.tvl_usd - a.tvl_usd ||
        (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    )
    .slice(0, 40)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      symbol: p.symbol,
      change_7d: p.change_7d,
      mcap_tvl_ratio: p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 ? p.mcap_usd / p.tvl_usd : null,
    }));

  const belowFloorCount = board.filter((r) => !r.is_watchlist).length;

  const radar: RadarPayload = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: cfg,
    market_median: marketMedian,
    calibrated_protocol_count: calibratedCount,
    total_protocols: snapshot.protocols.length,
    watchlist_count: snapshot.watchlist.length,
    board_count: board.length,
    below_floor_count: belowFloorCount,
    live_token_total: allLive.length,
    watchlist: [...snapshot.watchlist],
    category_multiples: categoryMultiples,
    rows: board,
    live,
  };

  return { board, radar };
}

const HAS_COST = /(\$\s*\d|cost|fee|gas)/i;
const HAS_TIME = /\b(minute|minutes|hour|hours|day|days|week|weeks|month|months|bi-weekly)\b/i;

export function validateBoard(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board row count ${board.length} out of 100..4000 range`;
  }
  const seenSlugs = new Set<string>();
  const snapshotSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (!snapshotSlugs.has(r.slug)) return `unknown slug ${r.slug}`;
    if (seenSlugs.has(r.slug)) return `duplicate slug ${r.slug}`;
    seenSlugs.add(r.slug);
    if (r.rank !== i + 1) return `rank mismatch at index ${i}: got ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `invalid implied_value_usd for ${r.slug}: ${r.implied_value_usd}`;
    }
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `non-monotonic implied_value_usd at rank ${r.rank} (${r.slug})`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm steps (must be 3..12)`;
    }
    for (const step of r.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) {
        return `${r.slug} has step length ${trimmed.length} (must be 20..600)`;
      }
      if (!HAS_COST.test(trimmed) || !HAS_TIME.test(trimmed)) {
        return `${r.slug} step lacks explicit cost or time: ${trimmed}`;
      }
    }
  }
  const missingWl = snapshot.watchlist.filter((s) => !seenSlugs.has(s));
  if (missingWl.length > 0) {
    return `missing ${missingWl.length} watchlist slugs: ${missingWl.slice(0, 5).join(', ')}`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all board rows share identical implied_value_usd';
  }
  return null;
}

export function renderDataJs(radar: RadarPayload): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
