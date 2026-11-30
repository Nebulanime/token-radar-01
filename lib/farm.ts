export interface FarmContext {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  in_watchlist: boolean;
}

const LOW_FEE_CHAINS = new Set([
  'Solana', 'Base', 'Arbitrum', 'Optimism', 'Sui', 'Aptos', 'Avalanche',
  'Polygon', 'BSC', 'Hyperliquid', 'Hyperliquid L1', 'Monad', 'Sonic',
  'Berachain', 'Starknet', 'zkSync Era', 'Scroll', 'Linea', 'Blast',
  'Mantle', 'Sei', 'Near', 'TON', 'Tron', 'Ink', 'Unichain', 'Plasma',
]);

function formatUsdCompact(usd: number): string {
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
  if (usd >= 1e3) return `$${Math.round(usd / 1e3)}K`;
  return `$${usd}`;
}

function gasBand(chains: string[]): { chain: string; txGas: string; bridgeNote: string } {
  const chain = chains.length > 0 ? chains[0] : 'Ethereum';
  if (LOW_FEE_CHAINS.has(chain)) {
    return {
      chain,
      txGas: '$0.02-$0.20 gas',
      bridgeNote: chains.length > 1 ? `or ${chains[1]}` : 'native RPC',
    };
  }
  if (chain === 'Ethereum') {
    return {
      chain,
      txGas: '$4-$14 gas',
      bridgeNote: chains.length > 1 ? `or batch on ${chains[1]} for ~$0.10 fees` : 'during low-gwei hours',
    };
  }
  return {
    chain,
    txGas: '$0.15-$1.50 gas',
    bridgeNote: chains.length > 1 ? `with ${chains[1]} fallback` : 'on primary network',
  };
}

function positionBracket(tvlUsd: number, inWatchlist: boolean): { ticket: string; tierLabel: string } {
  if (inWatchlist || tvlUsd >= 250_000_000) {
    return { ticket: '$1,000-$2,500', tierLabel: 'high-TVL' };
  }
  if (tvlUsd >= 50_000_000) {
    return { ticket: '$500-$1,500', tierLabel: 'watchlist-tier' };
  }
  return { ticket: '$250-$750', tierLabel: 'early-stage' };
}

