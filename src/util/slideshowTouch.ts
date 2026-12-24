type SlideshowTapBounds = {
  left: number;
  width: number;
};

export const getSlideshowTouchTapAction = ({
  clientX,
  bounds,
  canGoPrevious,
}: {
  clientX: number;
  bounds: SlideshowTapBounds;
  canGoPrevious: boolean;
}): "next" | "previous" => {
  const tapOffsetX = clientX - bounds.left;
  const tappedPreviousZone = bounds.width > 0 && tapOffsetX < bounds.width * 0.35;

  return tappedPreviousZone && canGoPrevious ? "previous" : "next";
};
