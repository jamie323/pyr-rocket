# PYR Rocket 🚀

One communal rocket. Anyone can connect a wallet and burn PYR to push it higher —
**1 PYR = 1 metre**, forever upward. 80% of every boost is burned to `0x…dEaD`;
20% fills a chest that sits every 100 m up the sky. The boost that pushes the
rocket past a chest wins the whole pool.

- Contract: `contracts/RocketClimb.sol` — **no admin, no owner, no pause.** All
  params (burn %, chest spacing, min boost) are immutable at deploy.
- Site: `site/` — static, zero dependencies, no build step. Reads via public RPC
  (works with no wallet), writes via MetaMask.
- Chain: Elysium (1339), PYR `0xa801b1A7846156d4C81bD188F96bfcb621517611`.

## Test

```bash
npm install
npm test        # 9 passing
```

## Local dev

```bash
npx hardhat node                    # terminal 1
npm run deploy:local                # terminal 2 — deploys mock PYR + rocket, seeds 5 boosts
python3 -m http.server 8899 --directory site
```

Then open:

```
http://localhost:8899/?rpc=http%3A%2F%2F127.0.0.1%3A8545&rocket=0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512&token=0x5FbDB2315678afecb367f032d93F642f64180aa3&chain=0x7a69
```

## Go live

1. `cp .env.example .env`, set `DEPLOYER_KEY` (wallet needs ELY for gas).
2. `npm run deploy:elysium` → prints the RocketClimb address.
3. Paste that address into `ROCKET_ADDRESS` in `site/rocket-client.js`.
4. Host `site/` anywhere static (Cloudflare Pages, S3, nginx — it's 3 files).
5. Optional: seed the first chest so launch day has a fat prize —
   `seedChest(amount)` is callable by anyone (approve first).

## Mechanics guarantees (tested)

- 1 PYR wei = 1 wei-metre, exactly.
- Every boost: 80% to dead address, 20% to chest pool, atomically.
- A boost crossing one *or several* chest lines opens exactly one chest,
  pays the crosser the entire pool, and the next chest moves to the first
  100 m multiple above the new altitude.
- Contract balance always equals the chest pool — nothing can get stuck.

## Selectors

Regenerate with `node scripts/selectors.cjs` if the contract changes, and update
`SEL` / `TOPIC` in `site/rocket-client.js`.
