export interface FarmContext {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  is_watchlist: boolean;
}

interface ChainProfile {
  gasToken: string;
  txFeeUsd: number;
  bridgeNote: string;
}

const CHAIN_PROFILES: Record<string, ChainProfile> = {
  Ethereum: { gasToken: 'ETH', txFeeUsd: 8, bridgeNote: 'Ethereum mainnet during off-peak gwei' },
  Arbitrum: { gasToken: 'ETH', txFeeUsd: 1, bridgeNote: 'Arbitrum One L2' },
  Base: { gasToken: 'ETH', txFeeUsd: 1, bridgeNote: 'Base L2' },
  Optimism: { gasToken: 'ETH', txFeeUsd: 1, bridgeNote: 'OP Mainnet' },
  Solana: { gasToken: 'SOL', txFeeUsd: 1, bridgeNote: 'Solana mainnet' },
  Sui: { gasToken: 'SUI', txFeeUsd: 1, bridgeNote: 'Sui mainnet' },
  Bitcoin: { gasToken: 'BTC', txFeeUsd: 6, bridgeNote: 'Bitcoin L1 / wrapped rails' },
  Starknet: { gasToken: 'STRK/ETH', txFeeUsd: 1, bridgeNote: 'Starknet mainnet' },
  TON: { gasToken: 'TON', txFeeUsd: 1, bridgeNote: 'TON mainnet' },
  Avalanche: { gasToken: 'AVAX', txFeeUsd: 2, bridgeNote: 'Avalanche C-Chain' },
  Polygon: { gasToken: 'POL', txFeeUsd: 1, bridgeNote: 'Polygon PoS' },
  BSC: { gasToken: 'BNB', txFeeUsd: 1, bridgeNote: 'BNB Smart Chain' },
  Aptos: { gasToken: 'APT', txFeeUsd: 1, bridgeNote: 'Aptos mainnet' },
  Mantle: { gasToken: 'MNT', txFeeUsd: 1, bridgeNote: 'Mantle L2' },
  Hyperliquid: { gasToken: 'HYPE/USDC', txFeeUsd: 1, bridgeNote: 'Hyperliquid L1' },
};

function chainProfile(chains: string[]): { primary: string; secondary: string | null; profile: ChainProfile } {
  const primary = chains.length > 0 ? chains[0]! : 'Ethereum';
  const secondary = chains.length > 1 ? chains[1]! : null;
  const profile = CHAIN_PROFILES[primary] ?? {
    gasToken: 'native gas',
    txFeeUsd: primary.toLowerCase().includes('eth') ? 6 : 2,
    bridgeNote: `${primary} network`,
  };
  return { primary, secondary, profile };
}

function positionSizeUsd(tvl: number): number {
  if (tvl >= 500_000_000) return 500;
  if (tvl >= 50_000_000) return 250;
  if (tvl >= 15_000_000) return 100;
  return 50;
}

function holdDurationDays(ageDays: number, change7d: number | null): number {
  if (ageDays > 0 && ageDays < 180) return 60;
  if (change7d !== null && change7d > 25) return 56;
  if (ageDays >= 730) return 30;
  return 45;
}

function tvlLabel(tvl: number): string {
  if (tvl >= 1e9) return `$${(tvl / 1e9).toFixed(2)}B`;
  if (tvl >= 1e6) return `$${(tvl / 1e6).toFixed(1)}M`;
  return `$${Math.round(tvl / 1e3)}K`;
}

function clampStep(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 600) return clean;
  return `${clean.slice(0, 597).trimEnd()}...`;
}

/**
 * Generates 5 concrete, category-tailored farming steps for a pre-token protocol.
 * Every step explicitly specifies both a dollar/fee cost and a time commitment.
 */
