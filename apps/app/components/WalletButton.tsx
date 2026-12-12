"use client";

import { useState, type ReactNode } from "react";
import { useApp } from "@/lib/app-context";
import { GET_WALLET_URL, useSolanaWallets, type Wallet } from "@/lib/wallet";

/**
 * A button that hands `onPick` the Solana wallet to use. One installed wallet is used straight away; with several the
 * button opens a short list to choose from; with none it is disabled and points to Phantom.
 */
export function WalletButton({ onPick, disabled, className, children }: {
  onPick: (wallet: Wallet) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useApp();
  const wallets = useSolanaWallets();
  const [choosing, setChoosing] = useState(false);
  const pick = (wallet: Wallet) => { setChoosing(false); onPick(wallet); };

  return (
    <>
      <button
        className={className}
        disabled={disabled || wallets.length === 0}
        aria-expanded={wallets.length > 1 ? choosing : undefined}
        onClick={() => (wallets.length === 1 ? pick(wallets[0]!) : setChoosing((c) => !c))}
      >
        {children}
      </button>
      {wallets.length === 0 && (
        <p className="muted" style={{ fontSize: 13 }}>
          {t("noWallet")} <a href={GET_WALLET_URL} target="_blank" rel="noreferrer"><u>{t("getPhantom")}</u></a>
        </p>
      )}
      {choosing && wallets.length > 1 && (
        <div className="card flat" role="menu" aria-label={t("chooseWallet")} style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12 }}>
          <span className="lbl">{t("chooseWallet")}</span>
          {wallets.map((w) => (
            <button key={w.name} role="menuitem" className="btn block" disabled={disabled} onClick={() => pick(w)} style={{ justifyContent: "flex-start", gap: 10 }}>
              {/* wallet icons are data: URIs the wallet supplies */}
              <img src={w.icon} alt="" width={22} height={22} style={{ borderRadius: 6 }} />
              {w.name}
            </button>
          ))}
          <button className="btn sm" onClick={() => setChoosing(false)}>{t("cancel")}</button>
        </div>
      )}
    </>
  );
}
