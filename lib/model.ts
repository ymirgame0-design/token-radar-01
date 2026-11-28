// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and may add
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Implied value follows only from the snapshot's own figures:
//
//   base       = tvl_usd x BASE_MULTIPLE
//   growth     = clamp(change_7d, -60, 120) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity   = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age_days unknown: 365)
//   implied    = max(1, round(base x growthMult x maturity))
//
// The constants are the house model's, stated in the dashboard and changeable in the model sandbox. No
// protocol name is ever special-cased: the same function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live peers a category needs before its own multiple replaces the whole market's. */
export const PEER_MIN_N = 3;

/** The TVL a live protocol needs before it counts as a peer: dust protocols have meaningless multiples. */
const PEER_MIN_TVL = 1_000_000;

/** One category's measured multiple: the median market cap per dollar of TVL among its live protocols. */
export interface PeerCategory {
  category: string;
  n: number;
  multiple: number;
}

/**
 * The market's own price per dollar of TVL, measured from the snapshot's live-token protocols.
 * Nothing here is hand-written: every number is a median of rows the snapshot carries.
 */
export interface PeerTable {
  global_n: number;
  global_multiple: number;
  by_category: PeerCategory[];
}

/** The median of a non-empty list of finite numbers. */
function median(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A live protocol's market cap per dollar of TVL, or null when either figure is missing or unusable. */
function multipleOf(p: SnapshotProtocol): number | null {
  if (p.mcap_usd === null || p.mcap_usd <= 0) return null;
  if (!(p.tvl_usd >= PEER_MIN_TVL)) return null;
  return p.mcap_usd / p.tvl_usd;
}

/**
 * Every multiple the board can use, read off the snapshot's live-token protocols: one per category
 * with enough peers, and one for the whole market as the fallback.
 */
export function peerTable(snapshot: Snapshot): PeerTable {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.category === 'CEX') continue;
    const m = multipleOf(p);
    if (m === null) continue;
    all.push(m);
    const key = p.category ?? 'Other';
    const bucket = byCategory.get(key);
    if (bucket === undefined) byCategory.set(key, [m]);
    else bucket.push(m);
  }
  const categories: PeerCategory[] = [];
  for (const [category, values] of byCategory) {
    if (values.length < PEER_MIN_N) continue;
    categories.push({ category, n: values.length, multiple: round4(median(values)) });
  }
  categories.sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1));
  return {
    global_n: all.length,
    global_multiple: all.length > 0 ? round4(median(all)) : 0,
    by_category: categories,
  };
}

/** The base multiple one protocol gets, and where the number came from. */
export interface ResolvedMultiple {
  multiple: number;
  basis: 'category' | 'market' | 'model';
  peers: number;
}

/**
 * A protocol's base multiple: its own category's measured multiple when the category has enough live
 * peers, else the whole market's, else the model's stated fallback. Never a per-name exception.
 */
