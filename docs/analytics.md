# Analytics (Solana edition)

The original Finorbit has an analytics engine (`Halim-m/finscope`: `apps/analytics`, `packages/analytics-core`,
`services/analytics/admin-ui`) built on EVM data (Etherscan, Alchemy, DefiLlama, exchange keys). This edition rebuilds
**every feature of it** on **CoinGecko's API and the Solana network only**, plus **DeepSeek** for plain-English rules and
AI token labels. Everything user- or judge-facing is **English**. Features that need other providers are left out:
exchange metrics (Binance, OKX…), X/Telegram task requirements, EVM-only metrics (multichain, NFT, CEX-linked), the
Mongo-era legacy import.

Reference code (read it, port it, keep its behaviour where it applies): `~/finscope/packages/analytics-core/src`
(segments: `rule.ts`, `query-text.ts`, `explain.ts`, `catalog.ts`, `nl.ts`, `close-matches.ts`; `profile/scores.ts`),
`~/finscope/apps/analytics/src/modules` (segments compiler, campaigns, app-bridge `profile-summary.ts`/`timeline.ts`,
leaderboards and tasks jobs, admin overview/data), `~/finscope/services/analytics/admin-ui/src` (pages, RuleBuilder).

## Population: people

A **person** is what a segment counts (`core.analytics_people`):

- `app`: an app account (`userId`), with its proven Solana wallets. The `sync-owners` job mirrors accounts and wallets
  from the wallets module (its service, never its tables). Accounts with no wallet are people too (metrics all zero).
