import type { Ink, PaperColor, PaperStyle, Stamp } from "@/lib/types";
import { parseSong, type SongMeta } from "@/lib/song";
import { IconMusic } from "./icons";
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
  dateLabel, musicUrl, songMeta, images = [], tape = true,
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
   * Solo en la lectura: los metadatos de la canción (título, autor, portada) que
   * el servidor consulta aparte. Si llega, una canción de YouTube o Spotify se
   * muestra como tarjeta con reproductor; sin él (borrador, listas) queda el enlace.
   */
  songMeta?: Promise<SongMeta | null>;
  images?: { id: string; url: string; type: "photo" | "drawing" }[];
  tape?: boolean;
}) {
  const ruledHand = paperStyle === "cuaderno" && hand;
  const vars = paperVars(uid);
  const song = musicUrl && songMeta ? parseSong(musicUrl) : null;
  return (
    <div
      className={`${paperClass(paperStyle, paperColor)} ink-${ink} ${SHEET_PAD[paperStyle]}`}
      style={{ ...vars, ["--r" as string]: "0deg" }}
      data-testid="note-sheet"
      data-style={paperStyle}
    >
      {tape && <span className="tape" data-pattern={tapePattern(uid)} />}
      {stamp !== "ninguna" && <PostageStamp kind={stamp} size={50} uid={`sheet-${uid}`} className="absolute right-4 top-4" />}
      <p
        className={`ink-text ${hand ? "hand text-[1.45rem] leading-[1.45] sm:text-[1.55rem]" : "print-text"} whitespace-pre-line break-words ${stamp !== "ninguna" ? "pr-12" : ""} ${paperStyle === "tarjeta" && content.length < 140 ? "text-center" : ""}`}
        style={ruledHand ? { fontSize: "1.32rem" } : undefined}
      >
        {content}
      </p>

      {images.length > 0 && (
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
              <img key={img.id} src={img.url} alt="Dibujo adjunto" className="h-40 w-auto max-w-full" loading="lazy" />
            ),
          )}
        </div>
      )}

      {musicUrl && song && songMeta ? (
        <SongPreview key={song.key} url={musicUrl} song={song} meta={songMeta} />
      ) : musicUrl && (
        <a
          href={musicUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="press mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-paper/70 px-4 py-2 text-[0.92rem] text-ink underline-offset-4 hover:underline"
        >
          <IconMusic size={20} /> {musicLabel(musicUrl)}
        </a>
      )}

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
