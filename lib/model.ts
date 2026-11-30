import { buildFarmPlan } from './farm.ts';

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

export interface SnapshotData {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface CategoryMultiple {
  category: string;
  sample_count: number;
  raw_median: number;
  multiple: number;
  used_market_fallback: boolean;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface DashboardRow extends BoardRow {
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  multiple: number;
  in_watchlist: boolean;
  listed_at: string | null;
}

export interface RadarModelOutput {
  as_of: string;
  source: string;
  floor_usd: number;
  counts: {
    total_protocols: number;
    token_calibration_protocols: number;
    pre_token_mcap_null: number;
    watchlist_total: number;
    board_rows: number;
    below_floor_rows: number;
  };
  model: {
    shrinkage_weight: number;
    min_category_samples: number;
    multiple_min: number;
    multiple_max: number;
    market_median: number;
    category_multiples: CategoryMultiple[];
  };
  watchlist: string[];
  board: { rows: BoardRow[] };
  rows: DashboardRow[];
}

const SHRINKAGE_WEIGHT = 6;
const MIN_CATEGORY_SAMPLES = 3;
const MULT_MIN = 0.05;
const MULT_MAX = 1.5;
const MAX_IMPLIED_VALUE = 100_000_000_000_000;
const TARGET_BOARD_CAP = 300;
const MS_PER_DAY = 86_400_000;

const VERSION_SUFFIX_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_STAKED_RE = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

export function clamp(val: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, val));
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeAgeDays(listedAt: string | null, asOf: string): number {
  if (!listedAt) return 0;
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(listedMs)) return 0;
  return Math.max(0, Math.round((asOfMs - listedMs) / MS_PER_DAY));
}

export function computeImpliedValue(
  tvlUsd: number,
  multiple: number,
  change7d: number | null,
  ageDays: number,
): number {
  const ch = clamp(change7d ?? 0, -60, 120);
  const momentumFactor = 1 + (ch / 100) * 0.5;
  const maturityFactor = 0.6 + (Math.min(ageDays, 1095) / 1095) * 0.4;
  const raw = Math.round(tvlUsd * multiple * momentumFactor * maturityFactor);
  return Math.max(1, Math.min(MAX_IMPLIED_VALUE, raw));
}

export function parseSnapshot(rawJson: string): SnapshotData {
  const data = JSON.parse(rawJson) as Partial<SnapshotData>;
  if (!data || typeof data !== 'object') throw new Error('Snapshot must be a JSON object');
  if (typeof data.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.as_of)) {
    throw new Error('Snapshot missing valid as_of date');
  }
  if (typeof data.floor_usd !== 'number' || !Number.isFinite(data.floor_usd)) {
    throw new Error('Snapshot missing numeric floor_usd');
  }
  if (!Array.isArray(data.protocols) || !Array.isArray(data.watchlist)) {
    throw new Error('Snapshot missing protocols or watchlist arrays');
  }
  return data as SnapshotData;
}

