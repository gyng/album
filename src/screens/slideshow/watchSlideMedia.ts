/** Observe only the mounted incoming layer. Cached images and clips reused
 * during backtracking can already be ready without another load event. */
export function watchSlideMedia(
  element: HTMLElement,
  present: (sources: string[]) => void,
  onSeedFailure: () => void,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();

  if (element instanceof HTMLVideoElement) {
    const ready = () => {
      if (element.readyState < 2) return;
      cancel();
      present([element.getAttribute("poster")!]);
    };
    element.addEventListener("loadeddata", ready, { signal });
    element.addEventListener("canplay", ready, { signal });
    ready();
    return cancel;
  }

  const images =
    element instanceof HTMLImageElement ? [element] : Array.from(element.querySelectorAll("img"));
  const sources: string[] = [];
  let remaining = images.length;
  images.forEach((image, index) => {
    let started = false;
    let settled = false;
    const finish = (success: boolean) => {
      if (signal.aborted || settled) return;
      settled = true;
      if (success) sources[index] = image.getAttribute("src")!;
      else if (index === 0) {
        cancel();
        onSeedFailure();
        return;
      }
      // A broken companion settles its slot but stays out of the shell still.
      if (--remaining === 0) {
        cancel();
        present(sources.filter(Boolean));
      }
    };
    const decode = () => {
      if (started || settled) return;
      started = true;
      void image.decode().then(
        () => finish(true),
        () => finish(false),
      );
    };
    image.addEventListener("load", decode, { signal });
    image.addEventListener("error", () => finish(false), { signal });
    if (image.complete) {
      if (image.naturalWidth) decode();
      else finish(false);
    }
  });
  return cancel;
}
