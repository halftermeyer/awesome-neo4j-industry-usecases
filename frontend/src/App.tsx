import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CommandPalette } from "./atlas/CommandPalette";
import { DirectoryView } from "./atlas/DirectoryView";
import { GraphAtlas } from "./atlas/GraphAtlas";
import { CodeTelemetryPanel, type CodePanelTab } from "./hud/CodeTelemetryPanel";
import { NarrativeCard, buildBeats, type BeatDef } from "./hud/NarrativeCard";
import { NodeInspector } from "./hud/NodeInspector";
import {
  fetchAgaStatus,
  fetchCatalog,
  fetchUseCaseGraph,
  runAgaStream,
  teardownAgaSession,
  triggerWhatIf,
} from "./lib/api";
import { buildLabelColorMap } from "./lib/labelColors";
import { resolveArrowKeyAction } from "./lib/keyboardNav";
import { ONTOLOGY_EXAMPLES } from "./lib/ontologyExamples";
import { parseHashRoute } from "./lib/ontologyParser";
import { parseOntologyExampleFromHash } from "./lib/ontologyUrl";
import type { ViewDimension } from "./lib/projection3d";
import { buildScenarioQueries, type QueryTriggerId } from "./lib/scenarioQueries";
import { type SchemaScope } from "./lib/schemaArtifacts";
import { OntologyViewerPage } from "./ontology/OntologyViewerPage";
import { ElectricWaveStage } from "./stage/ElectricWaveStage";
import { GraphModelStage, type SchemaSelection } from "./stage/GraphModelStage";
import { TourBar } from "./tour/TourBar";
import type {
  AgaRunResult,
  AgaStatus,
  CatalogPayload,
  GraphNode,
  UseCaseGraphPayload,
  WhatIfExecutionResult,
} from "./types/demo";

type ViewMode = "atlas" | "list" | "stage" | "ontology-viewer";

const AUTO_ADVANCE_MS = 14000;
const VALID_ONTOLOGY_EXAMPLE_IDS = new Set(ONTOLOGY_EXAMPLES.map((ex) => ex.id));

