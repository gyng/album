import { packStaticProps } from "../../services/pageData/staticProps";
import type { StaticProps } from "../../util/staticProps";
import type { GetStaticProps } from "next";
import ExploreScreen, { type ExploreScreenProps } from "../../screens/explore/ExploreScreen";
import { measureBuild } from "../../services/buildTiming";
import { loadExploreSummary } from "../../services/pageData/explore";
import { packExploreStats } from "../../util/explorePageData";

export const getStaticProps: GetStaticProps<StaticProps<ExploreScreenProps>> = async () =>
  measureBuild("page./explore.getStaticProps", async () => {
    const { stats, clips } = await loadExploreSummary();
    return {
      props: packStaticProps({
        packedStats: {
          ...packExploreStats(stats),
          strings: [],
          frameRows: [],
          colourRows: [],
          mapPoints: [],
          colorFamilyExamples: [],
        },
        visualSameness: null,
        clips,
        deferredDetails: true,
      }),
    };
  });

export default ExploreScreen;
