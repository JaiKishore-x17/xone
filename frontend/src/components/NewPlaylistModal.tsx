import React, { useState } from "react";
import { Check, ListMusic, X } from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";

const ACCENT_SWATCHES = [
  "#FF5E4D",
  "#E11D48",
  "#F97316",
  "#8B5CF6",
  "#06B6D4",
  "#10B981",
  "#EC4899",
];

export const NewPlaylistModal: React.FC = () => {
  const isOpen = usePlayerStore((s) => s.isNewPlaylistModalOpen);
  const setOpen = usePlayerStore((s) => s.setNewPlaylistModalOpen);
  const createPlaylist = usePlayerStore((s) => s.createPlaylist);
  const showToast = usePlayerStore((s) => s.showToast);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [coverColor, setCoverColor] = useState("#FF5E4D");
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleClose = () => {
    if (submitting) return;
    setOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await createPlaylist(trimmed, description.trim(), coverColor);
      setName("");
      setDescription("");
      setCoverColor("#FF5E4D");
      setOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create playlist");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-no-tab-swipe="true"
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/85 p-0 sm:p-4 select-none"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create Playlist"
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0D0D10] border-t sm:border border-white/10 shadow-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] sm:p-6 will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden py-1 -mt-1 mb-2">
          <div className="w-10 h-1 rounded-full bg-white/25 mx-auto" />
        </div>

        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold tracking-tight text-white">
            New playlist
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition-[transform,background-color,color]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Live Cover Preview */}
        <div className="mb-4 rounded-2xl bg-zinc-950/90 border border-white/[0.07] p-3 flex items-center gap-3.5">
          <div
            className="w-16 h-16 rounded-xl shrink-0 flex items-center justify-center shadow-lg border border-white/10"
            style={{
              background: `linear-gradient(135deg, ${coverColor} 0%, #111114 100%)`,
            }}
          >
            <ListMusic size={24} className="text-white/90" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#FF5E4D]">
              Playlist Preview
            </p>
            <p className="text-base font-bold text-white truncate mt-0.5">
              {name.trim() || "Untitled Playlist"}
            </p>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {description.trim() || "Custom mix"}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="xone-playlist-name"
              className="block text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-1.5"
            >
              Title
            </label>
            <input
              id="xone-playlist-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Late Night Synth"
              className="w-full px-4 py-3 rounded-2xl bg-zinc-950/90 text-sm text-white placeholder-zinc-500 border border-white/10 focus:border-[#FF5E4D] focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="xone-playlist-desc"
              className="block text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-1.5"
            >
              Description (optional)
            </label>
            <textarea
              id="xone-playlist-desc"
              rows={2}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Vibe, mood, or notes..."
              className="w-full px-4 py-3 rounded-2xl bg-zinc-950/90 text-sm text-white placeholder-zinc-500 border border-white/10 focus:border-[#FF5E4D] focus:outline-none resize-none transition-colors"
            />
          </div>

          <div>
            <span className="block text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-2.5">
              Accent Glow
            </span>
            <div className="flex items-center justify-between gap-2">
              {ACCENT_SWATCHES.map((swatch) => {
                const selected = coverColor === swatch;
                return (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setCoverColor(swatch)}
                    aria-label={`Select color ${swatch}`}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform ${
                      selected
                        ? "ring-2 ring-white/90 scale-105"
                        : "opacity-80 hover:opacity-100 active:scale-95"
                    }`}
                    style={{ backgroundColor: swatch }}
                  >
                    {selected && (
                      <Check size={15} className="text-black stroke-[2.75]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              className="h-11 rounded-full bg-zinc-950 hover:bg-zinc-900 border border-white/10 text-sm font-semibold text-zinc-300 hover:text-white active:scale-95 transition-[transform,background-color,color]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || submitting}
              className="h-11 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] disabled:opacity-40 text-black text-sm font-bold active:scale-95 transition-[transform,background-color,opacity]"
            >
              {submitting ? "Creating..." : "Create Playlist"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