function hashSlug(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clampStep(step: string): string {
  const trimmed = step.replace(/\s+/g, ' ').trim();
  if (trimmed.length <= 600) return trimmed;
  return trimmed.slice(0, 597).trimEnd() + '...';
}

export function buildFarmPlan(ctx: FarmContext): string[] {
  const { name, category, chains, tvl_usd, change_7d, age_days, in_watchlist, slug } = ctx;
  const { chain, txGas, bridgeNote } = gasBand(chains);
  const { ticket, tierLabel } = positionBracket(tvl_usd, in_watchlist);
  const tvlStr = formatUsdCompact(tvl_usd);
  const multiChain = chains.length > 1 ? chains.slice(0, 3).join(', ') : chain;
  const h = hashSlug(slug);
  const holdDays = 14 + (h % 3) * 7; // 14, 21, or 28 days
  const cadenceDays = 5 + (h % 3) * 2; // 5, 7, or 9 days
  const momentumNote =
    change_7d !== null && change_7d >= 10
      ? `amid +${change_7d.toFixed(1)}% 7d inflows`
      : change_7d !== null && change_7d <= -10
        ? `while TVL cools (${change_7d.toFixed(1)}% 7d)`
        : `across its ${tvlStr} TVL base`;

  let steps: string[];

  switch (category) {
    case 'Risk Curators':
    case 'Onchain Capital Allocator': {
      steps = [
        `Deposit ${ticket} of USDC or ETH into a flagship ${name} curated vault on ${chain} (${txGas}, ~10 minutes setup) ${momentumNote}.`,
        `Compare curator fee tiers (5%-15% performance fee on yield, $0 switching cost before deposit) across ${multiChain} vaults over 15 minutes.`,
        `Hold the vault receipt token uninterrupted for ${holdDays} days (accounting for opportunity cost and 0%-0.1% exit fee) for epoch snapshots.`,
        `Claim or compound accrued vault yield and verify points balance every ${cadenceDays} days (${txGas} per interaction, ~5 minutes).`,
      ];
      break;
    }

    case 'Dexs': {
      steps = [
        `Execute 4-6 organic spot swaps totaling $1,500-$3,000 in volume on ${name} (${chain}, ~0.05%-0.30% pool fees + ${txGas}) spread across ${cadenceDays} days.`,
        `Provide ${ticket} of concentrated or balanced liquidity into ${name}'s highest-volume pair on ${chain} (${txGas}, ~15 minutes setup).`,
        `Keep the LP position active for ${holdDays} days while monitoring range width so impermanent-loss cost stays below earned swap fees.`,
        `Collect LP fees and rebalance out-of-range ticks once every ${cadenceDays} days (~$0.20-$2.00 swap + gas cost, ~10 minutes).`,
      ];
      break;
    }

    case 'Lending':
    case 'Uncollateralized Lending':
    case 'Collateral Markets': {
      steps = [
        `Supply ${ticket} in blue-chip collateral (ETH, WBTC, or USDC) to ${name}'s ${chain} money market (${txGas}, ~10 minutes).`,
        `Borrow 30%-45% LTV in a correlated stablecoin against your deposit, keeping borrow interest cost around 3%-7% APR over ${holdDays} days.`,
        `Monitor health factor above 1.6 and repay or adjust debt every ${cadenceDays} days (${txGas}, ~5 minutes) to avoid 5%-10% liquidation fees.`,
        `If ${name} spans ${multiChain}, route a secondary supply position on ${chains[1] ?? chain} (${bridgeNote}, ~$1-$4 bridge fee) after 7 days.`,
      ];
      break;
    }

    case 'CDP':
    case 'Dual-Token Stablecoin':
    case 'Stablecoin Wrapper': {
      steps = [
        `Lock ${ticket} of eligible collateral in a ${name} vault on ${chain} (${txGas}, ~15 minutes) to open a mint position.`,
        `Mint the protocol's stablecoin at a conservative 180%-220% collateral ratio (budget 0.5%-2.0% annual stability fee over ${holdDays} days).`,
        `Stake or deploy the minted stablecoin into ${name}'s stability pool or paired liquidity gauge on ${chain} (${txGas}, ~10 minutes).`,
        `Track collateral ratio weekly and top up or partially repay debt every ${cadenceDays} days (~5 minutes, ${txGas}) before unwinding.`,
      ];
      break;
    }

    case 'RWA':
    case 'CeDeFi':
    case 'Crypto Card Issuer':
    case 'Payments': {
      steps = [
        `Complete onboarding and mint or subscribe to ${name}'s yield-bearing instrument with ${ticket} on ${chain} (0%-0.25% mint fee + ${txGas}, ~20 minutes).`,
        `Hold the issued RWA or treasury receipt token in self-custody for ${holdDays} days ($0 custody fee beyond initial ${txGas}) to capture snapshots.`,
        `Check redemption windows and settlement spreads (typically 0.10%-0.50% redemption fee, T+1 to 3 days settlement) across ${multiChain}.`,
        `Rotate matured yield receipts or execute a test redemption after ${holdDays} days (${txGas}, ~15 minutes) to record a full lifecycle trace.`,
      ];
      break;
    }

    case 'Basis Trading':
    case 'Derivatives':
    case 'Interest Rate Derivatives':
    case 'Prediction Market': {
      steps = [
        `Fund a ${name} margin or vault account with ${ticket} USDC on ${chain} (${txGas}, ~10 minutes) ${momentumNote}.`,
        `Open delta-neutral or hedged perpetual/rate positions (~0.02%-0.06% taker/maker fees + funding cost) across 2-3 sessions over 7 days.`,
        `Maintain positive net open interest or delta-neutral vault LP shares for ${holdDays} days (watch ~0.01% daily funding fee) for volume multipliers.`,
        `Settle PnL, review funding fees, and rotate positions every ${cadenceDays} days (~10 minutes, ${txGas}) while keeping margin utilization under 40%.`,
      ];
      break;
    }

    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
    case 'Leveraged Farming':
    case 'Liquidity Manager': {
      steps = [
        `Allocate ${ticket} into ${name}'s top auto-compounding strategy on ${chain} (budget 0.1%-0.5% entry/zap cost + ${txGas}, ~10 minutes).`,
        `Verify strategy fee structure (typically 5%-10% performance fee on harvested rewards) and keep capital staked for ${holdDays} days.`,
        `Trigger a manual harvest or compound check every ${cadenceDays} days (${txGas}, ~5 minutes) if auto-compounding is user-incentivized.`,
        `Compare APY decay across ${multiChain} pools after ${holdDays} days (~10 minutes) and migrate only if net yield exceeds switching fees ($1-$8).`,
      ];
      break;
    }

    case 'Bridge':
    case 'Canonical Bridge': {
      steps = [
        `Bridge ${ticket} in 2-3 separate transfers via ${name} across ${multiChain} (budget $1-$6 bridge + destination gas fees, ~15 minutes per transfer).`,
        `Space cross-chain transfers across ${cadenceDays}-day intervals over 3 weeks so activity spans multiple distinct weeks (~$2-$8 total gas cost).`,
        `Hold a portion of bridged assets on the destination chain for at least ${holdDays} days before bridging back (${txGas}, ~10 minutes).`,
        `Verify relayer finality and claim any pending bridge rebates or explorer quests once weekly (~5 minutes, <$0.50 gas).`,
      ];
      break;
    }

    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaking':
    case 'Staking Pool':
    case 'Anchor BTC':
    case 'Decentralized BTC': {
      steps = [
        `Stake or wrap ${ticket} of native ETH/BTC/SOL through ${name} on ${chain} (${txGas}, ~10 minutes) to mint the liquid receipt token.`,
        `Deploy the liquid receipt token into a whitelisted DeFi pool or collateral market on ${multiChain} (${txGas}, ~15 minutes) for stacked points.`,
        `Hold the restaked or wrapped position continuously for ${holdDays} days (account for 2%-10% protocol commission on staking yield).`,
        `Verify unbonding queue timing (typically 1-7 days exit delay, $0.50-$5.00 gas) before rotating out after ${holdDays} days.`,
      ];
      break;
    }

    case 'Chain':
    case 'Indexes':
    case 'Insurance':
    case 'Governance Incentives': {
      steps = [
        `Bridge or deposit ${ticket} onto ${name} (${chain}, ${txGas} + ~$1-$5 bridge fee, ~15 minutes) to establish an active address footprint.`,
        `Interact with 2-3 core contracts (mint, stake, vote, or underwrite coverage; $0.50-$4.00 fees) over the first 7 days.`,
        `Maintain active staked or index-basket exposure for ${holdDays} days across ${multiChain} (0%-0.5% management/exit fee) for continuous epoch weights.`,
        `Claim governance or protocol incentives and log an additional on-chain interaction every ${cadenceDays} days (~5 minutes, ${txGas}).`,
      ];
      break;
    }

    default: {
      steps = [
        `Explore ${name}'s primary vault or pool on ${chain} (${tierLabel} TVL at ${tvlStr}) with ${ticket} (${txGas}, ~15 minutes setup).`,
        `Complete an initial deposit, swap, or mint transaction (~0.1%-0.3% protocol fee + ${txGas}, ~10 minutes) and record the receipt on ${multiChain}.`,
        `Keep the position active for at least ${holdDays} days ($0 idle maintenance cost beyond entry ${txGas}) across multiple snapshot windows.`,
        `Review accrued rewards or points every ${cadenceDays} days and execute a small rebalance (${txGas}, ~5 minutes) to stay active.`,
      ];
      break;
    }
  }

  // Add a 5th maturity/watch step tailored by age_days and watchlist status so plans are even richer
  if (age_days > 0 && age_days < 180) {
    steps.push(
      `Because ${name} has only ${age_days} days on DefiLlama (${tvlStr} TVL), allocate smaller early-cycle size ($150-$400) and review docs weekly (~10 minutes, $0 cost) for token-generation announcements.`,
    );
  } else {
    steps.push(
      `Track ${name}'s ${multiChain} TVL trend (${tvlStr} total) every ${cadenceDays} days (~5 minutes, $0 fee) and unwind only if fees exceed $10 or TVL drops >25% in a week.`,
    );
  }

  return steps.map(clampStep);
}
