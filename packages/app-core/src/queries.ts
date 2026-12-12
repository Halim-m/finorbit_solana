import { useQuery } from "@tanstack/react-query";
import { BoardList, TokenHealth, TokenMarket, TrendingResponse, BoardRows, CampaignListResponse, ExchangeList, CampaignSummary, EarningsResponse, LeaderboardResponse, LiveView, NotificationList, ProfileSummaryResponse, SocialState, StepsView, SupportList, TaskList, WalletList } from "@finscope/contracts";
import { useSession } from "./session";

export function useCampaigns() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["campaigns"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/campaigns", { schema: CampaignListResponse }),
    refetchInterval: 15_000,
  });
}

export function useCampaign(id: number | null) {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["campaign", id],
    enabled: status === "signedIn" && id !== null,
    queryFn: () => client.request("GET", `/campaigns/${id}`, { schema: CampaignSummary }),
  });
}

/** The campaign token's health card: rule-based checks over CoinGecko onchain data. */
export function useCampaignHealth(id: number | null) {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["campaign-health", id],
    enabled: status === "signedIn" && id !== null,
    queryFn: () => client.request("GET", `/campaigns/${id}/health`, { schema: TokenHealth }),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** The campaign token's market card (CoinGecko, cached on the server for a minute). */
export function useCampaignMarket(id: number | null) {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["campaign-market", id],
    enabled: status === "signedIn" && id !== null,
    queryFn: () => client.request("GET", `/campaigns/${id}/market`, { schema: TokenMarket }),
    refetchInterval: 60_000,
    retry: false,
  });
}

/** Long-tail Solana tokens trending now (CoinGecko onchain data). */
export function useTrending() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["market-trending"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/market/trending", { schema: TrendingResponse }),
    refetchInterval: 120_000,
    retry: false,
  });
}

/** Remaining winner places; the server memoises it for a second, so polling every few seconds is cheap. */
export function useLive(id: number | null, intervalMs = 4_000) {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["live", id],
    enabled: status === "signedIn" && id !== null,
    queryFn: () => client.request("GET", `/campaigns/${id}/live`, { schema: LiveView }),
    refetchInterval: intervalMs,
  });
}

export function useWallets() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["wallets"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/wallets", { schema: WalletList }),
  });
}

export function useEarnings() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["earnings"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/earnings", { schema: EarningsResponse }),
    refetchInterval: 30_000,
  });
}

export function useLeaderboard() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["leaderboard"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/leaderboard", { schema: LeaderboardResponse }),
    refetchInterval: 30_000,
  });
}

export function useNotifications() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["notifications"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/notifications", { schema: NotificationList }),
    refetchInterval: 30_000,
  });
}

export function useSupport() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["support"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/support", { schema: SupportList }),
  });
}

export function useProfileSummary() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["profile-summary"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/me/profile-summary", { schema: ProfileSummaryResponse }),
  });
}

export function useBoards() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["boards"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/leaderboards", { schema: BoardList }),
  });
}

export function useBoard(id: number | null) {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["board", id],
    enabled: status === "signedIn" && id !== null,
    queryFn: () => client.request("GET", `/leaderboards/${id}`, { schema: BoardRows }),
    refetchInterval: 30_000,
  });
}

export function useTasks() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["tasks"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/tasks", { schema: TaskList }),
    refetchInterval: 60_000,
  });
}

/** Which of Telegram and X the account linked, and whether each can be linked at all right now. */
export function useSocial() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["social"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/social", { schema: SocialState }),
  });
}

export function useSteps(campaignId: number | null) {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["steps", campaignId],
    enabled: status === "signedIn" && campaignId !== null,
    queryFn: () => client.request("GET", `/campaigns/${campaignId}/steps`, { schema: StepsView }),
  });
}

export function useExchanges() {
  const { client, status } = useSession();
  return useQuery({
    queryKey: ["exchanges"],
    enabled: status === "signedIn",
    queryFn: () => client.request("GET", "/exchanges", { schema: ExchangeList }),
  });
}