export const App: React.FC = () => {
  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);
  const [view, setView] = useState<ViewMode>("atlas");
  const [ontologyExampleId, setOntologyExampleId] = useState<string | undefined>(() =>
    parseOntologyExampleFromHash(window.location.hash, VALID_ONTOLOGY_EXAMPLE_IDS)
  );
  const [activeUseCaseId, setActiveUseCaseId] = useState<string | null>(null);
  const [graph, setGraph] = useState<UseCaseGraphPayload | null>(null);
  const [activeRootId, setActiveRootId] = useState<string>("");
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  const [theme, setTheme] = useState<"nocturnal" | "boardroom">("nocturnal");
  const [cmdOpen, setCmdOpen] = useState(false);
  const [codeCollapsed, setCodeCollapsed] = useState(false);
  const [codeTab, setCodeTab] = useState<CodePanelTab>("model");
  const [isModelStage, setIsModelStage] = useState(true);
  const [schemaSelection, setSchemaSelection] = useState<SchemaSelection>(null);
  const [schemaScope, setSchemaScope] = useState<SchemaScope>("used");
  const [viewDim, setViewDim] = useState<{
    atlas: ViewDimension;
    stage: ViewDimension;
    model: ViewDimension;
    ontology: ViewDimension;
  }>({
    atlas: "3d",
    stage: "3d",
    model: "2d",
    ontology: "2d",
  });

  // Left-click -> Right-query live synchronization
  const [activeQueryId, setActiveQueryId] = useState<QueryTriggerId>("model");
  const [queryPulseKey, setQueryPulseKey] = useState(0);

  // Stage controls
  const [speedMode, setSpeedMode] = useState<"story" | "lightning">("story");
  const [xrayMode, setXrayMode] = useState(false);
  const [waveTrigger, setWaveTrigger] = useState(0);
  const [whatIfActive, setWhatIfActive] = useState(false);
  const [whatIfResult, setWhatIfResult] = useState<WhatIfExecutionResult | null>(null);

  // AGA controls
  const [gdsActive, setGdsActive] = useState(false);
  const [gdsRunning, setGdsRunning] = useState(false);
  const [gdsProgress, setGdsProgress] = useState<{ progress: number; message: string } | null>(null);
  const [gdsResult, setGdsResult] = useState<AgaRunResult | null>(null);
  const [agaStatus, setAgaStatus] = useState<AgaStatus | null>(null);

  // Guided Tour state
  const [activePlaylistId, setActivePlaylistId] = useState<string>("all-use-cases");
  const [isPlaying, setIsPlaying] = useState(false);
  const [timerProgress, setTimerProgress] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const syncFromHash = (cat: CatalogPayload) => {
      const validIds = new Set(cat.useCases.map((u) => u.id));
      const route = parseHashRoute(window.location.hash, validIds);
      if (route.view === "stage" && route.useCaseId) {
        setActiveUseCaseId(route.useCaseId);
        setView("stage");
      } else {
        if (route.view === "ontology-viewer") {
          setIsPlaying(false);
          setOntologyExampleId(
            parseOntologyExampleFromHash(window.location.hash, VALID_ONTOLOGY_EXAMPLE_IDS)
          );
        }
        setView(route.view);
      }
    };

    let loadedCatalog: CatalogPayload | null = null;
    const onHashChange = () => {
      if (loadedCatalog) syncFromHash(loadedCatalog);
    };
    window.addEventListener("hashchange", onHashChange);

    fetchCatalog().then((cat) => {
      loadedCatalog = cat;
      setCatalog(cat);
      syncFromHash(cat);
    });
    fetchAgaStatus().then(setAgaStatus);

    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const loadUseCase = useCallback(async (id: string) => {
    const data = await fetchUseCaseGraph(id);
    setGraph(data);
    setActiveRootId(data.rootId);
    setSelectedNode(null);
    setWhatIfActive(false);
    setWhatIfResult(null);
    setGdsActive(false);
    setGdsResult(null);
    setIsModelStage(true);
    setSchemaSelection(null);
    setActiveQueryId("model");
    setCodeTab("model");
    setQueryPulseKey((k) => k + 1);
    setWaveTrigger((v) => v + 1);
  }, []);

  const openUseCase = useCallback(
    (id: string) => {
      setActiveUseCaseId(id);
      setView("stage");
      window.location.hash = `#demo/${id}`;
      loadUseCase(id);
    },
    [loadUseCase]
  );

  useEffect(() => {
    if (activeUseCaseId && (!graph || graph.useCase.id !== activeUseCaseId)) {
      loadUseCase(activeUseCaseId);
    }
  }, [activeUseCaseId, graph, loadUseCase]);

  const tourPlaylists = useMemo(() => {
    if (!catalog) return [];
    const allPl = {
      id: "all-use-cases",
      name: `All Use Cases (${catalog.useCases.length})`,
      description: `All ${catalog.useCases.length} Neo4j industry use cases`,
      useCaseIds: catalog.useCases.map((u) => u.id),
    };
    const industryPls = catalog.industries.map((ind) => {
      const ids = catalog.useCases.filter((u) => u.industry === ind.id).map((u) => u.id);
      return {
        id: `industry-${ind.id}`,
        name: `${ind.name} (${ids.length})`,
        description: `${ind.name} industry use cases`,
        useCaseIds: ids,
      };
    });
    return [allPl, ...industryPls];
  }, [catalog]);

  const activePlaylist = useMemo(
    () => tourPlaylists.find((p) => p.id === activePlaylistId) || tourPlaylists[0],
    [tourPlaylists, activePlaylistId]
  );

  const currentIndex = useMemo(() => {
    if (!activePlaylist || !activeUseCaseId) return -1;
    return activePlaylist.useCaseIds.indexOf(activeUseCaseId);
  }, [activePlaylist, activeUseCaseId]);

  const stepTour = useCallback(
    (delta: number) => {
      if (!activePlaylist || activePlaylist.useCaseIds.length === 0) return;
      const list = activePlaylist.useCaseIds;
      const base = currentIndex >= 0 ? currentIndex : 0;
      const nextIdx = (base + delta + list.length) % list.length;
      openUseCase(list[nextIdx]);
      setTimerProgress(0);
    },
    [activePlaylist, currentIndex, openUseCase]
  );

  const jumpToPlaylistIndex = useCallback(
    (idx: number) => {
      if (!activePlaylist || !activePlaylist.useCaseIds[idx]) return;
      openUseCase(activePlaylist.useCaseIds[idx]);
      setTimerProgress(0);
    },
    [activePlaylist, openUseCase]
  );

  useEffect(() => {
    if (!isPlaying || !activePlaylist) {
      setTimerProgress(0);
      return;
    }
    if (view !== "stage" && activePlaylist.useCaseIds.length > 0) {
      openUseCase(activePlaylist.useCaseIds[0]);
    }
    const started = performance.now();
    const interval = window.setInterval(() => {
      const elapsed = performance.now() - started;
      const pct = Math.min(1, elapsed / AUTO_ADVANCE_MS);
      setTimerProgress(pct);
      if (pct >= 1) {
        stepTour(1);
      }
    }, 80);
    return () => window.clearInterval(interval);
  }, [isPlaying, activeUseCaseId, activePlaylist, view, openUseCase, stepTour]);

  const handleRunBeatQuery = useCallback((trigger: "model" | "hook" | "discovery" | "aha" | "takeaway") => {
    setIsPlaying(false);
    setCodeCollapsed(false);
    setActiveQueryId(trigger);
    setQueryPulseKey((k) => k + 1);
    if (trigger === "model") {
      setIsModelStage(true);
      setCodeTab("model");
      return;
    }
    setIsModelStage(false);
    setCodeTab("cypher");
    setWaveTrigger((v) => v + 1);
    if (trigger === "aha") {
      setSelectedNode(null);
    } else if (trigger === "hook" && graph) {
      const rootNode = graph.nodes.find((n) => n.id === graph.rootId) || null;
      setSelectedNode(rootNode);
    } else {
      setSelectedNode(null);
    }
  }, [graph]);

  const beatOrder: BeatDef["id"][] = useMemo(
    () => ["model", "hook", "discovery", "aha", "takeaway"],
    []
  );

  const stepBeat = useCallback(
    (delta: number) => {
      const curIdx = beatOrder.indexOf(activeQueryId as BeatDef["id"]);
      const base = curIdx >= 0 ? curIdx : 0;
      const nextIdx = Math.max(0, Math.min(beatOrder.length - 1, base + delta));
      const nextId = beatOrder[nextIdx];
      if (nextId !== activeQueryId) {
        handleRunBeatQuery(nextId);
      }
    },
    [beatOrder, activeQueryId, handleRunBeatQuery]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      if (cmdOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

      const arrowAction = resolveArrowKeyAction({
        key: e.key,
        view,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
      });
      if (arrowAction) {
        if (view === "stage") e.preventDefault();
        setIsPlaying(false);
        if (arrowAction === "beat-next") stepBeat(1);
        else if (arrowAction === "beat-prev") stepBeat(-1);
        else if (arrowAction === "tour-next") stepTour(1);
        else if (arrowAction === "tour-prev") stepTour(-1);
      } else if (e.key === " " && view !== "ontology-viewer") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === "r" && view === "stage") {
        setWaveTrigger((v) => v + 1);
      } else if (e.key.toLowerCase() === "x" && view === "stage") {
        setXrayMode((v) => !v);
      } else if (e.key.toLowerCase() === "s" && view === "stage") {
        setSpeedMode((v) => (v === "story" ? "lightning" : "story"));
      } else if (e.key.toLowerCase() === "m" && view === "stage") {
        setIsModelStage((prev) => {
          const next = !prev;
          if (next) {
            setCodeCollapsed(false);
            setActiveQueryId("model");
            setCodeTab("model");
            setQueryPulseKey((k) => k + 1);
          } else {
            setActiveQueryId("discovery");
            setCodeTab("cypher");
            setQueryPulseKey((k) => k + 1);
            setWaveTrigger((v) => v + 1);
          }
          return next;
        });
      } else if (e.key.toLowerCase() === "g" || e.key === "Escape") {
        if (isModelStage && e.key === "Escape") {
          setIsModelStage(false);
          setActiveQueryId("discovery");
          setCodeTab("cypher");
          return;
        }
        setIsPlaying(false);
        setIsModelStage(false);
        setView("atlas");
        window.location.hash = "#graph";
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cmdOpen, isModelStage, stepTour, stepBeat, view]);

  const scenarioQueries = useMemo(
    () => (graph ? buildScenarioQueries(graph) : null),
    [graph]
  );

  const toggleModelStage = useCallback(() => {
    setIsPlaying(false);
    setCodeCollapsed(false);
    setIsModelStage((prev) => {
      const next = !prev;
      if (next) {
        setActiveQueryId("model");
        setCodeTab("model");
      } else {
        setActiveQueryId("discovery");
        setCodeTab("cypher");
        setWaveTrigger((v) => v + 1);
      }
      setQueryPulseKey((k) => k + 1);
      return next;
    });
  }, []);

  const handleToggleWhatIf = async () => {
    if (!activeUseCaseId) return;
    setIsPlaying(false);
    setIsModelStage(false);
    setCodeCollapsed(false);
    if (whatIfActive) {
      setWhatIfActive(false);
      setWhatIfResult(null);
      setActiveQueryId("discovery");
      setCodeTab("cypher");
      setQueryPulseKey((k) => k + 1);
      return;
    }
    setWhatIfActive(true);
    setActiveQueryId("whatif");
    setCodeTab("cypher");
    setQueryPulseKey((k) => k + 1);
    const res = await triggerWhatIf(activeUseCaseId);
    setWhatIfResult(res);
    setWaveTrigger((v) => v + 1);
  };

  const handleRunAga = async () => {
    if (!activeUseCaseId) return;
    setIsPlaying(false);
    setIsModelStage(false);
    setCodeCollapsed(false);
    if (gdsActive) {
      setGdsActive(false);
      setGdsResult(null);
      setActiveQueryId("discovery");
      setCodeTab("cypher");
      setQueryPulseKey((k) => k + 1);
      return;
    }
    setActiveQueryId("gds");
    setCodeTab("gds");
    setQueryPulseKey((k) => k + 1);
    setGdsRunning(true);
    setGdsProgress({ progress: 10, message: "Connecting to pooled AGA session..." });
    try {
      const res = await runAgaStream(activeUseCaseId, (_stage, progress, message) => {
        setGdsProgress({ progress, message });
      });
      setGdsResult(res);
      setGdsActive(true);
      fetchAgaStatus().then(setAgaStatus);
    } finally {
      setGdsRunning(false);
    }
  };

  const handleTeardownAga = async () => {
    await teardownAgaSession();
    setGdsActive(false);
    setGdsResult(null);
    fetchAgaStatus().then(setAgaStatus);
  };

  if (!catalog) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          fontFamily: "var(--font-display)",
          color: "var(--accent-cyan)",
        }}
      >
        Initializing Neo4j Industry Atlas...
      </div>
    );
  }

  const activeIndustry = graph
    ? catalog.industries.find((i) => i.id === graph.useCase.industry)
    : undefined;

  const isLive = Boolean(catalog.runtime?.neo4jConnected);
  const activeCanvasKey: "atlas" | "stage" | "model" | "ontology" | null =
    view === "atlas"
      ? "atlas"
      : view === "ontology-viewer"
        ? "ontology"
        : view === "stage"
          ? isModelStage
            ? "model"
            : "stage"
          : null;
  const activeDim: ViewDimension = activeCanvasKey ? viewDim[activeCanvasKey] : "3d";

  return (
    <div className="app-shell">
      {/* Top Floating Presenter Header */}
      <header className="top-bar">
        <button
          className="glass-pill brand-pill"
          onClick={() => {
            setIsPlaying(false);
            setView("atlas");
            window.location.hash = "#graph";
          }}
        >
          <span className="brand-dot" />
          <span className="brand-title">Neo4j Industry Atlas</span>
          <span className="brand-sub">37 Use Cases · Disposable Neo4j + AGA</span>
        </button>

        <div className="segmented" role="navigation" aria-label="View mode">
          <button
            className={view === "atlas" ? "active" : ""}
            onClick={() => {
              setIsPlaying(false);
              setView("atlas");
              window.location.hash = "#graph";
            }}
          >
            #graph Atlas
          </button>
          <button
            className={view === "list" ? "active" : ""}
            onClick={() => {
              setIsPlaying(false);
              setView("list");
              window.location.hash = "#list";
            }}
          >
            #list Directory
          </button>
          <button
            className={view === "ontology-viewer" ? "active" : ""}
            onClick={() => {
              setIsPlaying(false);
              setView("ontology-viewer");
              window.location.hash = "#ontology-viewer";
            }}
          >
            #ontology-viewer
          </button>
          {activeUseCaseId && (
            <button
              className={view === "stage" ? "active" : ""}
              onClick={() => {
                setView("stage");
                window.location.hash = `#demo/${activeUseCaseId}`;
              }}
            >
              Active Stage
            </button>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {activeCanvasKey && (
            <div className="segmented" role="group" aria-label="Canvas projection mode">
              <button
                className={activeDim === "2d" ? "active" : ""}
                onClick={() =>
                  setViewDim((prev) => ({ ...prev, [activeCanvasKey]: "2d" }))
                }
              >
                2D
              </button>
              <button
                className={activeDim === "3d" ? "active" : ""}
                onClick={() =>
                  setViewDim((prev) => ({ ...prev, [activeCanvasKey]: "3d" }))
                }
              >
                3D
              </button>
            </div>
          )}

          <button className="icon-btn" onClick={() => setCmdOpen(true)}>
            Search <span className="kbd">⌘K</span>
          </button>

          <div className="glass-pill" style={{ fontSize: 11.5 }}>
            <span className={`status-dot ${isLive ? "live" : "offline"}`} />
            <span>{isLive ? "Relate Live" : "Offline Snapshot"}</span>
          </div>

          {agaStatus && (agaStatus.jobsExecuted > 0 || agaStatus.state === "ready") && (
            <button
              className="icon-btn danger"
              onClick={handleTeardownAga}
              title="Stop shared Aura Graph Analytics session & clear cache"
            >
              AGA: {agaStatus.memory} · Teardown
            </button>
          )}

          <button
            className="icon-btn"
            onClick={() => setTheme((t) => (t === "nocturnal" ? "boardroom" : "nocturnal"))}
            title="Switch Nocturnal Stage / Boardroom Light projector theme"
          >
            {theme === "nocturnal" ? "☀ Boardroom" : "☾ Nocturnal"}
          </button>
        </div>
      </header>

      {/* Main Viewport */}
      {view === "atlas" && (
        <GraphAtlas
          catalog={catalog}
          theme={theme}
          dimension={viewDim.atlas}
          onSelectUseCase={openUseCase}
        />
      )}

      {view === "list" && <DirectoryView catalog={catalog} onSelectUseCase={openUseCase} />}

      {view === "ontology-viewer" && (
        <OntologyViewerPage
          theme={theme}
          dimension={viewDim.ontology}
          requestedExampleId={ontologyExampleId}
        />
      )}

      {view === "stage" && graph && scenarioQueries && (
        <>
          {isModelStage ? (
            <GraphModelStage
              graph={graph}
              theme={theme}
              dimension={viewDim.model}
              scope={schemaScope}
              onChangeScope={(nextScope) => {
                setSchemaScope(nextScope);
                setSchemaSelection(null);
              }}
              industryColor={activeIndustry?.color || "#5dd8ff"}
              selection={schemaSelection}
              onSelect={setSchemaSelection}
              onBackToInstance={toggleModelStage}
            />
          ) : (
            <ElectricWaveStage
              graph={graph}
              theme={theme}
              dimension={viewDim.stage}
              industryColor={activeIndustry?.color || "#5dd8ff"}
              activeBeat={activeQueryId}
              speedMode={speedMode}
              xrayMode={xrayMode}
              whatIfActive={whatIfActive}
              gdsActive={gdsActive}
              waveTrigger={waveTrigger}
              activeRootId={activeRootId}
              selectedNodeId={selectedNode?.id ?? null}
              onSelectNode={(node) => {
                setIsPlaying(false);
                setSelectedNode(node);
              }}
              onRerootNode={(nid) => {
                setIsPlaying(false);
                setActiveRootId(nid);
                setWaveTrigger((v) => v + 1);
              }}
            />
          )}

          <NarrativeCard
            graph={graph}
            industry={activeIndustry}
            activeQueryId={activeQueryId}
            whatIfActive={whatIfActive}
            whatIfResult={whatIfResult}
            gdsActive={gdsActive}
            gdsRunning={gdsRunning}
            gdsProgress={gdsProgress}
            gdsResult={gdsResult}
            onRunBeatQuery={handleRunBeatQuery}
            onToggleWhatIf={handleToggleWhatIf}
            onRunAga={handleRunAga}
            onOpenModel={toggleModelStage}
          />

          <CodeTelemetryPanel
            graph={graph}
            industryColor={activeIndustry?.color || "#5dd8ff"}
            activeTab={codeTab}
            activeQuery={scenarioQueries[activeQueryId]}
            gdsQuery={scenarioQueries.gds.cypher}
            queryPulseKey={queryPulseKey}
            collapsed={codeCollapsed}
            isModelStage={isModelStage}
            schemaScope={schemaScope}
            schemaSelection={schemaSelection}
            onSelectSchema={setSchemaSelection}
            onSelectTab={(tab) => {
              setCodeTab(tab);
              if (tab === "model") {
                setIsModelStage(true);
                setActiveQueryId("model");
              } else if (isModelStage) {
                setIsModelStage(false);
                setActiveQueryId("discovery");
              }
            }}
            onToggleCollapse={() => setCodeCollapsed((c) => !c)}
            onToggleModelStage={toggleModelStage}
          />

          {(() => {
            const beats = buildBeats(graph);
            const activeBeat = beats.find(b => b.id === activeQueryId) || beats[0];
            const beatIdx = beats.findIndex(b => b.id === activeQueryId);
            const stepLabel = beatIdx >= 0 ? activeBeat.label : "0 · Graph Model";
            const isModel = isModelStage || activeQueryId === "model";
            const ribbonColor = activeBeat?.isAha
              ? "var(--accent-emerald)"
              : isModel
              ? "var(--accent-cyan)"
              : "var(--accent-emerald)";
            const borderColor = activeBeat?.isAha
              ? "rgba(79, 227, 154, 0.42)"
              : isModel
              ? "rgba(93, 216, 255, 0.34)"
              : "rgba(79, 227, 154, 0.32)";

            return (
              <>
                <div className="explain-ribbon" style={{ borderColor }}>
                  <div
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      color: ribbonColor,
                      marginBottom: 3,
                    }}
                  >
                    {stepLabel} — Slide {beatIdx + 1}/{beats.length}
                    {!isModel && ` · ${graph.explainabilityPath.length - 1} Hops`}
                    {" "}(← → step slides{view === "stage" ? ", Shift+← → next use case" : ""})
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-primary)", lineHeight: 1.42 }}>
                    {activeBeat.explain}
                  </div>
                </div>

                {!isModelStage && (
                  <NodeInspector
                    node={selectedNode}
                    labelColor={
                      selectedNode
                        ? buildLabelColorMap(graph, activeIndustry?.color || "#5dd8ff").get(
                            selectedNode.label
                          )
                        : undefined
                    }
                    onClose={() => setSelectedNode(null)}
                    onReroot={(nid) => {
                      setActiveRootId(nid);
                      setWaveTrigger((v) => v + 1);
                    }}
                  />
                )}
              </>
            );
          })()}
        </>
      )}

      {/* Persistent AoC-2026 Guided Tour Bar */}
      {view !== "ontology-viewer" && (
        <TourBar
          mode={view}
          playlists={tourPlaylists}
          activePlaylistId={activePlaylistId}
          currentIndex={currentIndex}
          isPlaying={isPlaying}
          timerProgress={timerProgress}
          speedMode={speedMode}
          xrayMode={xrayMode}
          modelOpen={isModelStage}
          onSelectPlaylist={(pid) => {
            setActivePlaylistId(pid);
            setIsPlaying(false);
            const pl = tourPlaylists.find((p) => p.id === pid);
            if (pl && pl.useCaseIds.length > 0 && view === "stage") {
              openUseCase(pl.useCaseIds[0]);
            }
          }}
          onStep={(delta) => {
            setIsPlaying(false);
            stepTour(delta);
          }}
          onJumpToIndex={(idx) => {
            setIsPlaying(false);
            jumpToPlaylistIndex(idx);
          }}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onReplayWave={() => setWaveTrigger((v) => v + 1)}
          onToggleSpeed={() => setSpeedMode((s) => (s === "story" ? "lightning" : "story"))}
          onToggleXray={() => setXrayMode((x) => !x)}
          onToggleModel={toggleModelStage}
          onReturnToAtlas={() => {
            setIsPlaying(false);
            setIsModelStage(false);
            setView("atlas");
            window.location.hash = "#graph";
          }}
        />
      )}

      <CommandPalette
        open={cmdOpen}
        catalog={catalog}
        onClose={() => setCmdOpen(false)}
        onSelectUseCase={openUseCase}
        onSelectPlaylist={(pid) => {
          setActivePlaylistId(pid);
          const pl = catalog.playlists.find((p) => p.id === pid);
          if (pl && pl.useCaseIds[0]) {
            openUseCase(pl.useCaseIds[0]);
          }
        }}
      />
    </div>
  );
};
