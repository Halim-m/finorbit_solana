# Finorbit: targeted ads that pay the right wallets in USDC on Solana

[![CI](https://github.com/Halim-m/finorbit_solana/actions/workflows/ci.yml/badge.svg)](https://github.com/Halim-m/finorbit_solana/actions/workflows/ci.yml)
&nbsp;**[Live demo](https://solana.finorbit.app)** · **[Demo video (3 min)](https://youtu.be/M5WNNRZU0t8)** ·
[Try it in 2 minutes](#try-it-in-2-minutes) ·
[How CoinGecko is used](#how-the-coingecko-api-is-used) · [How Solana is used](#how-solana-is-used) ·
[Run it locally](#run-it-locally)

**Finorbit is targeted, pay-for-attention advertising for Solana projects, built on CoinGecko data.**

Instead of paying for impressions, influencer posts or airdrops that bots farm, a project chooses **exactly which
wallets it wants to reach**, for example *"holders of $10+ of BONK"* or *"meme traders in profit who are not bots"*,
and pays those people **in USDC to learn about it**. They read a short brief built from CoinGecko data and answer a
few questions; **the first N who get everything right are paid on Solana**, with their own wallet or from a Blink.

- **For projects:** an ad that reaches the right wallets and proves attention. Every paid person answered correctly,
  and bots and wallet farms are filtered out by their onchain behaviour.
- **For people:** a simple app that pays you to understand the tokens you hold or are about to buy, with the risks
  (a token health card) shown before you join.

Built for [Long Tail](https://superteam.fun/earn/hackathon/long-tail), the CoinGecko API × Superteam hackathon
(Consumer Apps).

[![Watch the 3-minute demo](https://img.youtube.com/vi/M5WNNRZU0t8/maxresdefault.jpg)](https://youtu.be/M5WNNRZU0t8)

*▶ The 3-minute demo: a campaign created from CoinGecko, Sign In With Solana, the race, a real USDC claim on devnet, and wallet segmentation.*

> Data provided by [CoinGecko](https://www.coingecko.com/?utm_source=finorbit&utm_medium=referral).

## The problem

- **Crypto marketing is untargeted and unaccountable.** Projects pay for impressions, influencer posts and airdrops.
  Most of it reaches bots and wallet farms, and nobody can tell who actually understood the project.
- **People buy long-tail tokens blind.** Thousands of new Solana tokens trade every day. Most buyers never look at who
  holds the supply, how deep the liquidity is, or whether the creator can still mint more.

## What Finorbit does

1. **Target exactly the wallets you want.** A campaign tier is an audience: holders of a token above a USD value (balance
   read on Solana mainnet, priced by CoinGecko), or a rule over 60+ metrics and behaviour scores that Finorbit builds for
   every wallet from CoinGecko's wallet data, written in plain English: *"people who bought meme coins for over $1,000 in
   the last 30 days"*. The preview shows how many people each tier reaches and what it costs.
2. **One click turns CoinGecko data into the ad.** Enter a CoinGecko coin id or any Solana mint: Finorbit writes the
   brief, the key facts and 5 to 8 quiz questions **computed from CoinGecko data** (no LLM, no hand-written answers).
3. **Pay only for proven attention.** The first N who answer everything correctly are paid. Each person gets their own
   question order and option shuffle, wrong answers cost a time penalty, and correct answers never leave the server.
4. **Rewards in USDC on Solana.** The winner claims with their own wallet, in the app or from any Blink client.
5. **Protect the people you reach.** Every campaign shows a live market card and a token health card (mint authority,
   honeypot flag, holder concentration, liquidity, pool age, wash-trading signs), so players see the risks first.
6. **Measure it.** Projects follow each campaign live: who joined, how far they got, wrong answers, finishing times,
   winners and payouts.

## Try it in 2 minutes

**The app: [solana.finorbit.app](https://solana.finorbit.app)** (rewards run on Solana devnet)

1. Choose **Look around with a demo account**. This is a shared account for browsing; it can't win.
2. Open a campaign (BONK, JUP, WIF). Scroll through the brief and key facts, the **market card**, the **token health
   card** and **who can join**.
3. To play yourself, sign in with **Phantom, Solflare or Backpack**. A new account starts with a 5-question intro quiz,
   then the campaigns open.

**The admin console: [solana.finorbit.app/api/console/](https://solana.finorbit.app/api/console/)**: read-only jury
account, password in our submission notes. Things to look at:

| Page | What you see |
| --- | --- |
| **Create from CoinGecko** | Type `bonk`, `popcat` or any Solana mint: the full draft (brief, key facts, questions with their correct answers), generated live from CoinGecko |
| **Token analysis** | Any coin id or mint: market card, every health check, GeckoTerminal score and the biggest holders |
| **Wallet analysis** | Pick one of 20 wallets trading Solana's trending pools right now (bots filtered out), or paste any wallet: holdings, realized and unrealized PnL, latest trades, a profile and the live campaigns it could join |
| **People and segments** | Describe an audience in plain English; it becomes a rule you can see and edit, and the table shows who matches |
| **Campaigns** | Every campaign with its questions, tiers, winners and payouts. The ended *Raydium (RAY) quiz* shows a completed USDC payout and the winner's claim transaction on Solscan |

The jury account can look at everything and change nothing: saving, publishing and paying are refused by the API
(`403 read_only`), and personal data (users, emails) is hidden from it.

## How it works

```mermaid
flowchart LR
    CG[("CoinGecko API<br/>coins · onchain tokens · pools<br/>holders · wallets")]
    RPC[("Solana mainnet RPC<br/>token balances")]
    API["Finorbit API<br/>(NestJS + Postgres)"]
    WEB["Web app"]
    CON["Admin console"]
    BLINK["Blink clients<br/>(dial.to, X)"]
    WAL["Winner's wallet<br/>Phantom · Solflare · Backpack"]
    SOL[("Solana devnet<br/>USDC transfer")]

    CG -->|"campaign drafts, market and<br/>health cards, holding prices"| API
    RPC -->|"SPL / Token-2022 balances"| API
    WEB --> API
    CON --> API
    BLINK -->|"Solana Action"| API
    API -->|"claim tx, signed by the treasury"| WAL
    WAL -->|"signs, pays the fee"| SOL
```

A campaign's life:

1. **Create.** The admin enters a coin id or mint; the API drafts the campaign from CoinGecko data. The admin reviews
   it and sets the tiers (by holding, by audience rule, or open to everyone).
2. **Join.** A person signs in with their Solana wallet. If the campaign needs holdings, the API reads their balance on
   mainnet, prices it with CoinGecko, picks their tier and stores that snapshot.
3. **Play.** Questions arrive one at a time in that person's own order. Scoring and the first-N race run on the server,
   in one database transaction.
4. **Pay.** When the campaign closes, the admin freezes the winners and funds the treasury. The API checks the balance
   on chain before claims open.
5. **Claim.** The winner gets a transaction the treasury has already signed, signs it in their wallet and pays the
   network fee. This works in the app and from a Blink.

## How the CoinGecko API is used

Every call is made by the API server; the key never reaches a browser. Answers are cached in memory (60 s for prices,
2 min for pools, 10 min for coin info and holders), identical requests in flight share one call, failures are
remembered briefly, and bulk work goes through a paced queue. Every screen that shows CoinGecko data credits it.

| Feature | CoinGecko endpoints |
| --- | --- |
| **Campaign drafts** (brief, key facts, questions) | `/coins/{id}` · `/onchain/networks/solana/tokens/{mint}` and `/info` · `…/tokens/{mint}/pools` · `…/tokens/{mint}/top_holders` |
| **Market card** (price, 24h change, market cap or FDV, volume, deepest pool and its DEX, 7-day chart) | `/coins/{id}` (with sparkline) · `…/tokens/{mint}/pools` · `/onchain/networks/solana/pools/{pool}/ohlcv/hour` |
| **Token health card** | `/onchain/networks/solana/tokens/{mint}/info` (GeckoTerminal score, mint and freeze authority, honeypot flag, holder distribution, deployer holding) · `…/tokens/{mint}/pools` (liquidity, pool age, 24h buys and sells) · `/coins/{id}` (7d/30d change, distance from ATH, circulating supply) |
| **Holding tiers** (USD value of what a person holds) | `/onchain/simple/networks/solana/token_price/{mints}` |
| **Trending on Solana** strip | `/onchain/networks/solana/trending_pools` · `/new_pools` |
| **Wallet analysis** | `/onchain/wallets/{address}/balances` · `/onchain/wallets/{address}/pnl` · `/onchain/networks/solana/wallets/{address}/trades` · `/onchain/networks/solana/pools/{pool}/trades` (active traders) |
| **Analytics** (nightly) | wallet `trades`, `transfers`, `pnl` and `balances` for every tracked wallet · `…/tokens/{mint}/top_traders` and `top_holders` to find real traders · `/onchain/networks/solana/tokens/multi/{mints}` and `/coins/{id}` to price and categorise every token seen |

<details>
<summary><b>How questions are generated from CoinGecko data</b></summary>

`apps/api/src/modules/market/domain/campaign-draft.ts`: deterministic templates, no LLM. They cover the token's
category, launch period, the DEX of its deepest pool, its market-cap rank range, the top-10 holders' share, the holder
count range, its native chain, the year of its all-time high and its ticker. Anything that can move during a campaign
is asked as a range and framed as "per CoinGecko data when this campaign was created". The generated *Key facts*
section states the same values, so reading the brief answers the quiz. Wrong options are plausible and never overlap
the answer. An admin reviews and edits the draft before publishing.

Generated live from `bonk`:

> *Per CoinGecko data when this campaign was created, which DEX had Bonk's deepest liquidity pool?*
> Phoenix / **Orca** / Lifinity / FluxBeam
>
> *What share of supply did the top 10 holders hold?* 10–25% / **25–50%** / 50–75% / 75%+

</details>

<details>
<summary><b>How the token health card decides</b></summary>

`apps/api/src/modules/market/domain/token-health.ts`: fixed rules, no LLM. Each check is rated *good*, *watch* or
*risk* and explained in plain words (English and Turkish). For example: mint authority still active → risk; top 10
wallets hold over 60% → risk, over 30% → watch; less than $100K of liquidity → risk; first pool younger than 30 days →
risk; 24h volume over 10× liquidity → watch (bots or wash trading). A mint authority or a honeypot flag alone makes the
overall risk high. Otherwise two red flags make it high, and one red flag or three cautions make it medium. It describes
the market; it is not financial advice.

</details>

<details>
<summary><b>What the analytics computes</b></summary>

Every night the API syncs each wallet's trades, transfers, PnL and holdings from CoinGecko, refreshes every token it
touched (price, liquidity, category; DeepSeek labels the few CoinGecko leaves uncategorised), and rebuilds 60+ metrics
per person: portfolio and size band, buying power, volume, activity, realized and unrealized PnL, win rate, holdings by
category, and behaviour scores (holder, trader, recency, DeFi native, degen, airdrop farmer, low-value activity, bot).
Audience rules filter on any of them, by token, category or DEX, within a time window, "for the first time" or as of a
past day. Design: [docs/analytics.md](docs/analytics.md).

</details>

## How Solana is used

- **Sign In With Solana.** The server writes a CAIP-122 message (domain, nonce, expiry, cluster). The wallet signs it
  with `solana:signMessage`, and the server verifies the ed25519 signature. Wallets are found through the Wallet
  Standard, so Phantom, Solflare and Backpack all work (`apps/app/lib/wallet.ts`).
- **Holdings decide the tier.** On joining, the API reads the campaign token's balance in each of the person's proven
  wallets on mainnet (`getTokenAccountsByOwner`, SPL Token and Token-2022). It prices the total with CoinGecko using
  exact integer arithmetic and stores the snapshot. If the RPC or CoinGecko is down, the answer is "unavailable", never
  a guess.
- **USDC rewards, claimed by the winner.** The claim is a v0 transaction with three instructions:
  1. create the winner's associated token account (idempotent);
  2. `transferChecked` USDC from the treasury to it;
  3. a memo `finorbit:claim:<campaign>:<entitlement>`.

  The treasury signs first; the winner is the fee payer and signs in their wallet. A row lock plus the transaction's
  `lastValidBlockHeight` make sure only one claim per reward can ever be valid at a time, so a reward is never paid
  twice.
- **Blinks.** `GET/POST /actions/claim/:campaignId` implements the Solana Actions spec (with `actions.json`, CORS and
  headers), so a winner can claim from X or any Blink client:
  `https://dial.to/?action=solana-action:<API_URL>/actions/claim/<id>&cluster=devnet`.
- **"Hold a token" tasks.** After a campaign, a bonus for holding a token for N days, checked over Solana RPC.
- **Clusters.** For the hackathon, rewards are paid on **devnet**; holdings and market data are real **mainnet** tokens.

## Built during the hackathon

Finorbit existed before 1 December 2026 as an EVM app (BSC, USDT, a Merkle distributor, wallet data from Etherscan,
Alchemy and DefiLlama). The **first commit** of this repository is that code as it stood on 12 December, minus the
mobile app and the Solidity contract. **Everything after it was built for Long Tail**, and the git history shows each
step.

| Area | Before | Built for Long Tail |
| --- | --- | --- |
| Sign-in and wallets | SIWE (EIP-4361), MetaMask | Sign In With Solana, Wallet Standard (Phantom, Solflare, Backpack) |
| Campaign creation | Written by hand | **Create from CoinGecko**: brief, key facts and questions generated from CoinGecko data |
| Campaign page | Static | Live **market card** and **token health card** |
| Who can join | Frozen wallet lists | **Holding tiers**: Solana mainnet balances priced by CoinGecko |
| Discover | None | **Trending on Solana** from CoinGecko trending and new pools |
| Rewards | BSC USDT through a Merkle distributor | **USDC on Solana**, claimed by the winner, plus a **Blink** |
| "Hold a token" tasks | EVM `balanceOf` | SPL and Token-2022 balances over Solana RPC |
| Analytics and audiences | EVM data (Etherscan, Alchemy, DefiLlama) | Rebuilt on **CoinGecko + Solana only**, with plain-English audience rules |
| Admin console | Turkish, campaigns only | English; **Token analysis**, **Wallet analysis**, analytics pages and a **read-only jury account** |

## Screenshots

| Campaigns and "Trending on Solana" | Token health card |
| --- | --- |
| ![Campaigns](docs/screenshots/campaigns.png) | ![Token health](docs/screenshots/health.png) |

| Console: token analysis | Console: wallet analysis |
| --- | --- |
| ![Token analysis](docs/screenshots/console-token.png) | ![Wallet analysis](docs/screenshots/wallet-analysis.png) |

## Run it locally

You need Docker and a CoinGecko API key. The Demo plan is enough for everything except the wallet analysis, which
needs a paid plan such as Analyst.

```bash
git clone https://github.com/Halim-m/finorbit_solana && cd finorbit_solana
cp .env.example .env          # then put your CoinGecko key in .env
docker compose up --build
```

| | |
| --- | --- |
| Web app | http://localhost:3000. Choose *Look around with a demo account* |
| Admin console | http://localhost:8000/console/. Password: `ADMIN_PASSWORD` from `.env` |
| API | http://localhost:8000 |

On first start, a seed step creates three live campaigns from CoinGecko data (BONK, JUP, WIF), so the app has
something to show right away. In the console, **Create from CoinGecko** makes more from any coin id or Solana mint.

**To test USDC claims on devnet:**

1. Create a treasury keypair: `solana-keygen new -o treasury.json`.
2. Put the file's contents in `TREASURY_SECRET_KEY` in `.env`.
3. Fund it with devnet SOL ([faucet.solana.com](https://faucet.solana.com)) and devnet USDC
   ([faucet.circle.com](https://faucet.circle.com)).
4. Close a campaign, then in the console go to **Payout → Prepare → Check funding**.

Winners then claim from the Wallet page or the Blink.

<details>
<summary><b>Development setup (without Docker for the apps)</b></summary>

Requires Node 24 and pnpm (`corepack enable`).

```bash
pnpm install && pnpm turbo run build
docker run -d --name finorbit-pg -e POSTGRES_USER=finorbit -e POSTGRES_PASSWORD=finorbit -e POSTGRES_DB=finorbit -p 5432:5432 postgres:16-alpine
cp apps/api/.env.example apps/api/.env               # fill COINGECKO_API_KEY and APP_JWT_SECRET
set -a; . apps/api/.env; set +a
pnpm --filter @finscope/api db:migrate && pnpm --filter @finscope/api start     # http://localhost:8000
cd apps/app && NEXT_PUBLIC_API_URL=http://localhost:8000 pnpm dev               # http://localhost:3000
```

Every API setting is documented in [`apps/api/.env.example`](apps/api/.env.example).

</details>

## Code and quality

| Path | What it is |
| --- | --- |
| `apps/api` | NestJS + Fastify + Drizzle (Postgres). A modular monolith: each feature is a hexagonal module (`domain / ports / application / infrastructure / http`) and ESLint enforces the boundaries. Main modules: `market` (CoinGecko, token health, drafts), `quiz` and `campaigns` (the race), `rewards` (USDC claims, Blinks), `wallets` and `identity` (Sign In With Solana), `analytics` |
| `apps/app` | The web app and landing page (Next.js static export), in English and Turkish |
| `apps/admin` | The admin console (React + Vite), served by the API at `/console/` |
| `packages/contracts` | zod schemas: the API contract, with a generated [`openapi.json`](packages/contracts/openapi.json) |
| `packages/chain` | Solana helpers: Sign In With Solana, addresses, USDC units, the claim transaction builder |

- **Tests:** 65 test files: unit tests, recorded CoinGecko responses, and API integration tests against a real
  Postgres (Testcontainers). CI runs typecheck, lint, tests and build on every push.
- **Fairness:** correct answers never leave the server. Each person gets their own question order and option shuffle.
  Wrong answers carry a time penalty. Winner places are taken in one transaction.
- **Security:** API keys and the treasury key live only on the server. Every commit is scanned for leaked
  secrets (gitleaks). Sign-in is rate-limited and can require a captcha. The web app ships a strict Content-Security-Policy.

Package names keep the project's original `@finscope/*` scope.

## Extra features

- Leaderboards
- A profile summary built from the analytics
- Notifications
- Support requests
- Reward steps (follow on X, join a Telegram group)
- Read-only exchange connections (Binance, OKX, Bybit, Coinbase) that add a person's exchange trading to their profile

Each switches off cleanly when its key is not set, so the core app needs only CoinGecko and a Solana RPC.

## License

[MIT](LICENSE).
