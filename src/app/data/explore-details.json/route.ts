import { loadExplorePageData } from "../../../services/pageData/explore";
import { packExploreStats, type ExploreDetails } from "../../../util/explorePageData";

export const dynamic = "force-static";
export const GET = async () => {
  const { stats, visualSameness } = await loadExplorePageData();
  const { strings, frameRows, colourRows, colorFamilyExamples, mapPoints } =
    packExploreStats(stats);
  return Response.json({
    rows: { strings, frameRows, colourRows, colorFamilyExamples, mapPoints },
    visualSameness,
  } satisfies ExploreDetails);
};
