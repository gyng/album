import type {
  Content,
  IBlock,
  InteractiveBlock,
  PhotoBlock,
  TextBlock,
  VideoBlock,
} from "../services/types";
import { InteractiveBlockEl } from "./InteractiveBlock";
import { PhotoBlockEl } from "./Photo";
import styles from "./PhotoAlbum.module.css";
import { TextBlockEl } from "./TextBlock";
import { LocalVideoBlockEl, YoutubeBlockEl } from "./VideoBlock";
import { pickPosterVariant } from "../util/videoPoster";
import { ALBUM_STEP_ATTRIBUTE, useAlbumStepping } from "./useAlbumStepping";

// Album pages present a clip at roughly full column width; the poster is
// replaced by the first decoded frame as soon as playback starts.
const POSTER_DISPLAY_WIDTH = 1600;

export const Block: React.FC<{
  b: IBlock;
  i: number;
}> = (props) => {
  switch (props.b.kind) {
    case "photo":
      return <PhotoBlockEl block={props.b as PhotoBlock} currentIndex={props.i} />;
    case "text":
      return <TextBlockEl block={props.b as TextBlock} currentIndex={props.i} />;
    case "video":
      if ((props.b as VideoBlock).data.type === "youtube") {
        return (
          <YoutubeBlockEl
            id={(props.b as VideoBlock).id}
            src={(props.b as VideoBlock).data.href}
            date={(props.b as VideoBlock).data.date}
          />
        );
      } else if ((props.b as VideoBlock).data.type === "local") {
        const build = (props.b as VideoBlock)._build;
        const poster = pickPosterVariant(build?.poster?.srcset, POSTER_DISPLAY_WIDTH);
        return (
          <LocalVideoBlockEl
            id={(props.b as VideoBlock).id}
            src={(props.b as VideoBlock).data.href}
            {...(poster ? { posterSrc: poster.src } : {})}
            originalSrc={(props.b as VideoBlock)._build?.originalSrc}
            date={(props.b as VideoBlock).data.date}
            mimeType={(props.b as VideoBlock)._build?.mimeType}
            originalTechnicalData={(props.b as VideoBlock)._build?.originalTechnicalData}
            {...(build ? { reading: build } : {})}
          />
        );
      } else {
        return <pre>Unsupported video type {JSON.stringify(props.b, null, 2)}</pre>;
      }
    case "interactive":
      return <InteractiveBlockEl block={props.b as InteractiveBlock} />;
    default:
      return <pre>Unsupported block {JSON.stringify(props.b, null, 2)}</pre>;
  }
};

export const PhotoAlbum: React.FC<{
  album: Content;
}> = (props) => {
  useAlbumStepping();
  return (
    <div className={styles.page}>
      <div className={styles.album}>
        {props.album.blocks.map((b, i) => {
          return (
            <div
              key={`${b.id}-${i}`}
              className={[styles.block, b.kind === "photo" ? styles.photoBlock : ""]
                .filter(Boolean)
                .join(" ")}
              {...(b.kind === "text" ? {} : { [ALBUM_STEP_ATTRIBUTE]: "" })}
            >
              <Block b={b} i={i} />
            </div>
          );
        })}
      </div>
    </div>
  );
};
