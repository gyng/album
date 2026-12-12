import { packStaticProps } from "../../services/pageData/staticProps";
import type { StaticProps } from "../../util/staticProps";
import type { GetStaticProps } from "next";
import TripsScreen, { type TripsScreenProps } from "../../screens/trips/TripsScreen";
import { measureBuild } from "../../services/buildTiming";
import { loadTripsPageData } from "../../services/pageData/trips";

export const getStaticProps: GetStaticProps<StaticProps<TripsScreenProps>> = async () =>
  measureBuild("page./trips.getStaticProps", async () => ({
    props: packStaticProps(await loadTripsPageData()),
  }));

export default TripsScreen;
