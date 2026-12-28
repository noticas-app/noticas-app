import type { Ink, PaperColor, PaperStyle, SongTarget, Stamp } from "@/lib/types";
import { classifyLink } from "@/lib/link";
import type { Song, SongMeta } from "@/lib/song";
import { LinkCardFor } from "./LinkCard";
import { PostageStamp, Signature } from "./illustrations";
import { paperClass, paperVars, tapePattern } from "./paper";
import { SongPreview } from "./SongPreview";

export function musicLabel(url: string) {
  try {
    const h = new URL(url).hostname;
    if (h.includes("spotify")) return "Escuchar en Spotify";
    if (h.includes("apple")) return "Escuchar en Apple Music";
    if (h.includes("youtu")) return "Escuchar en YouTube";
    if (h.includes("deezer")) return "Escuchar en Deezer";
    if (h.includes("soundcloud")) return "Escuchar en SoundCloud";
  } catch {}
  return "Escuchar la canción";
}

const SHEET_PAD: Record<PaperStyle, string> = {
  postit: "px-6 pb-8 pt-8 sm:px-9",
  carta: "px-7 pb-10 pt-10 sm:px-11",
  tarjeta: "px-8 pb-9 pt-10 sm:px-11",
  cuaderno: "pr-6 pb-9 pt-9 sm:pr-9",
};

/** La hoja completa de una notica, tal como la ve quien la recibe. */
export function NoteSheet({
  uid, content, paperColor, paperStyle, ink = "grafito", stamp = "ninguna", hand, signerName, signaturePath,
  dateLabel, musicUrl, linkPreview, listen, images = [], tape = true,
}: {
  uid: string;
  content: string;
  paperColor: PaperColor;
  paperStyle: PaperStyle;
  ink?: Ink;
  stamp?: Stamp;
  hand: boolean;
  signerName: string;
  signaturePath?: string | null;
  dateLabel?: string;
  musicUrl?: string | null;
  /**
   * Solo en la lectura: lo que el servidor averigua aparte del enlace. `song` es lo
   * que se puede incrustar de un enlace corto de TikTok que el servidor resolvió, y
   * `meta` el título, autor y portada (oEmbed). Si llega, YouTube, Spotify y TikTok
   * se muestran como tarjeta con reproductor; sin él (borrador, editor) y para
   * cualquier otro enlace queda la tarjeta simple de enlace.
   */
  linkPreview?: { song: Song | null; meta: Promise<SongMeta | null> };
  /** Recipient only: tapping play counts as having listened to the song. */
  listen?: SongTarget;
  images?: { id: string; url: string; type: "photo" | "drawing" }[];
  tape?: boolean;
}) {
  const ruledHand = paperStyle === "cuaderno" && hand;
  const vars = paperVars(uid);
  const info = musicUrl ? classifyLink(musicUrl) : null;
  const embedded = !info || !linkPreview ? null : info.kind === "song" ? info.song : info.kind === "tiktok-short" ? linkPreview.song : null;
  return (
    <div
      className={`${paperClass(paperStyle, paperColor)} ink-${ink} ${SHEET_PAD[paperStyle]}`}
      style={{ ...vars, ["--r" as string]: "0deg" }}
      data-testid="note-sheet"
      data-style={paperStyle}
    >
      {tape && <span className="tape" data-pattern={tapePattern(uid)} />}
      {stamp !== "ninguna" && <PostageStamp kind={stamp} size={50} uid={`sheet-${uid}`} className="absolute right-4 top-4" />}
      {content ? (
        <p
          className={`ink-text ${hand ? "hand text-[1.45rem] leading-[1.45] sm:text-[1.55rem]" : "print-text"} whitespace-pre-line break-words ${stamp !== "ninguna" ? "pr-12" : ""} ${paperStyle === "tarjeta" && content.length < 140 ? "text-center" : ""}`}
          style={ruledHand ? { fontSize: "1.32rem" } : undefined}
        >
          {content}
        </p>
      ) : images.length === 0 ? (
        // Just an image, and its file cannot be shown: say so instead of a blank sheet.
        <p className="text-[0.95rem] text-ink-meta" data-testid="image-missing">No pudimos mostrar la imagen. Vuelve a cargar la página.</p>
      ) : (
        // Without words the image is the note: large, like a drawing taped to the paper.
        <div className={`flex flex-col items-center gap-7 ${stamp !== "ninguna" ? "mt-12" : "mt-1"}`} data-testid="image-only">
          {images.map((img) => (
            <figure key={img.id} className="polaroid w-full max-w-[26rem] rotate-[-1deg]">
              {/* In the corner: a centred strip would pile up on the sheet's own tape. */}
              <span className="tape tape-corner" data-pattern="kraft" />
              {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada y temporal de Storage */}
              <img src={img.url} alt={img.type === "photo" ? "Foto adjunta" : "Dibujo adjunto"} className="block max-h-[70dvh] min-h-40 w-full object-contain" />
            </figure>
          ))}
        </div>
      )}

      {content && images.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-4">
          {images.map((img) =>
            img.type === "photo" ? (
              <figure key={img.id} className="polaroid w-full max-w-[18rem] rotate-[-1.2deg]">
                <span className="tape tape-corner" data-pattern="kraft" />
                {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada y temporal de Storage */}
                <img src={img.url} alt="Foto adjunta" className="aspect-[4/5] w-full object-cover" loading="lazy" decoding="async" />
              </figure>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={img.id} src={img.url} alt="Dibujo adjunto" className="max-h-72 w-auto max-w-full rounded-[3px]" loading="lazy" />
            ),
          )}
        </div>
      )}

      {musicUrl && (embedded && linkPreview ? (
        <SongPreview key={embedded.key} url={musicUrl} song={embedded} meta={linkPreview.meta} listen={embedded.provider === "tiktok" ? undefined : listen} />
      ) : info ? (
        <LinkCardFor url={musicUrl} />
      ) : (
        // Un enlace guardado antes de las reglas actuales: se dice, sin enlace ni tarjeta.
        <p className="mt-6 text-[0.85rem] text-ink-meta" data-testid="link-invalid">Este enlace ya no es válido.</p>
      ))}

      <div className={`mt-8 flex flex-wrap items-end gap-x-4 gap-y-2 ${paperStyle === "tarjeta" ? "justify-center text-center" : "justify-between"}`}>
        {signaturePath ? (
          <Signature path={signaturePath} label={signerName} className="h-11 -ml-1" />
        ) : (
          <span className={`${hand ? "hand text-[1.2rem]" : "font-serif italic"} ink-text`}>{signerName}</span>
        )}
        {dateLabel && <span className="meta text-[0.8125rem]">{dateLabel}</span>}
      </div>
    </div>
  );
}
