import { GlobalNav } from "../../components/GlobalNav";
import { Seo } from "../../components/Seo";
import { ExploreWander } from "../../components/explore/ExploreWander";
import { useUrlSearchParams } from "../../components/platform";
import { useHydrated } from "../../components/useHydrated";
import { Footer, Heading } from "../../components/ui";
import { formatPageTitle } from "../../lib/seo";
import wanderStyles from "./ExploreWanderScreen.module.css";
import styles from "../../components/explore/ExploreShared.module.css";

export default function ExploreWanderScreen() {
  // The router can be ready in the first client render; the static markup never is.
  const hydrated = useHydrated();
  const { ready } = useUrlSearchParams();
  return (
    <div className={styles.page}>
      <Seo
        title={formatPageTitle("Wander")}
        description="Follow visual connections through the photo archive."
        pathname="/explore/wander"
        jsonLd={[]}
      />
      <main id="main-content" className={styles.main}>
        <GlobalNav currentPage="explore-wander" hasPadding={false} />
        <Heading level={1} as="h1">
          Wander
        </Heading>
        <div className={wanderStyles.stage}>{hydrated && ready ? <ExploreWander /> : null}</div>
      </main>
      <Footer />
    </div>
  );
}
