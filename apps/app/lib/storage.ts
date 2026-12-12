import type { TokenStore } from "@finscope/app-core";

const KEY = "finscope.refresh";

/**
 * The web app keeps its refresh token in an HttpOnly cookie on the API (cookie session), out of reach of page
 * scripts. This store only matters for a token left in localStorage by an older version: it is handed to the API
 * once, which moves the session into the cookie, and then removed. Remove this store once every such token has
 * expired (REFRESH_TTL_DAYS after this version went live).
 */
export const browserTokenStore: TokenStore = {
  async load() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  async save(token) {
    try {
      if (token === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, token);
    } catch {
      /* private mode: the session lasts until the tab closes */
    }
  },
};
