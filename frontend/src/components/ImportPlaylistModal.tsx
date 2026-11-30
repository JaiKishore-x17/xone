import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ClipboardPaste,
  Link2,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import {
  detectPlaylistPlatform,
  importPlaylistFromUrl,
  type ImportPlatform,
  type ImportProgressEvent,
} from "../services/playlistImportService";
import { usePlayerStore } from "../store/usePlayerStore";

const PLATFORM_CHIPS: Array<{
  id: ImportPlatform;
  label: string;
  accentClass: string;
}> = [
  {
    id: "youtube",
    label: "YouTube Music",
    accentClass: "bg-[#FF5E4D]/15 border-[#FF5E4D]/50 text-[#FF5E4D]",
  },
  {
    id: "spotify",
    label: "Spotify",
    accentClass: "bg-emerald-500/15 border-emerald-400/45 text-emerald-300",
  },
  {
    id: "apple",
    label: "Apple Music",
    accentClass: "bg-pink-500/15 border-pink-400/45 text-pink-300",
  },
];

const PLATFORM_COVER_ACCENTS: Record<ImportPlatform, string> = {
  youtube: "#FF5E4D",
  spotify: "#10B981",
  apple: "#EC4899",
};

export const ImportPlaylistModal: React.FC = () => {
  const isOpen = usePlayerStore((s) => s.isImportPlaylistModalOpen);
  const setOpen = usePlayerStore((s) => s.setImportPlaylistModalOpen);
  const saveImportedPlaylist = usePlayerStore((s) => s.saveImportedPlaylist);
  const showToast = usePlayerStore((s) => s.showToast);

  const [urlInput, setUrlInput] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<ImportProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const detected = useMemo(
    () => detectPlaylistPlatform(urlInput),
    [urlInput]
  );

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      setIsImporting(false);
      setProgress(null);
      setErrorMsg(null);
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        abortRef.current?.abort();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, setOpen]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (isImporting) {
      abortRef.current?.abort();
      abortRef.current = null;
      setIsImporting(false);
      setProgress(null);
    }
    setOpen(false);
  };

  const handlePaste = async () => {
    if (isImporting || !navigator.clipboard?.readText) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setUrlInput(text.trim());
        setErrorMsg(null);
      } else {
        showToast("Clipboard is empty");
      }
    } catch {
      showToast("Paste the link into the field");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned || isImporting) return;

    setErrorMsg(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsImporting(true);
    setProgress({
      phase: "fetching",
      platform: detected?.platform ?? "youtube",
      playlistTitle: "",
      processed: 0,
      matched: 0,
      total: 0,
    });

    try {
      const imported = await importPlaylistFromUrl(cleaned, {
        signal: controller.signal,
        onProgress: (ev) => {
          if (!controller.signal.aborted) {
            setProgress(ev);
          }
        },
      });
      if (controller.signal.aborted) return;

      await saveImportedPlaylist(imported.title, imported.tracks, {
        description:
          imported.totalSourceTracks > imported.tracks.length
            ? `Imported ${imported.tracks.length} of ${imported.totalSourceTracks} tracks`
            : "Imported playlist",
        coverColor: PLATFORM_COVER_ACCENTS[imported.platform],
        coverUrl: imported.coverUrl,
      });

      setUrlInput("");
      setProgress(null);
      setIsImporting(false);
      abortRef.current = null;
      setOpen(false);
    } catch (err) {
      if (controller.signal.aborted) return;
      setIsImporting(false);
      setProgress(null);
      abortRef.current = null;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to import this playlist. Make sure it is Public or Unlisted."
      );
    }
  };

  const progressRatio =
    progress && progress.total > 0
      ? Math.min(1, Math.max(0.06, progress.processed / progress.total))
      : progress?.phase === "saving"
        ? 1
        : 0.14;

  const progressLabel = !progress
    ? ""
    : progress.phase === "fetching"
      ? "Reading playlist..."
      : progress.phase === "saving"
        ? `Saving ${progress.matched} tracks...`
        : `Matching ${progress.matched} of ${progress.total} tracks...`;

  return (
    <div
      data-no-tab-swipe="true"
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/85 p-0 sm:p-4 select-none"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import Playlist"
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0D0D10] border-t sm:border border-white/10 shadow-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] sm:p-6 will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Handle */}
        <div className="sm:hidden py-1 -mt-1 mb-2">
          <div className="w-10 h-1 rounded-full bg-white/25 mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#FF5E4D]/12 border border-[#FF5E4D]/30 flex items-center justify-center shrink-0">
              <Link2 size={18} className="text-[#FF5E4D]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold tracking-tight text-white truncate">
                Import Playlist
              </h2>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                Zero login • Auto studio matching
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Import Playlist"
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition-[transform,background-color,color] shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Supported Platform Pills */}
        <div className="flex flex-wrap items-center gap-1.5 mb-4">
          {PLATFORM_CHIPS.map((chip) => {
            const active = detected?.platform === chip.id;
            return (
              <span
                key={chip.id}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                  active
                    ? chip.accentClass
                    : "bg-zinc-950/80 border-white/[0.07] text-zinc-400"
                }`}
              >
                {chip.label}
              </span>
            );
          })}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <div className="relative flex items-center rounded-2xl bg-zinc-950/90 border border-white/10 focus-within:border-[#FF5E4D] transition-colors">
              <input
                type="url"
                inputMode="url"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={isImporting}
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Paste Spotify, Apple Music, or YouTube link"
                className="w-full h-12 pl-4 pr-20 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none truncate text-ellipsis disabled:opacity-60"
              />
              {urlInput ? (
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => {
                    setUrlInput("");
                    setErrorMsg(null);
                  }}
                  aria-label="Clear link"
                  className="mr-2 w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-40 shrink-0"
                >
                  <X size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePaste()}
                  className="mr-2 h-8 px-3 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5 active:scale-95 transition-[transform,background-color] shrink-0"
                >
                  <ClipboardPaste size={12} className="text-[#FF5E4D]" />
                  <span>Paste</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-zinc-500 mt-2 px-0.5">
              Make sure the playlist is set to Public or Unlisted.
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-2xl bg-[#FF5E4D]/12 border border-[#FF5E4D]/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#FF5E4D]">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {isImporting && progress && (
            <div className="rounded-2xl bg-zinc-950/90 border border-white/[0.08] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  {progress.playlistTitle && (
                    <p className="text-xs font-semibold text-white truncate">
                      {progress.playlistTitle}
                    </p>
                  )}
                  <p className="text-xs text-zinc-400 truncate flex items-center gap-1.5">
                    <Sparkles size={12} className="text-[#FF5E4D] shrink-0" />
                    <span>{progressLabel}</span>
                  </p>
                </div>
                <span className="text-xs font-bold text-[#FF5E4D] tabular-nums shrink-0">
                  {progress.total > 0
                    ? `${Math.round(progressRatio * 100)}%`
                    : "..."}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="w-full h-full rounded-full bg-[#FF5E4D] origin-left transition-transform duration-200 ease-out will-change-transform"
                  style={{ transform: `scaleX(${progressRatio.toFixed(3)})` }}
                />
              </div>
            </div>
          )}

          <div className="pt-1 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              className="h-11 rounded-full bg-zinc-950 hover:bg-zinc-900 border border-white/10 text-sm font-semibold text-zinc-300 hover:text-white active:scale-95 transition-[transform,background-color,color]"
            >
              {isImporting ? "Cancel Import" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={!urlInput.trim() || isImporting}
              className="h-11 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] disabled:opacity-45 text-black text-sm font-bold flex items-center justify-center gap-2 active:scale-95 transition-[transform,background-color,opacity]"
            >
              {isImporting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Importing...</span>
                </>
              ) : (
                <span>Import Playlist</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