- `tracked`: a real Solana wallet found through CoinGecko so segments have a population worth querying:
  `active_traders` (latest trades of trending pools, bots left out, as the console's active wallets),
  `top_holders` and `top_traders` (`/onchain/networks/solana/tokens/{mint}/top_traders`) of the live campaign tokens
  and of a few majors (SOL ecosystem: JUP, BONK, WIF, POPCAT, RAY, PYTH, JTO). The `discover` job keeps ~200 tracked
  people; the console can add more by address or source (`POST /admin/analytics/people/track`).

Segment counts, the people screens and previews see everyone. **Campaign tiers, the frozen list, profile summaries
and leaderboards only ever take `app` people.**

## Jobs (nightly, in `DAILY_ORDER`, and from the console's System page)

| key | what | source |
| --- | --- | --- |
| `sync-owners` | mirror app accounts and their proven wallets into people/wallets | wallets module |
| `discover` | top up tracked people (sources above), skip bot-like wallets | CoinGecko pool trades, top holders, top traders |
| `sync-wallets` | per wallet: trades (`/onchain/networks/solana/wallets/{w}/trades`, `from`/`to` + cursor, back to 365 days on first sync, then incremental from `syncedUntil`, cap ~3000 per wallet), transfers (`…/transfers`), PnL (`/onchain/wallets/{w}/pnl`); a wallet trading 100+ times a day is marked `skipped_bot` after the first page | CoinGecko wallets |
| `tokens` | upsert every mint seen: name, symbol, decimals, price, liquidity, market cap, GT score (`/onchain/networks/solana/tokens/multi/{mints}`, 30 per call), categories (token `/info` categories + coin categories when it has a coin id) mapped to `domain/categories.ts`; spam = no price or under $1k liquidity, unless hand-edited | CoinGecko |
| `ai-tokens` | tokens still without a category (and not spam): DeepSeek picks one of our keys from name, symbol and CoinGecko description; `categorySource` stays `ai` | DeepSeek |
| `snapshot` | today's close of every wallet (`/onchain/wallets/{w}/balances?networks=solana`) into `analytics_holdings` | CoinGecko |
| `metrics` | rebuild `analytics_token_days`, `analytics_activity_days` (from trades and transfers) and `analytics_person_metrics` (+ scores) | own tables |
| `profiles` | the app's "My profile" summaries (port `app-bridge/domain/profile-summary.ts` + `timeline.ts`) through the profile module's service | own tables |
| `leaderboards` | metric boards: top 500 app people by the board's catalog metric, written through the leaderboards module's service | segments engine |
| `tasks` | the hold-token task check (the tasks module's check, as `POST /admin/tasks/check`) | Solana RPC |

One job at a time (pg advisory lock), runs recorded in `analytics_job_runs`. Schedule: `ANALYTICS_DAILY_AT` (UTC
`HH:MM`, default `03:10`; `off` disables) runs the nightly order in-process. `POST /admin/analytics/jobs/{key}/run`
starts one now (`daily` runs the whole order).

## Metrics (`analytics_person_metrics`, column = catalog key in snake case)

All USD from CoinGecko (trade `volume_in_usd`, transfer values, balance `value_usd`). Spam tokens never count as value.

- Portfolio (latest close, `asOf` from older closes): `portfolio_usd` (A), `buying_power_usd` (holdings whose token
  has ≥ $100k liquidity, plus SOL and stables), `dry_powder_usd` (SOL + stables), `size_band` (shrimp < $1k ≤ fish
  < $100k ≤ dolphin < $1M ≤ whale), `holdings_stablecoin_usd`, `holdings_staking_usd` (category `lst`),
  `holdings_longtail_usd` (tokens with < $1M liquidity), `holdings_idle_usd` (the rest), `distinct_tokens_held`.
- Volume / activity: `total_volume_usd` (W), `volume_usd_365d`, `tx_count` (W, F; swaps + transfers),
  `active_months` (W), `wallet_age_days` (from the first trade/transfer seen), `inactive_days`, `first_seen` (W),
  `last_seen` (W), `max_trades_per_day`.
- Trading results (CoinGecko PnL): `realized_pnl_usd`, `unrealized_pnl_usd`, `net_pnl_usd`, `tokens_traded`,
  `win_rate_pct` (tokens with positive realized PnL / tokens with any realized PnL).
- Identity: `wallet_count`, `top_category`, `top_protocol` (the DEX with most volume), `kind` (app | tracked),
  `source`. No email or name in the catalog (personal data stays in the app users page).
- Data quality: `usd_coverage_pct` (priced trades / trades).
- Scores 0..1 (port the formulas of `profile/scores.ts` where they apply): `score_holder` (USD-weighted days held of
  current holdings, from the first buy seen, 7→180 day ramp), `score_trader` (log of 365-day swap volume / portfolio,
  floor $100, 10× = 1), `score_recency` (1 within 30 days → 0 at 365), `score_defi_native` (share of volume in
  `defi` + `lst` tokens), `score_degen` (share of volume in `meme` and long-tail tokens), `score_airdrop_farmer`
  (spam tokens received / all tokens received), `score_low_value_activity` (trades under $1 / priced trades, needs
  ≥ 10 priced trades), `score_bot` (min(1, max trades per day / 100)).
- Families (param in brackets; daily facts make them windowable):
  - `category[key]` (+ optional time): `distinct_tokens_bought` (W, F), `distinct_tokens_held` (A),
    `distinct_tokens_traded` (W, F), `bought_usd` (W), `sold_usd` (W), `net_invested_usd` (W), `held_usd` (A),
    `buy_count` (W, F), `sell_count` (W, F), `inflow_usd` (W), `outflow_usd` (W), `transfer_count` (W, F).
  - `token[mint]` (new: a specific token): `held_usd` (A), `bought_usd` (W), `sold_usd` (W), `buy_count` (W, F),
    `sell_count` (W, F), `realized_pnl_usd`.
  - `txtype[swap|transfer]` and `protocol[dex]`: `tx_count` (W, F), `volume_usd` (W), `tx_count_365d`,
    `volume_usd_365d`.

W = windowed (`WITHIN 30d`, `BETWEEN a AND b`, `SINCE`, `UNTIL`), F = firstable (`FIRST`), A = asOf (`ASOF date`).
A buy is the trade's `to` token, a sell its `from` token; the trade's USD volume is both legs' value.

## Rule language

Port `rule.ts` (tree, limits: depth 6, 60 conditions, 3650 days), `query-text.ts` (text form, same keywords),
`explain.ts`, `close-matches.ts` and `catalog.ts` (with the metrics above; drop `exchange`, `chains`, `chain_count`,
email, name, the EVM scores and the `:chain` param; add `token[...]`). Operators as in the original. The compiler turns
a rule into SQL over `analytics_person_metrics` (scalars), the daily facts (families and windows, category resolved
through `analytics_tokens.category` at query time, so re-labelling a token fixes every window) and
`analytics_holdings` (asOf).

**Plain English** (`POST /admin/analytics/rule/nl`): port `nl.ts` to English, prompt DeepSeek with the catalog (keys,
types, descriptions, categories, DEXes, the text syntax incl. windows) and today's date, ask for the text form, parse it
with the real parser, repair near-miss names with close-matches, and return notes for anything left out. 45 s, 2 tries.

## API (contracts: `packages/contracts/src/analytics.ts`, routes in `routes.ts`)

Everything under `/admin/analytics/*` plus `POST /admin/campaigns/{id}/audience/preview`. Admin guard on all. **Jury
(`@JuryCanRead`)**: catalog, rule parse/format/nl, people query/group/detail/activity/explain, segments list, audience
preview, overview, jobs list, data browser. **Admin only**: segment save, track, job run, token patch. Jury rate limits
on nl (10/min) and queries (60/min).

Also mark these existing GET routes `@JuryCanRead` (no personal data in them): `/admin/stats`,
`/admin/campaigns/{id}/tracking`, `/admin/leaderboards`, `/admin/campaigns/{id}/tasks`, `/admin/tasks/payouts`.
Not for the jury: `/admin/users` (emails), `/admin/support` (messages), `/admin/wallet-owners`.

## Campaigns from segments

- Eligibility `segment`: every tier has a `rule` (stored on `campaign_tiers.rule`, jsonb). Preview with
  `/admin/campaigns/{id}/audience/preview` (id 0 = unsaved tiers). At **publish**, run `sync-owners` and `metrics` for
  app people if older than an hour, assign app people to the first tier they match (sample/budget as the original),
  write them into the campaign's eligibility list as accounts (`{userId, tierPosition}`), then freeze as today.
- `audience`: `eligible` lists the campaign only to accounts that may join it (list, holding or segment), `all` shows
  it to everyone (today's behaviour). Stored on `campaigns.audience`.

## Console (apps/admin, English, jury-aware)

New pages, ported from the original panel and adapted: **Overview** (counts, freshness, sync matrix, charts: daily
trades 120 days, tx types, top DEXes, holdings by category, size bands, coverage), **People** (rule builder, columns
from the catalog, sort, paging, search, group-by, CSV export, save as segment, "app accounts only" scope), **Person**
(stat cards, score meters, history area chart, allocation donut, explain-a-rule, wallets with sync state, category,
tx type and DEX tables, holdings with category/spam edit, PnL, counterparties, activity list with Solscan links),
**Segments** (list, open in People, create a campaign from it), campaign editor: eligibility `segment` with a rule per
tier and live audience preview, `audience` switch, **Tracking** (live campaign stats, tier meters, wrong-answer
histogram, finish-time chart, participants with disqualify), **App users** (stats, funnel, signups, table, ban;
admin only), **Leaderboards** (boards CRUD with metric picker; jury read-only), **Tasks** (hold-token tasks per
campaign, check, payouts), **Support** (admin only), **System** (jobs, last runs, logs, run buttons for admins),
**Data** (tokens, wallets, people, trades, transfers, holdings; token category/spam edit). RuleBuilder: plain English
box (DeepSeek), visual groups/conditions with windows, text mode.

## Settings

`DEEPSEEK_API_KEY` (unset = no plain-English rules and no AI labels; everything else works), `DEEPSEEK_MODEL`
(default `deepseek-chat`), `ANALYTICS_DAILY_AT`, `ANALYTICS_TRACKED_TARGET` (default 200).