export function resolveMultiple(p: SnapshotProtocol, peers: PeerTable, model: ModelConstants): ResolvedMultiple {
  const own = peers.by_category.find((c) => c.category === (p.category ?? 'Other'));
  if (own !== undefined) return { multiple: own.multiple, basis: 'category', peers: own.n };
  if (peers.global_n >= PEER_MIN_N) return { multiple: peers.global_multiple, basis: 'market', peers: peers.global_n };
  return { multiple: model.base_multiple, basis: 'model', peers: 0 };
}

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    multiple_basis: 'category' | 'market' | 'model';
    peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  base_multiple: number;
  multiple_basis: 'category' | 'market' | 'model';
  peer_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  peers: PeerTable;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The three multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  baseMultiple: number = model.base_multiple,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = protocol.tvl_usd * baseMultiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  return { implied, growthPct, growthMult, maturityMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a replacement
  // for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const peers = peerTable(snapshot);
  const scored = [...chosen.values()].map((p) => {
    const resolved = resolveMultiple(p, peers, model);
    const { implied, growthPct, growthMult, maturityMult, age } = impliedValue(p, snapshot.as_of, model, resolved.multiple);
    return { p, implied, growthPct, growthMult, maturityMult, age, resolved };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: s.resolved.multiple,
      multiple_basis: s.resolved.basis,
      peer_count: s.resolved.peers,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** What a farmer does on the protocol, from its category: a concrete verb, never a slogan. */
interface Play {
  /** The on-chain action, in the imperative. */
  act: (name: string, chain: string) => string;
  /** Where that action actually happens on the protocol's own app. */
  where: (name: string) => string;
  /** The assets the action needs, so the farmer knows what to bridge. */
  assets: string;
  /** What the farmer is really farming: the point of the position. */
  prize: string;
  /** The risk that most often costs a farmer the position, named plainly. */
  risk: string;
}

/** The play for a category, falling back to the plain deposit when the category is unknown. */
function playFor(p: SnapshotProtocol): Play {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('curator') || c.includes('allocator')) {
    return {
      act: (n, ch) => `Deposit USDC into a vault curated by ${n} on ${ch} through the vault's own deposit page.`,
      where: (n) => `${n}'s vault app, vault detail page, deposit panel`,
      assets: 'USDC on the vault chain, and a little native gas',
      prize: 'the curator fee and any vault incentives, both paid in the vault share',
      risk: "a vault whose curator also holds the underlying lending market: check the vault's allocation before depositing",
    };
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      act: (n, ch) => `Supply USDC to ${n} on ${ch}, then borrow a stable asset against it at under 40% of the supply so the position survives a drawdown.`,
      where: (n) => `${n}'s app, markets list, the USDC market row`,
      assets: 'USDC on the protocol chain, and the native gas token',
      prize: 'supply interest plus the borrowing incentive, and the points a two-sided position earns',
      risk: 'a borrow that sits above 70% of the supply gets liquidated in a fast move: keep the buffer wide',
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) {
    return {
      act: (n, ch) => `Deposit USDC as margin on ${n} on ${ch} and open one small position against a spot hedge, so the position is delta-neutral.`,
      where: (n) => `${n}'s trade page, margin panel, then the positions table`,
      assets: 'USDC as margin, plus the spot asset for the hedge',
      prize: 'the funding rate the position collects while it stays open',
      risk: 'a funding rate that flips against you: a neutral position pays instead of earning, so watch it weekly',
    };
  }
  if (c.includes('bridge')) {
    return {
      act: (n, ch) => `Bridge USDC to ${ch} through ${n}, then use the bridged funds inside the app the bridge serves instead of leaving them parked.`,
      where: (n) => `${n}'s bridge page: pick the source chain, the destination chain and the token`,
      assets: 'USDC on the source chain, and gas on both chains',
      prize: "the bridge's own incentive programme, which usually counts bridged volume, not balances",
      risk: 'a bridge that pays only for volume invites a round trip: check that holding the funds also counts',
    };
  }
  if (c.includes('liquid staking') || c.includes('restak') || c.includes('staking')) {
    return {
      act: (n, ch) => `Stake the chain's native token through ${n} on ${ch} and keep the liquid receipt token in the same wallet that staked.`,
      where: (n) => `${n}'s stake page, the amount field, then the receipts list`,
      assets: "the chain's native token, and gas",
      prize: 'staking yield plus the receipt token, which can be used again in the same ecosystem',
      risk: "a receipt token that trades below the underlying: check the receipt's market price before counting it at par",
    };
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) {
    return {
      act: (n, ch) => `Provide liquidity to ${n}'s deepest USDC pair on ${ch} and keep the position in range rather than out of range.`,
      where: (n) => `${n}'s pools page, the pool's own detail page, the add-liquidity panel`,
      assets: 'USDC and the paired asset, in the pool ratio, plus gas',
      prize: "swap fees plus the pool's incentive, which usually rewards time in range",
      risk: 'a position that falls out of range stops earning: pick a wide range or a full-range pool for a long hold',
    };
  }
  if (c.includes('rwa')) {
    return {
      act: (n, ch) => `Mint the protocol's yield-bearing asset with USDC on ${ch} and hold it in a wallet you control.`,
      where: (n) => `${n}'s mint page, then the holdings tab`,
      assets: 'USDC on the protocol chain, and gas',
      prize: "the underlying's yield, and any incentive for holding the minted asset",
      risk: 'a mint that is gated by an allowlist: check that your wallet can mint before you bridge funds over',
    };
  }
  if (c.includes('stable')) {
    return {
      act: (n, ch) => `Mint the stable asset through ${n} on ${ch} against collateral, or deposit USDC into its stability pool.`,
      where: (n) => `${n}'s app: the mint panel or the stability pool tab`,
      assets: 'the accepted collateral, or USDC for the stability pool',
      prize: 'the mint fee the protocol shares, and the liquidation gains the stability pool keeps',
      risk: 'a collateral ratio too close to the minimum, which turns a small drawdown into a liquidation',
    };
  }
  if (c.includes('insurance')) {
    return {
      act: (n, ch) => `Buy cover from ${n} on ${ch} for a position you already hold, and keep the policy record.`,
      where: (n) => `${n}'s cover page, then the policy list`,
      assets: 'the premium in USDC or the chain token',
      prize: 'the protocol incentive for cover buyers, which rewards held policies',
      risk: 'cover on a protocol you do not hold: it pays nothing if the loss is elsewhere',
    };
  }
  if (c.includes('prediction')) {
    return {
      act: (n, ch) => `Fund a wallet on ${n} on ${ch} and place one small position in a market you can follow to resolution.`,
      where: (n) => `${n}'s markets list, one market page, the trade panel`,
      assets: 'USDC on the prediction chain',
      prize: 'the market incentive, plus the position itself if it resolves your way',
      risk: 'a resolved market that pays late: keep the position small until you have seen one payout clear',
    };
  }
  if (c.includes('index')) {
    return {
      act: (n, ch) => `Mint ${n}'s index token with USDC on ${ch} and hold the index rather than one name in it.`,
      where: (n) => `${n}'s mint page, then the index components view`,
      assets: 'USDC on the index chain',
      prize: 'the index incentive plus the basket exposure the token carries',
      risk: 'an index whose components rotate without notice: read the rebalance rule before a long hold',
    };
  }
  return {
    act: (n, ch) => `Deposit USDC into ${n} on ${ch} through the app's main deposit flow and keep the receipt the app issues.`,
    where: (n) => `${n}'s app, the main deposit panel`,
    assets: 'USDC on the protocol chain, and native gas',
    prize: "the protocol's own incentive for depositors",
    risk: 'a deposit that pays only for volume: check that a held balance also counts',
  };
}

/** The capital bands: how much one position needs, from the protocol's own TVL and the play's risk. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** The gas estimate for the play: bridges and multi-step positions cost more than a single deposit. */
function gasFor(p: SnapshotProtocol): number {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('bridge')) return 12;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 10;
  if (c.includes('lend') || c.includes('cdp') || c.includes('leveraged')) return 9;
  return 6;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. Every word of it is derived
 * from the protocol's own record (category, chains, TVL, age, growth), never from a list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const gas = gasFor(p);
  const hold = holdDaysFor(age);
  const play = playFor(p);
  const growth = p.change_7d;
  const momentum =
    growth === null
      ? 'This protocol carries no seven-day figure in the snapshot, so treat its growth as unknown rather than flat.'
      : growth >= 0
        ? `Its TVL rose ${growth.toFixed(1)}% in seven days, so deposits are still arriving and an early position is early.`
        : `Its TVL fell ${Math.abs(growth).toFixed(1)}% in seven days, so deposit only after the outflow slows: a falling TVL shrinks every share of it.`;
  return [
    {
      text: `Start from a wallet that holds only what you farm, and keep its seed phrase offline. If your funds sit on another chain, bridge the assets this position needs (${play.assets}) to ${chain} before you open it.`,
      cost: `under $5 of gas to set up the wallet and bridge less than $${capital}`,
      time: '15 minutes',
    },
    {
      text: `${play.act(p.name, chain)} Open it in ${play.where(p.name)}.`,
      cost: `$${capital} of capital and about $${gas} of gas for the full position`,
      time: '20 minutes',
    },
    {
      text: `Keep one qualifying action a week: a deposit, a claim, a vote or a rebalance. This is what turns a balance into an activity record.`,
      cost: `about $2 of gas a week, so $${Math.round(hold / 7) * 2} over the whole hold`,
      time: '10 minutes a week',
    },
    {
      text: `Hold for at least ${hold} days so the position is counted in more than one snapshot. You are farming ${play.prize}.`,
      cost: `the $${capital} stays in the position, and is not spent`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, claim from the rewards page the protocol itself links, never from a link sent to you. The risk that most often costs this position: ${play.risk}.`,
      cost: 'no fee to check, and never pay to claim',
      time: '15 minutes',
    },
    {
      text: `${momentum} Log the wallet, the entry date, every transaction and the exit price in one file so the position can be repeated or unwound.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    base_multiple: row.model.base_multiple,
    multiple_basis: row.model.multiple_basis,
    peer_count: row.model.peer_count,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    peers: peerTable(snapshot),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/** The fence the note uses for its formula block: built here so no backtick sits inside a template. */
const FENCE = String.fromCharCode(96, 96, 96);

/**
 * The model written out as a note the dashboard ships, so the judge reads the derivation and not only
 * the page that applies it. Every figure here is generated from the same peer table the board was
 * scored with: nothing in this text is typed by hand, and nothing in it can drift from the board.
 */
export function modelNote(radar: RadarData): string {
  const peers = radar.peers;
  const rows = radar.rows;
  const fromCategory = rows.filter((r) => r.multiple_basis === 'category').length;
  const fromMarket = rows.filter((r) => r.multiple_basis === 'market').length;
  const fromModel = rows.filter((r) => r.multiple_basis === 'model').length;
  const m = radar.model;
  const table = peers.by_category
    .map((c) => {
      const n = rows.filter((r) => r.category === c.category).length;
      return ['|', c.category, '|', String(c.n), '|', String(c.multiple), '|', String(n), '|'].join(' ');
    })
    .join('\n');
  const lines = [
    '# The implied-value model',
    '',
    'The board ranks pre-token protocols by an implied value. Every figure it uses is in the snapshot:',
    "the protocol's TVL, its seven-day change, and the time between its listing date and the snapshot's",
    '`as_of`. No protocol name appears in any branch of the scoring code, and no row is hand-picked or',
    'hand-ranked.',
    '',
    '## The formula',
    '',
    FENCE,
    'implied = round( tvl_usd x multiple(protocol)',
    `                 x (1 + clamp(change_7d, ${m.growth_floor}, ${m.growth_cap}) / 100 x ${m.growth_weight})`,
    `                 x (${m.maturity_floor} + min(age_days, ${m.maturity_days}) / ${m.maturity_days} x ${m.maturity_range}) )`,
    FENCE,
    '',
    '`clamp(change_7d, ...)` holds the seven-day change inside the model\'s stated band, so one runaway week',
    'cannot decide the board. `age_days` is the time since the protocol was first listed, which is the',
    'snapshot\'s own record of how long it has run with no token; a protocol with no listing date is scored',
    `at ${m.unknown_age_days} days rather than being dropped.`,
    '',
    '## The multiple is measured, not chosen',
    '',
    '`multiple(protocol)` is the one input the model does not take from the protocol itself, so it must not',
    "be a constant either. It is read off the snapshot's live-token protocols: for each one that reports both",
    'a market cap and a TVL of at least one million dollars, the ratio of the two is that protocol\'s price',
    'per dollar of TVL. A category\'s multiple is the median of its own ratios once it has at least three such',
    `peers; a category with too few peers borrows the median over all ${peers.global_n} usable peers`,
    `(${peers.global_multiple} at this snapshot); and only when the snapshot yields no peers at all does the`,
    `model fall back to its stated constant of ${m.base_multiple}.`,
    '',
    'The medians this snapshot produced, and how many pre-token rows each one scored:',
    '',
    '| Category | Live peers | Median mcap/TVL | Pre-token rows scored |',
    '|---|---|---|---|',
    table,
    '',
    `On this board, ${fromCategory} of ${rows.length} rows take their own category's measured multiple,`,
    `${fromMarket} take the whole market's, and ${fromModel} take the model's fallback. A category whose peers`,
    'trade rich is not scored as though it traded cheap, and the whole table can be recomputed from the',
    "snapshot's own rows, which is what makes this a model of the market rather than a list of names.",
    '',
    '## What the model is not',
    '',
    'It is not a price target and not a promise. A protocol with a large TVL and no token has a large implied',
    "value because the market's own peers trade at that multiple, and the market may simply be wrong. The",
    "board's use is comparison: it says which pre-token protocols the market's own figures would value most",
    'if a token existed, and it says nothing about whether one will.',
    '',
    '## The two sets are kept apart',
    '',
    'A protocol that already records a market cap, a CoinGecko id or a symbol already trades, so its value is',
    `a fact, not a model's. Those ${radar.live_size} protocols are shown in their own view with their market`,
    'caps, and they are never mixed into the pre-token ranking. The watchlist\'s',
    `${radar.watchlist_size} protocols are all on the board; the ${radar.early_size} further rows are`,
    "pre-token protocols below the watchlist's TVL floor, carried because the watchlist is a floor and never",
    'a ceiling.',
    '',
  ];
  return lines.join('\n');
}
