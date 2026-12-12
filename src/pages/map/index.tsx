import { packStaticProps } from "../../services/pageData/staticProps";
import type { StaticProps } from "../../util/staticProps";
import type { GetStaticProps } from "next";
import MapScreen, { type MapScreenProps } from "../../screens/map/MapScreen";
import { measureBuild } from "../../services/buildTiming";
import { loadMapPageData } from "../../services/pageData/map";

export const getStaticProps: GetStaticProps<StaticProps<MapScreenProps>> = async () =>
  measureBuild("page./map.getStaticProps", async () => ({
    props: packStaticProps(await loadMapPageData()),
  }));

export default MapScreen;
