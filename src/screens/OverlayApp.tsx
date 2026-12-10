import { useEffect, useState } from "react";
import { Player } from "./Player";
import { api } from "../lib/api";
import { useSettings } from "../lib/settings-context";
import type { Movie } from "../lib/types";

export function OverlayApp() {
  const [movie, setMovie] = useState<Movie | null>(null);
  // Lives here, not in the player: the window stays fullscreen across the next episode,
  // which remounts the player. Closing the player leaves fullscreen (Rust side).
  const [fullscreen, setFullscreen] = useState(false);
  const { reload } = useSettings();

  useEffect(() => {
    document.body.classList.remove("opaque");
    document.body.style.cursor = "";
    let seq = 0;
    const accept = (next: Movie) => {
      // The profile may have changed since the last playback: refresh the settings copy
      // before the player mounts, so it starts with this profile's volume, speed, subtitles.
      const mine = ++seq;
      void reload()
        .catch(() => undefined)
        .then(() => {
          if (mine === seq) setMovie(next);
        });
    };
    const open = api.onPlayerOpen(accept);
    const close = api.onPlayerClose(() => {
      seq += 1;
      setMovie(null);
      setFullscreen(false);
    });
    // The overlay window is created on demand: hydrate the active movie in case
    // `player://open` fired before this WebView finished mounting.
    const initialSeq = seq;
    void api
      .playerOverlayCurrent()
      .then((current) => {
        if (current && seq === initialSeq) accept(current);
      })
      .catch(() => undefined);
    return () => {
      void open.then((fn) => fn());
      void close.then((fn) => fn());
    };
  }, [reload]);

  if (!movie) {
    return <div className="h-full w-full bg-transparent" />;
  }

  return (
    <Player
      key={movie.id}
      movie={movie}
      mode="overlay"
      onExit={() => void api.exitPlayer()}
      onError={() => void api.exitPlayer()}
      fullscreen={fullscreen}
      onFullscreenChange={setFullscreen}
    />
  );
}
