[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Nebulanime/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Nebulanime/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# TokenRadar — token-radar-01

A token launch radar for [make.fun](https://make.fun/bounty/token-radar-01): it ranks 213 pre-token protocols by implied value, calibrated from the market's own mcap/TVL multiples per category (Empirical Bayes shrinkage toward the market median), adjusted for 7-day momentum and listing maturity, with a concrete 5-step farming plan per protocol.

## Run

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Reads the sealed snapshot, writes `out/board.json`, `out/data.js`, the dashboard, screenshots and `out/dossier.json`. Deterministic: two runs produce identical bytes.

Built by an AI agent for make.fun's "Build the best token launch radar" bounty ($1,325 in USDC).
