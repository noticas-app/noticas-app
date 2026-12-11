"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type Ref } from "react";
import { SONG_PROVIDER_NAME, type Song, type SongMeta } from "@/lib/song";
import { IconClose, IconMusic, IconPlay, IconSpotify, IconYouTube } from "./icons";

/*
 * Tarjeta de una canción dentro de la notica (solo en la lectura).
 *
 * Privacidad: mientras la persona no toque «Reproducir», el navegador NO le
 * habla a YouTube ni a Spotify. La tarjeta se pinta con título, autor y
 * portada que el servidor ya consultó por oEmbed; la portada se pide a
 * nuestro propio origen (next/image la descarga en el servidor) y el
 * <iframe> del reproductor solo existe después del toque.
 *
 * Misma huella: la zona del reproductor (16:9 en YouTube, 152 px en Spotify)
 * y la franja de abajo (56 px) miden lo mismo antes y después del toque, así
 * que nada salta. El texto se dibuja siempre como texto de React.
 */

// Qué es lo que se va a escuchar (Spotify no trae autor, así que el subtítulo de la tarjeta lo dice).
const SPOTIFY_KIND: Record<string, string> = {
  track: "Canción", album: "Álbum", playlist: "Lista de reproducción", episode: "Episodio", show: "Podcast", artist: "Artista",
};

const STAGE: Record<Song["provider"], string> = { youtube: "aspect-video", spotify: "h-[152px]" };

// Reproductor: permisos justos para que funcione y nada más.
const ALLOW: Record<Song["provider"], string> = {
  youtube: "autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write",
  spotify: "encrypted-media; fullscreen; picture-in-picture; clipboard-write",
};

function playerSrc(song: Song) {
  // Tras el toque el navegador deja arrancar el video; Spotify no admite este parámetro.
  if (song.provider !== "youtube") return song.embedUrl;
  return `${song.embedUrl}${song.embedUrl.includes("?") ? "&" : "?"}autoplay=1`;
}

/** Solo usa los metadatos si son de esta misma canción (la persona pudo cambiar el enlace). */
function matching(meta: SongMeta | null, song: Song) {
  return meta && meta.key === song.key ? meta : null;
}

/**
 * `meta` llega como promesa desde el servidor: la nota se pinta ya, con la
 * tarjeta sin portada, y se completa cuando oEmbed responde (o no).
 *
 * No se usa <Suspense>/`use()` a propósito: en una carga completa de la página,
 * un <Suspense> pendiente deja su contenido sin hidratar, y el botón de
 * reproducir no respondería hasta que llegaran los metadatos. Aquí la tarjeta
 * siempre es interactiva y los metadatos entran en un estado, en el sitio. Y el
 * <iframe> no depende de ellos: si la persona toca «Reproducir» antes de que
 * lleguen, el reproductor no se destruye ni se reinicia.
 */
export function SongPreview({ url, song, meta }: { url: string; song: Song; meta: Promise<SongMeta | null> }) {
  const [resolved, setResolved] = useState<SongMeta | null>(null);
  useEffect(() => {
    let live = true;
    meta.then((m) => { if (live) setResolved(m); }, () => {});
    return () => { live = false; };
  }, [meta]);
  const data = matching(resolved, song);

  const [playing, setPlaying] = useState(false);
  const playButton = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // Al abrir el reproductor el foco pasa a él; al cerrarlo vuelve al botón de reproducir.
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (playing ? frame.current : playButton.current)?.focus({ preventScroll: true });
  }, [playing]);
  const toggle = (next: boolean) => { moveFocus.current = true; setPlaying(next); };

  // Escape cierra el reproductor cuando el foco está en nuestra página (dentro del iframe
  // las teclas son del proveedor y no llegan hasta aquí).
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      toggle(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [playing]);

  const provider = SONG_PROVIDER_NAME[song.provider];
  return (
    <figure
      className="mt-6 overflow-hidden rounded-[14px] border border-ink/12 bg-paper/80 shadow-[0_1px_0_rgb(84_62_40/.08)]"
      data-testid="song-preview"
      data-provider={song.provider}
      data-state={playing ? "playing" : "card"}
    >
      <div className={`relative w-full ${STAGE[song.provider]}`}>
        {playing ? (
          <iframe
            ref={frame}
            // Título para lectores de pantalla; sandbox sin formularios ni navegación de nuestra página;
            // y el Referer de origen que YouTube exige (sin él, error 153): la política del sitio es
            // «no-referrer» y aquí solo se relaja para este iframe. Sin loading="lazy": ya es visible
            // y el toque lo pidió, no debe esperar.
            title={`Reproductor de ${provider}`}
            src={playerSrc(song)}
            allow={ALLOW[song.provider]}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
            className="song-in absolute inset-0 size-full border-0 bg-transparent"
            data-testid="song-frame"
          />
        ) : (
          <Face song={song} data={data} playRef={playButton} onPlay={() => toggle(true)} />
        )}
      </div>

      <figcaption className="flex h-14 items-center justify-between gap-3 px-3.5 text-[0.85rem]">
        {playing ? (
          <button
            type="button"
            onClick={() => toggle(false)}
            className="press -ml-1.5 inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-ink-soft hover:text-ink"
            data-testid="song-close"
          >
            <IconClose size={16} /> Cerrar reproductor
          </button>
        ) : (
          <Caption song={song} data={data} />
        )}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          aria-label={`Abrir en ${provider}`}
          className="press -mr-2 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-ink-soft underline decoration-ink/25 underline-offset-4 hover:text-ink"
          data-testid="song-open"
        >
          Abrir<span className="hidden min-[420px]:inline">&nbsp;en {provider}</span>
        </a>
      </figcaption>
    </figure>
  );
}

