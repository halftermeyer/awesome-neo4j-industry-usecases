import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CatalogPayload } from "../types/demo";

interface CommandPaletteProps {
  open: boolean;
  catalog: CatalogPayload;
  onClose: () => void;
  onSelectUseCase: (id: string) => void;
  onSelectPlaylist: (playlistId: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  catalog,
  onClose,
  onSelectUseCase,
  onSelectPlaylist,
}) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const industryColor = useMemo(
    () => new Map(catalog.industries.map((i) => [i.id, i.color])),
    [catalog]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog.useCases;
    return catalog.useCases.filter(
      (u) =>
        u.title.toLowerCase().includes(q) ||
        u.industry.toLowerCase().includes(q) ||
        u.subDomain.toLowerCase().includes(q) ||
        u.database.toLowerCase().includes(q) ||
        u.narrative.tagline.toLowerCase().includes(q)
    );
  }, [catalog, query]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="cmd-box" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="cmd-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Jump to any of 37 use cases, industry, or database (e.g. UBO, RBAC, finserv_tx)..."
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && filtered[0]) {
              onSelectUseCase(filtered[0].id);
              onClose();
            }
          }}
        />
        <div className="cmd-list">
          {!query && (
            <div style={{ padding: "4px 8px 8px" }}>
              <div className="beat-label" style={{ padding: "4px 4px 6px" }}>
                Curated Tour Playlists
              </div>
              {catalog.playlists.map((pl) => (
                <button
                  key={pl.id}
                  className="cmd-item"
                  onClick={() => {
                    onSelectPlaylist(pl.id);
                    onClose();
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{pl.name}</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                      {pl.description}
                    </div>
                  </div>
                  <span className="kbd">{pl.useCaseIds.length} stops</span>
                </button>
              ))}
            </div>
          )}

          <div style={{ padding: "4px 8px" }}>
            <div className="beat-label" style={{ padding: "4px 4px 6px" }}>
              Use Cases ({filtered.length})
            </div>
            {filtered.map((uc) => (
              <button
                key={uc.id}
                className="cmd-item"
                onClick={() => {
                  onSelectUseCase(uc.id);
                  onClose();
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        background: industryColor.get(uc.industry) || "#5dd8ff",
                      }}
                    />
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{uc.title}</span>
                    {uc.isFlagship && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          color: "var(--accent-cyan)",
                          padding: "1px 6px",
                          borderRadius: 999,
                          background: "rgba(93, 216, 255, 0.16)",
                        }}
                      >
                        FLAGSHIP
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 2 }}>
                    {uc.subDomain} · {uc.narrative.tagline}
                  </div>
                </div>
                <span className="kbd">{uc.database}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
