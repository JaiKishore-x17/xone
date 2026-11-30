import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AudioWaveform,
  Clock3,
  Download,
  FolderOpen,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  Loader2,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import type { Track } from "../types";
import { formatTotalDuration, getTimeGreeting } from "../utils/format";
import { SwipeableTrackRow } from "./SwipeableTrackRow";
import { dismissSearchKeyboard, searchInputRef } from "./TopBar";
import { TrackArtwork } from "./TrackArtwork";
import { TrackContextMenu, type ContextMenuState } from "./TrackContextMenu";
import { TrackRow } from "./TrackRow";

export const MainView: React.FC = () => {
  const activeView = usePlayerStore((s) => s.activeView);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const prefetchedVideoId = usePlayerStore((s) => s.prefetchedVideoId);
  const autoplayRadio = usePlayerStore((s) => s.autoplayRadio);
  const isFetchingRadio = usePlayerStore((s) => s.isFetchingRadio);
  const toggleAutoplayRadio = usePlayerStore((s) => s.toggleAutoplayRadio);

  const searchQuery = usePlayerStore((s) => s.searchQuery);
  const searchResults = usePlayerStore((s) => s.searchResults);
  const searchSuggestions = usePlayerStore((s) => s.searchSuggestions);
  const recentSearches = usePlayerStore((s) => s.recentSearches);
  const isSearching = usePlayerStore((s) => s.isSearching);
  const searchError = usePlayerStore((s) => s.searchError);
  const searchErrorKind = usePlayerStore((s) => s.searchErrorKind);

  const playlists = usePlayerStore((s) => s.playlists);
  const activePlaylist = usePlayerStore((s) => s.activePlaylist);
  const likedSongs = usePlayerStore((s) => s.likedSongs);
  const downloadedTracks = usePlayerStore((s) => s.downloadedTracks);
  const madeForYouTracks = usePlayerStore((s) => s.madeForYouTracks);
  const isRefreshingMadeForYou = usePlayerStore(
    (s) => s.isRefreshingMadeForYou
  );
  const recentlyPlayedTracks = usePlayerStore((s) => s.recentlyPlayedTracks);
  const sessionJumpBackIn = usePlayerStore((s) => s.sessionJumpBackIn);
  const jamState = usePlayerStore((s) => s.jamState);

  const navigate = usePlayerStore((s) => s.navigate);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const refreshMadeForYou = usePlayerStore((s) => s.refreshMadeForYou);
  const removeHistoryTrack = usePlayerStore((s) => s.removeHistoryTrack);
  const clearListeningHistory = usePlayerStore(
    (s) => s.clearListeningHistory
  );
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const deletePlaylist = usePlayerStore((s) => s.deletePlaylist);
  const removeTrackFromPlaylist = usePlayerStore(
    (s) => s.removeTrackFromPlaylist
  );
  const reorderPlaylistTracks = usePlayerStore((s) => s.reorderPlaylistTracks);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const clearUpcomingQueue = usePlayerStore((s) => s.clearUpcomingQueue);
  const addTracksToQueue = usePlayerStore((s) => s.addTracksToQueue);
  const openDownloadsFolder = usePlayerStore((s) => s.openDownloadsFolder);
  const setNewPlaylistModalOpen = usePlayerStore(
    (s) => s.setNewPlaylistModalOpen
  );
  const setImportPlaylistModalOpen = usePlayerStore(
    (s) => s.setImportPlaylistModalOpen
  );
  const runSearch = usePlayerStore((s) => s.runSearch);
  const selectSearchSuggestion = usePlayerStore(
    (s) => s.selectSearchSuggestion
  );
  const addRecentSearchTrack = usePlayerStore((s) => s.addRecentSearchTrack);
  const removeRecentSearchTrack = usePlayerStore(
    (s) => s.removeRecentSearchTrack
  );
  const clearRecentSearches = usePlayerStore((s) => s.clearRecentSearches);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [collectionMenuOpen, setCollectionMenuOpen] = useState(false);
  const collectionMenuRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const searchTouchStartYRef = useRef<number | null>(null);
  const ignoreSearchScrollUntilRef = useRef<number>(0);

  const activeViewKey =
    activeView.type === "playlist"
      ? `playlist:${activeView.playlistId}`
      : activeView.type;

  useLayoutEffect(() => {
    ignoreSearchScrollUntilRef.current = Date.now() + 150;
    mainScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
  }, [activeViewKey, activePlaylist?.id]);

  useLayoutEffect(() => {
    if (activeView.type === "search") {
      ignoreSearchScrollUntilRef.current = Date.now() + 150;
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [searchQuery, activeView.type]);

  const handleSearchTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 1) {
      searchTouchStartYRef.current = e.touches[0].clientY;
    } else {
      searchTouchStartYRef.current = null;
    }
  };

  const handleSearchTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const startY = searchTouchStartYRef.current;
    if (startY === null || e.touches.length !== 1) return;
    if (Math.abs(e.touches[0].clientY - startY) > 8) {
      searchTouchStartYRef.current = null;
      if (
        searchInputRef.current &&
        document.activeElement === searchInputRef.current
      ) {
        dismissSearchKeyboard();
      }
    }
  };

  const handleSearchScroll = () => {
    if (Date.now() < ignoreSearchScrollUntilRef.current) return;
    if (
      searchInputRef.current &&
      document.activeElement === searchInputRef.current
    ) {
      dismissSearchKeyboard();
    }
  };

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const handleRemoveFromQueueAt = useCallback(
    (index: number, queueItemId?: string) => {
      removeFromQueue(index, queueItemId);
    },
    [removeFromQueue]
  );

  const activePlaylistId =
    activeView.type === "playlist" ? activeView.playlistId : null;

  const handleRemoveFromActivePlaylist = useCallback(
    (videoId: string) => {
      if (activePlaylistId !== null) {
        void removeTrackFromPlaylist(activePlaylistId, videoId);
      }
    },
    [activePlaylistId, removeTrackFromPlaylist]
  );

  useEffect(() => {
    setCollectionMenuOpen(false);
  }, [activeView]);

  useEffect(() => {
    if (!collectionMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        collectionMenuRef.current &&
        !collectionMenuRef.current.contains(e.target as Node)
      ) {
        setCollectionMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    return () => window.removeEventListener("mousedown", handleOutside);
  }, [collectionMenuOpen]);

  // Drag & drop state for playlist reordering
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const renderOpenFolderButton = (compact = false) => (
    <button
      type="button"
      onClick={() => void openDownloadsFolder()}
      aria-label="Open Music/Xone folder"
      className={`${
        compact ? "h-10 px-3.5" : "h-11 px-4"
      } rounded-full bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 border border-white/10 hover:border-[#FF5E4D]/50 text-zinc-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-[transform,background-color,border-color,color] shrink-0`}
    >
      <FolderOpen size={compact ? 14 : 15} className="text-[#FF5E4D]" />
      <span className={compact ? "hidden sm:inline" : undefined}>Open Folder</span>
    </button>
  );

  const renderPlayableListHeader = () => (
    <div className="hidden md:grid grid-cols-[36px_minmax(0,2.2fr)_minmax(0,1.2fr)_168px] items-center gap-3 px-3 py-2 border-b border-white/10 text-xs font-semibold uppercase tracking-wider text-[#B3B3B3] mb-1">
      <span className="text-center">#</span>
      <span>Title</span>
      <span>Album</span>
      <div className="flex justify-end pr-6">
        <Clock3 size={15} />
      </div>
    </div>
  );

  // ===================== HOME VIEW =====================
  if (activeView.type === "home") {
    const hasAnySeeds =
      recentlyPlayedTracks.length > 0 || likedSongs.length > 0;
    const showMadeForYou =
      madeForYouTracks.length > 0 || (isRefreshingMadeForYou && hasAnySeeds);
    const isHomeEmpty =
      sessionJumpBackIn.length === 0 &&
      madeForYouTracks.length === 0 &&
      !showMadeForYou &&
      recentlyPlayedTracks.length === 0;

    const renderSquareShelfCard = (track: Track, contextQueue: Track[]) => {
      const isCardActive = currentTrack?.video_id === track.video_id;
      const isCardPlaying = isCardActive && isPlaying;
      return (
        <div
          key={track.video_id}
          role="button"
          tabIndex={0}
          style={{ touchAction: "pan-x pan-y" }}
          onClick={() => playTrack(track, contextQueue)}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({
              track,
              x: e.clientX,
              y: e.clientY,
            });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              playTrack(track, contextQueue);
            }
          }}
          className="group w-[148px] shrink-0 snap-start text-left cursor-pointer select-none focus:outline-none"
        >
          <div className="relative w-[148px] h-[148px] rounded-2xl overflow-hidden bg-zinc-950/80 border border-white/10 shadow-lg">
            <TrackArtwork
              src={track.thumbnail}
              alt={track.title}
              iconSize={30}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 pointer-events-none"
            />
            <span
              className={`absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-[#FF5E4D] text-black flex items-center justify-center shadow-xl transition-[transform,opacity] duration-200 ${
                isCardActive
                  ? "opacity-100 scale-100"
                  : "opacity-90 md:opacity-0 group-hover:opacity-100 group-active:scale-95"
              }`}
            >
              {isCardPlaying ? (
                <Pause size={15} className="fill-black" />
              ) : (
                <Play size={15} className="fill-black ml-0.5" />
              )}
            </span>
          </div>
          <p
            className={`mt-2 text-sm font-semibold truncate ${
              isCardActive ? "text-[#FF5E4D]" : "text-white"
            }`}
          >
            {track.title}
          </p>
          <p className="text-xs text-zinc-400 truncate mt-0.5">
            {track.artist}
          </p>
        </div>
      );
    };

    return (
      <div
        ref={mainScrollRef}
        style={{ touchAction: "pan-y" }}
        className="flex-1 overflow-y-auto overflow-x-hidden xone-scroll-y no-scrollbar px-4 md:px-6 pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-24 pt-5 bg-[#000000] space-y-7"
      >
        {/* Minimal Greeting Header */}
        <section>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {getTimeGreeting()}
          </h1>
        </section>

        {/* Compact 2-Column Jump Back In — Top 3 Session-Frozen Songs + Playlists */}
        {(sessionJumpBackIn.length > 0 || playlists.length > 0) && (
          <section>
            <h2 className="text-xl font-bold tracking-tight text-white mb-3.5">
              Jump Back In
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
              {sessionJumpBackIn.slice(0, 3).map((track) => {
                const active = currentTrack?.video_id === track.video_id;
                return (
                  <button
                    key={track.video_id}
                    type="button"
                    onClick={() => playTrack(track, sessionJumpBackIn)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({
                        track,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }}
                    className="group flex items-center gap-2.5 p-2 rounded-2xl bg-zinc-950/80 hover:bg-zinc-900/90 active:scale-[0.98] border border-white/[0.07] text-left transition-[transform,background-color] min-w-0"
                  >
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-zinc-900 shrink-0">
                      <TrackArtwork
                        src={track.thumbnail}
                        alt={track.title}
                        iconSize={18}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-semibold truncate ${
                          active ? "text-[#FF5E4D]" : "text-white"
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">
                        {track.artist}
                      </p>
                    </div>
                  </button>
                );
              })}

              {playlists.map((pl) => (
                <button
                  key={`playlist-${pl.id}`}
                  type="button"
                  onClick={() => navigate({ type: "playlist", playlistId: pl.id })}
                  className="group flex items-center gap-2.5 p-2 rounded-2xl bg-zinc-950/80 hover:bg-zinc-900/90 active:scale-[0.98] border border-white/[0.07] text-left transition-[transform,background-color] min-w-0"
                >
                  <div
                    className="w-12 h-12 rounded-xl overflow-hidden shrink-0 flex items-center justify-center"
                    style={{
                      background:
                        pl.thumbnails.length === 0
                          ? `linear-gradient(135deg, ${pl.cover_color} 0%, #141414 100%)`
                          : "#141414",
                    }}
                  >
                    {pl.thumbnails.length >= 4 ? (
                      <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                        {pl.thumbnails.slice(0, 4).map((thumb, idx) => (
                          <TrackArtwork
                            key={idx}
                            src={thumb}
                            alt=""
                            iconSize={11}
                            className="w-full h-full object-cover"
                          />
                        ))}
                      </div>
                    ) : pl.thumbnails.length > 0 ? (
                      <TrackArtwork
                        src={pl.thumbnails[0]}
                        alt={pl.name}
                        iconSize={18}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ListMusic size={18} className="text-white/90" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">
                      {pl.name}
                    </p>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      Playlist • {pl.track_count}{" "}
                      {pl.track_count === 1 ? "song" : "songs"}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Made For You Personalized Horizontal Shelf + Play All */}
        {showMadeForYou && (
          <section>
            <div className="flex items-center justify-between gap-3 mb-3.5">
              <h2 className="text-xl font-bold tracking-tight text-white">
                Made For You
              </h2>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void refreshMadeForYou(true)}
                  disabled={isRefreshingMadeForYou}
                  aria-label="Refresh Made For You"
                  title="Refresh Made For You"
                  className="w-8 h-8 rounded-full bg-zinc-950/80 hover:bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition-[transform,background-color,color] disabled:opacity-50"
                >
                  <RefreshCw
                    size={14}
                    className={
                      isRefreshingMadeForYou
                        ? "animate-spin text-[#FF5E4D]"
                        : ""
                    }
                  />
                </button>

                {madeForYouTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      playTrack(madeForYouTracks[0], madeForYouTracks)
                    }
                    className="px-3.5 py-1.5 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg transition-[transform,background-color]"
                  >
                    <Play size={13} className="fill-black" />
                    <span>Play All</span>
                  </button>
                )}
              </div>
            </div>

            {madeForYouTracks.length > 0 ? (
              <div
                data-no-tab-swipe="true"
                style={{ touchAction: "pan-x pan-y" }}
                className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar gap-3.5 pb-1"
              >
                {madeForYouTracks.map((track) =>
                  renderSquareShelfCard(track, madeForYouTracks)
                )}
              </div>
            ) : (
              <div
                data-no-tab-swipe="true"
                style={{ touchAction: "pan-x pan-y" }}
                className="flex overflow-x-auto no-scrollbar gap-3.5 pb-1"
              >
                {[0, 1, 2, 3].map((slot) => (
                  <div key={slot} className="w-[148px] shrink-0">
                    <div className="w-[148px] h-[148px] rounded-2xl bg-zinc-950/80 border border-white/[0.07] animate-pulse" />
                    <div className="mt-2 h-3.5 w-28 rounded bg-zinc-900 animate-pulse" />
                    <div className="mt-1.5 h-3 w-20 rounded bg-zinc-950 animate-pulse" />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Recently Played Horizontal Shelf */}
        {recentlyPlayedTracks.length > 0 && (
          <section>
            <h2 className="text-xl font-bold tracking-tight text-white mb-3.5">
              Recently Played
            </h2>
            <div
              data-no-tab-swipe="true"
              style={{ touchAction: "pan-x pan-y" }}
              className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar gap-3.5 pb-1"
            >
              {recentlyPlayedTracks.slice(0, 16).map((track) =>
                renderSquareShelfCard(track, recentlyPlayedTracks)
              )}
            </div>
          </section>
        )}

        {/* Minimal Centered Home Empty State */}
        {isHomeEmpty && (
          <section className="min-h-[62vh] flex flex-col items-center justify-center text-center px-6">
            <div className="w-14 h-14 rounded-full bg-white/[0.04] border border-white/10 flex items-center justify-center mb-4">
              <AudioWaveform size={24} className="text-[#FF5E4D]" />
            </div>
            <h2 className="text-lg font-semibold text-white tracking-tight">
              Your sound starts here
            </h2>
            <p className="text-sm text-zinc-400 max-w-[260px] mt-1.5 leading-relaxed">
              Search any song or artist to start listening and shape your Made For You mix.
            </p>
            <button
              type="button"
              onClick={() => navigate({ type: "search" })}
              className="mt-6 px-5 py-2.5 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] text-black text-sm font-semibold flex items-center gap-2 active:scale-95 transition-transform"
            >
              <Search size={16} />
              <span>Search Music</span>
            </button>
          </section>
        )}

        <TrackContextMenu
          menu={contextMenu}
          onClose={handleCloseContextMenu}
        />
      </div>
    );
  }

  // ===================== LIBRARY VIEW (MOBILE / UNIVERSAL) =====================
  if (activeView.type === "library") {
    return (
      <div
        ref={mainScrollRef}
        onScroll={handleSearchScroll}
        onTouchStart={handleSearchTouchStart}
        onTouchMove={handleSearchTouchMove}
        onTouchEnd={() => {
          searchTouchStartYRef.current = null;
        }}
        onTouchCancel={() => {
          searchTouchStartYRef.current = null;
        }}
        style={{ touchAction: "pan-y" }}
        className="flex-1 overflow-y-auto overflow-x-hidden xone-scroll-y no-scrollbar px-4 md:px-6 pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-24 pt-5 bg-[#000000] space-y-6"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Your Library
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setImportPlaylistModalOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 border border-white/10 text-white text-xs font-medium flex items-center gap-1.5 transition-[transform,background-color] shrink-0"
            >
              <Link2 size={14} className="text-[#FF5E4D]" />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={() => setNewPlaylistModalOpen(true)}
              className="min-h-[40px] px-4 py-2 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-xs font-bold flex items-center gap-1.5 shadow-lg transition-[transform,background-color] shrink-0"
            >
              <Plus size={15} />
              <span>New Playlist</span>
            </button>
          </div>
        </div>

        {/* Quick Collection Grid: Liked Songs & Active Queue */}
        <section className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => navigate({ type: "likes" })}
            className="flex items-center gap-3 p-3.5 rounded-2xl bg-zinc-950/80 hover:bg-zinc-900/90 active:scale-[0.98] border border-white/[0.07] text-left transition-[transform,background-color] min-w-0"
          >
            <div
              className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center shadow-md"
              style={{
                background:
                  "linear-gradient(135deg, #FF5E4D 0%, #9E1B12 65%, #3B0704 100%)",
              }}
            >
              <Heart size={18} className="text-white fill-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white truncate">
                Liked Songs
              </p>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                {likedSongs.length} {likedSongs.length === 1 ? "song" : "songs"}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate({ type: "queue" })}
            className="flex items-center gap-3 p-3.5 rounded-2xl bg-zinc-950/80 hover:bg-zinc-900/90 active:scale-[0.98] border border-white/[0.07] text-left transition-[transform,background-color] min-w-0"
          >
            <div className="w-10 h-10 rounded-xl shrink-0 bg-[#FF5E4D]/15 text-[#FF5E4D] flex items-center justify-center">
              <ListMusic size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white truncate">
                Active Queue
              </p>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                {queue.length} {queue.length === 1 ? "track" : "tracks"} queued
              </p>
            </div>
          </button>
        </section>

        {/* Compact Offline Downloads Card */}
        <section>
          <div className="rounded-2xl bg-zinc-950/80 border border-white/[0.07] p-3 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate({ type: "downloads" })}
              className="flex items-center gap-3 min-w-0 flex-1 text-left active:scale-[0.99] transition-transform"
            >
              <div className="w-11 h-11 rounded-xl shrink-0 bg-[#FF5E4D] flex items-center justify-center shadow-md">
                <Download size={20} className="text-black" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">
                  Downloaded
                </p>
                <p className="text-xs text-zinc-400 truncate mt-0.5">
                  {downloadedTracks.length}{" "}
                  {downloadedTracks.length === 1 ? "track" : "tracks"} offline
                </p>
              </div>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {renderOpenFolderButton(true)}

              {downloadedTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    playTrack(downloadedTracks[0], downloadedTracks)
                  }
                  className="px-3.5 py-2 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-xs font-bold flex items-center gap-1.5 transition-[transform,background-color] shrink-0"
                >
                  <Play size={13} className="fill-black" />
                  <span>Play All</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* User Playlists */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight text-white">
              Playlists
            </h2>
            {playlists.length > 0 && (
              <span className="text-xs font-medium text-zinc-400">
                {playlists.length} {playlists.length === 1 ? "playlist" : "playlists"}
              </span>
            )}
          </div>

          {playlists.length === 0 ? (
            <div className="rounded-2xl bg-zinc-950/60 border border-white/[0.06] px-5 py-6 text-center">
              <p className="text-sm font-semibold text-white">
                No custom playlists yet
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                Tap New Playlist to build your collection.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {playlists.map((pl) => (
                <div
                  key={pl.id}
                  className="xone-track-row flex items-center gap-2 p-2.5 rounded-2xl bg-zinc-950/80 hover:bg-zinc-900/90 border border-white/[0.07] transition-colors min-w-0"
                >
                  <button
                    type="button"
                    onClick={() =>
                      navigate({ type: "playlist", playlistId: pl.id })
                    }
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div
                      className="w-12 h-12 rounded-xl shrink-0 overflow-hidden flex items-center justify-center"
                      style={{
                        background:
                          pl.thumbnails.length === 0
                            ? `linear-gradient(135deg, ${pl.cover_color} 0%, #141414 100%)`
                            : "#141414",
                      }}
                    >
                      {pl.thumbnails.length >= 4 ? (
                        <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                          {pl.thumbnails.slice(0, 4).map((thumb, idx) => (
                            <TrackArtwork
                              key={idx}
                              src={thumb}
                              alt=""
                              iconSize={11}
                              className="w-full h-full object-cover"
                            />
                          ))}
                        </div>
                      ) : pl.thumbnails.length > 0 ? (
                        <TrackArtwork
                          src={pl.thumbnails[0]}
                          alt={pl.name}
                          iconSize={18}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ListMusic size={19} className="text-white/90" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">
                        {pl.name}
                      </p>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">
                        {pl.track_count}{" "}
                        {pl.track_count === 1 ? "song" : "songs"}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void deletePlaylist(pl.id)}
                    aria-label={`Delete ${pl.name}`}
                    className="w-9 h-9 flex items-center justify-center rounded-full text-zinc-500 hover:text-[#FF5E4D] hover:bg-white/10 active:scale-95 transition-[transform,background-color,color] shrink-0"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Listening History — Minimal Clean Rows with Individual Delete */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Clock3 size={17} className="text-[#FF5E4D] shrink-0" />
              <h2 className="text-lg font-bold tracking-tight text-white truncate">
                Listening History
              </h2>
            </div>

            {recentlyPlayedTracks.length > 0 && (
              <button
                type="button"
                onClick={clearListeningHistory}
                className="px-3 py-1.5 rounded-full bg-zinc-950/80 hover:bg-zinc-900 active:scale-95 border border-white/10 text-xs font-semibold text-zinc-300 hover:text-[#FF5E4D] transition-[transform,background-color,color] shrink-0"
              >
                Clear History
              </button>
            )}
          </div>

          <div className="rounded-2xl bg-zinc-950/80 border border-white/[0.07] overflow-hidden">
            {recentlyPlayedTracks.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-zinc-500">
                Tracks you listen to will appear here.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {recentlyPlayedTracks.map((track) => {
                  const active = currentTrack?.video_id === track.video_id;
                  return (
                    <div
                      key={track.video_id}
                      role="button"
                      tabIndex={0}
                      onClick={() => playTrack(track, recentlyPlayedTracks)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          playTrack(track, recentlyPlayedTracks);
                        }
                      }}
                      className="xone-track-row flex items-center gap-3 px-3 py-2.5 hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-xl overflow-hidden bg-zinc-900 shrink-0">
                        <TrackArtwork
                          src={track.thumbnail}
                          alt={track.title}
                          iconSize={16}
                          className="w-full h-full object-cover"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm font-semibold truncate ${
                            active ? "text-[#FF5E4D]" : "text-white"
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-xs text-zinc-400 truncate mt-0.5">
                          {track.artist}
                          {track.duration ? ` • ${track.duration}` : ""}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeHistoryTrack(track.video_id);
                        }}
                        aria-label={`Remove ${track.title} from listening history`}
                        className="w-9 h-9 flex items-center justify-center rounded-full text-zinc-500 hover:text-[#FF5E4D] hover:bg-white/10 active:scale-95 transition-[transform,background-color,color] shrink-0"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <TrackContextMenu
          menu={contextMenu}
          onClose={handleCloseContextMenu}
        />
      </div>
    );
  }

  // ===================== SEARCH VIEW =====================
  if (activeView.type === "search") {
    const trimmedQuery = searchQuery.trim();
    const visibleSuggestions = trimmedQuery
      ? searchSuggestions.filter(
          (chip) => chip.trim().toLowerCase() !== trimmedQuery.toLowerCase()
        )
      : [];
    const topResult = searchResults?.top_result ?? null;
    const songs = searchResults?.songs ?? [];
    const isTopActive =
      topResult !== null && currentTrack?.video_id === topResult.video_id;
    const isTopPlaying = isTopActive && isPlaying;

    return (
      <div
        ref={mainScrollRef}
        onScroll={handleSearchScroll}
        onTouchStart={handleSearchTouchStart}
        onTouchMove={handleSearchTouchMove}
        onTouchEnd={() => {
          searchTouchStartYRef.current = null;
        }}
        onTouchCancel={() => {
          searchTouchStartYRef.current = null;
        }}
        className="flex-1 overflow-y-auto overflow-x-hidden xone-scroll-y no-scrollbar px-4 md:px-6 pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-24 pt-5 bg-[#000000]"
      >
        {visibleSuggestions.length > 0 && (
          <div
            data-no-tab-swipe="true"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3.5 -mt-1"
          >
            {visibleSuggestions.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  dismissSearchKeyboard();
                  selectSearchSuggestion(chip);
                }}
                className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#1E1E1E] active:scale-95 border border-white/10 hover:border-[#FF5E4D]/50 text-xs font-semibold text-zinc-200 hover:text-white whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-[transform,background-color,border-color,color]"
              >
                <Search size={12} className="text-[#FF5E4D] shrink-0" />
                <span>{chip}</span>
              </button>
            ))}
          </div>
        )}

        {!searchQuery.trim() ? (
          recentSearches.length > 0 ? (
            <div className="space-y-6">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-lg md:text-xl font-bold text-white">
                    Recent Searches
                  </h2>
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="min-h-[36px] px-3 py-1 rounded-full bg-[#141414] hover:bg-[#1E1E1E] border border-white/10 text-xs font-semibold text-[#B3B3B3] hover:text-white transition-colors"
                  >
                    Clear
                  </button>
                </div>

                <div className="space-y-1">
                  {recentSearches.map((track) => {
                    const isTrackActive =
                      currentTrack?.video_id === track.video_id;
                    return (
                      <SwipeableTrackRow key={track.video_id} track={track}>
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            addRecentSearchTrack(track);
                            playTrack(track, recentSearches);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              addRecentSearchTrack(track);
                              playTrack(track, recentSearches);
                            }
                          }}
                          className="group flex items-center gap-3 px-2.5 md:px-3 py-2 rounded-lg hover:bg-[#1E1E1E] active:bg-[#1E1E1E] cursor-pointer transition-colors"
                        >
                          <TrackArtwork
                            src={track.thumbnail}
                            alt={track.title}
                            iconSize={18}
                            className="w-11 h-11 rounded object-cover shrink-0 bg-[#141414]"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-semibold truncate ${
                                isTrackActive ? "text-[#FF5E4D]" : "text-white"
                              }`}
                            >
                              {track.title}
                            </p>
                            <p className="text-xs text-[#B3B3B3] truncate">
                              {track.artist}
                              {track.duration ? ` • ${track.duration}` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecentSearchTrack(track.video_id);
                            }}
                            aria-label={`Remove ${track.title} from recent searches`}
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[#727272] hover:text-white active:bg-white/10 transition-colors shrink-0"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      </SwipeableTrackRow>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-2xl mx-auto mt-10 md:mt-14 text-center">
              <div className="w-16 h-16 rounded-2xl bg-[#141414] border border-white/10 flex items-center justify-center mx-auto mb-4">
                <Search size={28} className="text-[#FF5E4D]" />
              </div>
              <h2 className="text-xl md:text-2xl font-extrabold text-white">
                Play what you love
              </h2>
              <p className="text-sm text-[#B3B3B3] mt-2">
                Search for songs, artists, or moods to start listening.
              </p>
            </div>
          )
        ) : isSearching && !searchResults ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <Loader2 size={32} className="animate-spin text-[#FF5E4D]" />
            <p className="text-sm text-[#B3B3B3]">Searching...</p>
          </div>
        ) : searchError ? (
          searchErrorKind === "offline" ? (
            <div className="max-w-md mx-auto mt-10 md:mt-14 rounded-2xl bg-[#141414] border border-white/10 p-6 md:p-8 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#FF5E4D]/15 border border-[#FF5E4D]/35 flex items-center justify-center mx-auto text-[#FF5E4D]">
                <WifiOff size={26} />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-extrabold text-white">
                  No internet connection
                </h2>
                <p className="text-sm text-[#B3B3B3] leading-relaxed">
                  Check your connection and try again, or play your downloaded
                  songs in Library.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void runSearch(searchQuery)}
                  className="min-h-[42px] px-5 py-2 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-xs font-extrabold inline-flex items-center gap-1.5 transition-[transform,background-color]"
                >
                  <RefreshCw size={14} />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate({ type: "library" })}
                  className="min-h-[42px] px-5 py-2 rounded-full bg-[#1E1E1E] hover:bg-[#282828] border border-white/10 text-white text-xs font-bold transition-colors"
                >
                  Library
                </button>
              </div>
            </div>
          ) : (
            <div className="max-w-md mx-auto mt-10 md:mt-14 rounded-2xl bg-[#141414] border border-white/10 p-6 text-center space-y-3">
              <p className="text-sm font-bold text-white">{searchError}</p>
              <button
                type="button"
                onClick={() => void runSearch(searchQuery)}
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-xs font-extrabold inline-flex items-center gap-1.5 transition-[transform,background-color]"
              >
                <RefreshCw size={14} />
                <span>Retry</span>
              </button>
            </div>
          )
        ) : songs.length === 0 && !topResult ? (
          <div className="text-center py-20">
            <p className="text-lg font-bold text-white">
              No results found for &ldquo;{searchQuery}&rdquo;
            </p>
            <p className="text-sm text-[#B3B3B3] mt-1">
              Check your spelling or try a different artist or track name.
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {/* Top Result + Top Songs Split Row (stacked on mobile, 12-col split on lg) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {topResult && (
                <div className="lg:col-span-5">
                  <h2 className="text-lg md:text-xl font-bold text-white mb-3">
                    Top result
                  </h2>
                  <div
                    onClick={() => playTrack(topResult)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({
                        track: topResult,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }}
                    className="group relative p-5 rounded-lg bg-[#141414] hover:bg-[#1E1E1E] transition-colors cursor-pointer min-h-[200px] md:h-[232px] flex flex-col justify-between gap-4"
                  >
                    <TrackArtwork
                      src={topResult.thumbnail}
                      alt={topResult.title}
                      iconSize={34}
                      className="w-24 h-24 md:w-[104px] md:h-[104px] rounded-md object-cover shadow-2xl bg-black"
                    />
                    <div className="min-w-0 pr-14">
                      <h3
                        className={`text-xl md:text-2xl font-extrabold tracking-tight truncate ${
                          isTopActive ? "text-[#FF5E4D]" : "text-white"
                        }`}
                      >
                        {topResult.title}
                      </h3>
                      <div className="flex items-center gap-2 mt-1.5">
                        <span className="px-2 py-0.5 rounded-full bg-black/50 text-[11px] font-bold uppercase tracking-wider text-white shrink-0">
                          Song
                        </span>
                        <span className="text-sm font-medium text-[#B3B3B3] truncate">
                          {topResult.artist}
                        </span>
                      </div>
                    </div>

                    {/* Floating Hyper Coral Play Button (always visible on touch/mobile, hover slide-up on desktop) */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        playTrack(topResult);
                      }}
                      aria-label={isTopPlaying ? "Pause top result" : "Play top result"}
                      className={`absolute right-5 bottom-5 w-12 h-12 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] hover:scale-105 text-black flex items-center justify-center shadow-2xl transition-[transform,opacity,background-color] duration-200 ${
                        isTopPlaying
                          ? "opacity-100 translate-y-0"
                          : "opacity-100 md:opacity-0 translate-y-0 md:translate-y-2 md:group-hover:opacity-100 md:group-hover:translate-y-0"
                      }`}
                    >
                      {isTopPlaying ? (
                        <Pause size={22} className="fill-black" />
                      ) : (
                        <Play size={22} className="fill-black ml-0.5" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Top 4 Songs preview next to Top Result */}
              <div className={topResult ? "lg:col-span-7" : "lg:col-span-12"}>
                <h2 className="text-lg md:text-xl font-bold text-white mb-3">
                  Top Songs
                </h2>
                <div className="space-y-1">
                  {songs.slice(0, 4).map((track, idx) => (
                    <SwipeableTrackRow key={track.video_id} track={track}>
                      <TrackRow
                        track={track}
                        index={idx}
                        onOpenContextMenu={setContextMenu}
                      />
                    </SwipeableTrackRow>
                  ))}
                </div>
              </div>
            </div>

            {/* Full Songs Table */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-lg md:text-xl font-bold text-white">
                  Songs ({songs.length})
                </h2>
              </div>
              {renderPlayableListHeader()}
              <div className="space-y-0.5">
                {songs.map((track, idx) => (
                  <SwipeableTrackRow key={track.video_id} track={track}>
                    <TrackRow
                      track={track}
                      index={idx}
                      onOpenContextMenu={setContextMenu}
                    />
                  </SwipeableTrackRow>
                ))}
              </div>
            </div>
          </div>
        )}

        <TrackContextMenu
          menu={contextMenu}
          onClose={handleCloseContextMenu}
        />
      </div>
    );
  }

  // ===================== LIKED SONGS & DOWNLOADED VIEWS =====================
  if (activeView.type === "likes" || activeView.type === "downloads") {
    const isDownloadsView = activeView.type === "downloads";
    const tracks = isDownloadsView ? downloadedTracks : likedSongs;
    const totalSecs = tracks.reduce(
      (acc, t) => acc + (t.duration_seconds || 0),
      0
    );
    const isPlayingCollection =
      tracks.length > 0 &&
      isPlaying &&
      tracks.some((t) => t.video_id === currentTrack?.video_id);

    const heroIcon = isDownloadsView ? (
      <Download
        size={64}
        className="text-black drop-shadow-lg md:w-[76px] md:h-[76px]"
      />
    ) : (
      <Heart
        size={64}
        className="text-white fill-white drop-shadow-lg md:w-[76px] md:h-[76px]"
      />
    );

    const viewTitle = isDownloadsView ? "Downloaded" : "Liked Songs";
    const viewBadge = isDownloadsView ? "Offline Library" : "Collection";
    const viewLead = isDownloadsView
      ? "Available offline"
      : "Your favorite tracks";

    return (
      <div
        ref={mainScrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden xone-scroll-y no-scrollbar pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-24 bg-[#000000]"
        style={{
          backgroundImage: isDownloadsView
            ? "radial-gradient(ellipse 85% 320px at 50% 0%, rgba(255,94,77,0.28) 0%, rgba(255,94,77,0.08) 48%, #000000 100%)"
            : "radial-gradient(ellipse 85% 320px at 50% 0%, rgba(255,94,77,0.32) 0%, rgba(158,27,18,0.12) 48%, #000000 100%)",
        }}
      >
        {/* Modern Obsidian Hero Header */}
        <div className="px-4 md:px-6 pt-7 md:pt-8 pb-5 flex flex-col items-center text-center md:flex-row md:items-end md:text-left gap-5 md:gap-6">
          <div
            className="w-44 h-44 sm:w-48 sm:h-48 md:w-52 md:h-52 rounded-2xl border border-white/10 shadow-[0_24px_60px_rgba(0,0,0,0.75)] shrink-0 flex items-center justify-center"
            style={{
              background: isDownloadsView
                ? "linear-gradient(135deg, #FF5E4D 0%, #FF7466 45%, #8A1E15 100%)"
                : "linear-gradient(135deg, #FF5E4D 0%, #9E1B12 65%, #3B0704 100%)",
            }}
          >
            {heroIcon}
          </div>
          <div className="min-w-0 w-full">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/10 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-200">
              {viewBadge}
            </span>
            <h1 className="text-2xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-white mt-2.5">
              {viewTitle}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-300 mt-2.5 font-medium">
              {viewLead} • {tracks.length}{" "}
              {tracks.length === 1 ? "song" : "songs"}
              {totalSecs > 0 ? ` • ${formatTotalDuration(totalSecs)}` : ""}
            </p>
          </div>
        </div>

        {/* Modern Pill Action Bar */}
        <div className="px-4 md:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => {
                if (tracks.length > 0) {
                  playTrack(tracks[0], tracks);
                }
              }}
              aria-label={`Play ${viewTitle}`}
              className="h-12 px-7 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 disabled:opacity-40 text-black text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(255,94,77,0.28)] transition-[transform,background-color,opacity]"
            >
              {isPlayingCollection ? (
                <>
                  <Pause size={17} className="fill-black" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play size={17} className="fill-black" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={toggleShuffle}
              title="Toggle Shuffle"
              aria-label="Toggle Shuffle"
              className={`h-12 px-4 rounded-full border text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-95 transition-[transform,background-color,border-color,color] ${
                shuffle
                  ? "bg-[#FF5E4D]/15 border-[#FF5E4D]/50 text-[#FF5E4D]"
                  : "bg-zinc-950/90 hover:bg-zinc-900 border-white/10 text-zinc-200 hover:text-white"
              }`}
            >
              <Shuffle size={17} />
              <span>Shuffle</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDownloadsView && renderOpenFolderButton(true)}

            {/* Header Overflow (⋮) Collection Menu */}
            <div className="relative" ref={collectionMenuRef}>
              <button
                type="button"
                disabled={tracks.length === 0 && !isDownloadsView}
                onClick={() => setCollectionMenuOpen((v) => !v)}
                aria-label={`More options for ${viewTitle}`}
                title={`More options for ${viewTitle}`}
                className="w-11 h-11 rounded-full bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 border border-white/10 text-zinc-300 hover:text-white disabled:opacity-40 flex items-center justify-center transition-[transform,background-color,color]"
              >
                <MoreVertical size={19} />
              </button>

              {collectionMenuOpen && (
                <div className="absolute right-0 top-full mt-2 z-40 w-60 rounded-2xl bg-[#111114] border border-white/10 shadow-2xl py-1.5 text-sm text-white select-none">
                  <button
                    type="button"
                    disabled={tracks.length === 0}
                    onClick={() => {
                      setCollectionMenuOpen(false);
                      void addTracksToQueue(tracks);
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/10 disabled:opacity-40 text-left transition-colors"
                  >
                    {jamState.active ? (
                      <Radio size={17} className="text-[#FF5E4D] shrink-0" />
                    ) : (
                      <ListPlus size={17} className="text-[#FF5E4D] shrink-0" />
                    )}
                    <span className="font-semibold">
                      {isDownloadsView
                        ? jamState.active
                          ? "Add Downloaded to Jam"
                          : "Add Downloaded to queue"
                        : jamState.active
                          ? "Add Liked Songs to Jam"
                          : "Add Liked Songs to queue"}
                    </span>
                  </button>
                  {isDownloadsView && (
                    <button
                      type="button"
                      onClick={() => {
                        setCollectionMenuOpen(false);
                        void openDownloadsFolder();
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/10 text-left transition-colors"
                    >
                      <FolderOpen size={17} className="text-zinc-300 shrink-0" />
                      <span className="font-semibold">Open Music/Xone folder</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Tracks Table */}
        <div className="px-2 md:px-6 mt-2">
          {tracks.length === 0 ? (
            <div className="mx-2 md:mx-0 mt-2 rounded-3xl bg-zinc-950/85 border border-white/[0.07] px-6 py-10 text-center flex flex-col items-center">
              <div className="w-14 h-14 rounded-full bg-white/[0.04] border border-white/10 flex items-center justify-center mb-4">
                {isDownloadsView ? (
                  <Download size={24} className="text-[#FF5E4D]" />
                ) : (
                  <Heart size={24} className="text-[#FF5E4D]" />
                )}
              </div>
              <p className="text-base font-semibold text-white tracking-tight">
                {isDownloadsView
                  ? "No downloaded tracks yet"
                  : "Songs you like will appear here"}
              </p>
              <p className="text-sm text-zinc-400 max-w-[260px] mt-1.5 leading-relaxed">
                {isDownloadsView
                  ? "Tap the download icon on any track to listen completely offline."
                  : "Tap the heart icon on any track to save it to your library."}
              </p>
              <button
                type="button"
                onClick={() => navigate({ type: "search" })}
                className="mt-5 h-11 px-6 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-sm font-semibold inline-flex items-center gap-2 transition-[transform,background-color]"
              >
                <Search size={15} />
                <span>Find Songs</span>
              </button>
            </div>
          ) : (
            <>
              {renderPlayableListHeader()}
              <div className="space-y-0.5">
                {tracks.map((track, idx) => (
                  <SwipeableTrackRow key={track.video_id} track={track}>
                    <TrackRow
                      track={track}
                      index={idx}
                      contextQueue={tracks}
                      onOpenContextMenu={setContextMenu}
                    />
                  </SwipeableTrackRow>
                ))}
              </div>
            </>
          )}
        </div>

        <TrackContextMenu
          menu={contextMenu}
          onClose={handleCloseContextMenu}
        />
      </div>
    );
  }

  // ===================== PLAYLIST DETAIL VIEW =====================
  if (activeView.type === "playlist") {
    const playlist =
      activePlaylist?.id === activeView.playlistId ? activePlaylist : null;

    if (!playlist) {
      return (
        <div className="flex-1 flex items-center justify-center bg-[#000000]">
          <Loader2 size={30} className="animate-spin text-[#FF5E4D]" />
        </div>
      );
    }

    const tracks = playlist.tracks ?? [];
    const totalSecs = tracks.reduce(
      (acc, t) => acc + (t.duration_seconds || 0),
      0
    );
    const isPlayingThisPlaylist =
      tracks.length > 0 &&
      isPlaying &&
      tracks.some((t) => t.video_id === currentTrack?.video_id);
    const accent = playlist.cover_color || "#FF5E4D";

    return (
      <div
        ref={mainScrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden xone-scroll-y no-scrollbar pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-24 bg-[#000000]"
        style={{
          backgroundImage: `radial-gradient(ellipse 85% 320px at 50% 0%, ${accent}38 0%, ${accent}14 48%, #000000 100%)`,
        }}
      >
        {/* Modern Obsidian Hero Header */}
        <div className="px-4 md:px-6 pt-7 md:pt-8 pb-5 flex flex-col items-center text-center md:flex-row md:items-end md:text-left gap-5 md:gap-6">
          <div
            className="w-44 h-44 sm:w-48 sm:h-48 md:w-52 md:h-52 rounded-2xl border border-white/10 shadow-[0_24px_60px_rgba(0,0,0,0.75)] shrink-0 overflow-hidden flex items-center justify-center"
            style={{
              background:
                playlist.thumbnails.length === 0
                  ? `linear-gradient(135deg, ${accent} 0%, #141414 100%)`
                  : "#141414",
            }}
          >
            {playlist.thumbnails.length >= 4 ? (
              <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                {playlist.thumbnails.slice(0, 4).map((thumb, idx) => (
                  <TrackArtwork
                    key={idx}
                    src={thumb}
                    alt=""
                    loading="eager"
                    iconSize={26}
                    className="w-full h-full object-cover"
                  />
                ))}
              </div>
            ) : playlist.thumbnails.length > 0 ? (
              <TrackArtwork
                src={playlist.thumbnails[0]}
                alt={playlist.name}
                loading="eager"
                iconSize={48}
                className="w-full h-full object-cover"
              />
            ) : (
              <ListMusic size={60} className="text-white/90" />
            )}
          </div>

          <div className="min-w-0 w-full">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/10 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-200">
              Playlist
            </span>
            <h1 className="text-2xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-white mt-2.5 line-clamp-2">
              {playlist.name}
            </h1>
            {playlist.description && (
              <p className="text-xs sm:text-sm text-zinc-400 mt-1.5 max-w-md line-clamp-2 mx-auto md:mx-0">
                {playlist.description}
              </p>
            )}
            <p className="text-xs sm:text-sm text-zinc-300 mt-2.5 font-medium">
              {tracks.length} {tracks.length === 1 ? "song" : "songs"}
              {totalSecs > 0 ? ` • ${formatTotalDuration(totalSecs)}` : ""}
            </p>
          </div>
        </div>

        {/* Modern Pill Action Bar */}
        <div className="px-4 md:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => {
                if (tracks.length > 0) {
                  playTrack(tracks[0], tracks);
                }
              }}
              aria-label={`Play ${playlist.name}`}
              className="h-12 px-7 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 disabled:opacity-40 text-black text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(255,94,77,0.28)] transition-[transform,background-color,opacity]"
            >
              {isPlayingThisPlaylist ? (
                <>
                  <Pause size={17} className="fill-black" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play size={17} className="fill-black" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={toggleShuffle}
              title="Toggle Shuffle"
              aria-label="Toggle Shuffle"
              className={`h-12 px-4 rounded-full border text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-95 transition-[transform,background-color,border-color,color] ${
                shuffle
                  ? "bg-[#FF5E4D]/15 border-[#FF5E4D]/50 text-[#FF5E4D]"
                  : "bg-zinc-950/90 hover:bg-zinc-900 border-white/10 text-zinc-200 hover:text-white"
              }`}
            >
              <Shuffle size={17} />
              <span>Shuffle</span>
            </button>

            <span className="hidden lg:inline text-xs text-zinc-500 ml-2">
              Drag rows or use arrows to reorder
            </span>
          </div>

          {/* Single Overflow Menu (Queue / Add Songs / Delete) */}
          <div className="relative shrink-0" ref={collectionMenuRef}>
            <button
              type="button"
              onClick={() => setCollectionMenuOpen((v) => !v)}
              aria-label={`More options for ${playlist.name}`}
              title={`More options for ${playlist.name}`}
              className="w-11 h-11 rounded-full bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center transition-[transform,background-color,color]"
            >
              <MoreVertical size={19} />
            </button>

            {collectionMenuOpen && (
              <div className="absolute right-0 top-full mt-2 z-40 w-60 rounded-2xl bg-[#111114] border border-white/10 shadow-2xl py-1.5 text-sm text-white select-none">
                <button
                  type="button"
                  disabled={tracks.length === 0}
                  onClick={() => {
                    setCollectionMenuOpen(false);
                    void addTracksToQueue(tracks);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/10 disabled:opacity-40 text-left transition-colors"
                >
                  {jamState.active ? (
                    <Radio size={17} className="text-[#FF5E4D] shrink-0" />
                  ) : (
                    <ListPlus size={17} className="text-[#FF5E4D] shrink-0" />
                  )}
                  <span className="font-semibold">
                    {jamState.active
                      ? "Add playlist to Jam"
                      : "Add playlist to queue"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCollectionMenuOpen(false);
                    navigate({ type: "search" });
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/10 text-left transition-colors"
                >
                  <Plus size={17} className="text-zinc-300 shrink-0" />
                  <span className="font-semibold">Add songs</span>
                </button>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setCollectionMenuOpen(false);
                    void deletePlaylist(playlist.id);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/10 text-left text-[#FF5E4D] transition-colors"
                >
                  <Trash2 size={16} className="shrink-0" />
                  <span className="font-semibold">Delete playlist</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Reorderable Track List */}
        <div className="px-2 md:px-6 mt-2">
          {tracks.length === 0 ? (
            <div className="mx-2 md:mx-0 mt-2 rounded-3xl bg-zinc-950/85 border border-white/[0.07] px-6 py-10 text-center flex flex-col items-center">
              <div className="w-14 h-14 rounded-full bg-white/[0.04] border border-white/10 flex items-center justify-center mb-4">
                <ListMusic size={24} className="text-[#FF5E4D]" />
              </div>
              <p className="text-base font-semibold text-white tracking-tight">
                No tracks yet
              </p>
              <p className="text-sm text-zinc-400 max-w-[260px] mt-1.5 leading-relaxed">
                Search for songs and tap Add to Playlist to build this mix.
              </p>
              <button
                type="button"
                onClick={() => navigate({ type: "search" })}
                className="mt-5 h-11 px-6 rounded-full bg-[#FF5E4D] hover:bg-[#FF7466] active:scale-95 text-black text-sm font-semibold inline-flex items-center gap-2 transition-[transform,background-color]"
              >
                <Search size={15} />
                <span>Find Songs</span>
              </button>
            </div>
          ) : (
            <>
              {renderPlayableListHeader()}
              <div className="space-y-0.5">
                {tracks.map((track, idx) => (
                  <SwipeableTrackRow
                    key={track.video_id}
                    track={track}
                    mode="playlist"
                    onRemoveFromPlaylist={handleRemoveFromActivePlaylist}
                  >
                    <TrackRow
                      track={track}
                      index={idx}
                      contextQueue={tracks}
                      playlistId={playlist.id}
                      reorderable
                      totalCount={tracks.length}
                      isDragOver={dragOverIndex === idx && dragIndex !== idx}
                      onMoveUp={() =>
                        void reorderPlaylistTracks(playlist.id, idx, idx - 1)
                      }
                      onMoveDown={() =>
                        void reorderPlaylistTracks(playlist.id, idx, idx + 1)
                      }
                      onDragStart={(fromIdx) => setDragIndex(fromIdx)}
                      onDragOverRow={(e, overIdx) => {
                        e.preventDefault();
                        setDragOverIndex(overIdx);
                      }}
                      onDropRow={(toIdx) => {
                        if (dragIndex !== null && dragIndex !== toIdx) {
                          void reorderPlaylistTracks(
                            playlist.id,
                            dragIndex,
                            toIdx
                          );
                        }
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      onOpenContextMenu={setContextMenu}
                    />
                  </SwipeableTrackRow>
                ))}
              </div>
            </>
          )}
        </div>

        <TrackContextMenu
          menu={contextMenu}
          onClose={handleCloseContextMenu}
        />
      </div>
    );
  }

  // ===================== QUEUE VIEW =====================
  const jamUpcoming =
    queueIndex >= 0
      ? [...queue.slice(queueIndex + 1), ...queue.slice(0, queueIndex)]
      : queue;
  const upcoming = jamState.active
    ? jamUpcoming
    : queueIndex >= 0
      ? queue.slice(queueIndex + 1)
      : queue;

  return (
    <div
      ref={mainScrollRef}
      className="flex-1 overflow-y-auto overflow-x-hidden xone-modal-scroll no-scrollbar overscroll-y-contain px-4 md:px-6 pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-24 pt-6 bg-[#000000]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-extrabold text-white">
            {jamState.active ? "Jam Queue" : "Queue"}
          </h1>
          {jamState.active ? (
            <span className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-[#FF5E4D]/15 border-[#FF5E4D] text-[#FF5E4D]">
              <Radio size={13} />
              <span>BLE Jam Loop • Repeat All</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={toggleAutoplayRadio}
              aria-pressed={autoplayRadio}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                autoplayRadio
                  ? "bg-[#FF5E4D]/15 border-[#FF5E4D] text-[#FF5E4D] hover:bg-[#FF5E4D]/25"
                  : "bg-[#141414] border-white/10 text-[#B3B3B3] hover:text-white"
              }`}
            >
              {isFetchingRadio ? (
                <Loader2 size={13} className="animate-spin text-[#FF5E4D]" />
              ) : (
                <Radio size={13} />
              )}
              <span>Autoplay Radio</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] leading-none ${
                  autoplayRadio
                    ? "bg-[#FF5E4D] text-black"
                    : "bg-white/10 text-[#B3B3B3]"
                }`}
              >
                {autoplayRadio ? "ON" : "OFF"}
              </span>
            </button>
          )}
        </div>

        {!jamState.active && upcoming.length > 0 && (
          <button
            type="button"
            onClick={clearUpcomingQueue}
            className="min-h-[44px] md:min-h-0 px-4 py-2 md:py-1.5 rounded-full bg-[#141414] hover:bg-[#1E1E1E] border border-white/10 text-xs font-bold text-[#B3B3B3] hover:text-white transition-colors"
          >
            Clear queue
          </button>
        )}
      </div>

      {/* Now Playing */}
      <div className="mb-8">
        <h2 className="text-xs md:text-sm font-bold uppercase tracking-wider text-[#B3B3B3] mb-3">
          Now playing
        </h2>
        {currentTrack ? (
          <div className="flex items-center gap-3 md:gap-4 p-3 rounded-lg bg-[#141414] border border-[#FF5E4D]/25">
            <TrackArtwork
              src={currentTrack.thumbnail}
              alt={currentTrack.title}
              iconSize={18}
              className="w-12 h-12 rounded object-cover shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-[#FF5E4D] truncate">
                {currentTrack.title}
              </p>
              <p className="text-xs text-[#B3B3B3] truncate">
                {currentTrack.artist}
              </p>
            </div>
            <span className="hidden sm:inline text-xs text-[#B3B3B3] tabular-nums pr-2">
              {currentTrack.duration}
            </span>
          </div>
        ) : (
          <p className="text-sm text-[#727272]">Nothing is playing right now.</p>
        )}
      </div>

      {/* Next Up */}
      <div>
        <h2 className="text-xs md:text-sm font-bold uppercase tracking-wider text-[#B3B3B3] mb-3">
          Next up ({upcoming.length})
        </h2>
        {upcoming.length === 0 ? (
          isFetchingRadio ? (
            <div className="rounded-xl bg-[#141414] p-8 text-center">
              <Loader2 size={28} className="mx-auto text-[#FF5E4D] animate-spin mb-2" />
              <p className="text-sm text-[#B3B3B3]">
                Finding similar tracks for your queue...
              </p>
            </div>
          ) : (
            <div className="rounded-xl bg-[#141414] p-8 text-center">
              <ListMusic size={30} className="mx-auto text-[#727272] mb-2" />
              <p className="text-sm text-[#B3B3B3]">
                Use &hellip; or right-click &rarr; Play Next / Add to Queue on any song.
              </p>
            </div>
          )
        ) : (
          <div className="space-y-1">
            {upcoming.map((track, offset) => {
              const absoluteIdx =
                queueIndex >= 0 ? queueIndex + 1 + offset : offset;
              const isPrefetched =
                offset === 0 && prefetchedVideoId === track.video_id;

              return (
                <SwipeableTrackRow
                  key={
                    track.queueItemId ||
                    `${track.id || track.video_id}-${absoluteIdx}`
                  }
                  track={track}
                  mode="queue"
                  canRemove={!jamState.active}
                  removeIndex={absoluteIdx}
                  onRemoveAt={handleRemoveFromQueueAt}
                >
                  <div className="group flex items-center gap-3 px-2 md:px-3 py-2 rounded-md hover:bg-[#1E1E1E] transition-colors">
                    <span className="hidden md:inline-block w-6 text-center text-xs tabular-nums text-[#B3B3B3]">
                      {offset + 1}
                    </span>
                    <div
                      onClick={() => playTrack(track, queue)}
                      className="cursor-pointer shrink-0"
                    >
                      <TrackArtwork
                        src={track.thumbnail}
                        alt={track.title}
                        iconSize={16}
                        className="w-11 h-11 md:w-10 md:h-10 rounded object-cover shrink-0"
                      />
                    </div>
                    <div
                      className="min-w-0 flex-1 cursor-pointer"
                      onClick={() => playTrack(track, queue)}
                    >
                      <p className="text-sm font-medium text-white truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-[#B3B3B3] truncate">
                        {track.artist}
                        {(track as { addedBy?: string }).addedBy
                          ? ` • Added by ${(track as { addedBy?: string }).addedBy}`
                          : ""}
                      </p>
                    </div>
                    {isPrefetched && (
                      <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF5E4D]/15 border border-[#FF5E4D]/40 text-[10px] font-bold text-[#FF5E4D] shrink-0">
                        <Sparkles size={10} />
                        PREFETCHED • READY
                      </span>
                    )}
                    <span className="hidden md:inline text-xs text-[#B3B3B3] tabular-nums">
                      {track.duration}
                    </span>
                    {!jamState.active && (
                      <button
                        type="button"
                        onClick={() =>
                          removeFromQueue(absoluteIdx, track.queueItemId)
                        }
                        aria-label="Remove from queue"
                        className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center p-2 md:p-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 rounded-full text-[#B3B3B3] hover:text-[#FF5E4D] transition-[opacity,color] shrink-0"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                </SwipeableTrackRow>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
