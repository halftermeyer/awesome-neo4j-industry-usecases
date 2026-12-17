import React from "react";
import type { PlaylistMeta } from "../types/demo";

interface TourBarProps {
  mode: "atlas" | "list" | "stage";
  playlists: PlaylistMeta[];
  activePlaylistId: string;
  currentIndex: number;
  isPlaying: boolean;
  timerProgress: number;
  speedMode: "story" | "lightning";
  xrayMode: boolean;
  modelOpen: boolean;
  onSelectPlaylist: (playlistId: string) => void;
  onStep: (delta: number) => void;
  onJumpToIndex: (index: number) => void;
  onTogglePlay: () => void;
  onReplayWave: () => void;
  onToggleSpeed: () => void;
  onToggleXray: () => void;
  onToggleModel: () => void;
  onReturnToAtlas: () => void;
}

export const TourBar: React.FC<TourBarProps> = ({
  mode,
  playlists,
  activePlaylistId,
  currentIndex,
  isPlaying,
  timerProgress,
  speedMode,
  xrayMode,
  modelOpen,
  onSelectPlaylist,
  onStep,
  onJumpToIndex,
  onTogglePlay,
  onReplayWave,
  onToggleSpeed,
  onToggleXray,
  onToggleModel,
  onReturnToAtlas,
}) => {
  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) || playlists[0];
  const total = activePlaylist?.useCaseIds.length || 0;
  const radius = 12;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - timerProgress);

  return (
    <footer className="tour-bar">
      {/* Left: Playlist selector */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <select
          aria-label="Select curated tour playlist"
          value={activePlaylistId}
          onChange={(e) => onSelectPlaylist(e.target.value)}
          style={{
            background: "rgba(93, 216, 255, 0.1)",
            border: "1px solid var(--panel-border-strong)",
            borderRadius: 999,
            padding: "5px 12px",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            outline: "none",
          }}
        >
          {playlists.map((pl) => (
            <option key={pl.id} value={pl.id} style={{ background: "#081024", color: "#eef4ff" }}>
              {pl.name}
            </option>
          ))}
        </select>

        {mode === "stage" && (
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 11,
              color: "var(--text-secondary)",
            }}
          >
            {currentIndex >= 0 ? `${currentIndex + 1} / ${total}` : `Atlas`}
          </span>
        )}
      </div>

      {/* Center: Playback + Circular SVG Timer Ring + Segmented Progress */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, justifyContent: "center" }}>
        <button
          className="icon-btn"
          style={{ padding: "5px 10px", boxShadow: "none" }}
          onClick={() => onStep(-1)}
          title={mode === "stage" ? "Previous use case (Shift+←)" : "Previous stop (←)"}
        >
          ←
        </button>

        <button
          onClick={onTogglePlay}
          title={isPlaying ? "Pause Guided Tour (Space)" : "Start Guided Tour (Space)"}
          style={{
            position: "relative",
            width: 34,
            height: 34,
            borderRadius: "50%",
            border: "1px solid var(--panel-border-strong)",
            background: isPlaying ? "rgba(93, 216, 255, 0.2)" : "rgba(255,255,255,0.04)",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 0,
          }}
        >
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }}
          >
            <circle
              cx="16"
              cy="16"
              r={radius}
              fill="none"
              stroke="rgba(143, 216, 255, 0.2)"
              strokeWidth="2.2"
            />
            {isPlaying && (
              <circle
                cx="16"
                cy="16"
                r={radius}
                fill="none"
                stroke="#5dd8ff"
                strokeWidth="2.4"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
              />
            )}
          </svg>
          <span style={{ fontSize: 11, position: "relative", zIndex: 1 }}>
            {isPlaying ? "❚❚" : "▶"}
          </span>
        </button>

        <button
          className="icon-btn"
          style={{ padding: "5px 10px", boxShadow: "none" }}
          onClick={() => onStep(1)}
          title={mode === "stage" ? "Next use case (Shift+→)" : "Next stop (→)"}
        >
          →
        </button>

        <div className="progress-segments" aria-label="Tour progress">
          {(activePlaylist?.useCaseIds || []).slice(0, 16).map((uid, idx) => (
            <button
              key={uid}
              className={`progress-seg ${
                idx === currentIndex ? "active" : idx < currentIndex ? "done" : ""
              }`}
              title={`Jump to stop #${idx + 1}: ${uid}`}
              onClick={() => onJumpToIndex(idx)}
            />
          ))}
        </div>
      </div>

      {/* Right: Stage Controls (Replay Wave, Story/Lightning, X-Ray, Atlas) */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {mode === "stage" && (
          <>
            <button
              className="icon-btn"
              style={{ padding: "5px 10px", boxShadow: "none" }}
              onClick={onReplayWave}
              title="Replay Electric Wave (R)"
            >
              Replay <span className="kbd">R</span>
            </button>
            <button
              className={`icon-btn ${speedMode === "lightning" ? "active" : ""}`}
              style={{ padding: "5px 10px", boxShadow: "none" }}
              onClick={onToggleSpeed}
              title="Toggle Story Playback vs Lightning Speed (S)"
            >
              {speedMode === "story" ? "Story" : "Lightning"} <span className="kbd">S</span>
            </button>
            <button
              className={`icon-btn ${xrayMode ? "active" : ""}`}
              style={{ padding: "5px 10px", boxShadow: "none" }}
              onClick={onToggleXray}
              title="Toggle X-Ray Hop & Edge Labels (X)"
            >
              X-Ray <span className="kbd">X</span>
            </button>
            <button
              className={`icon-btn ${modelOpen ? "active" : ""}`}
              style={{ padding: "5px 10px", boxShadow: "none" }}
              onClick={onToggleModel}
              title="Toggle Graph Data Model Schema Overlay (M)"
            >
              Model <span className="kbd">M</span>
            </button>
            <button
              className="icon-btn"
              style={{ padding: "5px 10px", boxShadow: "none" }}
              onClick={onReturnToAtlas}
              title="Return to 37-Node Atlas (G)"
            >
              Atlas <span className="kbd">G</span>
            </button>
          </>
        )}
        {mode !== "stage" && (
          <button
            className="icon-btn active"
            style={{ padding: "5px 12px", boxShadow: "none" }}
            onClick={() => onJumpToIndex(0)}
          >
            Launch Tour ▶
          </button>
        )}
      </div>
    </footer>
  );
};
