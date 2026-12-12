import "../styles/globals.css";
import type { AppProps } from "next/app";
import { unpackStaticProps } from "../util/staticProps";
import { useMemo, useSyncExternalStore } from "react";
import { Analytics } from "@vercel/analytics/react";
import { AppRuntime } from "../components/AppRuntime";
import { siteConfig } from "../lib/siteConfig";
import { NextPlatformProvider } from "../components/platform/next/NextPlatformProvider";
import "../styles/maplibre-overrides.css";

// Vercel Analytics' script only exists on the Vercel host: mounting it against
// a local `next start` or the CI e2e server 404s `/_vercel/insights/script.js`
// — a genuine script load error that trips AppRuntime's stale-deploy banner
// (which then blocks e2e clicks). Gate on hostname, decided client-side so the
// static export stays host-agnostic.
//
// `enabled` additionally lets a fork deployed anywhere else switch the script
// off entirely, since off-Vercel every host would otherwise 404 it.
export const shouldEnableAnalytics = (
  hostname: string,
  enabled: boolean = siteConfig.analytics.vercel,
): boolean => enabled && hostname !== "localhost" && hostname !== "127.0.0.1";

const noSubscription = () => () => {};

const HostGatedAnalytics = () => {
  // Off in the server render; the hostname decides once hydrated.
  const enabled = useSyncExternalStore(
    noSubscription,
    () => shouldEnableAnalytics(window.location.hostname),
    () => false,
  );
  return enabled ? <Analytics /> : null;
};

function MyApp({ Component, pageProps }: AppProps) {
  const props = useMemo(() => unpackStaticProps(pageProps), [pageProps]);
  return (
    <NextPlatformProvider>
      <AppRuntime telemetry={<HostGatedAnalytics />}>
        <Component {...props} />
      </AppRuntime>
    </NextPlatformProvider>
  );
}

export default MyApp;
