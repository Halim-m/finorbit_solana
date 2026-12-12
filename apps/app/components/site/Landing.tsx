"use client";

import { useSession } from "@finscope/app-core";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { CtaBand } from "./CtaBand";
import { Hero } from "./Hero";
import { HowItWorks } from "./HowItWorks";
import { Mechanic } from "./Mechanic";
import { Nav } from "./Nav";
import { SiteFooter } from "./SiteFooter";

/** The front door (finorbit.app): the landing page for visitors; someone already signed in goes straight to their campaigns. */
export function Landing() {
  const { status } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (status === "signedIn") router.replace("/campaigns/");
  }, [status, router]);
  return (
    <div className="lp">
      <Nav />
      <main id="top">
        <Hero />
        <HowItWorks />
        <Mechanic />
        <CtaBand />
      </main>
      <SiteFooter />
    </div>
  );
}
