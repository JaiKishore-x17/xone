import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Bluetooth,
  Check,
  Copy,
  Loader2,
  Lock,
  Music2,
  Play,
  Plus,
  Radio,
  Search,
  Share2,
  Speaker,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import * as api from "../services/musicApi";
import {
  EMPTY_JAM_STATE,
  getJamState,
  onJamEnded,
  onJamStateUpdated,
} from "../services/xoneJam";
import { usePlayerStore } from "../store/usePlayerStore";
import type { Track } from "../types";
import { TrackArtwork } from "./TrackArtwork";

export const JamModal: React.FC = () => {
  const isOpen = usePlayerStore((s) => s.isJamModalOpen);
  const isBusy = usePlayerStore((s) => s.isJamBusy);
  const jamState = usePlayerStore((s) => s.jamState);
  const currentTrack = usePlayerStore((s) => s.currentTrack);

  const setJamModalOpen = usePlayerStore((s) => s.setJamModalOpen);
  const setJamState = usePlayerStore((s) => s.setJamState);
  const startJamSession = usePlayerStore((s) => s.startJamSession);
  const joinJamSession = usePlayerStore((s) => s.joinJamSession);
  const leaveJamSession = usePlayerStore((s) => s.leaveJamSession);
  const addTrackToJamSession = usePlayerStore((s) => s.addTrackToJamSession);
  const setJamSpeakerDevices = usePlayerStore((s) => s.setJamSpeakerDevices);
  const setJamMultiSpeakerMode = usePlayerStore((s) => s.setJamMultiSpeakerMode);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const showToast = usePlayerStore((s) => s.showToast);

  const jamTouchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    canDragDown: boolean;
    lockedAxis: "x" | "y" | null;
  } | null>(null);
  const jamBackdropRef = useRef<HTMLDivElement | null>(null);
  const jamCardRef = useRef<HTMLDivElement | null>(null);
  const jamDismissTimerRef = useRef<number | null>(null);
  const jamRafRef = useRef<number | null>(null);
  const pendingJamDragYRef = useRef<number | null>(null);
  const jamDragYRef = useRef(0);

  const [jamEntered, setJamEntered] = useState(false);

  const [activeTab, setActiveTab] = useState<"host" | "join">("host");
  const [deviceNameInput, setDeviceNameInput] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [jamSearchQuery, setJamSearchQuery] = useState("");
  const [jamSearchResults, setJamSearchResults] = useState<Track[]>([]);
  const [isSearchingJam, setIsSearchingJam] = useState(false);

  // Maintain native BLE Jam event subscriptions for the lifetime of the app
  useEffect(() => {
    let mounted = true;
    void getJamState()
      .then((initial) => {
        if (mounted) setJamState(initial);
      })
      .catch(() => {});

    const updatedHandle = onJamStateUpdated((next) => {
      if (mounted) setJamState(next);
    });
    const endedHandle = onJamEnded((ev) => {
      if (!mounted) return;
      setJamState(EMPTY_JAM_STATE);
      if (ev.reason) {
        usePlayerStore.getState().showToast(ev.reason);
      }
    });

    return () => {
      mounted = false;
      void updatedHandle.then((h) => h.remove());
      void endedHandle.then((h) => h.remove());
    };
  }, [setJamState]);

  useEffect(() => {
    if (jamState.role === "host") setActiveTab("host");
    if (jamState.role === "guest") setActiveTab("join");
  }, [jamState.role]);

  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      jamDragYRef.current = 0;
      pendingJamDragYRef.current = null;
      return;
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setJamModalOpen(false);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [isOpen, setJamModalOpen]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setJamEntered(false);
      return;
    }
    setJamEntered(false);
    jamDragYRef.current = 0;
    pendingJamDragYRef.current = null;
    if (jamCardRef.current) {
      jamCardRef.current.scrollTo({ top: 0, behavior: "instant" });
      jamCardRef.current.style.transition =
        "transform 250ms ease-out, opacity 250ms ease-out";
      jamCardRef.current.style.transform = "";
    }
    if (jamBackdropRef.current) {
      jamBackdropRef.current.style.transition = "background-color 250ms ease-out";
      jamBackdropRef.current.style.backgroundColor = "";
    }
    let cancelled = false;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (!cancelled) {
          setJamEntered(true);
        }
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (jamDismissTimerRef.current !== null) {
        window.clearTimeout(jamDismissTimerRef.current);
      }
      if (jamRafRef.current !== null) {
        window.cancelAnimationFrame(jamRafRef.current);
      }
    };
  }, []);

  // Debounced quick track search inside Jam Modal
  useEffect(() => {
    const trimmed = jamSearchQuery.trim();
    if (!trimmed) {
      setJamSearchResults([]);
      setIsSearchingJam(false);
      return;
    }

    let cancelled = false;
    setIsSearchingJam(true);
    const timer = window.setTimeout(() => {
      void api
        .searchTracks(trimmed)
        .then((res) => {
          if (!cancelled) {
            setJamSearchResults(res.songs.slice(0, 6));
            setIsSearchingJam(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setIsSearchingJam(false);
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [jamSearchQuery]);

  if (!isOpen) return null;

  const isLocalSpeakerEnabled = jamState.activeSpeakers.includes(
    jamState.localDeviceId
  );

  const handleStartJam = async () => {
    setErrorMsg(null);
    try {
      await startJamSession(deviceNameInput.trim() || undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to start Jam");
    }
  };

  const handleJoinJam = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length !== 6) {
      setErrorMsg("Enter the 6-digit Jam code shown on the Host device.");
      return;
    }
    setErrorMsg(null);
    try {
      await joinJamSession(cleaned, deviceNameInput.trim() || undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to join Jam");
    }
  };

  const handleCopyCode = async () => {
    if (!jamState.jamCode) return;
    try {
      await navigator.clipboard.writeText(jamState.jamCode);
      setCopiedCode(true);
      showToast(`Copied Jam code ${jamState.jamCode}`);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      showToast(`Jam Code: ${jamState.jamCode}`);
    }
  };

  const handleShareCode = async () => {
    if (!jamState.jamCode) return;
    const shareText = `Join my Xone BLE Jam! Code: ${jamState.jamCode}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "Xone BLE Jam", text: shareText });
        return;
      } catch {
        // user cancelled or unsupported -> fallback to copy
      }
    }
    await handleCopyCode();
  };

  const handleToggleSpeaker = (deviceAddress: string) => {
    if (!jamState.isMultiSpeakerMode && deviceAddress !== "HOST") {
      return;
    }
    const currentSet = new Set(jamState.activeSpeakers);
    if (currentSet.has(deviceAddress)) {
      currentSet.delete(deviceAddress);
    } else {
      currentSet.add(deviceAddress);
    }
    void setJamSpeakerDevices(Array.from(currentSet));
  };

  const renderSharedQueueAndSearch = () => (
    <div className="mt-5 space-y-4 border-t border-white/[0.08] pt-4">
      {/* Add Tracks via Search */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-400 mb-2">
          Add Songs to Jam
        </p>
        <div className="relative">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
          />
          <input
            type="text"
            value={jamSearchQuery}
            onChange={(e) => setJamSearchQuery(e.target.value)}
            placeholder="Search a song to queue..."
            className="w-full h-11 pl-10 pr-9 rounded-2xl bg-zinc-950/90 text-sm text-white placeholder-zinc-500 border border-white/10 focus:border-[#FF5E4D] focus:outline-none transition-colors"
          />
          {isSearchingJam ? (
            <Loader2
              size={15}
              className="animate-spin text-[#FF5E4D] absolute right-3.5 top-1/2 -translate-y-1/2"
            />
          ) : (
            jamSearchQuery && (
              <button
                type="button"
                onClick={() => setJamSearchQuery("")}
                aria-label="Clear jam search"
                className="w-7 h-7 flex items-center justify-center rounded-full absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white hover:bg-white/10"
              >
                <X size={14} />
              </button>
            )
          )}
        </div>

        {jamSearchResults.length > 0 && (
          <div className="mt-2 rounded-2xl bg-zinc-950/90 border border-white/[0.08] divide-y divide-white/[0.05] max-h-52 overflow-y-auto no-scrollbar">
            {jamSearchResults.map((track) => (
              <div
                key={track.video_id}
                className="flex items-center gap-3 px-3 py-2 hover:bg-white/[0.04] transition-colors"
              >
                <TrackArtwork
                  src={track.thumbnail}
                  alt={track.title}
                  iconSize={15}
                  className="w-10 h-10 rounded-xl object-cover shrink-0 bg-zinc-900"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">
                    {track.title}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {track.artist}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void addTrackToJamSession(track)}
                  className="h-8 px-3 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-xs font-bold flex items-center gap-1 shrink-0 transition-[transform,background-color]"
                >
                  <Plus size={13} />
                  <span>Add</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Shared Queue */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-400">
            Live Queue • {jamState.jamQueue.length}
          </p>
          {jamState.role === "host" && currentTrack && (
            <button
              type="button"
              onClick={() => void addTrackToJamSession(currentTrack)}
              className="px-2.5 py-1 rounded-full bg-[#FF5E4D]/15 hover:bg-[#FF5E4D]/25 text-[11px] font-semibold text-[#FF5E4D] active:scale-95 transition-[transform,background-color]"
            >
              + Current Track
            </button>
          )}
        </div>

        {jamState.jamQueue.length === 0 ? (
          <div className="rounded-2xl bg-zinc-950/80 border border-white/[0.07] px-4 py-6 text-center">
            <Music2 size={22} className="mx-auto text-zinc-500 mb-2" />
            <p className="text-xs text-zinc-400">
              Queue is empty. Search above or play a song to sync.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-zinc-950/90 border border-white/[0.08] divide-y divide-white/[0.05] max-h-56 overflow-y-auto no-scrollbar">
            {jamState.jamQueue.map((item, idx) => {
              const isActiveTrack =
                jamState.currentTrack?.video_id === item.video_id;
              return (
                <div
                  key={`${item.video_id}-${idx}`}
                  onClick={() => {
                    if (jamState.role === "host") {
                      playTrack(item, jamState.jamQueue);
                    }
                  }}
                  className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${
                    jamState.role === "host"
                      ? "cursor-pointer hover:bg-white/[0.04]"
                      : ""
                  } ${isActiveTrack ? "bg-[#FF5E4D]/[0.08]" : ""}`}
                >
                  <TrackArtwork
                    src={item.thumbnail}
                    alt={item.title}
                    iconSize={16}
                    className="w-10 h-10 rounded-xl object-cover shrink-0 bg-zinc-900"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-semibold truncate ${
                        isActiveTrack ? "text-[#FF5E4D]" : "text-white"
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {item.artist} • Added by{" "}
                      <span className="text-zinc-200">{item.addedBy}</span>
                    </p>
                  </div>
                  {isActiveTrack ? (
                    <span className="px-2 py-0.5 rounded-full bg-[#FF5E4D]/20 text-[#FF5E4D] text-[10px] font-bold shrink-0">
                      {jamState.isPlaying ? "PLAYING" : "PAUSED"}
                    </span>
                  ) : (
                    jamState.role === "host" && (
                      <Play size={14} className="text-zinc-400 shrink-0" />
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const cancelJamRaf = () => {
    if (jamRafRef.current !== null) {
      window.cancelAnimationFrame(jamRafRef.current);
      jamRafRef.current = null;
    }
    pendingJamDragYRef.current = null;
  };

  const applyJamDragVisuals = (dy: number) => {
    jamDragYRef.current = dy;
    if (jamCardRef.current) {
      jamCardRef.current.style.transition = "none";
      jamCardRef.current.style.transform = `translate3d(0, ${dy}px, 0)`;
    }
    if (jamBackdropRef.current) {
      const alpha = dy > 0 ? Math.max(0.15, 0.8 * (1 - dy / 440)) : 0.8;
      jamBackdropRef.current.style.transition = "none";
      jamBackdropRef.current.style.backgroundColor = `rgba(0, 0, 0, ${alpha})`;
    }
  };

  const handleJamTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      jamTouchRef.current = null;
      return;
    }
    if (jamDismissTimerRef.current !== null) {
      window.clearTimeout(jamDismissTimerRef.current);
      jamDismissTimerRef.current = null;
    }
    cancelJamRaf();
    const target = e.target as HTMLElement | null;
    if (
      target?.closest('input, textarea, button[role="switch"], [role="slider"]')
    ) {
      jamTouchRef.current = null;
      return;
    }
    const card = jamCardRef.current;
    const onHeaderOrHandle = Boolean(target?.closest("[data-jam-handle]"));
    const canDragDown = onHeaderOrHandle || !card || card.scrollTop <= 2;
    jamTouchRef.current = {
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      startTime: Date.now(),
      canDragDown,
      lockedAxis: null,
    };
  };

  const handleJamTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const drag = jamTouchRef.current;
    if (!drag || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - drag.startX;
    const dy = e.touches[0].clientY - drag.startY;
    const dist = Math.hypot(dx, dy);

    if (drag.lockedAxis === null && dist >= 8) {
      if (Math.abs(dy) > Math.abs(dx) * 1.2 && dy > 0 && drag.canDragDown) {
        drag.lockedAxis = "y";
      } else if (Math.abs(dx) > Math.abs(dy) * 1.4) {
        drag.lockedAxis = "x";
      }
    }

    if (drag.lockedAxis === "y" && drag.canDragDown && dy > 0) {
      pendingJamDragYRef.current = dy;
      if (jamRafRef.current === null) {
        jamRafRef.current = window.requestAnimationFrame(() => {
          jamRafRef.current = null;
          if (pendingJamDragYRef.current !== null) {
            const targetY = pendingJamDragYRef.current;
            pendingJamDragYRef.current = null;
            applyJamDragVisuals(targetY);
          }
        });
      }
    }
  };

  const handleJamTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const drag = jamTouchRef.current;
    jamTouchRef.current = null;
    cancelJamRaf();
    if (!drag || e.changedTouches.length === 0) return;

    const deltaY = e.changedTouches[0].clientY - drag.startY;

    if (drag.lockedAxis === "y" && drag.canDragDown) {
      const elapsed = Math.max(1, Date.now() - drag.startTime);
      const velocity = deltaY / elapsed;
      if (deltaY > 90 || (deltaY > 45 && velocity > 0.65)) {
        const exitY = typeof window !== "undefined" ? window.innerHeight : 720;
        if (jamCardRef.current) {
          jamCardRef.current.style.transition = "transform 180ms ease-in";
          jamCardRef.current.style.transform = `translate3d(0, ${exitY}px, 0)`;
        }
        if (jamBackdropRef.current) {
          jamBackdropRef.current.style.transition =
            "background-color 180ms ease-in";
          jamBackdropRef.current.style.backgroundColor = "rgba(0, 0, 0, 0)";
        }
        jamDismissTimerRef.current = window.setTimeout(() => {
          jamDismissTimerRef.current = null;
          setJamModalOpen(false);
        }, 180);
      } else {
        jamDragYRef.current = 0;
        if (jamCardRef.current) {
          jamCardRef.current.style.transition =
            "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
          jamCardRef.current.style.transform = "translate3d(0, 0, 0)";
        }
        if (jamBackdropRef.current) {
          jamBackdropRef.current.style.transition =
            "background-color 220ms ease-out";
          jamBackdropRef.current.style.backgroundColor = "rgba(0, 0, 0, 0.85)";
        }
      }
    }
  };

  const handleJamTouchCancel = () => {
    jamTouchRef.current = null;
    cancelJamRaf();
    jamDragYRef.current = 0;
    if (jamCardRef.current) {
      jamCardRef.current.style.transition =
        "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      jamCardRef.current.style.transform = "translate3d(0, 0, 0)";
    }
    if (jamBackdropRef.current) {
      jamBackdropRef.current.style.transition =
        "background-color 220ms ease-out";
      jamBackdropRef.current.style.backgroundColor = "rgba(0, 0, 0, 0.85)";
    }
  };

  return (
    <div
      ref={jamBackdropRef}
      data-no-tab-swipe="true"
      onClick={() => setJamModalOpen(false)}
      style={{
        backgroundColor: `rgba(0, 0, 0, ${jamEntered ? 0.85 : 0})`,
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 select-none transition-[background-color] duration-[250ms] ease-out"
    >
      <div
        ref={jamCardRef}
        role="dialog"
        aria-modal="true"
        aria-label="BLE Jam"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleJamTouchStart}
        onTouchMove={handleJamTouchMove}
        onTouchEnd={handleJamTouchEnd}
        onTouchCancel={handleJamTouchCancel}
        style={{
          transform: jamEntered
            ? "translate3d(0, 0, 0)"
            : "translate3d(0, 32px, 0)",
          opacity: jamEntered ? 1 : 0,
          transition: "transform 250ms ease-out, opacity 250ms ease-out",
        }}
        className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto xone-modal-scroll no-scrollbar overscroll-y-contain rounded-t-3xl sm:rounded-3xl bg-[#0D0D10] border-t sm:border border-white/10 shadow-2xl p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-6 touch-pan-y will-change-transform"
      >
        {/* Mobile Drag Handle Pill */}
        <div
          data-jam-handle="true"
          className="sm:hidden py-1 -mt-2 mb-2.5 cursor-grab"
        >
          <div className="w-10 h-1 rounded-full bg-white/25 mx-auto" />
        </div>

        {/* Header */}
        <div
          data-jam-handle="true"
          className="flex items-center justify-between gap-3 mb-5"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#FF5E4D]/12 border border-[#FF5E4D]/30 flex items-center justify-center shrink-0">
              <Bluetooth size={19} className="text-[#FF5E4D]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight text-white truncate">
                  BLE Jam
                </h2>
                {jamState.active && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FF5E4D] text-black text-[10px] font-black shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-black animate-pulse" />
                    LIVE
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                Sync playback across nearby phones
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setJamModalOpen(false)}
            aria-label="Close Jam modal"
            className="w-9 h-9 flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 hover:text-white active:scale-95 transition-[transform,background-color,color] shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Segmented Host / Join Pill Bar */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-zinc-950/90 border border-white/[0.08] mb-5">
          <button
            type="button"
            onClick={() => {
              setActiveTab("host");
              setErrorMsg(null);
            }}
            className={`h-10 rounded-full text-xs font-bold transition-[background-color,color,transform] active:scale-[0.98] flex items-center justify-center gap-1.5 ${
              activeTab === "host"
                ? "bg-[#FF5E4D] text-black shadow"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Speaker size={15} />
            <span>Host Jam</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("join");
              setErrorMsg(null);
            }}
            className={`h-10 rounded-full text-xs font-bold transition-[background-color,color,transform] active:scale-[0.98] flex items-center justify-center gap-1.5 ${
              activeTab === "join"
                ? "bg-[#FF5E4D] text-black shadow"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Radio size={15} />
            <span>Join Jam</span>
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 px-4 py-3 rounded-2xl bg-[#FF5E4D]/12 border border-[#FF5E4D]/40 text-xs font-semibold text-[#FF5E4D]">
            {errorMsg}
          </div>
        )}

        {/* ===================== HOST TAB ===================== */}
        {activeTab === "host" && (
          <div>
            {jamState.role === "host" && jamState.active ? (
              <div className="space-y-4">
                {/* 6-Digit Session Code Hero Card */}
                <div
                  className="rounded-3xl bg-zinc-950/90 border border-[#FF5E4D]/25 p-5 text-center"
                  style={{
                    backgroundImage:
                      "radial-gradient(ellipse 80% 90px at 50% 0%, rgba(255,94,77,0.14) 0%, transparent 100%)",
                  }}
                >
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-400">
                    Session Code
                  </p>
                  <p className="text-4xl font-extrabold tracking-[0.26em] text-[#FF5E4D] tabular-nums mt-2 pl-2">
                    {jamState.jamCode}
                  </p>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      className="h-10 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-white flex items-center justify-center gap-1.5 active:scale-95 transition-[transform,background-color]"
                    >
                      {copiedCode ? (
                        <Check size={14} className="text-[#FF5E4D]" />
                      ) : (
                        <Copy size={14} />
                      )}
                      <span>{copiedCode ? "Copied" : "Copy"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareCode()}
                      className="h-10 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-white flex items-center justify-center gap-1.5 active:scale-95 transition-[transform,background-color]"
                    >
                      <Share2 size={14} />
                      <span>Share</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void leaveJamSession()}
                      className="h-10 px-3 rounded-full bg-[#FF5E4D]/15 hover:bg-[#FF5E4D]/25 border border-[#FF5E4D]/40 text-xs font-semibold text-[#FF5E4D] active:scale-95 transition-[transform,background-color]"
                    >
                      End Jam
                    </button>
                  </div>
                </div>

                {/* Audio Output Speakers Section */}
                <div className="rounded-2xl bg-zinc-950/85 border border-white/[0.07] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-400">
                        Speakers
                      </p>
                      <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[10px] font-semibold text-zinc-300 tabular-nums">
                        {jamState.activeSpeakers.length}/{jamState.participants.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={jamState.isMultiSpeakerMode}
                      onClick={() =>
                        void setJamMultiSpeakerMode(!jamState.isMultiSpeakerMode)
                      }
                      className="flex items-center gap-2 text-left"
                    >
                      <span className="text-[11px] font-semibold text-zinc-400">
                        Multi-Speaker
                      </span>
                      <span
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                          jamState.isMultiSpeakerMode
                            ? "bg-[#FF5E4D]"
                            : "bg-zinc-900 border border-white/10"
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full bg-black shadow transition-transform ${
                            jamState.isMultiSpeakerMode
                              ? "translate-x-5"
                              : "translate-x-0"
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {jamState.participants.map((p) => {
                      const isGuestLocked = !jamState.isMultiSpeakerMode && !p.isHost;
                      const enabled = isGuestLocked ? false : p.isSpeakerEnabled;
                      return (
                        <button
                          key={p.deviceAddress}
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          disabled={isGuestLocked}
                          onClick={() => handleToggleSpeaker(p.deviceAddress)}
                          className={`w-full min-h-[54px] px-3.5 py-2.5 rounded-2xl bg-black/65 border border-white/[0.06] flex items-center justify-between gap-3 text-left transition-colors ${
                            isGuestLocked
                              ? "opacity-50 cursor-not-allowed"
                              : "hover:border-[#FF5E4D]/35"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                enabled
                                  ? "bg-[#FF5E4D] text-black"
                                  : "bg-white/[0.06] text-zinc-500"
                              }`}
                            >
                              {isGuestLocked ? (
                                <Lock size={15} />
                              ) : enabled ? (
                                <Volume2 size={16} />
                              ) : (
                                <VolumeX size={16} />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white truncate">
                                {p.deviceName}{" "}
                                {p.isHost && (
                                  <span className="text-xs text-[#FF5E4D] font-semibold">
                                    (Host)
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                                {isGuestLocked
                                  ? "Enable Multi-Speaker to unlock"
                                  : enabled
                                  ? "Streaming audio in sync"
                                  : "Muted (control & queue only)"}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                              enabled ? "bg-[#FF5E4D]" : "bg-zinc-900 border border-white/10"
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-full bg-black shadow transition-transform ${
                                enabled ? "translate-x-5" : "translate-x-0"
                              }`}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {renderSharedQueueAndSearch()}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-2xl bg-zinc-950/85 border border-white/[0.07] p-3.5 text-xs text-zinc-400 leading-relaxed">
                  Start a BLE session on this phone and share the 6-digit code. Each connected device streams on its own connection while staying clock-synced.
                </div>

                <div>
                  <label
                    htmlFor="jam-host-name"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    Host Device Name
                  </label>
                  <input
                    id="jam-host-name"
                    type="text"
                    maxLength={24}
                    value={deviceNameInput}
                    onChange={(e) => setDeviceNameInput(e.target.value)}
                    placeholder="My Phone"
                    className="w-full h-11 px-4 rounded-2xl bg-zinc-950/90 text-sm text-white placeholder-zinc-500 border border-white/10 focus:border-[#FF5E4D] focus:outline-none transition-colors"
                  />
                </div>

                {jamState.role === "guest" && jamState.active ? (
                  <p className="text-xs text-zinc-400">
                    Leave your current Guest Jam in the Join tab to start hosting.
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleStartJam()}
                    className="w-full h-12 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] disabled:opacity-50 text-black text-sm font-bold flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(255,94,77,0.24)] active:scale-[0.98] transition-[transform,background-color,opacity]"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 size={18} className="animate-spin" />
                        <span>Starting BLE Host...</span>
                      </>
                    ) : (
                      <>
                        <Speaker size={18} />
                        <span>Start BLE Jam</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* ===================== JOIN TAB ===================== */}
        {activeTab === "join" && (
          <div>
            {jamState.role === "guest" && jamState.active ? (
              <div className="space-y-4">
                <div className="rounded-3xl bg-zinc-950/90 border border-white/[0.08] p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-400">
                        Connected Session
                      </p>
                      <p className="text-2xl font-extrabold tracking-[0.22em] text-[#FF5E4D] tabular-nums mt-0.5">
                        {jamState.jamCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void leaveJamSession()}
                      className="h-9 px-4 rounded-full bg-[#FF5E4D]/15 hover:bg-[#FF5E4D]/25 border border-[#FF5E4D]/40 text-xs font-semibold text-[#FF5E4D] active:scale-95 transition-[transform,background-color]"
                    >
                      Leave Jam
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                        jamState.isMultiSpeakerMode && isLocalSpeakerEnabled
                          ? "bg-[#FF5E4D] text-black"
                          : "bg-white/[0.06] text-zinc-300"
                      }`}
                    >
                      {jamState.isMultiSpeakerMode && isLocalSpeakerEnabled ? (
                        <Volume2 size={13} />
                      ) : (
                        <VolumeX size={13} />
                      )}
                      <span>
                        {!jamState.isMultiSpeakerMode
                          ? "Host Speaker Only"
                          : isLocalSpeakerEnabled
                          ? "Speaker Active"
                          : "Muted by Host"}
                      </span>
                    </span>

                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] text-xs font-medium text-zinc-300 tabular-nums">
                      <Bluetooth size={12} className="text-[#FF5E4D]" />
                      <span>
                        Clock Sync: {jamState.clockOffsetMs >= 0 ? "+" : ""}
                        {jamState.clockOffsetMs} ms
                      </span>
                    </span>
                  </div>
                </div>

                {renderSharedQueueAndSearch()}
              </div>
            ) : (
              <form onSubmit={handleJoinJam} className="space-y-4">
                <div>
                  <label
                    htmlFor="jam-guest-name"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    Your Device Name
                  </label>
                  <input
                    id="jam-guest-name"
                    type="text"
                    maxLength={24}
                    value={deviceNameInput}
                    onChange={(e) => setDeviceNameInput(e.target.value)}
                    placeholder="Living Room Phone"
                    className="w-full h-11 px-4 rounded-2xl bg-zinc-950/90 text-sm text-white placeholder-zinc-500 border border-white/10 focus:border-[#FF5E4D] focus:outline-none transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="jam-pin-input"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    6-Digit Host PIN
                  </label>
                  <input
                    id="jam-pin-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={joinCodeInput}
                    onChange={(e) =>
                      setJoinCodeInput(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="000000"
                    className="w-full h-16 px-4 rounded-2xl bg-black/80 text-center text-3xl font-extrabold tracking-[0.36em] text-[#FF5E4D] placeholder-zinc-700 border border-white/10 focus:border-[#FF5E4D] focus:outline-none tabular-nums transition-colors"
                  />
                </div>

                {jamState.role === "host" && jamState.active ? (
                  <p className="text-xs text-zinc-400">
                    End your current Host session before joining another phone.
                  </p>
                ) : (
                  <button
                    type="submit"
                    disabled={isBusy || joinCodeInput.length !== 6}
                    className="w-full h-12 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] disabled:opacity-45 text-black text-sm font-bold flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(255,94,77,0.24)] active:scale-[0.98] transition-[transform,background-color,opacity]"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 size={18} className="animate-spin" />
                        <span>Scanning via BLE...</span>
                      </>
                    ) : (
                      <>
                        <Radio size={18} />
                        <span>Scan &amp; Join Jam</span>
                      </>
                    )}
                  </button>
                )}
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
