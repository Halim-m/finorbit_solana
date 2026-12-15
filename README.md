# Finorbit — learn the tokens you hold, earn USDC on Solana

Finorbit is a quiz-to-earn app. A crypto project runs a short campaign about itself: people read a brief, answer a few
questions, and the first N who get every answer right win a fixed reward. This repository is the **Solana + CoinGecko**
edition built for the [Long Tail hackathon](https://superteam.fun/earn/hackathon/long-tail) (CoinGecko API × Superteam).

**This is the whole product, not an excerpt:** the API, the web app, the admin console and the analytics engine, with
every feature in the code. The only chain is Solana and the only market and onchain data source is CoinGecko.

- **CoinGecko data drives the product.** A campaign is created from a CoinGecko coin id or a Solana mint. CoinGecko data
  writes its content and its questions, the answers are computed on the server, and each campaign page shows a live
  market card. Who may join, and for how much, is decided by the CoinGecko price of the tokens a person really holds.
- **Solana does the rest.** People sign in with a Solana wallet (Phantom, Solflare, Backpack). Holdings are read from
  Solana mainnet. Rewards are USDC on Solana, claimed by the winner with their own wallet, in the app or as a **Blink**.

> Data provided by [CoinGecko](https://www.coingecko.com/).

**Live demo: [solana.finorbit.app](https://solana.finorbit.app)** (rewards on Solana devnet). Sign in with a Solana
wallet to play as yourself (a new account starts with the short intro quiz), or choose **Look around with a demo
account** to see the campaigns straight away. The demo account is shared, so it is for browsing, not for winning.

### For judges

1. **The app**: open [solana.finorbit.app](https://solana.finorbit.app), choose *Look around with a demo account*, open
   a campaign (BONK, JUP, WIF): the CoinGecko market card, the **token health card** and the holding tiers are on the
   campaign page. With Phantom (devnet) you can play a quiz yourself.
2. **The console** (read-only jury account): [solana.finorbit.app/api/console/](https://solana.finorbit.app/api/console/),
   password in our submission notes.
   - *People and Segments* (the analytics): describe an audience **in plain English** ("people who bought meme coins
     for over $1,000 in the last 30 days", "wallets holding JUP worth over $500") and DeepSeek turns it into a rule
     you can see and edit in the builder; the table shows who matches, with any metric as a column. Open a person for
     their scores, holdings, PnL, category and DEX breakdowns, and check a rule against them condition by condition.
     The population is real: app accounts plus Solana wallets tracked through CoinGecko (active traders of trending
     pools, top holders and top traders of JUP, BONK, WIF, POPCAT…), synced every night.
   - *Campaigns → segment audience*: a campaign tier can be a segment rule; the preview shows how many people and app
     accounts each tier reaches, and a campaign can be listed only to the accounts that may join it.
   - *Overview* and *System*: what was synced, charts of the data, and the nightly jobs with their logs.
   - *Token analysis*: type any CoinGecko coin id or Solana mint (`bonk`, `popcat`, a pump.fun mint) to get the market
     card, the health checks with GeckoTerminal's score and the biggest holders.
   - *Wallet analysis*: pick one of twenty people trading Solana's trending pools right now (bots filtered out by their
     own trading pace), or paste any wallet, to see its holdings and their liquidity, realized and unrealized PnL, latest trades, a profile (whale, bot-like,
     long-tail heavy, in profit…) and the live campaigns it could join, at which tier.
   - *Create from CoinGecko*: preview the campaign Finorbit drafts for that token: brief, key facts and questions with
     the correct answers, all computed from CoinGecko data.
   - *Campaigns*: every campaign with its questions and answers, tiers, winners and payouts. The ended *Raydium (RAY)
     quiz* shows a completed USDC payout with the winner's claim transaction on Solscan.

   The jury account can look at everything and change nothing: saving, publishing, closing and paying are refused by
   the API (`403 read_only`), and personal data (users, emails) is not open to it.

## What is in the code

Every feature of the live product is here (`apps/api/src/modules/*`, one hexagonal module each):

| Feature | Where |
| --- | --- |
| Quiz engine and the first-N race: per-person question order and option shuffles, wrong-answer penalty, scoring and winner places in one transaction, live tier counters | `quiz`, `campaigns` |
| Campaigns: tiers, holding rules, segment audiences, intro (onboarding) quiz, scheduling, close and results | `campaigns`, `quiz` |
| "Create from CoinGecko", market card, token health card, trending, token and wallet analysis | `market` |
| Accounts: Sign In With Solana, wallet linking with signatures, demo account, admin password, read-only jury role, account merge and deletion | `identity`, `wallets`, `accounts` |
| USDC rewards: payout freeze, funding check on chain, claim transaction, Solana Action / Blink | `rewards` |
| Reward steps before a payout (follow on X, join a Telegram group) and holding tasks after a campaign (hold a token for N days for a bonus, checked over Solana RPC) | `social`, `tasks` |
| Analytics: nightly wallet sync from CoinGecko, token categories, daily facts, metrics and scores, segment rule language, plain-English rules | `analytics`, `insights` |
| Exchange connections: a person adds a read-only Binance, OKX, Bybit or Coinbase API key (stored encrypted, keys that can trade or withdraw are refused) so their exchange trading counts toward their profile | `exchanges` |
| Profile summary, leaderboards, notifications, support requests | `profile`, `leaderboards`, `notifications`, `support` |
| Web app (landing page and app) and the admin console | `apps/app`, `apps/admin` |

External services: **CoinGecko** (required) and a **Solana RPC** (public endpoints by default). Optional, each feature
switches off cleanly when its key is unset: DeepSeek (plain-English rules and labels for tokens CoinGecko leaves
uncategorised), the exchanges' public APIs (only when a person connects their own read-only key), twitterapi.io and an X app (the "follow on X" step), a Telegram bot (the "join Telegram" step), SMTP
(email sign-in codes), Cloudflare Turnstile (captcha).

## What was built for the hackathon

Finorbit existed before 1 December 2026 as an EVM app: BSC, USDT, a Merkle distributor and wallet lists from our own
analytics. The first commit of this repository is that code, minus analytics, mobile and the Solidity contract, as it
stood on 12 December. **Everything after the first commit was built during the hackathon:**

| Area | Before | Built for Long Tail |
| --- | --- | --- |
| Sign-in and wallets | SIWE (EIP-4361), MetaMask | Sign In With Solana (ed25519), Wallet Standard picker (Phantom, Solflare, Backpack) |
| Campaign creation | Written by hand | **"Create from CoinGecko"**: a draft with content, key facts and 5–8 questions generated from CoinGecko data |
| Who can join | Frozen wallet lists | **Holding tiers**: e.g. "hold ≥ $10 of BONK → $5 reward". Balances come from Solana mainnet RPC and prices from CoinGecko onchain |
| Campaign page | Static | Live market card: price, 24h change, market cap or FDV, volume, top pool and its DEX, 7d sparkline |
| Discover | None | "Trending on Solana" strip from CoinGecko trending and new pools |
| Rewards | BSC USDT, Merkle distributor funded through a Safe | **USDC on Solana**: claim tx partially signed by the treasury, signed and paid for by the winner |
| Sharing | None | **Solana Action / Blink** to claim a reward from X or any Blink client |
| "Hold a token" tasks | viem `balanceOf` | SPL and Token-2022 balance over Solana RPC |
| Token risk | None | **Token health card** on every campaign page: contract authorities, honeypot flag, holder concentration, deployer holding, liquidity, pool age, 24h buys and sells, volume vs liquidity, volatility, drawdown and circulating supply, with an overall risk level |
| Admin console | Turkish, campaigns only | English; **Token analysis** page (market, health, top holders, one click to a campaign); **Wallet analysis** page; a **read-only jury account** |
| Wallet analysis | Our own analytics database | **CoinGecko wallet endpoints**: holdings, PnL and trades of any Solana wallet, a rule-based profile, and which live campaigns it would qualify for |
| Analytics and targeting | EVM sync (Etherscan, Alchemy), DefiLlama prices, exchange keys | Rebuilt on **CoinGecko + Solana only**: wallet trades, transfers, PnL and daily holdings from CoinGecko; token categories from CoinGecko (DeepSeek labels the rest); 60+ metrics and behaviour scores; a segment rule language with time windows; plain-English rules; segment-based campaign tiers and audiences; the app's "My profile" summary, metric leaderboards |

## How CoinGecko API is used

Every CoinGecko call is made by the API server. The key never reaches the browser. Responses are cached in memory,
identical concurrent requests share one call, and failures are remembered briefly: 60 s for prices, 2 min for pools,
10 min for coin info and holders.

| Endpoint | Used for |
| --- | --- |
| `/coins/{id}` (with 7d sparkline) | Campaign draft (description, categories, genesis date, ATH, market cap rank, Solana platform address), market card, health card (7d/30d change, distance from ATH, circulating vs max supply) |
| `/onchain/networks/solana/tokens/{mint}` and `/info` | Long-tail tokens that have no coin id: name, image, FDV, holders, socials. Health card: GeckoTerminal score and its parts, mint and freeze authority, honeypot flag, holder distribution, deployer holding |
| `/onchain/networks/solana/tokens/{mint}/pools` | Deepest pool and its DEX (market card, quiz question, key facts); health card: liquidity, first pool's age, 24h buys, sells, buyers and sellers |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Holder concentration question; admin helper to target the biggest holders |
| `/onchain/simple/networks/solana/token_price/{mints}` | Pricing a person's holdings when they join a holding campaign |
| `/onchain/networks/solana/trending_pools`, `/new_pools` | "Trending on Solana" discover strip |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Sparkline for tokens without a coin id |
| `/onchain/networks/solana/pools/{pool}/trades` | Console: wallets trading the trending pools right now, to try the wallet analysis on |
| `/onchain/wallets/{address}/balances` | Wallet analysis: holdings with USD value and each token's liquidity; matching live holding campaigns and tiers |
| `/onchain/wallets/{address}/pnl` | Wallet analysis: realized and unrealized PnL, per token |
| `/onchain/networks/solana/wallets/{address}/trades` | Wallet analysis: latest trades, trades per day and week (bot-like or human). Analytics: a year of trades per tracked wallet (30-day windows, cursor paging) |
| `/onchain/networks/solana/wallets/{address}/transfers` | Analytics: inflows and outflows, counterparties, airdrop-farmer score |
| `/onchain/networks/solana/tokens/{mint}/top_traders` | Analytics: finding real traders of a token to track |
| `/onchain/networks/solana/tokens/multi/{mints}`, `/tokens/{mint}/info`, `/coins/{id}` | Analytics: price, liquidity, market cap and category of every token seen (thousands per night) |

**Questions from data, deterministic, no LLM** (`apps/api/src/modules/market/domain/campaign-draft.ts`). Templates
cover category, launch period, the DEX of the deepest pool, market cap rank range, the top-10 holders' share, holder
count range, native chain, the year of the all-time high, and the ticker. Anything that can drift during a campaign is
asked as a range, framed as "per CoinGecko data when this campaign was created". The generated "Key facts" section
states the same values, so the reading material answers the quiz. Distractors are plausible and never overlap the
answer. Correct answers never leave the server: scoring and the first-N race run there in one transaction. An admin
reviews and edits the draft before publishing.

**Analytics on CoinGecko data** (`apps/api/src/modules/analytics`, design in [docs/analytics.md](docs/analytics.md)).
Every night the API syncs each person's Solana wallets from CoinGecko (trades, transfers, PnL, holdings), refreshes
the tokens they touched, and rebuilds per-person metrics: portfolio and size band, buying power, volume, activity,
realized and unrealized PnL, win rate, holdings by category, and scores (holder, trader, recency, DeFi native, degen,
airdrop farmer, low-value activity, bot). Segment rules filter on any of them, by category, by token, by DEX, within
a time window, "for the first time", or as of a past day. Only the plain-English box and the labels of tokens
CoinGecko leaves uncategorised use an LLM (DeepSeek); the numbers never do.

**Token health, deterministic, no LLM** (`apps/api/src/modules/market/domain/token-health.ts`). Fixed rules turn
CoinGecko onchain data into checks rated good, watch or risk, each explained in plain words (English and Turkish), for
example: *mint authority active → risk*; *top 10 wallets hold over 60% → risk, over 30% → watch*; *less than $100K of
liquidity → risk*; *first pool younger than 30 days → risk*; *24h volume over 10× liquidity → watch (bots or wash
trading)*. A mint authority or a honeypot flag alone makes the overall risk high; otherwise two red flags make it high
and one red flag or three cautions make it medium. Players see it on the campaign page before they join; the console
shows it for any token. It describes the market, it is not financial advice.

Example, generated live from `bonk`:

> *Per CoinGecko data when this campaign was created, which DEX had Bonk's deepest liquidity pool?* Phoenix / **Orca** / Lifinity / FluxBeam
> *What share of supply did the top 10 holders hold?* 10–25% / **25–50%** / 50–75% / 75%+

## How Solana is used

- **Sign In With Solana.** The server writes a CAIP-122 message (domain, nonce, expiry, cluster). The wallet signs it
  with `solana:signMessage` and the server verifies the ed25519 signature. Wallet discovery uses the Wallet Standard
  (`apps/app/lib/wallet.ts`).
- **Holdings → eligibility.** When a person joins a holding campaign, the API reads the campaign mint's balance in each
  of their proven wallets on mainnet (`getTokenAccountsByOwner`, SPL Token and Token-2022). It prices the total with
  CoinGecko using exact bigint arithmetic and picks the highest tier the value meets. That snapshot is stored with the
  participation. If the RPC or CoinGecko is down, the answer is "unavailable", never a guess.
- **USDC rewards, claimed by the winner.** After the campaign closes, the admin freezes the payout and funds the
  treasury. The API marks it funded only after reading the treasury's balance on chain. To claim, the API builds a v0
  transaction with three instructions:
  1. create the winner's associated token account (idempotent; the winner pays rent);
  2. `transferChecked` USDC from the treasury to that account;
  3. a memo `finorbit:claim:<campaign>:<entitlement>`.

  The treasury partially signs it. The fee payer is the winner, who signs in their wallet. A row lock and the
  transaction's `lastValidBlockHeight` make sure only one claim transaction per reward can ever be valid at a time.
- **Blink.** `GET/POST /actions/claim/:campaignId` implements the Solana Actions spec, with `actions.json` and the
  required CORS and headers. A winner can claim from any Blink client:
  `https://dial.to/?action=solana-action:<API_URL>/actions/claim/<id>&cluster=devnet`.
- **Cluster.** For the hackathon, rewards run on **devnet**, while holdings and market data are about real
  **mainnet** tokens.

## Screenshots

| Discover and campaigns | Campaign: market card and holding tiers |
| --- | --- |
| ![Campaigns](docs/screenshots/campaigns.png) | ![Campaign](docs/screenshots/campaign.png) |

| Token health card (campaign page) | Console: token analysis |
| --- | --- |
| ![Token health](docs/screenshots/health.png) | ![Token analysis](docs/screenshots/console-token.png) |

## Run it locally

Requirements: Node 24, pnpm (`corepack enable`), Docker (for Postgres), and a CoinGecko API key (Demo or Pro).

```bash
pnpm install
pnpm turbo run build

# Postgres
docker run -d --name finorbit-pg -e POSTGRES_USER=finorbit -e POSTGRES_PASSWORD=finorbit -e POSTGRES_DB=finorbit -p 5432:5432 postgres:16-alpine

# API settings: copy, then fill DATABASE_URL, APP_JWT_SECRET, COINGECKO_API_KEY (Analyst plan for the wallet endpoints;
# TREASURY_SECRET_KEY enables claims, DEEPSEEK_API_KEY plain-English rules and AI token labels)
cp apps/api/.env.example apps/api/.env
set -a; . apps/api/.env; set +a

pnpm --filter @finscope/api db:migrate   # applies the migrations
pnpm --filter @finscope/api start        # http://localhost:8000; admin console at /console/ (needs ADMIN_PASSWORD and ADMIN_EMAILS)

# Web app (another terminal)
cd apps/app && NEXT_PUBLIC_API_URL=http://localhost:8000 pnpm dev   # http://localhost:3000
```

For local use, set these in `apps/api/.env`:

```
DATABASE_URL=postgres://finorbit:finorbit@localhost:5432/finorbit
CORS_ORIGINS=http://localhost:3000
SIWE_DOMAIN=localhost:3000
APP_URL=http://localhost:3000
PUBLIC_API_URL=http://localhost:8000
APP_ENV=prototype
DEMO_LOGIN=true
CONSOLE_DIR=/absolute/path/to/apps/admin/dist
```

Try it:

1. Open the admin console (`http://localhost:8000/console/`), choose **Create from CoinGecko**, and enter `bonk` or any
   Solana mint. Review the draft, set the dates and tiers, then publish.
2. In the web app, sign in with a Solana wallet (or *Look around with a demo account*) and open the campaign. Check the market card, then use
   **Check my holdings**.
3. **Claims (devnet):**
   - Create a treasury with `solana-keygen new -o treasury.json` and put its contents in `TREASURY_SECRET_KEY`.
   - Give it devnet SOL (faucet.solana.com) and devnet USDC (faucet.circle.com).
   - Close the campaign, then in the console go to **Payout → Prepare → Check funding**.
   - Winners claim from the Wallet page or the Blink.

Tests: `pnpm turbo run typecheck lint test build`. API integration tests start a real Postgres with Testcontainers, so
they need Docker.

## Repository

- `apps/api`: NestJS + Fastify + Drizzle. A modular monolith with hexagonal modules (`domain / ports / application /
  infrastructure / http`); module boundaries are enforced by ESLint. New in this edition: `market` (CoinGecko and
  Solana balances) and the Solana `rewards` and `wallets`.
- `apps/app`: Next.js static export (landing page and web app). `apps/admin`: React admin console.
- `packages/contracts`: zod schemas, which are the API contract (`openapi.json`). `packages/chain`: Solana helpers
  (SIWS, addresses, USDC units, claim transaction builder under `@finscope/chain/solana`).

Package names keep the project's original `@finscope/*` scope.

## License

All rights reserved; see [LICENSE](LICENSE). The code is public for the hackathon's evaluation.
