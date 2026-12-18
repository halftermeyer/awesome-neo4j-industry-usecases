import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BASE_MAX_CAMERA_DISTANCE,
  MIN_CAMERA_DISTANCE,
  clampCameraDistance,
  computeFitCameraView,
  computeGraphWorldBounds,
  computeMaxCameraDistance,
  computePanTarget3D,
  computeZoomTowardCursor3D,
  type FitCameraView,
} from "../lib/cameraFit";
import { buildLabelColorMap, buildSchemaLabelColorMap } from "../lib/labelColors";
import {
  computeNodeLabelLod,
  computeRelLabelLod,
  computeSupertypeLabelLod,
  computeVisualProminence,
  nextLabelDisplayMode,
  type LabelDisplayMode,
} from "../lib/labelLod";
import {
  computeSupertypeHierarchy,
  type SupertypeHierarchy,
} from "../lib/ontologyEditorModel";
import {
  createOrbitCamera,
  draw3DOrbitalRing,
  draw3DSphere,
  eval3DArc,
  projectPoint,
  screenDeltaToWorld3D,
  stepOrbitCamera,
  type ProjectedPoint,
  type Vec3,
  type ViewDimension,
} from "../lib/projection3d";
import {
  extractGraphSchema,
  type DerivedNodeType,
  type DerivedRelType,
  type ExtractedGraphSchema,
  type LabelSupertype,
  type SchemaScope,
} from "../lib/schemaArtifacts";
import {
  CONNECT_DRAG_THRESHOLD_PX,
  hitSuperCollapseToggle,
  hitSuperHeader,
  hitSuperVennContainer,
  resolveConnectEndpoint,
  shouldCommitConnection,
  type ConnectEndpointHit,
  type ProjectedSuperAnchor,
} from "../lib/schemaCanvasHitTest";
import {
  clampArcHeightInsideContainer,
  computeArrowheadT,
  computeConcreteSelfLoopAngle2D,
  computeEffectiveVennWorldRadius,
  computeVennSelfLoopAngle2D,
  computeVennShellScreenRadius,
  evalPerpendicularArc,
  resolveEdgeLabelPosition2D,
  resolveSchemaEdgeEndpoints,
  type PlacedLabelRect,
  type SchemaEndpoint,
  type ScreenContainerCircle,
  type ScreenNodeExclusion,
  type SuperContainerBounds,
} from "../lib/schemaEdgeGeometry";
import {
  COLLAPSED_SUPER_RADIUS,
  computeDirectVisualNodes,
  computeVennBoundingSpheres,
  computeVennSeparatedLayout,
  mergeVennLivePositions,
  resolveCollapsedSupertypeState,
  type RenderNodeInstance,
} from "../lib/vennLayout";
import type { UseCaseGraphPayload } from "../types/demo";

export type SchemaSelection =
  | { kind: "node"; label: string }
  | { kind: "rel"; key: string }
  | { kind: "supertype"; label: string }
  | null;

type HierarchyMode = "venn" | "isa";
export type CanvasEditorTool = "select" | "connect";

interface GraphModelStageProps {
  graph?: UseCaseGraphPayload;
  schema?: ExtractedGraphSchema;
  schemaKey?: string;
  title?: string;
  embedded?: boolean;
  theme: "nocturnal" | "boardroom";
  dimension: ViewDimension;
  scope: SchemaScope;
  onChangeScope?: (scope: SchemaScope) => void;
  industryColor: string;
  selection: SchemaSelection;
  onSelect: (selection: SchemaSelection) => void;
  onBackToInstance?: () => void;
  /** Enable interactive visual ontology editing on the canvas. */
  editable?: boolean;
  onAddNode?: () => string | void;
  onAddSupertype?: () => string | void;
  onConnectNodes?: (sourceLabel: string, targetLabel: string) => void;
  onSetSupertype?: (childLabel: string, targetLabel: string) => void;
  onNestSupertype?: (childSuper: string, parentSuper: string) => void;
  onRenameNode?: (oldLabel: string, newExpr: string) => { ok: boolean; error?: string } | void;
  onRenameSupertype?: (oldLabel: string, newLabel: string) => { ok: boolean; error?: string } | void;
  onRenameRel?: (relKey: string, newType: string) => { ok: boolean; error?: string } | void;
  onRequestDelete?: (target: NonNullable<SchemaSelection>) => void;
  collapsedSupertypes?: ReadonlySet<string>;
  onToggleCollapseSupertype?: (superLabel: string) => void;
}

export function makeRelKey(r: Pick<DerivedRelType, "sourceLabel" | "type" | "targetLabel">): string {
  return `${r.sourceLabel}::${r.type}::${r.targetLabel}`;
}

interface SchemaEdgeRender {
  rel: DerivedRelType;
  key: string;
  isSelfLoop: boolean;
  pairIndex: number;
  pairTotal: number;
}

/**
 * IS_A taxonomy layout (single instance per concrete non-supertype node below tiered supertype rows).
 */
function computeIsaLayout(
  nodeTypes: DerivedNodeType[],
  supertypes: LabelSupertype[],
  hierarchy: SupertypeHierarchy,
  is2D: boolean
): {
  instances: RenderNodeInstance[];
  nodePos: Map<string, Vec3>;
  superAnchors: Map<string, Vec3>;
} {
  const superLabelSet = new Set(supertypes.map((s) => s.label));
  const concreteNodes = nodeTypes.filter((nt) => !superLabelSet.has(nt.label));
  const instances: RenderNodeInstance[] = concreteNodes.map((nt) => ({
    key: nt.label,
    nt,
    supertypeLabel: null,
    isDuplicate: false,
  }));
  const nodePos = new Map<string, Vec3>();
  const superAnchors = new Map<string, Vec3>();

  // Tier supertypes by containment depth: roots on top, nested child supertypes below them
  const tiers = new Map<number, LabelSupertype[]>();
  let maxDepth = 0;
  for (const st of supertypes) {
    const d = hierarchy.depth.get(st.label) ?? 0;
    if (d > maxDepth) maxDepth = d;
    const arr = tiers.get(d) || [];
    arr.push(st);
    tiers.set(d, arr);
  }
  const baseSuperY = maxDepth === 0 ? -185 : -148;
  const tierStepY = is2D ? 98 : 88;
  for (const [d, list] of tiers.entries()) {
    const y = baseSuperY - (maxDepth - d) * tierStepY;
    list.forEach((st, idx) => {
      const x = (idx - (list.length - 1) / 2) * 195;
      superAnchors.set(st.label, { x, y, z: 0 });
    });
  }

  const count = concreteNodes.length;
  if (count === 0) return { instances, nodePos, superAnchors };
  if (count === 1) {
    nodePos.set(concreteNodes[0].label, { x: 0, y: 40, z: 0 });
    return { instances, nodePos, superAnchors };
  }

  if (is2D) {
    // Clean horizontal rows below the supertype row
    const perRow =
      count <= 5 ? count : count <= 12 ? Math.ceil(count / 2) : Math.ceil(Math.sqrt(count * 1.6));
    concreteNodes.forEach((nt, idx) => {
      const row = Math.floor(idx / perRow);
      const col = idx % perRow;
      const colsInRow = Math.min(perRow, count - row * perRow);
      const x = (col - (colsInRow - 1) / 2) * 138;
      const y = 32 + row * 124;
      nodePos.set(nt.label, { x, y, z: 0 });
    });
  } else {
    const ringR = count <= 4 ? 145 : count <= 12 ? 195 : 265;
    concreteNodes.forEach((nt, idx) => {
      const theta = (idx / count) * Math.PI * 2 - Math.PI / 6;
      nodePos.set(nt.label, {
        x: Math.cos(theta) * ringR,
        y: 52 + (idx % 2 === 0 ? 14 : -14),
        z: Math.sin(theta) * ringR,
      });
    });
  }

  return { instances, nodePos, superAnchors };
}

/** Blend a hex accent color toward white so text over dark canvas backgrounds always exceeds WCAG AA (>= 4.5:1). */
function brightenForDarkCanvas(hex: string, amount = 0.34): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#eef6ff";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return "#eef6ff";
  const nr = Math.round(r + (255 - r) * amount);
  const ng = Math.round(g + (255 - g) * amount);
  const nb = Math.round(b + (255 - b) * amount);
  return `rgb(${nr}, ${ng}, ${nb})`;
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  tipX: number,
  tipY: number,
  size: number,
  color: string,
  alpha: number,
  hollow = false
): void {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(angle - 0.44), tipY - size * Math.sin(angle - 0.44));
  ctx.lineTo(tipX - size * Math.cos(angle + 0.44), tipY - size * Math.sin(angle + 0.44));
  ctx.closePath();
  if (hollow) {
    ctx.fillStyle = "#030814";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "rgba(3, 8, 20, 0.72)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.restore();
}