export function buildFarmSteps(ctx: FarmContext): string[] {
  const { primary, secondary, profile } = chainProfile(ctx.chains);
  const stake = positionSizeUsd(ctx.tvl_usd);
  const gas = profile.txFeeUsd;
  const holdDays = holdDurationDays(ctx.age_days, ctx.change_7d);
  const cat = (ctx.category ?? 'DeFi').trim();
  const catLower = cat.toLowerCase();
  const tvlStr = tvlLabel(ctx.tvl_usd);

  const step1 =
    `Fund a dedicated farming wallet on ${profile.bridgeNote} with $${stake} in stables/base collateral plus $${gas * 3} in ${profile.gasToken} for gas fees; verify ${ctx.name}'s contract addresses before signing (~$${gas} setup gas cost, 8 minutes).`;

  let step2: string;
  let step3: string;

  if (catLower.includes('dex')) {
    const swapFee = Math.max(1, Math.round(stake * 0.003));
    step2 =
      `Execute two spot swaps totaling $${stake} across ${ctx.name}'s deepest ${primary} pool (${tvlStr} TVL), then deposit $${Math.round(stake * 0.8)} into a tight-range LP position ($${stake} capital, ~$${swapFee + gas} pool & gas cost, 15 minutes).`;
    step3 = secondary
      ? `Rebalance the ${ctx.name} LP range once weekly and route a cross-pair swap on ${secondary} so multi-chain volume is logged ($${gas * 2} weekly gas and swap fees, 12 minutes per week).`
      : `Collect accrued LP fees and rebalance your ${ctx.name} liquidity ticks weekly to maintain active fee share ($${gas} weekly gas cost, 10 minutes per week).`;
  } else if (catLower.includes('lend') || catLower.includes('collateral')) {
    step2 =
      `Supply $${stake} of blue-chip collateral to ${ctx.name} on ${primary} and borrow $${Math.round(stake * 0.35)} at <45% LTV to generate both lender and borrower points ($${gas * 2} gas plus ~5% APR borrow interest cost, 14 minutes).`;
    step3 = secondary
      ? `Monitor health factor above 2.0 and repay or top up $${Math.round(stake * 0.1)} across ${ctx.name}'s ${primary}/${secondary} markets every two weeks ($${gas} gas & interest cost, 10 minutes bi-weekly).`
      : `Loop or partially repay $${Math.round(stake * 0.1)} on ${ctx.name} every 14 days to keep debt-side activity continuous ($${gas} gas & interest fee, 10 minutes every 2 weeks).`;
  } else if (catLower.includes('deriv') || catLower.includes('options') || catLower.includes('interest rate')) {
    const feeEst = Math.max(1, Math.round(stake * 0.002));
    step2 =
      `Deposit $${stake} USDC margin into ${ctx.name} on ${primary} and open a delta-neutral or low-leverage (2x) position to register maker/taker volume ($${feeEst + gas} trading & gas fees, 15 minutes).`;
    step3 =
      `Generate $${stake * 4} of weekly notional volume on ${ctx.name} using limit orders to earn maker rebates while hedging spot exposure ($${feeEst * 2} net trading fee cost, 20 minutes per week).`;
  } else if (catLower.includes('rwa') || catLower.includes('cedefi') || catLower.includes('card') || catLower.includes('payment')) {
    step2 =
      `Complete ${ctx.name}'s onboarding/mint flow on ${primary} to acquire $${stake} of its yield-bearing RWA or payment instrument ($${gas + 2} mint & gas fee, 20 minutes).`;
    step3 =
      `Hold or spend/settle a recurring $${Math.round(stake * 0.2)} transfer through ${ctx.name} every two weeks to prove real utility usage ($${gas} settlement fee cost, 10 minutes every 2 weeks).`;
  } else if (catLower.includes('risk curator') || catLower.includes('allocator') || catLower.includes('vault')) {
    step2 =
      `Deposit $${stake} USDC or ETH into ${ctx.name}'s flagship curated vault on ${primary} (${tvlStr} TVL), confirming withdrawal queue terms ($${gas} deposit gas cost, 12 minutes).`;
    step3 = secondary
      ? `Split an additional $${Math.round(stake * 0.25)} into a secondary ${ctx.name} strategy on ${secondary} and verify receipt-token balances bi-weekly ($${gas} gas fee, 10 minutes bi-weekly).`
      : `Claim or compound receipt-token incentives inside ${ctx.name} every 14 days and verify vault utilization ($${gas} gas cost, 8 minutes every 2 weeks).`;
  } else if (catLower.includes('basis') || catLower.includes('stable') || catLower.includes('cdp') || catLower.includes('dual-token')) {
    step2 =
      `Lock $${stake} of collateral on ${ctx.name} (${primary}) to mint ~$${Math.round(stake * 0.6)} of its synthetic dollar or basis asset at a safe >180% collateral ratio ($${gas * 2} mint & gas fee, 15 minutes).`;
    step3 =
      `Stake the minted ${ctx.name} synthetic asset into the protocol stability pool or s-wrapper to stack base yield plus points ($${gas} staking fee cost, 10 minutes per week).`;
  } else if (catLower.includes('bridge')) {
    const bridgeFee = Math.max(2, Math.round(stake * 0.0015) + gas);
    step2 =
      `Bridge $${stake} USDC from ${primary} to ${secondary ?? 'a supported L2'} via ${ctx.name}, keeping the destination address active ($${bridgeFee} bridge & relayer fee, 12 minutes).`;
    step3 =
      `Execute a return transfer of $${Math.round(stake * 0.5)} through ${ctx.name} every two weeks so outbound and inbound routes are recorded ($${bridgeFee} round-trip fee cost, 12 minutes bi-weekly).`;
  } else if (catLower.includes('restak') || catLower.includes('staking') || catLower.includes('btc')) {
    step2 =
      `Stake or delegate $${stake} of base asset through ${ctx.name} on ${primary} to receive its liquid receipt token ($${gas} staking gas cost, 12 minutes).`;
    step3 =
      `Keep the ${ctx.name} receipt token deployed in a whitelisted DeFi pool on ${primary} rather than idle in your wallet ($${gas} pool deposit fee, 10 minutes per week).`;
  } else if (catLower.includes('yield') || catLower.includes('farm') || catLower.includes('index')) {
    step2 =
      `Deposit $${stake} into ${ctx.name}'s active yield vault or PT/YT tranche on ${primary} (${tvlStr} TVL) before epoch cutoff ($${gas} deposit fee cost, 14 minutes).`;
    step3 =
      `Roll matured tranches or harvest pending yield on ${ctx.name} at each bi-weekly epoch boundary ($${gas} rollover gas fee, 10 minutes every 2 weeks).`;
  } else if (catLower.includes('prediction')) {
    step2 =
      `Fund $${stake} USDC into ${ctx.name} on ${primary} and place split maker orders across two high-liquidity markets ($${gas + 1} order & gas cost, 15 minutes).`;
    step3 =
      `Rotate $${Math.round(stake * 0.5)} across active weekly markets on ${ctx.name} to maintain open interest and resolved volume ($${gas + 1} weekly spread & gas cost, 15 minutes per week).`;
  } else {
    step2 =
      `Deposit $${stake} into ${ctx.name}'s primary ${cat} contract on ${primary} (${tvlStr} TVL) and hold the position receipt ($${gas} deposit gas cost, 12 minutes).`;
    step3 =
      `Perform one qualifying interaction on ${ctx.name} (${secondary ? `alternating ${primary} and ${secondary}` : `on ${primary}`}) every week ($${gas} weekly gas fee, 10 minutes per week).`;
  }

  const momentumNote =
    ctx.change_7d !== null && ctx.change_7d > 15
      ? `TVL rose +${ctx.change_7d.toFixed(1)}% in 7d, so enter before caps tighten`
      : `maintain unbroken snapshot eligibility across multiple epochs`;

  const step4 =
    `Hold the $${stake} ${ctx.name} position continuously for ${holdDays} days (${momentumNote}); budget $${gas} exit gas fee with $0 early-exit penalty assumed unless vault terms lock for ${holdDays} days.`;

  const step5 =
    `Log transaction hashes and ${ctx.name} points snapshots in a ledger, audit approvals via a local allowance check, and unwind only after official token distribution announcements ($${gas} unwind gas cost, 10 minutes).`;

  return [step1, step2, step3, step4, step5].map(clampStep);
}