export function buildRadarModel(snapshot: SnapshotData): RadarModelOutput {
  const tokenProtocols = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  if (tokenProtocols.length === 0) {
    throw new Error('No token-bearing protocols with positive mcap_usd and tvl_usd to calibrate multiples');
  }

  const allRatios = tokenProtocols.map((p) => (p.mcap_usd as number) / p.tvl_usd);
  const marketMedian = median(allRatios);

  const byCategory = new Map<string, number[]>();
  for (const p of tokenProtocols) {
    const cat = p.category ?? 'Uncategorized';
    let list = byCategory.get(cat);
    if (!list) {
      list = [];
      byCategory.set(cat, list);
    }
    list.push((p.mcap_usd as number) / p.tvl_usd);
  }

  const categoryMap = new Map<string, CategoryMultiple>();
  const categoryMultiples: CategoryMultiple[] = [];
  for (const [cat, ratios] of [...byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const rawMed = median(ratios);
    const n = ratios.length;
    const usedFallback = n < MIN_CATEGORY_SAMPLES;
    const rawMultiple = usedFallback
      ? marketMedian
      : (n * rawMed + SHRINKAGE_WEIGHT * marketMedian) / (n + SHRINKAGE_WEIGHT);
    const multiple = clamp(rawMultiple, MULT_MIN, MULT_MAX);
    const entry: CategoryMultiple = {
      category: cat,
      sample_count: n,
      raw_median: rawMed,
      multiple,
      used_market_fallback: usedFallback,
    };
    categoryMap.set(cat, entry);
    categoryMultiples.push(entry);
  }
  categoryMultiples.sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));

  const fallbackMultiple = clamp(marketMedian, MULT_MIN, MULT_MAX);
  const multipleForCategory = (cat: string | null): number => {
    if (!cat) return fallbackMultiple;
    const found = categoryMap.get(cat);
    return found ? found.multiple : fallbackMultiple;
  };

  const watchlistSet = new Set(snapshot.watchlist);
  const watchlistRows = snapshot.protocols.filter((p) => watchlistSet.has(p.slug));
  const belowFloorCandidates = snapshot.protocols
    .filter(
      (p) =>
        !watchlistSet.has(p.slug) &&
        p.tvl_usd < snapshot.floor_usd &&
        p.tvl_usd > 0 &&
        p.mcap_usd === null &&
        p.gecko_id === null &&
        p.symbol === null &&
        p.category !== 'CEX' &&
        !VERSION_SUFFIX_RE.test(p.name) &&
        !WRAPPED_STAKED_RE.test(p.name) &&
        !EXCHANGE_PREFIX_RE.test(p.name),
    )
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));

  const maxBelow = Math.max(0, TARGET_BOARD_CAP - watchlistRows.length);
  const selectedBelow = belowFloorCandidates.slice(0, maxBelow);
  const selected = [...watchlistRows, ...selectedBelow];

  const scored: DashboardRow[] = selected.map((p) => {
    const inWatchlist = watchlistSet.has(p.slug);
    const cat = p.category ?? 'Uncategorized';
    const mult = multipleForCategory(p.category);
    const ageDays = computeAgeDays(p.listed_at, snapshot.as_of);
    const implied = computeImpliedValue(p.tvl_usd, mult, p.change_7d, ageDays);
    const farmSteps = buildFarmPlan({
      slug: p.slug,
      name: p.name,
      category: cat,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: ageDays,
      in_watchlist: inWatchlist,
    });

    return {
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: farmSteps,
      category: cat,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: ageDays,
      multiple: mult,
      in_watchlist: inWatchlist,
      listed_at: p.listed_at,
    };
  });

  scored.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd ||
      b.tvl_usd - a.tvl_usd ||
      (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );

  for (let i = 0; i < scored.length; i++) {
    scored[i].rank = i + 1;
  }

  const boardRows: BoardRow[] = scored.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    counts: {
      total_protocols: snapshot.protocols.length,
      token_calibration_protocols: tokenProtocols.length,
      pre_token_mcap_null: snapshot.protocols.filter((p) => p.mcap_usd === null).length,
      watchlist_total: snapshot.watchlist.length,
      board_rows: scored.length,
      below_floor_rows: selectedBelow.length,
    },
    model: {
      shrinkage_weight: SHRINKAGE_WEIGHT,
      min_category_samples: MIN_CATEGORY_SAMPLES,
      multiple_min: MULT_MIN,
      multiple_max: MULT_MAX,
      market_median: marketMedian,
      category_multiples: categoryMultiples,
    },
    watchlist: [...snapshot.watchlist],
    board: { rows: boardRows },
    rows: scored,
  };
}

const COST_RE = /(\$|USD|gas|fee|fees|interest|APR|slippage|cost|spread|commission)/i;
const TIME_RE = /\b(minute|minutes|hour|hours|day|days|week|weeks|month|months|epoch|epochs|T\+\d+)\b/i;

export function selfCheckBoard(snapshot: SnapshotData, output: RadarModelOutput): void {
  const { rows } = output.board;
  if (rows.length < 100 || rows.length > 4000) {
    throw new Error(`Self-check failed: board row count ${rows.length} must be within 100..4000`);
  }

  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seenSlugs = new Set<string>();
  const seenRanks = new Set<number>();
  const distinctValues = new Set<number>();
  let prevValue = Infinity;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!validSlugs.has(r.slug)) {
      throw new Error(`Self-check failed: unknown slug "${r.slug}"`);
    }
    if (seenSlugs.has(r.slug)) {
      throw new Error(`Self-check failed: duplicate slug "${r.slug}"`);
    }
    seenSlugs.add(r.slug);

    if (!r.name || r.name.trim().length === 0) {
      throw new Error(`Self-check failed: empty name for "${r.slug}"`);
    }
    if (r.rank !== i + 1 || seenRanks.has(r.rank)) {
      throw new Error(`Self-check failed: expected rank ${i + 1}, got ${r.rank}`);
    }
    seenRanks.add(r.rank);

    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > MAX_IMPLIED_VALUE) {
      throw new Error(`Self-check failed: invalid implied_value_usd ${r.implied_value_usd} for "${r.slug}"`);
    }
    if (r.implied_value_usd > prevValue) {
      throw new Error(`Self-check failed: non-monotonic implied_value_usd at rank ${r.rank}`);
    }
    prevValue = r.implied_value_usd;
    distinctValues.add(r.implied_value_usd);

    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      throw new Error(`Self-check failed: invalid farm_steps count for "${r.slug}"`);
    }
    for (const step of r.farm_steps) {
      const trimmed = typeof step === 'string' ? step.trim() : '';
      if (trimmed.length < 20 || trimmed.length > 600) {
        throw new Error(`Self-check failed: farm_step length ${trimmed.length} out of 20..600 for "${r.slug}"`);
      }
      if (!COST_RE.test(trimmed) || !TIME_RE.test(trimmed)) {
        throw new Error(`Self-check failed: farm_step missing cost or time in "${r.slug}": ${trimmed}`);
      }
    }
  }

  if (distinctValues.size <= 1) {
    throw new Error('Self-check failed: all implied_value_usd values are equal');
  }

  for (const wSlug of snapshot.watchlist) {
    if (!seenSlugs.has(wSlug)) {
      throw new Error(`Self-check failed: watchlist slug "${wSlug}" missing from board`);
    }
  }
}
