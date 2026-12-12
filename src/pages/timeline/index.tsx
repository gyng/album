import { packStaticProps } from "../../services/pageData/staticProps";
import type { StaticProps } from "../../util/staticProps";
import type { GetStaticProps } from "next";
import TimelineScreen, { type TimelineScreenProps } from "../../screens/timeline/TimelineScreen";
import { measureBuild } from "../../services/buildTiming";
import { loadTimelinePageData } from "../../services/pageData/timeline";

export const getStaticProps: GetStaticProps<StaticProps<TimelineScreenProps>> = async () =>
  measureBuild("page./timeline.getStaticProps", async () => ({
    props: packStaticProps(await loadTimelinePageData()),
  }));

export default TimelineScreen;