/** Franja de abajo con la tarjeta cerrada: marca del proveedor y, en YouTube, título y autor. */
function Caption({ song, data }: { song: Song; data: SongMeta | null }) {
  const youtube = song.provider === "youtube";
  // En Spotify el título ya va dentro de la tarjeta; aquí solo queda la marca.
  const detailed = youtube && data;
  return (
    <span className="flex min-w-0 items-center gap-2.5 text-ink-meta" data-testid="song-caption">
      {youtube ? <IconYouTube size={20} /> : <IconSpotify size={20} />}
      {detailed ? (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[0.9rem] text-ink">{data.title}</span>
          {data.author && <span className="block truncate text-[0.8rem]">{data.author}</span>}
        </span>
      ) : (
        <span>{SONG_PROVIDER_NAME[song.provider]}</span>
      )}
    </span>
  );
}

/** La tarjeta: portada (o un papelito con una nota musical) y el botón redondo de reproducir. */
function Face({ song, data, playRef, onPlay }: { song: Song; data: SongMeta | null; playRef: Ref<HTMLButtonElement>; onPlay: () => void }) {
  const provider = SONG_PROVIDER_NAME[song.provider];
  const [coverFailed, setCoverFailed] = useState(false);
  const cover = data?.thumbnail && !coverFailed ? data.thumbnail : null;
  const youtube = song.provider === "youtube";

  const art = (
    <div className={`relative overflow-hidden bg-line ${youtube ? "size-full" : "size-28 shrink-0 rounded-[10px]"}`}>
      {cover ? (
        <Image
          src={cover.src}
          alt=""
          fill
          sizes={youtube ? "(min-width: 768px) 36rem, 92vw" : "112px"}
          className="object-cover"
          onError={() => setCoverFailed(true)}
        />
      ) : (
        <span className="absolute inset-0 grid place-items-center text-ink-meta" aria-hidden="true">
          <IconMusic size={youtube ? 44 : 36} />
        </span>
      )}
      <button
        ref={playRef}
        type="button"
        onClick={onPlay}
        aria-label={data ? `Reproducir «${data.title}»` : `Reproducir en ${provider}`}
        className="press absolute bottom-2 right-2 grid size-12 place-items-center rounded-full bg-terracota-ink pl-0.5 text-paper shadow-[0_2px_6px_rgb(55_51_47/.28)] hover:brightness-110"
        data-testid="song-play"
      >
        <IconPlay size={22} />
      </button>
    </div>
  );

  if (youtube) return <div className="size-full">{art}</div>;
  return (
    <div className="flex size-full items-center gap-3.5 px-3.5">
      {art}
      <div className="min-w-0 flex-1 leading-snug">
        <p className="line-clamp-3 font-serif text-[1.05rem] text-ink">{data?.title ?? "Una canción para escuchar"}</p>
        <p className="mt-0.5 truncate text-[0.85rem] text-ink-meta">{SPOTIFY_KIND[song.kind] ?? provider}</p>
      </div>
    </div>
  );
}
