import { ApiError } from "@finscope/app-core";
import type { Key } from "./t";

/** The message key for whatever went wrong, so every screen words failures the same way. */
export function errorKey(error: unknown): Key {
  if (error instanceof TypeError) return "offline"; // fetch could not reach the server
  if (error instanceof ApiError) {
    if (error.status === 429 || error.code === "rate_limited") {
      return error.code === "too_many_codes" ? "tooManyCodes" : error.code === "too_many_attempts" ? "tooManyAttempts" : "tooMany";
    }
    switch (error.code) {
      case "invalid_code": return "invalidCode";
      case "too_many_codes": return "tooManyCodes";
      case "email_send_failed": case "email_not_configured": return "mailFailed";
      case "validation_failed": return "invalidEmail";
      case "account_banned": return "banned";
      case "email_taken": return "emailTaken";
      case "captcha_failed": case "captcha_required": return "captcha";
      case "token_required": return "tokenRequired";
      case "merge_overlap": return "mergeOverlap";
      case "merge_needs_email": return "mergeNeedsEmail";
      case "merge_self": return "mergeSelf";
      case "merge_not_found": return "mergeNotFound";
      case "not_read_only": return "notReadOnly";
      case "key_in_use": return "keyInUse";
      case "invalid_key": return "invalidKey";
      case "exchanges_unavailable": return "exchangesUnavailable";
      case "exchange_not_supported": return "exchangeNotSupported";
      case "exchange_unreachable": return "exchangeUnreachable";
      case "key_unreadable": return "keyUnreadable";
      case "no_open_challenge": return "noOpenChallenge";
      case "social_account_taken": return "socialTaken";
      case "provider_unavailable": return "providerUnavailable";
      case "not_a_winner": return "notWinner";
      case "insufficient_balance": return "insufficientBalance";
      case "task_already_started": return "taskStarted";
      case "chain_not_supported": return "chainUnsupported";
      case "balance_unavailable": return "balanceUnavailable";
      case "support_daily_limit": return "supportLimit";
      case "invalid_address": return "invalidWallet";
      case "solana_wallet_required": return "solanaWalletRequired";
      case "market_unavailable": case "price_unavailable": return "marketUnavailable";
      case "not_claimable_yet": return "notClaimableYet";
      case "claim_deadline_passed": return "claimDeadlinePassed";
      case "payout_wallet_not_solana": return "payoutNotSolana";
      case "chain_unavailable": return "chainUnavailable";
      case "claims_unavailable": case "reward_mint_changed": return "claimsUnavailable";
      case "claim_send_failed": return "claimSendFailed";
      case "account_inactive": return "banned";
      case "signature_mismatch": case "nonce_invalid": return "walletSignFailed";
    }
  }
  return "somethingWrong";
}

/** The message for `?x=error&reason=…`, where the API sends the browser back after "Connect X". */
export function xLinkErrorKey(reason: string | null): Key {
  switch (reason) {
    case "denied": return "xDenied";
    case "expired": return "xExpired";
    case "taken": return "socialTaken";
    case "provider_error": return "xProviderError";
    default: return "somethingWrong";
  }
}
