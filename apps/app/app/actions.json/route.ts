import { API_URL } from "@/lib/config";

export const dynamic = "force-static";

/**
 * Solana Actions mapping for the web origin (finorbit.app/actions.json): a Blink client that meets
 * finorbit.app/claim/<campaignId> fetches the Action from the API. Written at build time; the Caddyfile adds the
 * open CORS header the spec asks for.
 */
export function GET() {
  const api = API_URL.replace(/\/$/, "");
  return Response.json({
    rules: [
      { pathPattern: "/claim/*", apiPath: `${api}/actions/claim/*` },
      { pathPattern: "/actions/**", apiPath: `${api}/actions/**` },
    ],
  });
}