export const GraphModelStage: React.FC<GraphModelStageProps> = ({
  graph,
  schema: externalSchema,
  schemaKey,
  title,
  embedded = false,
  theme,
  dimension,
  scope,
  onChangeScope,
  industryColor,
  selection,
  onSelect,
  onBackToInstance,
  editable = false,
  onAddNode,
  onAddSupertype,
  onConnectNodes,
  onSetSupertype,
  onNestSupertype,
  onRenameNode,
  onRenameSupertype,
  onRenameRel,
  onRequestDelete,
  collapsedSupertypes: externalCollapsedSupertypes,
  onToggleCollapseSupertype: externalToggleCollapseSupertype,
}) => {
  const [internalCollapsedSupertypes, setInternalCollapsedSupertypes] = useState<Set<string>>(
    () => new Set()
  );
  const activeCollapsedSupertypes = externalCollapsedSupertypes ?? internalCollapsedSupertypes;
  const handleToggleCollapseSupertype = (superLabel: string) => {
    if (externalToggleCollapseSupertype) {
      externalToggleCollapseSupertype(superLabel);
    } else {
      setInternalCollapsedSupertypes((prev) => {
        const next = new Set(prev);
        if (next.has(superLabel)) next.delete(superLabel);
        else next.add(superLabel);
        return next;
      });
    }
  };
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ w: number; h: number }>({
    w: typeof window !== "undefined" ? window.innerWidth : 1200,
    h: typeof window !== "undefined" ? window.innerHeight : 800,
  });
  const [hierarchyMode, setHierarchyMode] = useState<HierarchyMode>("venn");
  const [labelMode, setLabelMode] = useState<LabelDisplayMode>("auto");
  const [editorTool, setEditorTool] = useState<CanvasEditorTool>("select");
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [cursorStyle, setCursorStyle] = useState<
    "default" | "grab" | "grabbing" | "pointer" | "crosshair"
  >("grab");
  const [inlineEdit, setInlineEdit] = useState<{
    kind: "node" | "supertype" | "rel";
    id: string;
    value: string;
    x: number;
    y: number;
    error?: string;
  } | null>(null);
  const is2D = dimension === "2d";

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  const resolvedSchema = useMemo<ExtractedGraphSchema>(() => {
    if (externalSchema) return externalSchema;
    if (graph) return extractGraphSchema(graph, scope);
    return {
      nodeTypes: [],
      relTypes: [],
      supertypes: [],
      summaryText: "",
      totalNodeTypes: 0,
      totalRelTypes: 0,
      totalSupertypes: 0,
      usedNodeCount: 0,
      scope,
    };
  }, [externalSchema, graph, scope]);

  const labelColorMap = useMemo(
    () =>
      graph && !externalSchema
        ? buildLabelColorMap(graph, industryColor)
        : buildSchemaLabelColorMap(resolvedSchema, industryColor),
    [graph, externalSchema, resolvedSchema, industryColor]
  );

  const { nodeTypes, relTypes, supertypes, totalNodeTypes, usedNodeCount } = resolvedSchema;
  const resolvedKey = schemaKey ?? graph?.useCase.id ?? "custom-schema";
  const resolvedTitle = title ?? graph?.useCase.title ?? "Ontology";

  const schemaEdges: SchemaEdgeRender[] = useMemo(() => {
    const pairGroups = new Map<string, DerivedRelType[]>();
    for (const r of relTypes) {
      const pk = [r.sourceLabel, r.targetLabel].sort().join("--");
      const arr = pairGroups.get(pk) || [];
      arr.push(r);
      pairGroups.set(pk, arr);
    }
    const list: SchemaEdgeRender[] = [];
    for (const group of pairGroups.values()) {
      group.forEach((rel, i) => {
        list.push({
          rel,
          key: makeRelKey(rel),
          isSelfLoop: rel.sourceLabel === rel.targetLabel,
          pairIndex: i,
          pairTotal: group.length,
        });
      });
    }
    return list;
  }, [relTypes]);

  const superHierarchy = useMemo(
    () => computeSupertypeHierarchy({ nodeTypes, supertypes }),
    [nodeTypes, supertypes]
  );

  const directVisualNodes = useMemo(
    () => computeDirectVisualNodes(nodeTypes, supertypes, superHierarchy),
    [nodeTypes, supertypes, superHierarchy]
  );

  const nestingSig = useMemo(
    () =>
      supertypes
        .map((s) => `${s.label}:${superHierarchy.primaryParent.get(s.label) || ""}`)
        .join(","),
    [supertypes, superHierarchy]
  );

  const { instances: renderInstances, nodePos: baseLayout, superAnchors } = useMemo(
    () =>
      hierarchyMode === "venn"
        ? computeVennSeparatedLayout(nodeTypes, supertypes, superHierarchy, is2D)
        : computeIsaLayout(nodeTypes, supertypes, superHierarchy, is2D),
    [nodeTypes, supertypes, superHierarchy, hierarchyMode, is2D]
  );

  const livePosRef = useRef<Map<string, Vec3>>(new Map());
  const lastLayoutResetKeyRef = useRef<string>("");
  const pendingNewNodePosRef = useRef<{ label: string; pos: Vec3 } | null>(null);

  useEffect(() => {
    const resetSig = `${resolvedKey}|${hierarchyMode}|${is2D}|${nestingSig}`;
    if (lastLayoutResetKeyRef.current !== resetSig) {
      lastLayoutResetKeyRef.current = resetSig;
      const fresh = new Map<string, Vec3>();
      for (const [k, p] of baseLayout.entries()) fresh.set(k, { ...p });
      livePosRef.current = fresh;
      return;
    }
    // Preserve manually dragged positions for existing keys; initialize newly added keys without collisions
    const { next, consumedPending } = mergeVennLivePositions(
      livePosRef.current,
      baseLayout,
      pendingNewNodePosRef.current,
      is2D
    );
    if (consumedPending) {
      pendingNewNodePosRef.current = null;
    }
    livePosRef.current = next;
  }, [baseLayout, resolvedKey, hierarchyMode, is2D, nestingSig]);

  const camRef = useRef(createOrbitCamera(0.38, 0.28, 820, 760));
  const orbitDragRef = useRef<{
    active: boolean;
    mode: "orbit" | "pan";
    moved: boolean;
    lastX: number;
    lastY: number;
  }>({ active: false, mode: "orbit", moved: false, lastX: 0, lastY: 0 });
  const nodeDragRef = useRef<{
    active: boolean;
    key: string | null;
    label: string | null;
    moved: boolean;
    lastX: number;
    lastY: number;
    scaleAtNode: number;
  }>({ active: false, key: null, label: null, moved: false, lastX: 0, lastY: 0, scaleAtNode: 1 });

  const superDragRef = useRef<{
    active: boolean;
    label: string | null;
    moved: boolean;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  }>({
    active: false,
    label: null,
    moved: false,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
  });

  const connectDragRef = useRef<{
    active: boolean;
    moved: boolean;
    sourceKind: "node" | "supertype" | null;
    sourceLabel: string | null;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    target: ConnectEndpointHit | null;
  }>({
    active: false,
    moved: false,
    sourceKind: null,
    sourceLabel: null,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
    target: null,
  });

  const superDropTargetRef = useRef<{
    label: string;
    kind: "node" | "supertype";
    sx: number;
    sy: number;
    radius: number;
  } | null>(null);

  const hoveredNodeRef = useRef<string | null>(null);
  const hoveredRelRef = useRef<string | null>(null);
  const hoveredSuperRef = useRef<string | null>(null);
  const projectedNodesRef = useRef<Array<{ inst: RenderNodeInstance; proj: ProjectedPoint; radius: number }>>([]);
  const projectedRelsRef = useRef<Array<{ key: string; lx: number; ly: number }>>([]);
  const projectedSupersRef = useRef<ProjectedSuperAnchor[]>([]);

  const maxDistanceRef = useRef<number>(BASE_MAX_CAMERA_DISTANCE);

  const computeCurrentFit = useCallback(
    (positionsMap?: Map<string, Vec3>): { fit: FitCameraView; maxDistance: number } => {
      const posSource =
        positionsMap && positionsMap.size > 0
          ? positionsMap
          : livePosRef.current.size > 0
            ? livePosRef.current
            : baseLayout;
      const shells =
        hierarchyMode === "venn" && supertypes.length > 0
          ? Array.from(
              computeVennBoundingSpheres(
                supertypes,
                superHierarchy,
                directVisualNodes,
                posSource,
                superAnchors,
                hierarchyMode,
                is2D
              ).values()
            ).map((sh) => ({ center: sh.center3D, radius: sh.radius3D }))
          : [];
      const bounds = computeGraphWorldBounds(posSource.values(), shells);
      const vw = sizeRef.current.w || canvasRef.current?.clientWidth || 800;
      const vh = sizeRef.current.h || canvasRef.current?.clientHeight || 600;
      const defaultDist = embedded ? (is2D ? 1120 : 860) : is2D ? 1160 : 900;
      const defaultCenter = { x: 0, y: embedded ? 0 : is2D ? -30 : 0, z: 0 };
      const fit = computeFitCameraView(bounds, vw, vh, camRef.current.fov, {
        is2D,
        minDistance: MIN_CAMERA_DISTANCE,
        fallbackDistance: defaultDist,
        fallbackCenter: defaultCenter,
      });
      const maxDistance = computeMaxCameraDistance(fit.targetDistance, BASE_MAX_CAMERA_DISTANCE);
      maxDistanceRef.current = maxDistance;
      return { fit, maxDistance };
    },
    [
      baseLayout,
      directVisualNodes,
      embedded,
      hierarchyMode,
      is2D,
      superAnchors,
      superHierarchy,
      supertypes,
    ]
  );

  const handleFitToView = useCallback(() => {
    const { fit } = computeCurrentFit();
    camRef.current.targetDistance = fit.targetDistance;
    camRef.current.targetCenter = { ...fit.targetCenter };
  }, [computeCurrentFit]);

  useEffect(() => {
    const cam = camRef.current;
    const defaultDist = embedded ? (is2D ? 1120 : 860) : is2D ? 1160 : 900;
    const defaultCenter = { x: 0, y: embedded ? 0 : is2D ? -30 : 0, z: 0 };
    const { fit } = computeCurrentFit(baseLayout);
    cam.targetPitch = 0.28;
    if (fit.targetDistance > defaultDist) {
      cam.targetDistance = fit.targetDistance;
      cam.targetCenter = { ...fit.targetCenter };
    } else {
      cam.targetDistance = defaultDist;
      cam.targetCenter = defaultCenter;
    }
  }, [resolvedKey, is2D, hierarchyMode, scope, embedded, baseLayout, computeCurrentFit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    // Subtle multi-hue cosmic starfield matching GraphAtlas & ElectricWaveStage
    const stars = Array.from({ length: 115 }, (_, i) => {
      const theta = i * 2.39996;
      const u = ((i * 0.6180339) % 1) * 2 - 1;
      const r = 680 + (i % 5) * 130;
      const s = Math.sqrt(1 - u * u);
      return {
        pos: { x: r * s * Math.cos(theta), y: r * u * 0.72, z: r * s * Math.sin(theta) },
        size: 0.7 + (i % 3) * 0.45,
        phase: i * 0.75,
      };
    });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const container = containerRef.current;
      const w = container && container.clientWidth > 0 ? container.clientWidth : window.innerWidth;
      const h = container && container.clientHeight > 0 ? container.clientHeight : window.innerHeight;
      sizeRef.current = { w, h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const ro =
      typeof ResizeObserver !== "undefined" && containerRef.current
        ? new ResizeObserver(() => resize())
        : null;
    if (ro && containerRef.current) {
      ro.observe(containerRef.current);
    }

    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now * 0.001;
      const { w, h } = sizeRef.current;
      const cx = w * 0.5;
      const cy = h * 0.5 - 6;
      const cam = camRef.current;
      const isLight = theme === "boardroom";
      const posMap = livePosRef.current;

      if (
        !is2D &&
        autoOrbit &&
        !orbitDragRef.current.active &&
        !nodeDragRef.current.active &&
        !superDragRef.current.active &&
        !connectDragRef.current.active &&
        !reducedMotion
      ) {
        cam.targetYaw += dt * 0.095;
      }
      stepOrbitCamera(cam, 0.11);

      const projPt = (p: Vec3): ProjectedPoint => projectPoint(p, cam, cx, cy, dimension);
      const camZoomScale = cam.fov / Math.max(cam.distance, 120);
      const prominence = computeVisualProminence(camZoomScale, labelMode);

      ctx.clearRect(0, 0, w, h);

      // 1. Subtle multi-hue cosmic starfield
      if (!isLight) {
        const starColors = ["180,218,255", "255,215,150", "160,240,215", "210,225,255"];
        for (let si = 0; si < stars.length; si++) {
          const s = stars[si];
          const p = projPt(s.pos);
          if (!p.visible) continue;
          const twinkle = 0.12 + 0.15 * Math.sin(t * 0.85 + s.phase);
          ctx.fillStyle = `rgba(${starColors[si % starColors.length]}, ${(twinkle * p.fog).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(0.5, s.size * p.scale * 0.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Active focus sets (3-tier: selected/focused, half-lit connected neighbor, dimmed)
      const activeNodeFocus =
        hoveredNodeRef.current || (selection?.kind === "node" ? selection.label : null);
      const activeRelFocus =
        hoveredRelRef.current || (selection?.kind === "rel" ? selection.key : null);
      const activeSuperFocus =
        hoveredSuperRef.current || (selection?.kind === "supertype" ? selection.label : null);

      const superLabelSet = new Set(supertypes.map((s) => s.label));
      const litLabels = new Set<string>();
      const neighborLabels = new Set<string>();
      const litSupers = new Set<string>();
      const neighborSupers = new Set<string>();
      const edgeFocusKind = new Map<string, "direct" | "inherited">();
      const hasFocus = Boolean(activeNodeFocus || activeRelFocus || activeSuperFocus);

      if (activeSuperFocus) {
        litSupers.add(activeSuperFocus);
        const desc = superHierarchy.descendants.get(activeSuperFocus);
        if (desc) desc.forEach((d) => litSupers.add(d));
        const st = supertypes.find((s) => s.label === activeSuperFocus);
        if (st) st.childLabels.forEach((c) => litLabels.add(c));
        for (const se of schemaEdges) {
          const r = se.rel;
          const isDirect = r.sourceLabel === activeSuperFocus || r.targetLabel === activeSuperFocus;
          const isInherited =
            !isDirect && litLabels.has(r.sourceLabel) && litLabels.has(r.targetLabel);
          if (isDirect || isInherited) {
            edgeFocusKind.set(se.key, isDirect ? "direct" : "inherited");
            for (const ep of [r.sourceLabel, r.targetLabel]) {
              if (superLabelSet.has(ep)) {
                if (!litSupers.has(ep)) neighborSupers.add(ep);
              } else if (!litLabels.has(ep)) {
                neighborLabels.add(ep);
              }
            }
          }
        }
      } else if (activeNodeFocus) {
        litLabels.add(activeNodeFocus);
        const nt = nodeTypes.find((n) => n.label === activeNodeFocus);
        if (nt) nt.parentLabels.forEach((p) => litSupers.add(p));
        for (const se of schemaEdges) {
          const r = se.rel;
          const isDirect = r.sourceLabel === activeNodeFocus || r.targetLabel === activeNodeFocus;
          const isInherited =
            !isDirect &&
            (Boolean(r.appliesToSourceSubtypes?.includes(activeNodeFocus)) ||
              Boolean(r.appliesToTargetSubtypes?.includes(activeNodeFocus)));
          if (isDirect || isInherited) {
            edgeFocusKind.set(se.key, isDirect ? "direct" : "inherited");
            for (const ep of [r.sourceLabel, r.targetLabel]) {
              if (ep === activeNodeFocus) continue;
              if (superLabelSet.has(ep)) {
                if (!litSupers.has(ep)) neighborSupers.add(ep);
              } else {
                neighborLabels.add(ep);
              }
            }
          }
        }
      } else if (activeRelFocus) {
        const match = schemaEdges.find((se) => se.key === activeRelFocus);
        if (match) {
          edgeFocusKind.set(match.key, "direct");
          for (const ep of [match.rel.sourceLabel, match.rel.targetLabel]) {
            if (superLabelSet.has(ep)) litSupers.add(ep);
            else litLabels.add(ep);
          }
        }
      }

      const collapsedState =
        hierarchyMode === "venn"
          ? resolveCollapsedSupertypeState(
              supertypes,
              superHierarchy,
              relTypes,
              activeCollapsedSupertypes
            )
          : {
              topCollapsedAncestor: new Map<string, string>(),
              hiddenSupertypes: new Set<string>(),
              visibleCollapsedSupers: new Set<string>(),
              badgeCounts: new Map<string, { subtypeCount: number; edgeCount: number }>(),
            };

      // Compute dynamic bounding spheres/circles bottom-up (deepest nested supertypes first)
      // so outer supertypes cleanly enclose both their direct concrete nodes and nested child supertypes.
      type SuperSphereInfo = {
        st: LabelSupertype;
        depth: number;
        center3D: Vec3;
        radius3D: number;
        proj: ProjectedPoint;
        isaPos3D: Vec3;
        isaProj: ProjectedPoint;
        collapsed: boolean;
      };
      const superHitAnchors: ProjectedSuperAnchor[] = [];
      const computedBoundsByLabel = computeVennBoundingSpheres(
        supertypes,
        superHierarchy,
        directVisualNodes,
        posMap,
        superAnchors,
        hierarchyMode,
        is2D
      );
      const computedSphereByLabel = new Map<string, SuperSphereInfo>();
      for (const [lbl, b] of computedBoundsByLabel.entries()) {
        const isCollapsed = collapsedState.visibleCollapsedSupers.has(lbl);
        computedSphereByLabel.set(lbl, {
          ...b,
          radius3D: isCollapsed ? COLLAPSED_SUPER_RADIUS : b.radius3D,
          proj: projPt(b.center3D),
          isaProj: projPt(b.isaPos3D),
          collapsed: isCollapsed,
        });
      }

      const superSpheres: SuperSphereInfo[] = supertypes
        .map((st) => computedSphereByLabel.get(st.label))
        .filter((s): s is SuperSphereInfo => Boolean(s));

      // 2A. VENN MODE: Translucent 3D Cosmic Nebula / Glass Containment Shells (outermost first, inner on top)
      if (hierarchyMode === "venn") {
        const sortedShells = [...superSpheres]
          .filter((sh) => !collapsedState.hiddenSupertypes.has(sh.st.label))
          .sort((a, b) => a.depth - b.depth || b.proj.zCam - a.proj.zCam);
        let groupCx = 0,
          groupCy = 0,
          visCount = 0;
        for (const s of sortedShells) {
          if (!s.proj.visible || s.depth > 0) continue;
          groupCx += s.proj.sx;
          groupCy += s.proj.sy;
          visCount++;
        }
        if (visCount > 0) {
          groupCx /= visCount;
          groupCy /= visCount;
        }
        for (const sh of sortedShells) {
          if (!sh.proj.visible) continue;
          const { st, depth, center3D, radius3D, proj, collapsed } = sh;
          const screenR = computeVennShellScreenRadius(radius3D, proj.scale, {
            collapsed,
            depth,
            rootSuperMinRadius: prominence.rootSuperMinRadius,
          });
          const isDirect = activeSuperFocus === st.label;
          const isLitSuper = !hasFocus || litSupers.has(st.label);
          const isNeighborSuper = hasFocus && !isLitSuper && neighborSupers.has(st.label);
          const isHot = isLitSuper || isNeighborSuper;
          const isHighlightedSuper = isDirect || (hasFocus && litSupers.has(st.label));
          const superLabelLod = computeSupertypeLabelLod(
            proj.scale,
            labelMode,
            depth,
            isHighlightedSuper
          );
          const headerTextColor = isLight ? "#0f172a" : brightenForDarkCanvas(st.color, 0.36);

          if (collapsed) {
            const counts = collapsedState.badgeCounts.get(st.label) || {
              subtypeCount: st.childLabels.length,
              edgeCount: 0,
            };
            // Compact double-ring collapsed supertype badge
            ctx.save();
            ctx.globalAlpha = isDirect ? 1.0 : isLitSuper ? 0.98 : isNeighborSuper ? 0.8 : 0.25;
            ctx.fillStyle = isLight ? "rgba(248,250,252,0.96)" : "rgba(6,14,32,0.94)";
            ctx.strokeStyle = st.color;
            ctx.lineWidth = isDirect ? 2.6 : 2.0;
            ctx.beginPath();
            ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Inner dashed ring signals collapsed supertype container
            ctx.setLineDash([4, 3]);
            ctx.lineWidth = 1.1;
            ctx.globalAlpha = isDirect ? 0.85 : isHot ? 0.65 : 0.2;
            ctx.beginPath();
            ctx.arc(proj.sx, proj.sy, Math.max(12, screenR - 5), 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);

            // Badge title + counts (WCAG AA contrast)
            if (superLabelLod.visible) {
              const baseBadgeAlpha = isDirect ? 1.0 : isLitSuper ? 1.0 : isNeighborSuper ? 0.88 : 0.3;
              ctx.globalAlpha = baseBadgeAlpha * superLabelLod.opacity;
              const badgeFontSize = Math.max(9.5, Number((12.5 * superLabelLod.fontScale).toFixed(1)));
              ctx.font = `700 ${badgeFontSize}px "Fira Code", monospace`;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillStyle = headerTextColor;
              ctx.fillText(`:${st.label}`, proj.sx, proj.sy - (superLabelLod.compact ? 0 : 8));

              if (!superLabelLod.compact) {
                ctx.font = '600 10px "Fira Code", monospace';
                ctx.fillStyle = isLight ? "#1e293b" : "#dceeff";
                ctx.fillText(
                  `${counts.subtypeCount} sub · ${counts.edgeCount} rel`,
                  proj.sx,
                  proj.sy + 9
                );
              }
            }

            // Crisp `+` expand button at top-right rim of the collapsed badge
            const toggleX = proj.sx + screenR * 0.72;
            const toggleY = proj.sy - screenR * 0.72;
            const toggleR = 9.5;
            ctx.globalAlpha = isDirect ? 1.0 : isLitSuper ? 1.0 : isNeighborSuper ? 0.88 : 0.3;
            ctx.fillStyle = isLight ? "#ffffff" : "#0b1836";
            ctx.strokeStyle = headerTextColor;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(toggleX, toggleY, toggleR, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.font = '700 12px "Fira Code", monospace';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = headerTextColor;
            ctx.fillText("+", toggleX, toggleY + 0.5);
            ctx.restore();

            superHitAnchors.push({
              label: st.label,
              lx: proj.sx,
              ly: proj.sy,
              hitR: Math.max(38, screenR),
              sx: proj.sx,
              sy: proj.sy,
              screenR,
              depth,
              toggleX,
              toggleY,
              toggleR: 12,
              collapsed: true,
              zCam: proj.zCam,
            });
            continue;
          }

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";

          // Soft translucent nebula/glass sphere fill (blends cleanly in Venn intersections & nesting!)
          const baseFillAlpha = isDirect
            ? 0.22
            : isLitSuper
              ? depth > 0
                ? 0.14
                : 0.12
              : isNeighborSuper
                ? 0.08
                : 0.03;
          const fillProminence =
            depth === 0
              ? isDirect
                ? 1
                : prominence.rootSuperFillBoost
              : isHighlightedSuper
                ? 1
                : prominence.nestedSuperFillScale;
          const fillAlpha = baseFillAlpha * fillProminence;
          const grad = ctx.createRadialGradient(
            proj.sx - screenR * 0.22,
            proj.sy - screenR * 0.22,
            screenR * 0.08,
            proj.sx,
            proj.sy,
            screenR
          );
          grad.addColorStop(0, `${st.color}38`);
          grad.addColorStop(0.55, `${st.color}20`);
          grad.addColorStop(0.88, `${st.color}32`);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.globalAlpha = Math.min(1, fillAlpha * 3.8 * proj.fog);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
          ctx.fill();

          // Luminous outer glass rim
          const baseRimAlpha = isDirect
            ? 0.9
            : isLitSuper
              ? (depth > 0 ? 0.62 : 0.5) * proj.fog
              : isNeighborSuper
                ? 0.36 * proj.fog
                : 0.12 * proj.fog;
          const rimProminence =
            depth === 0
              ? isDirect
                ? 1
                : prominence.rootSuperRimBoost
              : isHighlightedSuper
                ? 1
                : prominence.nestedSuperRimScale;
          ctx.globalAlpha = Math.min(0.94, baseRimAlpha * rimProminence);
          ctx.strokeStyle = st.color;
          ctx.lineWidth = isDirect
            ? 2.2
            : depth === 0
              ? 1.3 * prominence.rootSuperRimBoost
              : 1.5 * (isHighlightedSuper ? 1 : Math.max(0.75, prominence.nestedSuperRimScale));
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          // Subtle 3D equatorial meridian ellipse only in 3D mode (2D stays a razor-clean Venn circle)
          if (!is2D) {
            draw3DOrbitalRing(
              ctx,
              cam,
              cx,
              cy,
              center3D,
              radius3D * 0.96,
              0.22,
              0.12,
              st.color,
              (isDirect ? 0.42 : isHot ? 0.18 * proj.fog : 0.04) * rimProminence,
              0.9,
              true
            );
          }

          // Place `:Supertype (abstract)` cleanly on the rim inside a high-contrast pill with `−` collapse toggle
          let headerX = proj.sx;
          let headerY = proj.sy - screenR - (depth > 0 ? 12 : 16);
          if (depth === 0 && visCount >= 2 && is2D) {
            const dx = proj.sx - groupCx;
            const dy = proj.sy - groupCy;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;
            if (uy > 0.15) {
              headerX = proj.sx + ux * screenR * 0.35;
              headerY = proj.sy + screenR + 18;
            } else {
              headerX = proj.sx;
              headerY = proj.sy - screenR - 16;
            }
          }

          if (superLabelLod.visible) {
            ctx.save();
            const baseHdrAlpha = isDirect ? 1.0 : isLitSuper ? 1.0 : isNeighborSuper ? 0.85 : 0.28;
            ctx.globalAlpha = baseHdrAlpha * superLabelLod.opacity;
            const hdrFontSize = Math.max(9.5, Number((12.5 * superLabelLod.fontScale).toFixed(1)));
            ctx.font = `700 ${hdrFontSize}px "Fira Code", monospace`;
            const hdr =
              st.abstract && !superLabelLod.compact ? `:${st.label} (abstract)` : `:${st.label}`;
            const textW = ctx.measureText(hdr).width;
            const toggleR = Math.max(6, 7.5 * superLabelLod.fontScale);
            const toggleAreaW = Math.round(18 * superLabelLod.fontScale);
            const padX = Math.round(18 * superLabelLod.fontScale);
            const pillW = textW + padX + toggleAreaW;
            const pillH = Math.max(17, Math.round(22 * superLabelLod.fontScale));
            if (proj.sx >= 0 && proj.sx <= w) {
              const minHeaderX = pillW * 0.5 + 8;
              const maxHeaderX = w - pillW * 0.5 - 8;
              if (minHeaderX <= maxHeaderX) {
                headerX = Math.max(minHeaderX, Math.min(maxHeaderX, headerX));
              }
            }
            const pillLeft = headerX - pillW * 0.5;
            const pillTop = headerY - pillH * 0.5;
            const toggleX = pillLeft + pillW - Math.max(9.5, 11 * superLabelLod.fontScale);
            const toggleY = headerY;

            // High-contrast WCAG AA pill backdrop
            ctx.fillStyle = isLight ? "rgba(248,250,252,0.95)" : "rgba(5,11,24,0.92)";
            ctx.strokeStyle = isDirect ? "#ffd36b" : st.color;
            ctx.lineWidth = isDirect ? 1.5 : depth === 0 ? 1.2 : 1.0;
            ctx.beginPath();
            ctx.roundRect(pillLeft, pillTop, pillW, pillH, pillH * 0.5);
            ctx.fill();
            ctx.stroke();

            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillStyle = headerTextColor;
            ctx.fillText(hdr, pillLeft + Math.round(9 * superLabelLod.fontScale), headerY + 0.5);

            // Collapse `−` button circle on right side of header pill
            ctx.fillStyle = isLight ? "rgba(15,23,42,0.08)" : "rgba(255,255,255,0.1)";
            ctx.beginPath();
            ctx.arc(toggleX, toggleY, toggleR, 0, Math.PI * 2);
            ctx.fill();
            ctx.font = `700 ${Math.max(9.5, Number((11.5 * superLabelLod.fontScale).toFixed(1)))}px "Fira Code", monospace`;
            ctx.textAlign = "center";
            ctx.fillStyle = isLight ? "#0f172a" : "#eef6ff";
            ctx.fillText("−", toggleX, toggleY + 0.5);
            ctx.restore();

            superHitAnchors.push({
              label: st.label,
              lx: headerX,
              ly: headerY,
              hitR: Math.max(36, Math.ceil(pillW * 0.5) + 4),
              sx: proj.sx,
              sy: proj.sy,
              screenR,
              depth,
              toggleX,
              toggleY,
              toggleR: 11,
              collapsed: false,
              zCam: proj.zCam,
            });
          } else {
            superHitAnchors.push({
              label: st.label,
              lx: headerX,
              ly: headerY,
              hitR: -1,
              sx: proj.sx,
              sy: proj.sy,
              screenR,
              depth,
              collapsed: false,
              zCam: proj.zCam,
            });
          }
        }
      }

      // Pre-project all visible concrete schema node instances (skipping instances inside collapsed supertypes)
      const projMap = new Map<string, ProjectedPoint>();
      const copiesByLabel = new Map<string, Array<{ inst: RenderNodeInstance; pos3D: Vec3; proj: ProjectedPoint }>>();
      const projectedList: Array<{ inst: RenderNodeInstance; proj: ProjectedPoint; radius: number }> = [];
      for (const inst of renderInstances) {
        if (
          hierarchyMode === "venn" &&
          inst.supertypeLabel &&
          collapsedState.topCollapsedAncestor.has(inst.supertypeLabel)
        ) {
          continue;
        }
        const p3 = posMap.get(inst.key) || { x: 0, y: 0, z: 0 };
        const proj = projPt(p3);
        projMap.set(inst.key, proj);
        const list = copiesByLabel.get(inst.nt.label) || [];
        list.push({ inst, pos3D: p3, proj });
        copiesByLabel.set(inst.nt.label, list);
        if (proj.visible) {
          const baseR = 11 + Math.min(4.2, Math.sqrt(Math.max(inst.nt.count, 1)) * 1.35);
          const isNodeHighlighted =
            (selection?.kind === "node" && selection.label === inst.nt.label) ||
            hoveredNodeRef.current === inst.nt.label ||
            (hasFocus && litLabels.has(inst.nt.label));
          const minNodeR = isNodeHighlighted ? 5.5 : prominence.nodeMinRadius;
          projectedList.push({
            inst,
            proj,
            radius: Math.max(minNodeR, baseR * proj.scale * 1.05),
          });
        }
      }

      // Build screen-space exclusion zones (selection halos + visible node captions) for collision-free edge labels
      const nodeExclusions: ScreenNodeExclusion[] = projectedList.map(({ inst, proj, radius }) => {
        const isSelOrHov =
          (selection?.kind === "node" && selection.label === inst.nt.label) ||
          hoveredNodeRef.current === inst.nt.label;
        const isNodeHighlighted = isSelOrHov || (hasFocus && litLabels.has(inst.nt.label));
        const nodeLod = computeNodeLabelLod(proj.scale, labelMode, isNodeHighlighted);
        const haloR = isSelOrHov ? radius * 1.18 + 14 : radius + 9;
        const captionHalfW = nodeLod.title.visible
          ? Math.max(40, inst.nt.label.length * 4.5 * nodeLod.title.fontScale + 16)
          : 0;
        const captionH = nodeLod.meta.visible ? 42 : nodeLod.title.visible ? 24 : 0;
        return {
          sx: proj.sx,
          sy: proj.sy,
          haloR,
          captionMinX: proj.sx - captionHalfW,
          captionMaxX: proj.sx + captionHalfW,
          captionMinY: proj.sy + radius + 4,
          captionMaxY: proj.sy + radius + captionH,
        };
      });

      // 2A-eq. VENN MODE: Subtle dotted `≡` equivalence links connecting duplicated multi-label node copies
      if (hierarchyMode === "venn") {
        for (const [lbl, copies] of copiesByLabel.entries()) {
          if (copies.length < 2) continue;
          const color = labelColorMap.get(lbl) || industryColor;
          const isHot = !hasFocus || activeNodeFocus === lbl || litLabels.has(lbl);
          const isDirect = activeNodeFocus === lbl;
          const isEqHighlighted = isDirect || (hasFocus && litLabels.has(lbl));
          for (let ci = 0; ci < copies.length - 1; ci++) {
            const a = copies[ci];
            const b = copies[ci + 1];
            if (!a.proj.visible || !b.proj.visible) continue;
            const eqAlpha =
              (isDirect ? 0.88 : isHot ? 0.38 : 0.09) *
              (isEqHighlighted ? 1 : prominence.edgeOpacityScale);

            ctx.save();
            ctx.strokeStyle = color;
            ctx.globalAlpha = eqAlpha;
            ctx.lineWidth = (isDirect ? 1.6 : 1.05) * (isEqHighlighted ? 1 : prominence.edgeWidthScale);
            ctx.setLineDash([3, 5]);
            ctx.beginPath();
            for (let s = 0; s <= 14; s++) {
              const pp = projPt(eval3DArc(a.pos3D, b.pos3D, is2D ? 10 : 18, s / 14));
              if (s === 0) ctx.moveTo(pp.sx, pp.sy);
              else ctx.lineTo(pp.sx, pp.sy);
            }
            ctx.stroke();
            ctx.restore();

            // Tiny crisp `≡` equivalence pill badge at midpoint
            const mid = projPt(eval3DArc(a.pos3D, b.pos3D, is2D ? 10 : 18, 0.5));
            if (mid.visible) {
              const eqBadgeLod = computeRelLabelLod(mid.scale, labelMode, isEqHighlighted);
              if (eqBadgeLod.visible) {
                ctx.save();
                ctx.globalAlpha = (isDirect ? 0.96 : isHot ? 0.68 : 0.16) * eqBadgeLod.opacity;
                ctx.fillStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(4,10,24,0.9)";
                ctx.strokeStyle = color;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(mid.sx, mid.sy, 7.5 * eqBadgeLod.fontScale, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.font = `700 ${Math.max(8, Number((9.5 * eqBadgeLod.fontScale).toFixed(1)))}px "Fira Code", monospace`;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillStyle = color;
                ctx.fillText("≡", mid.sx, mid.sy + 0.5);
                ctx.restore();
              }
            }
          }
        }
      }

      // 2B. IS_A MODE: Dashed `:IS_A` inheritance filaments pointing UP to elevated supertype stars
      if (hierarchyMode === "isa") {
        const drawIsaLink = (
          from3D: Vec3,
          to3D: Vec3,
          color: string,
          isIsaHot: boolean,
          isIsaDirect: boolean
        ) => {
          const isIsaHighlighted = isIsaDirect || (hasFocus && isIsaHot);
          const isaAlpha =
            (isIsaDirect ? 0.92 : isIsaHot ? 0.56 : 0.1) *
            (isIsaHighlighted ? 1 : prominence.edgeOpacityScale);
          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = color;
          ctx.globalAlpha = isaAlpha;
          ctx.lineWidth =
            (isIsaDirect ? 1.8 : 1.1) * (isIsaHighlighted ? 1 : prominence.edgeWidthScale);
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          for (let i = 0; i <= 14; i++) {
            const pp = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, i / 14));
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();
          ctx.restore();

          const preArr = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, 0.8));
          const tipArr = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, 0.88));
          if (preArr.visible && tipArr.visible) {
            drawArrowhead(
              ctx,
              preArr.sx,
              preArr.sy,
              tipArr.sx,
              tipArr.sy,
              8 * (isIsaHighlighted ? 1 : prominence.arrowSizeScale),
              color,
              isaAlpha,
              true
            );
          }

          if (isIsaHot) {
            const mid = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, 0.5));
            if (mid.visible) {
              const isaLabelLod = computeRelLabelLod(mid.scale, labelMode, isIsaHighlighted);
              if (isaLabelLod.visible) {
                ctx.save();
                ctx.globalAlpha = Math.min(0.9, isaAlpha + 0.15) * isaLabelLod.opacity;
                ctx.font = `600 ${Math.max(7.5, Number((8.5 * isaLabelLod.fontScale).toFixed(1)))}px "Fira Code", monospace`;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.lineWidth = 2.5;
                ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(2,5,13,0.9)";
                ctx.strokeText(":IS_A", mid.sx, mid.sy);
                ctx.fillStyle = color;
                ctx.fillText(":IS_A", mid.sx, mid.sy);
                ctx.restore();
              }
            }
          }
        };

        const nodeByLabelMap = new Map(nodeTypes.map((n) => [n.label, n]));

        for (const sh of superSpheres) {
          const { st, depth, isaPos3D, isaProj } = sh;
          if (!isaProj.visible) continue;
          const isSuperHot = !hasFocus || litSupers.has(st.label);
          const isSuperDirect = activeSuperFocus === st.label;

          // Supertype-to-supertype IS_A arrows (B -> directParent A)
          for (const parentSuperLbl of superHierarchy.directParents.get(st.label) || []) {
            const parentSh = computedSphereByLabel.get(parentSuperLbl);
            if (!parentSh || !parentSh.isaProj.visible) continue;
            const isLinkDirect =
              activeSuperFocus === st.label || activeSuperFocus === parentSuperLbl;
            const isLinkHot =
              !hasFocus || isLinkDirect || (litSupers.has(st.label) && litSupers.has(parentSuperLbl));
            drawIsaLink(isaPos3D, parentSh.isaPos3D, parentSh.st.color, isLinkHot, isLinkDirect);
          }

          // Concrete node -> direct (most-specific) supertype IS_A arrows
          const directChildSupers = superHierarchy.directChildren.get(st.label) || [];
          for (const childLbl of st.childLabels) {
            const c3 = posMap.get(childLbl);
            const cProj = projMap.get(childLbl);
            if (!c3 || !cProj?.visible) continue;
            const nt = nodeByLabelMap.get(childLbl);
            if (nt && directChildSupers.some((cs) => nt.parentLabels.includes(cs))) {
              // Avoid redundant transitive arrow; child already points to its more specific supertype
              continue;
            }
            const isLinkDirect = isSuperDirect || activeNodeFocus === childLbl;
            const isIsaHot = !hasFocus || isLinkDirect;
            drawIsaLink(c3, isaPos3D, st.color, isIsaHot, isLinkDirect);
          }

          // Render elevated abstract supertype star with outer dashed taxonomic halo
          const starR = Math.max(6.5, 11 * isaProj.scale);
          superHitAnchors.push({
            label: st.label,
            lx: isaProj.sx,
            ly: isaProj.sy,
            hitR: Math.max(20, starR + 12),
            sx: isaProj.sx,
            sy: isaProj.sy,
            screenR: starR + 10,
            depth,
            zCam: isaProj.zCam,
          });

          if (!is2D) {
            draw3DOrbitalRing(
              ctx,
              cam,
              cx,
              cy,
              isaPos3D,
              19,
              0.65,
              t * 0.4,
              st.color,
              isSuperDirect ? 0.92 : isSuperHot ? 0.55 : 0.14,
              1.3,
              true
            );
          } else {
            ctx.save();
            ctx.strokeStyle = st.color;
            ctx.globalAlpha = isSuperDirect ? 0.92 : isSuperHot ? 0.55 : 0.14;
            ctx.lineWidth = 1.2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.arc(isaProj.sx, isaProj.sy, starR + 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          draw3DSphere(
            ctx,
            isaProj.sx,
            isaProj.sy,
            isSuperDirect ? starR * 1.2 : starR,
            st.color,
            isSuperDirect ? 1.0 : isSuperHot ? 0.95 : 0.22,
            isLight,
            isSuperDirect ? 1.65 : 1.3,
            isSuperDirect
          );

          const isaSuperLod = computeSupertypeLabelLod(
            isaProj.scale,
            labelMode,
            depth,
            isSuperDirect || (hasFocus && litSupers.has(st.label))
          );
          if (isaSuperLod.visible) {
            ctx.save();
            ctx.globalAlpha = (isSuperDirect ? 1.0 : isSuperHot ? 0.96 : 0.24) * isaSuperLod.opacity;
            const isaFontSize = Math.max(9, Number((11 * isaSuperLod.fontScale).toFixed(1)));
            ctx.font = `700 ${isaFontSize}px "Fira Code", monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.lineWidth = 3;
            ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(2,5,13,0.92)";
            ctx.strokeText(`:${st.label}`, isaProj.sx, isaProj.sy - starR - 8);
            ctx.fillStyle = st.color;
            ctx.fillText(`:${st.label}`, isaProj.sx, isaProj.sy - starR - 8);

            if (!isaSuperLod.compact) {
              const badge = st.abstract ? "«abstract»" : "«concrete»";
              ctx.font = '500 8.5px "Fira Code", monospace';
              ctx.strokeText(badge, isaProj.sx, isaProj.sy - starR - 21);
              ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
              ctx.fillText(badge, isaProj.sx, isaProj.sy - starR - 21);
            }
            ctx.restore();
          }
        }
      }

      projectedSupersRef.current = superHitAnchors;

      // Lookup supertype 3D spheres by label so supertype-declared relationships (e.g. (:WorkflowStep)-[:PRECEDES]->(:WorkflowStep))
      // anchor cleanly onto the Venn shell rim in Venn mode or onto the abstract star in IS_A mode!
      const superSphereByLabel = new Map(superSpheres.map((sh) => [sh.st.label, sh]));
      const superClusterCentroid3D: Vec3 =
        superSpheres.length > 0
          ? {
              x: superSpheres.reduce((acc, sh) => acc + sh.center3D.x, 0) / superSpheres.length,
              y: superSpheres.reduce((acc, sh) => acc + sh.center3D.y, 0) / superSpheres.length,
              z: is2D
                ? 0
                : superSpheres.reduce((acc, sh) => acc + sh.center3D.z, 0) / superSpheres.length,
            }
          : { x: 0, y: 0, z: 0 };
      const effectiveVennRadius = (sh: (typeof superSpheres)[number]): number =>
        computeEffectiveVennWorldRadius(sh.radius3D, sh.proj.scale, {
          is2D,
          collapsed: sh.collapsed,
          depth: sh.depth,
          rootSuperMinRadius: prominence.rootSuperMinRadius,
        });

      const pickCopyClosestToSuper = (
        copies: Array<{ inst: RenderNodeInstance; pos3D: Vec3; proj: ProjectedPoint }>,
        superMatch: (typeof superSpheres)[number]
      ): Vec3 | undefined => {
        if (copies.length === 0) return undefined;
        const insideCopy = copies.find((c) => c.inst.supertypeLabel === superMatch.st.label);
        if (insideCopy) return insideCopy.pos3D;
        const ref = hierarchyMode === "isa" ? superMatch.isaPos3D : superMatch.center3D;
        let best = copies[0];
        let bestD = Infinity;
        for (const c of copies) {
          const d = Math.hypot(
            c.pos3D.x - ref.x,
            c.pos3D.y - ref.y,
            is2D ? 0 : c.pos3D.z - ref.z
          );
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        return best.pos3D;
      };

      const nodeByLabelMap = new Map(nodeTypes.map((n) => [n.label, n]));
      const resolveCollapsedSuperForEndpoint = (label: string): SuperSphereInfo | undefined => {
        if (hierarchyMode !== "venn") return undefined;
        const directCollapsed = collapsedState.topCollapsedAncestor.get(label);
        if (directCollapsed) return superSphereByLabel.get(directCollapsed);
        if ((copiesByLabel.get(label)?.length ?? 0) === 0) {
          const nt = nodeByLabelMap.get(label);
          if (nt) {
            for (const p of nt.parentLabels) {
              const badge = collapsedState.topCollapsedAncestor.get(p);
              if (badge) return superSphereByLabel.get(badge);
            }
          }
        }
        return undefined;
      };

      const drawEdgeLabelPill = (
        text: string,
        lx: number,
        ly: number,
        alpha: number,
        selected: boolean,
        inherited: boolean,
        fontScale = 1
      ) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        const relFontSize = Math.max(8.5, Number((11 * fontScale).toFixed(1)));
        ctx.font = `${selected ? 700 : 600} ${relFontSize}px "Fira Code", monospace`;
        const textW = ctx.measureText(text).width;
        const pillW = textW + Math.round(14 * fontScale);
        const pillH = Math.max(15, Math.round(19 * fontScale));
        ctx.fillStyle = isLight ? "rgba(248,250,252,0.95)" : "rgba(5,11,24,0.92)";
        ctx.strokeStyle = selected
          ? "#ffd36b"
          : inherited
            ? isLight
              ? "rgba(71,85,105,0.55)"
              : "rgba(148,210,255,0.38)"
            : isLight
              ? "rgba(15,23,42,0.28)"
              : "rgba(148,210,255,0.52)";
        ctx.lineWidth = selected ? 1.4 : 1.0;
        if (inherited && !selected) ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.roundRect(lx - pillW * 0.5, ly - pillH * 0.5, pillW, pillH, pillH * 0.5);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = selected ? "#ffe082" : isLight ? "#0f172a" : "#f2f8ff";
        ctx.fillText(text, lx, ly + 0.5);
        ctx.restore();
      };

      // 3. Draw Domain Directed Relationship Filaments + Static Arrowheads + WCAG AA Labels
      const relHitAnchors: Array<{ key: string; lx: number; ly: number }> = [];
      const placedEdgeLabels: PlacedLabelRect[] = [];

      for (const se of schemaEdges) {
        const { rel, key, pairIndex, pairTotal } = se;
        const collapsedSrc = resolveCollapsedSuperForEndpoint(rel.sourceLabel);
        const collapsedTgt = resolveCollapsedSuperForEndpoint(rel.targetLabel);
        const superSrc = collapsedSrc ?? superSphereByLabel.get(rel.sourceLabel);
        const superTgt = collapsedTgt ?? superSphereByLabel.get(rel.targetLabel);

        // Hide strictly-internal edges encapsulated inside a single collapsed badge (keep explicit supertype self-loops)
        if (
          collapsedSrc &&
          collapsedTgt &&
          collapsedSrc.st.label === collapsedTgt.st.label &&
          !(rel.sourceLabel === collapsedSrc.st.label && rel.targetLabel === collapsedTgt.st.label)
        ) {
          continue;
        }

        const effectiveSelfLoop =
          se.isSelfLoop ||
          Boolean(collapsedSrc && collapsedTgt && collapsedSrc.st.label === collapsedTgt.st.label);

        let srcEndpoint: SchemaEndpoint | undefined = superSrc
          ? hierarchyMode === "venn"
            ? {
                kind: "supertype",
                container: {
                  center: superSrc.center3D,
                  radius: effectiveVennRadius(superSrc),
                },
              }
            : { kind: "node", pos: superSrc.isaPos3D }
          : undefined;
        let tgtEndpoint: SchemaEndpoint | undefined = superTgt
          ? hierarchyMode === "venn"
            ? {
                kind: "supertype",
                container: {
                  center: superTgt.center3D,
                  radius: effectiveVennRadius(superTgt),
                },
              }
            : { kind: "node", pos: superTgt.isaPos3D }
          : undefined;

        let sharedSuperContainer: SuperSphereInfo | undefined;

        if (!srcEndpoint || !tgtEndpoint) {
          const srcCopies = copiesByLabel.get(rel.sourceLabel) || [];
          const tgtCopies = copiesByLabel.get(rel.targetLabel) || [];
          if (!srcEndpoint && !tgtEndpoint && srcCopies.length > 0 && tgtCopies.length > 0) {
            // Route once between the best pair of copies (preferring copies inside the SAME supertype container!)
            let bestS = srcCopies[0];
            let bestT = tgtCopies[0];
            let bestScore = Infinity;
            for (const sc of srcCopies) {
              for (const tc of tgtCopies) {
                const d = Math.hypot(
                  sc.pos3D.x - tc.pos3D.x,
                  sc.pos3D.y - tc.pos3D.y,
                  sc.pos3D.z - tc.pos3D.z
                );
                const sameZone =
                  sc.inst.supertypeLabel &&
                  sc.inst.supertypeLabel === tc.inst.supertypeLabel;
                const score = sameZone ? d * 0.45 : d;
                if (score < bestScore) {
                  bestScore = score;
                  bestS = sc;
                  bestT = tc;
                }
              }
            }
            srcEndpoint = { kind: "node", pos: bestS.pos3D };
            tgtEndpoint = { kind: "node", pos: bestT.pos3D };
            if (
              hierarchyMode === "venn" &&
              bestS.inst.supertypeLabel &&
              bestS.inst.supertypeLabel === bestT.inst.supertypeLabel
            ) {
              sharedSuperContainer = superSphereByLabel.get(bestS.inst.supertypeLabel);
            }
          } else {
            if (!srcEndpoint && srcCopies.length > 0) {
              const pos = superTgt ? pickCopyClosestToSuper(srcCopies, superTgt) : srcCopies[0].pos3D;
              if (pos) srcEndpoint = { kind: "node", pos };
            }
            if (!tgtEndpoint && tgtCopies.length > 0) {
              const pos = superSrc ? pickCopyClosestToSuper(tgtCopies, superSrc) : tgtCopies[0].pos3D;
              if (pos) tgtEndpoint = { kind: "node", pos };
            }
          }
        }

        if (!srcEndpoint || !tgtEndpoint) continue;

        const resolvedEdge = effectiveSelfLoop
          ? null
          : resolveSchemaEdgeEndpoints(srcEndpoint, tgtEndpoint, {
              is2D,
              pairIndex,
              pairTotal,
              flipCanonical: rel.sourceLabel > rel.targetLabel,
            });
        const p3S: Vec3 = resolvedEdge
          ? resolvedEdge.start
          : srcEndpoint.kind === "supertype"
            ? srcEndpoint.container.center
            : srcEndpoint.pos;
        const p3T: Vec3 = resolvedEdge
          ? resolvedEdge.end
          : tgtEndpoint.kind === "supertype"
            ? tgtEndpoint.container.center
            : tgtEndpoint.pos;

        const prS = projPt(p3S);
        const prT = projPt(p3T);
        if (!prS.visible || !prT.visible) continue;

        const srcColor = superSrc?.st.color || labelColorMap.get(rel.sourceLabel) || industryColor;
        const tgtColor = superTgt?.st.color || labelColorMap.get(rel.targetLabel) || industryColor;

        const focusKind = edgeFocusKind.get(key);
        const isEdgeHot = !hasFocus || Boolean(focusKind);
        const isEdgeInherited = hasFocus && focusKind === "inherited";
        const isDirectlySelected = activeRelFocus === key;
        const isSuperEdge = Boolean(superSrc || superTgt);
        const isEdgeHighlighted = isDirectlySelected || (hasFocus && focusKind === "direct");
        const edgeScale = (prS.scale + prT.scale) * 0.5;
        const relLod = computeRelLabelLod(edgeScale, labelMode, isEdgeHighlighted);
        const edgeProminenceAlpha = isEdgeHighlighted
          ? 1
          : isSuperEdge
            ? prominence.superEdgeOpacityScale
            : prominence.edgeOpacityScale;
        const edgeWidthMul = isEdgeHighlighted ? 1 : prominence.edgeWidthScale;
        const arrowSizeMul = isEdgeHighlighted ? 1 : prominence.arrowSizeScale;
        const allowSparks = isEdgeHighlighted || prominence.showEdgeSparks;
        const avgFog = (prS.fog + prT.fog) * 0.5;
        const baseEdgeAlpha = isDirectlySelected
          ? 1.0
          : !hasFocus
            ? 0.88 * avgFog
            : focusKind === "direct"
              ? 0.96 * avgFog
              : focusKind === "inherited"
                ? 0.68 * avgFog
                : 0.14 * avgFog;
        const edgeAlpha = baseEdgeAlpha * edgeProminenceAlpha;
        const relDisplay = rel.cardinality ? `:${rel.type} [${rel.cardinality}]` : `:${rel.type}`;

        if (effectiveSelfLoop) {
          // Sleek, generous circular arc self-loop anchored symmetrically on the node or supertype perimeter
          const isVennSuper = Boolean(superSrc && hierarchyMode === "venn");
          const isIsaSuper = Boolean(superSrc && hierarchyMode === "isa");
          const anchorCenter: Vec3 = isVennSuper
            ? superSrc!.center3D
            : isIsaSuper
              ? superSrc!.isaPos3D
              : p3S;
          const anchorRadius = isVennSuper
            ? effectiveVennRadius(superSrc!)
            : isIsaSuper
              ? 18
              : 16;

          // Compute clean outward unit normal N and orthonormal tangent T
          let nx = 0;
          let ny = -1;
          let nz = 0;
          let tx = 1;
          let ty = 0;
          let tz = 0;

          if (is2D) {
            let fanAngle = -Math.PI / 2;
            if (isVennSuper) {
              const baseAngle = computeVennSelfLoopAngle2D(
                anchorCenter,
                superClusterCentroid3D,
                superSpheres.length
              );
              fanAngle = baseAngle + (pairIndex - (pairTotal - 1) / 2) * 0.58;
            } else if (isIsaSuper) {
              const baseAngle = anchorCenter.x <= 0 ? -Math.PI * 0.82 : -Math.PI * 0.18;
              fanAngle = baseAngle + (pairIndex - (pairTotal - 1) / 2) * 0.58;
            } else {
              // Concrete node self-loop: orient cleanly away from the bottom `:Label` + `N props` caption
              const hostCopy = (copiesByLabel.get(rel.sourceLabel) || [])[0];
              const hostSuper =
                hierarchyMode === "venn" && hostCopy?.inst.supertypeLabel
                  ? superSphereByLabel.get(hostCopy.inst.supertypeLabel)
                  : undefined;
              const hostContainer: SuperContainerBounds | undefined = hostSuper
                ? { center: hostSuper.center3D, radius: effectiveVennRadius(hostSuper) }
                : undefined;
              fanAngle = computeConcreteSelfLoopAngle2D(
                anchorCenter,
                hostContainer,
                pairIndex,
                pairTotal
              );
            }
            nx = Math.cos(fanAngle);
            ny = Math.sin(fanAngle);
            nz = 0;
            tx = -ny;
            ty = nx;
            tz = 0;
          } else {
            const radLen = Math.hypot(anchorCenter.x, anchorCenter.z);
            const rx = radLen > 1 ? anchorCenter.x / radLen : 0.7;
            const rz = radLen > 1 ? anchorCenter.z / radLen : 0.7;
            const tilt = (pairIndex - (pairTotal - 1) / 2) * 0.52 + (isVennSuper ? 0.45 : 0);
            const cosT = Math.cos(tilt);
            const sinT = Math.sin(tilt);
            const rawNx = rx * 0.55 * cosT - rz * 0.55 * sinT;
            const rawNy = -0.83;
            const rawNz = rx * 0.55 * sinT + rz * 0.55 * cosT;
            const nLen = Math.hypot(rawNx, rawNy, rawNz) || 1;
            nx = rawNx / nLen;
            ny = rawNy / nLen;
            nz = rawNz / nLen;
            const rawTx = -nz;
            const rawTy = 0;
            const rawTz = nx;
            const tLen = Math.hypot(rawTx, rawTy, rawTz) || 1;
            tx = rawTx / tLen;
            ty = rawTy / tLen;
            tz = rawTz / tLen;
          }

          const halfAlpha = isVennSuper ? 0.31 : 0.66;
          const halfChord = anchorRadius * Math.sin(halfAlpha);
          const loopRadius = isVennSuper
            ? Math.max(36, halfChord * 1.24) + pairIndex * 18
            : 27 + pairIndex * 14;
          const b = Math.sqrt(Math.max(4, loopRadius * loopRadius - halfChord * halfChord));
          const centerDist = anchorRadius * Math.cos(halfAlpha) + b;
          const loopCenter: Vec3 = {
            x: anchorCenter.x + nx * centerDist,
            y: anchorCenter.y + ny * centerDist,
            z: anchorCenter.z + nz * centerDist,
          };

          const phiEdge = Math.atan2(halfChord, b);
          const sweepHalf = Math.PI - phiEdge;
          const evalLoop = (u: number): Vec3 => {
            const phi = -sweepHalf + u * (2 * sweepHalf);
            const c = Math.cos(phi);
            const s = Math.sin(phi);
            return {
              x: loopCenter.x + loopRadius * (c * nx + s * tx),
              y: loopCenter.y + loopRadius * (c * ny + s * ty),
              z: loopCenter.z + loopRadius * (c * nz + s * tz),
            };
          };

          const steps = 36;
          const loopPts: ProjectedPoint[] = [];
          for (let i = 0; i <= steps; i++) {
            loopPts.push(projPt(evalLoop(i / steps)));
          }

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";

          if (isDirectlySelected && !isLight) {
            ctx.globalAlpha = 0.35;
            ctx.strokeStyle = "#ffd36b";
            ctx.lineWidth = 5.5;
            ctx.beginPath();
            loopPts.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
              else ctx.lineTo(pt.sx, pt.sy);
            });
            ctx.stroke();
          }

          ctx.strokeStyle = isDirectlySelected ? "#ffd36b" : srcColor;
          ctx.globalAlpha = edgeAlpha;
          ctx.lineWidth =
            (isDirectlySelected
              ? 2.5
              : isEdgeInherited
                ? 1.4
                : isEdgeHot
                  ? 1.85
                  : 0.85) * edgeWidthMul;
          if (isEdgeInherited) ctx.setLineDash([7, 5]);
          ctx.beginPath();
          loopPts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
            else ctx.lineTo(pt.sx, pt.sy);
          });
          ctx.stroke();
          ctx.setLineDash([]);

          if (isEdgeHot && !reducedMotion && allowSparks) {
            const sparkU = (t * 0.45 + pairIndex * 0.27) % 1;
            const sp = projPt(evalLoop(sparkU));
            if (sp.visible) {
              ctx.globalAlpha = isDirectlySelected ? 0.98 : isEdgeInherited ? 0.62 : 0.82 * avgFog;
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();

          // Always draw static directional arrowhead tangent at the return perimeter entry point
          const preTip = projPt(evalLoop(0.92));
          const tip = projPt(evalLoop(0.99));
          if (preTip.visible && tip.visible) {
            drawArrowhead(
              ctx,
              preTip.sx,
              preTip.sy,
              tip.sx,
              tip.sy,
              (isDirectlySelected ? 9.5 : 8) * arrowSizeMul,
              isDirectlySelected ? "#ffd36b" : isLight ? "#0284c7" : brightenForDarkCanvas(srcColor, 0.35),
              Math.min(1, edgeAlpha + 0.08 * edgeProminenceAlpha)
            );
          }

          // Place `:RELATIONSHIP` cleanly outside the outer apex, avoiding node halos and captions
          const apexPt = projPt(evalLoop(0.5));
          const centerProj = projPt(loopCenter);
          if (apexPt.visible) {
            let outDx = apexPt.sx - centerProj.sx;
            let outDy = apexPt.sy - centerProj.sy;
            const outLen = Math.hypot(outDx, outDy);
            if (outLen > 0.5) {
              outDx /= outLen;
              outDy /= outLen;
            } else {
              outDx = 0;
              outDy = -1;
            }
            const rawLx = apexPt.sx + outDx * 16;
            const rawLy = apexPt.sy + outDy * 16;
            if (relLod.visible) {
              ctx.save();
              const relFontSize = Math.max(8.5, Number((11 * relLod.fontScale).toFixed(1)));
              ctx.font = `${isDirectlySelected ? 700 : 600} ${relFontSize}px "Fira Code", monospace`;
              const halfW = ctx.measureText(relDisplay).width * 0.5 + 8 * relLod.fontScale;
              ctx.restore();
              const halfH = Math.max(8, Math.round(10 * relLod.fontScale));
              const safePos = is2D
                ? resolveEdgeLabelPosition2D(
                    rawLx,
                    rawLy,
                    outDx,
                    outDy,
                    halfW,
                    halfH,
                    nodeExclusions,
                    undefined,
                    placedEdgeLabels
                  )
                : { x: rawLx, y: rawLy };
              placedEdgeLabels.push({
                minX: safePos.x - halfW,
                maxX: safePos.x + halfW,
                minY: safePos.y - halfH,
                maxY: safePos.y + halfH,
              });
              relHitAnchors.push({ key, lx: safePos.x, ly: safePos.y });
              const baseRelAlpha = isDirectlySelected
                ? 1.0
                : isEdgeHot
                  ? isEdgeInherited
                    ? 0.88
                    : 0.98
                  : 0.24;
              drawEdgeLabelPill(
                relDisplay,
                safePos.x,
                safePos.y,
                baseRelAlpha * relLod.opacity,
                isDirectlySelected,
                isEdgeInherited,
                relLod.fontScale
              );
            } else {
              relHitAnchors.push({ key, lx: rawLx, ly: rawLy });
            }
          }
          continue;
        }

        // Directed curved 3D filament between distinct node labels
        const edgeLen = Math.hypot(
          p3T.x - p3S.x,
          p3T.y - p3S.y,
          is2D ? 0 : p3T.z - p3S.z
        );
        const archNormal = resolvedEdge!.archNormal;
        const rawArchH =
          pairTotal === 1
            ? Math.min(26, Math.max(10, edgeLen * 0.14))
            : (pairIndex - (pairTotal - 1) / 2) * Math.min(44, Math.max(24, edgeLen * 0.24));

        // Keep internal edges (interior node <-> own supertype rim, or two nodes in same supertype) cleanly inside their enclosing circle
        let enclosingSuper: SuperSphereInfo | undefined = sharedSuperContainer;
        if (hierarchyMode === "venn" && resolvedEdge!.isInternalToSupertype) {
          if (superSrc && !superTgt) enclosingSuper = superSrc;
          else if (superTgt && !superSrc) enclosingSuper = superTgt;
          else if (superSrc && superTgt) {
            enclosingSuper =
              effectiveVennRadius(superSrc) >= effectiveVennRadius(superTgt)
                ? superSrc
                : superTgt;
          }
        }
        const archH =
          enclosingSuper && hierarchyMode === "venn"
            ? clampArcHeightInsideContainer(
                p3S,
                p3T,
                archNormal,
                resolvedEdge!.isInternalToSupertype && pairTotal === 1 ? 0 : rawArchH,
                {
                  center: enclosingSuper.center3D,
                  radius: effectiveVennRadius(enclosingSuper),
                },
                is2D,
                8
              )
            : rawArchH;

        ctx.save();
        if (!isLight) ctx.globalCompositeOperation = "lighter";
        const grad = ctx.createLinearGradient(prS.sx, prS.sy, prT.sx, prT.sy);
        if (isDirectlySelected) {
          grad.addColorStop(0, "#ffffff");
          grad.addColorStop(0.5, "#ffd36b");
          grad.addColorStop(1, "#ffffff");
        } else {
          grad.addColorStop(0, srcColor);
          grad.addColorStop(0.5, isLight ? "#475569" : "#d6f0ff");
          grad.addColorStop(1, tgtColor);
        }

        if (isDirectlySelected && !isLight) {
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = "#ffd36b";
          ctx.lineWidth = 5.5;
          ctx.beginPath();
          for (let i = 0; i <= 18; i++) {
            const pp = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, i / 18));
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();
        }

        ctx.globalAlpha = edgeAlpha;
        ctx.strokeStyle = grad;
        ctx.lineWidth =
          (isDirectlySelected
            ? 2.5
            : isEdgeInherited
              ? 1.4
              : isEdgeHot
                ? 1.85
                : 0.85) * edgeWidthMul;
        if (isEdgeInherited) ctx.setLineDash([7, 5]);
        ctx.beginPath();
        for (let i = 0; i <= 18; i++) {
          const pp = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, i / 18));
          if (i === 0) ctx.moveTo(pp.sx, pp.sy);
          else ctx.lineTo(pp.sx, pp.sy);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (isEdgeHot && !reducedMotion && allowSparks) {
          const sparkU = (t * 0.42 + pairIndex * 0.31) % 1;
          const sp = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, sparkU));
          if (sp.visible) {
            ctx.globalAlpha = isDirectlySelected ? 0.98 : isEdgeInherited ? 0.6 : 0.78 * avgFog;
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();

        // Always draw static directional arrowhead (legible in static PNG exports & under prefers-reduced-motion)
        const { preT, tipT } = computeArrowheadT(edgeLen, resolvedEdge!.endOnBoundary);
        const preArr = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, preT));
        const arrTip = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, tipT));
        if (preArr.visible && arrTip.visible) {
          drawArrowhead(
            ctx,
            preArr.sx,
            preArr.sy,
            arrTip.sx,
            arrTip.sy,
            (isDirectlySelected ? 9.5 : 8) * arrowSizeMul,
            isDirectlySelected ? "#ffd36b" : isLight ? "#0284c7" : "#d6f0ff",
            Math.min(1, edgeAlpha + 0.08 * edgeProminenceAlpha)
          );
        }

        const labelT = resolvedEdge!.isInternalToSupertype
          ? resolvedEdge!.endOnBoundary
            ? 0.58
            : 0.42
          : 0.5;
        const midPt = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, labelT));
        if (midPt.visible) {
          if (relLod.visible) {
            ctx.save();
            const relFontSize = Math.max(8.5, Number((11 * relLod.fontScale).toFixed(1)));
            ctx.font = `${isDirectlySelected ? 700 : 600} ${relFontSize}px "Fira Code", monospace`;
            const halfW = ctx.measureText(relDisplay).width * 0.5 + 8 * relLod.fontScale;
            ctx.restore();
            const halfH = Math.max(8, Math.round(10 * relLod.fontScale));
            const segDx = prT.sx - prS.sx;
            const segDy = prT.sy - prS.sy;
            const segLen = Math.hypot(segDx, segDy) || 1;
            const screenPerpX = segDy / segLen;
            const screenPerpY = -segDx / segLen;
            const enclosingScreenCircle: ScreenContainerCircle | undefined =
              enclosingSuper && enclosingSuper.proj.visible
                ? {
                    sx: enclosingSuper.proj.sx,
                    sy: enclosingSuper.proj.sy,
                    screenR: computeVennShellScreenRadius(
                      enclosingSuper.radius3D,
                      enclosingSuper.proj.scale,
                      {
                        collapsed: enclosingSuper.collapsed,
                        depth: enclosingSuper.depth,
                        rootSuperMinRadius: prominence.rootSuperMinRadius,
                      }
                    ),
                  }
                : undefined;
            const safePos = is2D
              ? resolveEdgeLabelPosition2D(
                  midPt.sx,
                  midPt.sy,
                  screenPerpX,
                  screenPerpY,
                  halfW,
                  halfH,
                  nodeExclusions,
                  enclosingScreenCircle,
                  placedEdgeLabels
                )
              : { x: midPt.sx, y: midPt.sy - 8 };
            placedEdgeLabels.push({
              minX: safePos.x - halfW,
              maxX: safePos.x + halfW,
              minY: safePos.y - halfH,
              maxY: safePos.y + halfH,
            });
            relHitAnchors.push({ key, lx: safePos.x, ly: safePos.y });
            const baseRelAlpha = isDirectlySelected
              ? 1.0
              : isEdgeHot
                ? isEdgeInherited
                  ? 0.88
                  : 0.98
                : 0.24;
            drawEdgeLabelPill(
              relDisplay,
              safePos.x,
              safePos.y,
              baseRelAlpha * relLod.opacity,
              isDirectlySelected,
              isEdgeInherited,
              relLod.fontScale
            );
          } else {
            relHitAnchors.push({ key, lx: midPt.sx, ly: midPt.sy });
          }
        }
      }

      projectedRelsRef.current = relHitAnchors;

      // 4. Painter's Algorithm Depth Sort & Additive Starlight Node Label Orbs (3-tier focus: selected / half-lit neighbor / dimmed)
      projectedList.sort((a, b) => b.proj.zCam - a.proj.zCam);
      projectedNodesRef.current = projectedList;

      for (const item of projectedList) {
        const { inst, proj, radius } = item;
        const { nt, isDuplicate } = inst;
        const color = labelColorMap.get(nt.label) || industryColor;
        const isSelected = selection?.kind === "node" && selection.label === nt.label;
        const isHover = hoveredNodeRef.current === nt.label;
        const isDragged = nodeDragRef.current.active && nodeDragRef.current.key === inst.key;
        const isPrimaryLit = !hasFocus || litLabels.has(nt.label);
        const isHalfLitNeighbor = hasFocus && !isPrimaryLit && neighborLabels.has(nt.label);
        const isNodeHighlighted = isSelected || isHover || (hasFocus && litLabels.has(nt.label));
        const isUnusedInFull = scope === "full" && !nt.usedInDemo;
        const baseAlpha =
          isSelected || isHover
            ? 1.0
            : isPrimaryLit
              ? Math.min(1, proj.fog + 0.16)
              : isHalfLitNeighbor
                ? 0.78 * Math.min(1, proj.fog + 0.15)
                : 0.18 * proj.fog;
        const alpha =
          (isUnusedInFull && !isSelected && !isHover ? baseAlpha * 0.42 : baseAlpha) *
          (isNodeHighlighted ? 1 : prominence.nodeOpacityScale);
        const baseGlow =
          isSelected || isHover || isDragged
            ? 1.6
            : isHalfLitNeighbor
              ? 1.05
              : isUnusedInFull
                ? 0.85
                : 1.18;

        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          isSelected || isHover ? radius * 1.18 : isUnusedInFull ? radius * 0.86 : radius,
          color,
          alpha,
          isLight,
          baseGlow * (isNodeHighlighted ? 1 : prominence.nodeGlowScale),
          isSelected || isHover || isDragged
        );

        // Subtle crisp ring on half-lit neighbor nodes to visually anchor the intermediate highlight tier
        if (isHalfLitNeighbor && !isSelected && !isHover) {
          ctx.save();
          ctx.globalAlpha = 0.65;
          ctx.strokeStyle = isLight ? color : brightenForDarkCanvas(color, 0.35);
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, radius + 3.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Subtle dashed outer ring on duplicated multi-label instances so it's unmistakable they're linked copies
        if (isDuplicate && hierarchyMode === "venn") {
          ctx.save();
          ctx.globalAlpha = isSelected || isHover ? 0.9 : alpha * 0.6;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.15;
          ctx.setLineDash([2.5, 3]);
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, radius + 5.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        const nodeLod = computeNodeLabelLod(proj.scale, labelMode, isNodeHighlighted);
        if (nodeLod.title.visible || nodeLod.meta.visible) {
          ctx.save();
          const labelBaseAlpha =
            isSelected || isHover
              ? 1.0
              : isPrimaryLit
                ? Math.min(1.0, proj.fog + 0.22)
                : isHalfLitNeighbor
                  ? 0.9
                  : 0.22;
          const effectiveLabelAlpha =
            isUnusedInFull && !isSelected && !isHover ? labelBaseAlpha * 0.5 : labelBaseAlpha;
          const baseFontSize = Math.max(
            12,
            Math.round(13 * Math.min(1.16, Math.max(0.92, proj.scale * 1.05)))
          );
          const fontSize = Math.max(9, Math.round(baseFontSize * nodeLod.title.fontScale));
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          const ly = proj.sy + radius + 8;
          ctx.lineJoin = "round";
          ctx.strokeStyle = isLight ? "rgba(248,250,252,0.95)" : "rgba(2,5,13,0.94)";

          if (nodeLod.title.visible) {
            ctx.globalAlpha = effectiveLabelAlpha * nodeLod.title.opacity;
            ctx.font = `700 ${fontSize}px "Public Sans", sans-serif`;
            ctx.lineWidth = 3.5;
            const titleText =
              isDuplicate && hierarchyMode === "venn" ? `:${nt.label} ≡` : `:${nt.label}`;
            ctx.strokeText(titleText, proj.sx, ly);
            ctx.fillStyle = isLight ? "#0b162e" : "#ffffff";
            ctx.fillText(titleText, proj.sx, ly);
          }

          if (nodeLod.meta.visible) {
            ctx.globalAlpha = effectiveLabelAlpha * nodeLod.meta.opacity;
            const metaFontSize = Math.max(8.5, Number((11 * nodeLod.meta.fontScale).toFixed(1)));
            ctx.font = `600 ${metaFontSize}px "Fira Code", monospace`;
            const meta = isUnusedInFull
              ? nt.parentLabels.length > 0
                ? `unused · ${nt.parentLabels.map((p) => `:${p}`).join(" & ")}`
                : `unused · 0 nodes`
              : isDuplicate && hierarchyMode === "venn"
                ? `${nt.parentLabels.map((p) => `:${p}`).join(" ∩ ")}`
                : nt.count > 0
                  ? `${nt.properties.length} props · ${nt.count} nodes`
                  : `${nt.properties.length} props`;
            ctx.lineWidth = 3.2;
            ctx.strokeText(meta, proj.sx, ly + fontSize + 4);
            ctx.fillStyle = isUnusedInFull
              ? "rgba(186, 208, 232, 0.88)"
              : isLight
                ? "#1e293b"
                : brightenForDarkCanvas(color, 0.48);
            ctx.fillText(meta, proj.sx, ly + fontSize + 4);
          }
          ctx.restore();
        }
      }

      // 5. Visual editor overlays: live drag-to-connect preview & supertype drop target
      const cd = connectDragRef.current;
      if (editable && cd.active && cd.sourceLabel) {
        const tgt = cd.target;
        const isSelf = Boolean(tgt && tgt.label === cd.sourceLabel);
        const showSelf = isSelf && cd.moved;
        const showDistinctTarget = Boolean(tgt && !isSelf);

        let endX = cd.curX;
        let endY = cd.curY;
        if (showDistinctTarget && tgt) {
          if (tgt.kind === "supertype" && hierarchyMode === "venn") {
            const dx = cd.startX - tgt.ringX;
            const dy = cd.startY - tgt.ringY;
            const dist = Math.hypot(dx, dy);
            if (dist > tgt.ringR) {
              endX = tgt.ringX + (dx / dist) * tgt.ringR;
              endY = tgt.ringY + (dy / dist) * tgt.ringR;
            } else {
              endX = cd.curX;
              endY = cd.curY;
            }
          } else {
            endX = tgt.x;
            endY = tgt.y;
          }
        }

        ctx.save();
        ctx.strokeStyle = showSelf ? "#ffd36b" : "#5dd8ff";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        if (showSelf) {
          const loopX = tgt ? tgt.ringX : cd.startX;
          const loopY = tgt ? tgt.ringY - tgt.ringR : cd.startY;
          ctx.arc(loopX, loopY - 22, 20, 0.3, Math.PI * 2 - 0.3);
        } else if (!isSelf || cd.moved) {
          ctx.moveTo(cd.startX, cd.startY);
          const mx = (cd.startX + endX) * 0.5;
          const my = (cd.startY + endY) * 0.5 - 24;
          ctx.quadraticCurveTo(mx, my, endX, endY);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (!isSelf && Math.hypot(endX - cd.startX, endY - cd.startY) > 10) {
          drawArrowhead(ctx, cd.startX, cd.startY, endX, endY, 8.5, "#5dd8ff", 0.96);
        }
        if ((showDistinctTarget || showSelf) && tgt) {
          ctx.strokeStyle = showSelf ? "#ffd36b" : "#4fe39a";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(tgt.ringX, tgt.ringY, tgt.ringR, 0, Math.PI * 2);
          ctx.stroke();
          const badge = showSelf
            ? `Self-loop on :${cd.sourceLabel}`
            : `Connect :${cd.sourceLabel} → :${tgt.label}`;
          const badgeX =
            tgt.kind === "supertype" && hierarchyMode === "venn" ? cd.curX : tgt.ringX;
          const badgeY =
            tgt.kind === "supertype" && hierarchyMode === "venn"
              ? cd.curY - 16
              : tgt.ringY - tgt.ringR - 10;
          ctx.font = '700 10.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.lineWidth = 3;
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.94)" : "rgba(2,5,13,0.94)";
          ctx.strokeText(badge, badgeX, badgeY);
          ctx.fillStyle = showSelf ? "#ffd36b" : "#4fe39a";
          ctx.fillText(badge, badgeX, badgeY);
        }
        ctx.restore();
      }

      const sd = superDropTargetRef.current;
      const draggedLabel =
        nodeDragRef.current.active && nodeDragRef.current.label
          ? nodeDragRef.current.label
          : superDragRef.current.active && superDragRef.current.moved && superDragRef.current.label
            ? superDragRef.current.label
            : null;

      if (editable && superDragRef.current.active && superDragRef.current.moved && superDragRef.current.label) {
        const sdr = superDragRef.current;
        ctx.save();
        ctx.strokeStyle = "#b9a6ff";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(sdr.startX, sdr.startY);
        ctx.lineTo(sdr.curX, sdr.curY);
        ctx.stroke();
        ctx.setLineDash([]);
        const dragPill = `:${sdr.label}`;
        ctx.font = '700 10.5px "Fira Code", monospace';
        const pillW = ctx.measureText(dragPill).width + 14;
        ctx.fillStyle = isLight ? "rgba(244,247,252,0.95)" : "rgba(10,18,38,0.92)";
        ctx.strokeStyle = "#b9a6ff";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(sdr.curX - pillW * 0.5, sdr.curY - 11, pillW, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#b9a6ff";
        ctx.fillText(dragPill, sdr.curX, sdr.curY);
        ctx.restore();
      }

      if (editable && draggedLabel && sd) {
        ctx.save();
        ctx.strokeStyle = "#b9a6ff";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(sd.sx, sd.sy, sd.radius + 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        const hint = `Drop to set :${draggedLabel} IS_A :${sd.label}`;
        ctx.font = '700 10.5px "Fira Code", monospace';
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.lineWidth = 3;
        ctx.strokeStyle = isLight ? "rgba(244,247,252,0.94)" : "rgba(2,5,13,0.94)";
        ctx.strokeText(hint, sd.sx, sd.sy - sd.radius - 14);
        ctx.fillStyle = "#b9a6ff";
        ctx.fillText(hint, sd.sx, sd.sy - sd.radius - 14);
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      ro?.disconnect();
    };
  }, [
    resolvedKey,
    theme,
    dimension,
    scope,
    is2D,
    industryColor,
    labelColorMap,
    nodeTypes,
    renderInstances,
    supertypes,
    superHierarchy,
    directVisualNodes,
    superAnchors,
    schemaEdges,
    selection,
    hierarchyMode,
    labelMode,
    autoOrbit,
    reducedMotion,
    editable,
    activeCollapsedSupertypes,
  ]);

  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: e.clientX, y: e.clientY };
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const screenToWorld = (localX: number, localY: number): Vec3 => {
    const { w, h } = sizeRef.current;
    const cx = w * 0.5;
    const cy = h * 0.5 - 6;
    const cam = camRef.current;
    const scale = cam.fov / Math.max(cam.distance, 120);
    if (is2D) {
      return {
        x: cam.target.x + (localX - cx) / scale,
        y: cam.target.y + (localY - cy) / scale,
        z: 0,
      };
    }
    const delta = screenDeltaToWorld3D(localX - cx, localY - cy, scale, cam);
    return {
      x: cam.target.x + delta.x,
      y: cam.target.y + delta.y,
      z: cam.target.z + delta.z,
    };
  };

  const hitNode = (localX: number, localY: number, excludeLabel?: string) => {
    const list = projectedNodesRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      if (excludeLabel && item.inst.nt.label === excludeLabel) continue;
      const dx = localX - item.proj.sx;
      const dy = localY - item.proj.sy;
      const hitR = Math.max(item.radius + 10, 18);
      if (dx * dx + dy * dy <= hitR * hitR) return item;
    }
    return null;
  };

  const hitRel = (localX: number, localY: number) => {
    for (const r of projectedRelsRef.current) {
      if (Math.abs(localX - r.lx) <= 46 && Math.abs(localY - r.ly) <= 13) return r;
    }
    return null;
  };

  // Prioritize inner nested supertype headers (higher depth) over outer ones
  const hitSuper = (localX: number, localY: number, excludeLabel?: string) =>
    hitSuperHeader(projectedSupersRef.current, localX, localY, excludeLabel);

  // Hit-test Venn container rim & interior (prioritizing innermost / smallest nested container)
  const hitSuperContainer = (localX: number, localY: number, excludeLabel?: string) =>
    hitSuperVennContainer(
      projectedSupersRef.current,
      localX,
      localY,
      hierarchyMode,
      excludeLabel
    );

  // Hit-test any valid relationship endpoint (concrete node orb, supertype header/star, or Venn container)
  const hitConnectEndpoint = (localX: number, localY: number) =>
    resolveConnectEndpoint(
      projectedNodesRef.current.map((item) => ({
        label: item.inst.nt.label,
        sx: item.proj.sx,
        sy: item.proj.sy,
        radius: item.radius,
      })),
      projectedSupersRef.current,
      localX,
      localY,
      hierarchyMode
    );

  const commitInlineEdit = () => {
    if (!inlineEdit) return;
    const trimmed = inlineEdit.value.trim();
    if (!trimmed) {
      setInlineEdit(null);
      return;
    }
    let res: { ok: boolean; error?: string } | void;
    if (inlineEdit.kind === "node") {
      res = onRenameNode?.(inlineEdit.id, trimmed);
    } else if (inlineEdit.kind === "supertype") {
      res = onRenameSupertype?.(inlineEdit.id, trimmed);
    } else {
      res = onRenameRel?.(inlineEdit.id, trimmed);
    }
    if (res && !res.ok) {
      setInlineEdit((prev) => (prev ? { ...prev, error: res.error || "Invalid name" } : null));
      return;
    }
    setInlineEdit(null);
  };

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        aria-label={`${dimension.toUpperCase()} Graph Model (${hierarchyMode.toUpperCase()}) for ${resolvedTitle}`}
        onDoubleClick={(e) => {
          if (!editable) return;
          const { x, y } = getCanvasCoords(e);
          const nh = hitNode(x, y);
          if (nh) {
            const nt = nh.inst.nt;
            const expr =
              nt.parentLabels.length > 0
                ? `${nt.label}&${nt.parentLabels.join("&")}`
                : nt.label;
            setInlineEdit({
              kind: "node",
              id: nt.label,
              value: expr,
              x: nh.proj.sx,
              y: nh.proj.sy,
            });
            return;
          }
          const sh = hitSuper(x, y);
          if (sh) {
            if (sh.collapsed) {
              handleToggleCollapseSupertype(sh.label);
              return;
            }
            setInlineEdit({
              kind: "supertype",
              id: sh.label,
              value: sh.label,
              x: sh.lx,
              y: sh.ly,
            });
            return;
          }
          const rh = hitRel(x, y);
          if (rh) {
            const relObj = relTypes.find((r) => makeRelKey(r) === rh.key);
            setInlineEdit({
              kind: "rel",
              id: rh.key,
              value: relObj?.type || "",
              x: rh.lx,
              y: rh.ly,
            });
            return;
          }
          // Double-click empty canvas -> add a new node type at this position
          if (onAddNode) {
            const worldPos = screenToWorld(x, y);
            const created = onAddNode();
            if (typeof created === "string" && created) {
              pendingNewNodePosRef.current = { label: created, pos: worldPos };
            }
          }
        }}
        onMouseMove={(e) => {
          const { x, y } = getCanvasCoords(e);

          if (editable && connectDragRef.current.active) {
            const cd = connectDragRef.current;
            cd.curX = x;
            cd.curY = y;
            if (Math.hypot(x - cd.startX, y - cd.startY) >= CONNECT_DRAG_THRESHOLD_PX) {
              cd.moved = true;
            }
            cd.target = hitConnectEndpoint(x, y);
            setCursorStyle("crosshair");
            return;
          }

          if (editable && superDragRef.current.active && superDragRef.current.label) {
            const draggedSuper = superDragRef.current.label;
            superDragRef.current.curX = x;
            superDragRef.current.curY = y;
            if (
              Math.hypot(x - superDragRef.current.startX, y - superDragRef.current.startY) > 4
            ) {
              superDragRef.current.moved = true;
            }
            if (superDragRef.current.moved) {
              const overHeader = hitSuper(x, y, draggedSuper);
              const overContainer = !overHeader ? hitSuperContainer(x, y, draggedSuper) : null;
              const overSuper = overHeader || overContainer;
              const descendants = superHierarchy.descendants.get(draggedSuper);
              const directParents = superHierarchy.directParents.get(draggedSuper) || [];
              if (
                overSuper &&
                !descendants?.has(overSuper.label) &&
                !directParents.includes(overSuper.label)
              ) {
                superDropTargetRef.current = {
                  label: overSuper.label,
                  kind: "supertype",
                  sx: overHeader ? overSuper.lx : overSuper.sx,
                  sy: overHeader ? overSuper.ly : overSuper.sy,
                  radius: overHeader ? 16 : Math.max(20, overSuper.screenR),
                };
              } else {
                superDropTargetRef.current = null;
              }
            }
            setCursorStyle("grabbing");
            return;
          }

          if (nodeDragRef.current.active && nodeDragRef.current.key) {
            const dx = e.clientX - nodeDragRef.current.lastX;
            const dy = e.clientY - nodeDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) nodeDragRef.current.moved = true;
            const cur = livePosRef.current.get(nodeDragRef.current.key);
            if (cur) {
              if (is2D) {
                const inv = 1 / Math.max(nodeDragRef.current.scaleAtNode, 0.15);
                cur.x += dx * inv;
                cur.y += dy * inv;
              } else {
                const delta3D = screenDeltaToWorld3D(
                  dx,
                  dy,
                  nodeDragRef.current.scaleAtNode,
                  camRef.current
                );
                cur.x += delta3D.x;
                cur.y += delta3D.y;
                cur.z += delta3D.z;
              }
            }
            nodeDragRef.current.lastX = e.clientX;
            nodeDragRef.current.lastY = e.clientY;

            // Detect drop onto another node or supertype to assign IS_A / supertype
            if (editable && nodeDragRef.current.moved && nodeDragRef.current.label) {
              const draggedLbl = nodeDragRef.current.label;
              const draggedNt = nodeTypes.find((n) => n.label === draggedLbl);
              const overNode = hitNode(x, y, draggedLbl);
              if (overNode) {
                superDropTargetRef.current = {
                  label: overNode.inst.nt.label,
                  kind: "node",
                  sx: overNode.proj.sx,
                  sy: overNode.proj.sy,
                  radius: overNode.radius,
                };
              } else {
                const overSuper = hitSuper(x, y);
                if (overSuper && !draggedNt?.parentLabels.includes(overSuper.label)) {
                  superDropTargetRef.current = {
                    label: overSuper.label,
                    kind: "supertype",
                    sx: overSuper.lx,
                    sy: overSuper.ly,
                    radius: 16,
                  };
                } else {
                  superDropTargetRef.current = null;
                }
              }
            }
            return;
          }

          if (orbitDragRef.current.active) {
            const dx = e.clientX - orbitDragRef.current.lastX;
            const dy = e.clientY - orbitDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) orbitDragRef.current.moved = true;
            if (is2D) {
              const scale = camRef.current.fov / Math.max(camRef.current.distance, 120);
              camRef.current.targetCenter.x -= dx / scale;
              camRef.current.targetCenter.y -= dy / scale;
            } else if (orbitDragRef.current.mode === "pan") {
              camRef.current.targetCenter = computePanTarget3D({
                targetCenter: camRef.current.targetCenter,
                targetYaw: camRef.current.targetYaw,
                targetPitch: camRef.current.targetPitch,
                targetDistance: camRef.current.targetDistance,
                fov: camRef.current.fov,
                deltaX: dx,
                deltaY: dy,
              });
            } else {
              camRef.current.targetYaw += dx * 0.0068;
              camRef.current.targetPitch = Math.max(
                -1.05,
                Math.min(1.05, camRef.current.targetPitch + dy * 0.0055)
              );
            }
            orbitDragRef.current.lastX = e.clientX;
            orbitDragRef.current.lastY = e.clientY;
            return;
          }

          if (editable && (editorTool === "connect" || e.shiftKey)) {
            const endpoint = hitConnectEndpoint(x, y);
            if (endpoint?.kind === "node") {
              hoveredNodeRef.current = endpoint.label;
              hoveredSuperRef.current = null;
              hoveredRelRef.current = null;
            } else if (endpoint?.kind === "supertype") {
              hoveredNodeRef.current = null;
              hoveredSuperRef.current = endpoint.label;
              hoveredRelRef.current = null;
            } else {
              hoveredNodeRef.current = null;
              hoveredSuperRef.current = null;
              hoveredRelRef.current = null;
            }
            setCursorStyle("crosshair");
            return;
          }

          const toggleHit = hitSuperCollapseToggle(projectedSupersRef.current, x, y);
          if (toggleHit) {
            hoveredSuperRef.current = toggleHit.label;
            hoveredNodeRef.current = null;
            hoveredRelRef.current = null;
            setCursorStyle("pointer");
            return;
          }

          const nh = hitNode(x, y);
          if (nh) {
            hoveredNodeRef.current = nh.inst.nt.label;
            hoveredRelRef.current = null;
            hoveredSuperRef.current = null;
            setCursorStyle("grab");
            return;
          }
          hoveredNodeRef.current = null;

          const sh = hitSuper(x, y);
          if (sh) {
            hoveredSuperRef.current = sh.label;
            hoveredRelRef.current = null;
            setCursorStyle(editable ? "grab" : "pointer");
            return;
          }
          hoveredSuperRef.current = null;

          const rh = hitRel(x, y);
          hoveredRelRef.current = rh ? rh.key : null;
          setCursorStyle(rh ? "pointer" : "default");
        }}
        onMouseDown={(e) => {
          if (inlineEdit) setInlineEdit(null);
          const { x, y } = getCanvasCoords(e);
          setAutoOrbit(false);

          if (!is2D && (e.button === 1 || e.button === 2 || e.altKey)) {
            if (e.button === 1) e.preventDefault();
            orbitDragRef.current = {
              active: true,
              mode: "pan",
              moved: false,
              lastX: e.clientX,
              lastY: e.clientY,
            };
            setCursorStyle("grabbing");
            return;
          }

          // Click on a supertype header's `−` or collapsed badge's `+` icon toggles collapse immediately
          if (hierarchyMode === "venn" && !(editable && (editorTool === "connect" || e.shiftKey))) {
            const toggleHit = hitSuperCollapseToggle(projectedSupersRef.current, x, y);
            if (toggleHit) {
              handleToggleCollapseSupertype(toggleHit.label);
              return;
            }
          }

          // Draw relationship in Connect tool mode or Shift+Drag from any node or supertype (header, rim, or Venn interior)
          if (editable && (editorTool === "connect" || e.shiftKey)) {
            const sourceEndpoint = hitConnectEndpoint(x, y);
            if (sourceEndpoint) {
              const startX =
                sourceEndpoint.kind === "node" || hierarchyMode === "isa"
                  ? sourceEndpoint.x
                  : x;
              const startY =
                sourceEndpoint.kind === "node" || hierarchyMode === "isa"
                  ? sourceEndpoint.y
                  : y;
              connectDragRef.current = {
                active: true,
                moved: false,
                sourceKind: sourceEndpoint.kind,
                sourceLabel: sourceEndpoint.label,
                startX,
                startY,
                curX: x,
                curY: y,
                target: sourceEndpoint,
              };
              setCursorStyle("crosshair");
              return;
            }
          }

          const nh = hitNode(x, y);
          const sh = !nh ? hitSuper(x, y) : null;

          if (nh) {
            nodeDragRef.current = {
              active: true,
              key: nh.inst.key,
              label: nh.inst.nt.label,
              moved: false,
              lastX: e.clientX,
              lastY: e.clientY,
              scaleAtNode: nh.proj.scale,
            };
            superDropTargetRef.current = null;
            setCursorStyle("grabbing");
            return;
          }
          if (editable && sh) {
            superDragRef.current = {
              active: true,
              label: sh.label,
              moved: false,
              startX: x,
              startY: y,
              curX: x,
              curY: y,
            };
            superDropTargetRef.current = null;
            setCursorStyle("grabbing");
            return;
          }
          orbitDragRef.current = {
            active: true,
            mode: is2D ? "pan" : "orbit",
            moved: false,
            lastX: e.clientX,
            lastY: e.clientY,
          };
          setCursorStyle("grabbing");
        }}
        onMouseUp={(e) => {
          const { x, y } = getCanvasCoords(e);

          if (editable && connectDragRef.current.active) {
            const cd = connectDragRef.current;
            const { sourceLabel, sourceKind } = cd;
            const wasMoved =
              cd.moved ||
              Math.hypot(x - cd.startX, y - cd.startY) >= CONNECT_DRAG_THRESHOLD_PX;
            const resolvedTarget = hitConnectEndpoint(x, y) || cd.target;
            cd.active = false;
            cd.moved = false;
            cd.sourceKind = null;
            cd.sourceLabel = null;
            cd.target = null;
            setCursorStyle(editorTool === "connect" ? "crosshair" : "default");
            if (shouldCommitConnection(sourceLabel, resolvedTarget?.label ?? null, wasMoved)) {
              onConnectNodes?.(sourceLabel!, resolvedTarget!.label);
            } else if (!wasMoved && sourceLabel && sourceKind) {
              onSelect({ kind: sourceKind, label: sourceLabel });
            }
            return;
          }

          if (superDragRef.current.active) {
            const wasClick = !superDragRef.current.moved;
            const draggedSuper = superDragRef.current.label;
            const dropTarget = superDropTargetRef.current;
            superDragRef.current.active = false;
            superDragRef.current.label = null;
            superDragRef.current.moved = false;
            superDropTargetRef.current = null;
            setCursorStyle(editable ? "grab" : "pointer");
            if (wasClick && draggedSuper) {
              onSelect({ kind: "supertype", label: draggedSuper });
            } else if (editable && draggedSuper && dropTarget) {
              if (onNestSupertype) {
                onNestSupertype(draggedSuper, dropTarget.label);
              } else {
                onSetSupertype?.(draggedSuper, dropTarget.label);
              }
            }
            return;
          }

          if (nodeDragRef.current.active) {
            const wasClick = !nodeDragRef.current.moved;
            const lbl = nodeDragRef.current.label;
            const dropTarget = superDropTargetRef.current;
            nodeDragRef.current.active = false;
            nodeDragRef.current.label = null;
            superDropTargetRef.current = null;
            setCursorStyle("grab");
            if (wasClick && lbl) {
              onSelect({ kind: "node", label: lbl });
            } else if (editable && lbl && dropTarget) {
              onSetSupertype?.(lbl, dropTarget.label);
            }
            return;
          }
          const wasBgClick =
            orbitDragRef.current.active &&
            !orbitDragRef.current.moved &&
            (is2D || orbitDragRef.current.mode === "orbit");
          orbitDragRef.current.active = false;
          if (wasBgClick) {
            const sh = hitSuper(x, y);
            if (sh) {
              onSelect({ kind: "supertype", label: sh.label });
            } else {
              const rh = hitRel(x, y);
              if (rh) {
                onSelect({ kind: "rel", key: rh.key });
              } else {
                const sc = hitSuperContainer(x, y);
                onSelect(sc ? { kind: "supertype", label: sc.label } : null);
              }
            }
          }
          setCursorStyle(hitNode(x, y) ? "grab" : "default");
        }}
        onMouseLeave={() => {
          nodeDragRef.current.active = false;
          nodeDragRef.current.label = null;
          superDragRef.current.active = false;
          superDragRef.current.label = null;
          superDragRef.current.moved = false;
          connectDragRef.current.active = false;
          connectDragRef.current.moved = false;
          connectDragRef.current.sourceKind = null;
          connectDragRef.current.sourceLabel = null;
          connectDragRef.current.target = null;
          superDropTargetRef.current = null;
          orbitDragRef.current.active = false;
          hoveredNodeRef.current = null;
          hoveredRelRef.current = null;
          hoveredSuperRef.current = null;
          setCursorStyle("default");
        }}
        onContextMenu={(e) => {
          if (!is2D) e.preventDefault();
        }}
        onWheel={(e) => {
          const factor = e.deltaY > 0 ? 1.09 : 0.91;
          const { maxDistance } = computeCurrentFit();
          if (is2D) {
            camRef.current.targetDistance = clampCameraDistance(
              camRef.current.targetDistance * factor,
              MIN_CAMERA_DISTANCE,
              maxDistance
            );
            return;
          }
          setAutoOrbit(false);
          const { x, y } = getCanvasCoords(e);
          const { w, h } = sizeRef.current;
          const cx = w * 0.5;
          const cy = h * 0.5 - 6;
          const cam = camRef.current;
          const hitDepthCurrent =
            hitNode(x, y)?.proj.zCam ??
            hitSuper(x, y)?.zCam ??
            hitSuperContainer(x, y)?.zCam;
          const anchorDepth =
            hitDepthCurrent !== undefined && cam.distance > 0
              ? hitDepthCurrent * (cam.targetDistance / cam.distance)
              : undefined;
          const next = computeZoomTowardCursor3D({
            targetCenter: cam.targetCenter,
            targetYaw: cam.targetYaw,
            targetPitch: cam.targetPitch,
            targetDistance: cam.targetDistance,
            fov: cam.fov,
            zoomFactor: factor,
            cursorOffsetX: x - cx,
            cursorOffsetY: y - cy,
            anchorDepth,
            minDistance: MIN_CAMERA_DISTANCE,
            maxDistance,
          });
          cam.targetDistance = next.targetDistance;
          cam.targetCenter = next.targetCenter;
        }}
        style={{ display: "block", width: "100%", height: "100%", cursor: cursorStyle }}
      />

      {/* Inline Rename Floating Input on Canvas */}
      {editable && inlineEdit && (
        <div
          className="ontology-inline-rename"
          style={{
            left: Math.max(96, Math.min(sizeRef.current.w - 96, inlineEdit.x)),
            top: Math.max(54, Math.min(sizeRef.current.h - 48, inlineEdit.y)),
          }}
        >
          <input
            autoFocus
            aria-label={`Rename ${inlineEdit.kind}`}
            value={inlineEdit.value}
            onChange={(e) =>
              setInlineEdit((prev) =>
                prev ? { ...prev, value: e.target.value, error: undefined } : null
              )
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitInlineEdit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setInlineEdit(null);
              }
            }}
            onBlur={commitInlineEdit}
            placeholder={
              inlineEdit.kind === "node"
                ? "Label or Label&Super"
                : inlineEdit.kind === "rel"
                  ? "REL_TYPE"
                  : "Supertype"
            }
          />
          {inlineEdit.error && (
            <div style={{ fontSize: 10, color: "#ff4d5e", marginTop: 3 }}>
              {inlineEdit.error}
            </div>
          )}
        </div>
      )}

      {/* Compact Top-of-Stage Schema Controls Pill with Venn | IS_A Toggle */}
      <div
        className="glass-pill"
        style={
          embedded
            ? {
                position: "absolute",
                top: 12,
                left: 12,
                zIndex: 10,
                padding: "4px 8px",
                fontSize: 11,
                flexWrap: "wrap",
              }
            : {
                position: "fixed",
                top: 114,
                left: 376,
                zIndex: 28,
                padding: "4px 8px",
                fontSize: 11,
              }
        }
      >
        <span style={{ color: "var(--accent-cyan)", fontWeight: 700 }}>
          {dimension.toUpperCase()} Graph Model
        </span>
        <div
          className="segmented"
          role="group"
          aria-label="Label hierarchy visualization mode"
          style={{ padding: 2, boxShadow: "none" }}
        >
          <button
            className={hierarchyMode === "venn" ? "active" : ""}
            style={{ padding: "2px 8px", fontSize: 10.5 }}
            onClick={() => setHierarchyMode("venn")}
            title="Translucent Venn/Euler containment shells"
          >
            Venn
          </button>
          <button
            className={hierarchyMode === "isa" ? "active" : ""}
            style={{ padding: "2px 8px", fontSize: 10.5 }}
            onClick={() => setHierarchyMode("isa")}
            title="Taxonomy :IS_A inheritance view"
          >
            IS_A
          </button>
        </div>
        {onChangeScope && (
          <div
            className="segmented"
            role="group"
            aria-label="Graph model domain scope"
            style={{ padding: 2, boxShadow: "none" }}
          >
            <button
              className={scope === "used" ? "active" : ""}
              style={{ padding: "2px 8px", fontSize: 10.5 }}
              onClick={() => onChangeScope("used")}
              title={`Used in demo (${usedNodeCount} of ${totalNodeTypes} domain node types)`}
            >
              Used
            </button>
            <button
              className={scope === "full" ? "active" : ""}
              style={{ padding: "2px 8px", fontSize: 10.5 }}
              onClick={() => onChangeScope("full")}
              title={`Full domain (${totalNodeTypes} node types in shared database)`}
            >
              Full
            </button>
          </div>
        )}
        {!is2D && (
          <button
            className={`icon-btn ${autoOrbit ? "active" : ""}`}
            style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
            onClick={() => setAutoOrbit((v) => !v)}
          >
            {autoOrbit ? "Orbit: On" : "Orbit: Off"}
          </button>
        )}
        {editable && (
          <>
            <div
              className="segmented"
              role="group"
              aria-label="Canvas editor tool"
              style={{ padding: 2, boxShadow: "none" }}
            >
              <button
                className={editorTool === "select" ? "active" : ""}
                style={{ padding: "2px 8px", fontSize: 10.5 }}
                onClick={() => setEditorTool("select")}
                title="Select, move nodes, or drag a node/supertype onto another to set IS_A (Shift+Drag to connect)"
              >
                Select
              </button>
              <button
                className={editorTool === "connect" ? "active" : ""}
                style={{ padding: "2px 8px", fontSize: 10.5 }}
                onClick={() => setEditorTool("connect")}
                title="Drag between any node types or supertypes (or drag on the same type for a self-loop) to draw a relationship"
              >
                Connect
              </button>
            </div>
            {onAddNode && (
              <button
                className="icon-btn"
                style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                onClick={() => onAddNode()}
                title="Add a new node type (or double-click empty canvas)"
              >
                + Node
              </button>
            )}
            {onAddSupertype && (
              <button
                className="icon-btn"
                style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                onClick={() => onAddSupertype()}
                title="Add a new abstract supertype"
              >
                + Supertype
              </button>
            )}
            {selection && onRequestDelete && (
              <button
                className="icon-btn danger"
                style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                onClick={() => onRequestDelete(selection)}
                title="Delete selected item (with confirmation)"
              >
                Delete
              </button>
            )}
          </>
        )}
        <button
          className={`icon-btn ${labelMode !== "auto" ? "active" : ""}`}
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() => setLabelMode((m) => nextLabelDisplayMode(m))}
          title="Cycle label display mode: Auto (semantic zoom) → All (always show) → Off (hover/selected only)"
          aria-label={`Labels: ${labelMode === "auto" ? "Auto" : labelMode === "all" ? "All" : "Off"}`}
        >
          Labels: {labelMode === "auto" ? "Auto" : labelMode === "all" ? "All" : "Off"}
        </button>
        <button
          className="icon-btn"
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={handleFitToView}
          title="Fit the entire ontology in view"
        >
          Fit to View
        </button>
        <button
          className="icon-btn"
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() => {
            const fresh = new Map<string, Vec3>();
            for (const [lbl, p] of baseLayout.entries()) fresh.set(lbl, { ...p });
            livePosRef.current = fresh;
            camRef.current.targetYaw = 0.38;
            camRef.current.targetPitch = 0.28;
            const defaultDist = embedded ? (is2D ? 1120 : 860) : is2D ? 1160 : 900;
            const { fit } = computeCurrentFit(fresh);
            if (fit.targetDistance > defaultDist) {
              camRef.current.targetDistance = fit.targetDistance;
              camRef.current.targetCenter = { ...fit.targetCenter };
            } else {
              camRef.current.targetDistance = defaultDist;
              camRef.current.targetCenter = { x: 0, y: embedded ? 0 : is2D ? -30 : 0, z: 0 };
            }
          }}
        >
          Reset Layout
        </button>
        {onBackToInstance && (
          <button
            className="icon-btn active"
            style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
            onClick={onBackToInstance}
          >
            Back to Graph <span className="kbd">M</span>
          </button>
        )}
      </div>
    </div>
  );
};
