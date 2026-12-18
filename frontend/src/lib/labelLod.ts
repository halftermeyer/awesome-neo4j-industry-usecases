/**
 * Pure semantic zoom / level-of-detail (LOD) helper for the Ontology Viewer.
 *
 * Computes label visibility, opacity, font scaling, and bird's-eye visual
 * prominence from the current projection zoom scale (`scale = fov / distance`)
 * and user-selected label display mode (`"auto" | "all" | "off"`).
 *
 * Design goals:
 * - Macro zoom (bird's-eye on large ontologies): root supercategory shells and
 *   labels stand out clearly as primary landmarks, while nested headers,
 *   concrete entity labels/meta, and relationship labels hide and concrete
 *   entity orbs/edges recede subtly into the background.
 * - Mid zoom: progressive reveal of nested supertype headers, concrete node
 *   labels (proportionally scaled), property counts, and relationship pills.
 * - Close / normal zoom (including all small ontologies at default or fitted
 *   view): full detail at 100% opacity and normal font scale.
 * - Always-visible exception: any hovered or selected item remains crisp and
 *   legible regardless of zoom level or label mode.
 */

export type LabelDisplayMode = "auto" | "all" | "off";

export type ZoomTier = "macro" | "mid" | "close";

export interface LabelLodThresholds {
  /** Scales below this are classified as macro (bird's-eye) view. */
  macroMaxScale: number;
  /** Scales at or above this receive full close-up detail. */
  closeMinScale: number;
  /** Depth-1 nested supertype header fade-in range. */
  nestedSuperStart: number;
  nestedSuperFull: number;
  /** Additional scale offset for deeper nested supertypes (depth >= 2). */
  deepSuperDepthOffset: number;
  /** Concrete node `:Label` fade-in range. */
  nodeLabelStart: number;
  nodeLabelFull: number;
  /** Concrete node property/meta badge fade-in range. */
  nodeMetaStart: number;
  nodeMetaFull: number;
  /** Relationship label pill (`:REL_TYPE`) fade-in range. */
  relLabelStart: number;
  relLabelFull: number;
  /** Range over which concrete entities & edges transition from receded to full prominence. */
  entityProminenceStart: number;
  entityProminenceFull: number;
}

export const DEFAULT_LABEL_LOD_THRESHOLDS: LabelLodThresholds = {
  macroMaxScale: 0.16,
  closeMinScale: 0.58,
  nestedSuperStart: 0.14,
  nestedSuperFull: 0.28,
  deepSuperDepthOffset: 0.08,
  nodeLabelStart: 0.22,
  nodeLabelFull: 0.4,
  nodeMetaStart: 0.36,
  nodeMetaFull: 0.52,
  relLabelStart: 0.42,
  relLabelFull: 0.58,
  entityProminenceStart: 0.08,
  entityProminenceFull: 0.34,
};

export interface LabelLodState {
  visible: boolean;
  opacity: number;
  fontScale: number;
  /** True when verbose suffixes like `(abstract)` should be omitted to keep landmark pills compact. */
  compact: boolean;
}

export interface NodeLabelLodState {
  title: LabelLodState;
  meta: LabelLodState;
}

export interface VisualProminenceState {
  /** Multiplier for root supercategory shell rim opacity & stroke prominence. */
  rootSuperRimBoost: number;
  /** Multiplier for root supercategory shell fill visibility. */
  rootSuperFillBoost: number;
  /** Minimum screen radius (px) for root supercategory shells so small roots remain clear landmarks. */
  rootSuperMinRadius: number;
  /** Opacity multiplier for nested (depth > 0) supercategory shell rims. */
  nestedSuperRimScale: number;
  /** Opacity multiplier for nested (depth > 0) supercategory shell fills. */
  nestedSuperFillScale: number;
  /** Opacity multiplier for unfocused concrete node orbs. */
  nodeOpacityScale: number;
  /** Minimum screen radius (px) for unfocused concrete node orbs. */
  nodeMinRadius: number;
  /** Glow multiplier for unfocused concrete node orbs. */
  nodeGlowScale: number;
  /** Opacity multiplier for unfocused concrete-to-concrete relationship filaments. */
  edgeOpacityScale: number;
  /** Opacity multiplier for unfocused supertype-level relationship filaments. */
  superEdgeOpacityScale: number;
  /** Stroke width multiplier for unfocused edges. */
  edgeWidthScale: number;
  /** Arrowhead size multiplier for unfocused edges. */
  arrowSizeScale: number;
  /** Whether ambient edge flow sparks should animate on unfocused edges. */
  showEdgeSparks: boolean;
}

const MIN_VISIBLE_OPACITY = 0.04;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function safeScale(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 0;
}

export function nextLabelDisplayMode(mode: LabelDisplayMode): LabelDisplayMode {
  if (mode === "auto") return "all";
  if (mode === "all") return "off";
  return "auto";
}

export function classifyZoomTier(
  scale: number,
  thresholds: LabelLodThresholds = DEFAULT_LABEL_LOD_THRESHOLDS
): ZoomTier {
  const s = safeScale(scale);
  if (s < thresholds.macroMaxScale) return "macro";
  if (s < thresholds.closeMinScale) return "mid";
  return "close";
}

/**
 * Compute LOD state for a supertype header label (`depth === 0` for root supercategories,
 * `depth >= 1` for nested supertypes).
 */
export function computeSupertypeLabelLod(
  scale: number,
  mode: LabelDisplayMode,
  depth: number,
  isHighlighted: boolean,
  thresholds: LabelLodThresholds = DEFAULT_LABEL_LOD_THRESHOLDS
): LabelLodState {
  if (isHighlighted) {
    return { visible: true, opacity: 1, fontScale: 1, compact: false };
  }
  if (mode === "off") {
    return { visible: false, opacity: 0, fontScale: 1, compact: false };
  }
  if (mode === "all") {
    return { visible: true, opacity: 1, fontScale: 1, compact: false };
  }

  const s = safeScale(scale);
  const isRoot = depth <= 0;

  if (isRoot) {
    // Root supercategories stay clearly readable as landmarks even at macro zoom.
    const t = smoothstep(0.03, thresholds.closeMinScale, s);
    return {
      visible: true,
      opacity: 1,
      fontScale: lerp(0.86, 1.0, t),
      compact: s < thresholds.nodeLabelStart,
    };
  }

  // Nested supertypes fade in progressively by depth.
  const depthOffset = depth >= 2 ? thresholds.deepSuperDepthOffset : 0;
  const start = thresholds.nestedSuperStart + depthOffset;
  const full = thresholds.nestedSuperFull + depthOffset;
  const opacity = smoothstep(start, full, s);
  if (opacity < MIN_VISIBLE_OPACITY) {
    return { visible: false, opacity: 0, fontScale: 0.82, compact: true };
  }
  const fontScale = lerp(0.82, 1.0, smoothstep(start, thresholds.closeMinScale, s));
  return {
    visible: true,
    opacity,
    fontScale,
    compact: s < thresholds.nodeMetaStart,
  };
}

/**
 * Compute LOD state for a concrete node's `:Label` title and its secondary
 * property/meta badge (`N props`).
 */
export function computeNodeLabelLod(
  scale: number,
  mode: LabelDisplayMode,
  isHighlighted: boolean,
  thresholds: LabelLodThresholds = DEFAULT_LABEL_LOD_THRESHOLDS
): NodeLabelLodState {
  if (isHighlighted) {
    return {
      title: { visible: true, opacity: 1, fontScale: 1, compact: false },
      meta: { visible: true, opacity: 1, fontScale: 1, compact: false },
    };
  }
  if (mode === "off") {
    return {
      title: { visible: false, opacity: 0, fontScale: 1, compact: false },
      meta: { visible: false, opacity: 0, fontScale: 1, compact: false },
    };
  }
  if (mode === "all") {
    return {
      title: { visible: true, opacity: 1, fontScale: 1, compact: false },
      meta: { visible: true, opacity: 1, fontScale: 1, compact: false },
    };
  }

  const s = safeScale(scale);
  const titleOpacity = smoothstep(thresholds.nodeLabelStart, thresholds.nodeLabelFull, s);
  const titleFontScale = lerp(0.76, 1.0, smoothstep(thresholds.nodeLabelStart, thresholds.closeMinScale, s));
  const title: LabelLodState =
    titleOpacity < MIN_VISIBLE_OPACITY
      ? { visible: false, opacity: 0, fontScale: 0.76, compact: true }
      : { visible: true, opacity: titleOpacity, fontScale: titleFontScale, compact: false };

  const metaOpacity = smoothstep(thresholds.nodeMetaStart, thresholds.nodeMetaFull, s);
  const metaFontScale = lerp(0.85, 1.0, smoothstep(thresholds.nodeMetaStart, thresholds.closeMinScale, s));
  const meta: LabelLodState =
    metaOpacity < MIN_VISIBLE_OPACITY
      ? { visible: false, opacity: 0, fontScale: 0.85, compact: true }
      : { visible: true, opacity: metaOpacity, fontScale: metaFontScale, compact: false };

  return { title, meta };
}

/**
 * Compute LOD state for a relationship label pill (`:REL_TYPE`), `:IS_A` link label,
 * or `≡` equivalence badge.
 */
export function computeRelLabelLod(
  scale: number,
  mode: LabelDisplayMode,
  isHighlighted: boolean,
  thresholds: LabelLodThresholds = DEFAULT_LABEL_LOD_THRESHOLDS
): LabelLodState {
  if (isHighlighted) {
    return { visible: true, opacity: 1, fontScale: 1, compact: false };
  }
  if (mode === "off") {
    return { visible: false, opacity: 0, fontScale: 1, compact: false };
  }
  if (mode === "all") {
    return { visible: true, opacity: 1, fontScale: 1, compact: false };
  }

  const s = safeScale(scale);
  const opacity = smoothstep(thresholds.relLabelStart, thresholds.relLabelFull, s);
  if (opacity < MIN_VISIBLE_OPACITY) {
    return { visible: false, opacity: 0, fontScale: 0.85, compact: true };
  }
  const fontScale = lerp(0.86, 1.0, smoothstep(thresholds.relLabelStart, thresholds.closeMinScale, s));
  return {
    visible: true,
    opacity,
    fontScale,
    compact: false,
  };
}

/**
 * Compute bird's-eye visual prominence so root supercategory shells stand out
 * clearly at macro zoom while concrete entities and edges recede subtly into
 * the background until the user zooms in.
 */
export function computeVisualProminence(
  scale: number,
  mode: LabelDisplayMode,
  thresholds: LabelLodThresholds = DEFAULT_LABEL_LOD_THRESHOLDS
): VisualProminenceState {
  const s = safeScale(scale);
  const t = smoothstep(thresholds.entityProminenceStart, thresholds.entityProminenceFull, s);

  if (mode === "all") {
    return {
      rootSuperRimBoost: 1,
      rootSuperFillBoost: 1,
      rootSuperMinRadius: lerp(12, 6, t),
      nestedSuperRimScale: 1,
      nestedSuperFillScale: 1,
      nodeOpacityScale: 1,
      nodeMinRadius: lerp(2.8, 5.5, t),
      nodeGlowScale: lerp(0.75, 1.0, t),
      edgeOpacityScale: 1,
      superEdgeOpacityScale: 1,
      edgeWidthScale: lerp(0.75, 1.0, t),
      arrowSizeScale: lerp(0.7, 1.0, t),
      showEdgeSparks: s >= thresholds.macroMaxScale,
    };
  }

  return {
    rootSuperRimBoost: lerp(1.48, 1.0, t),
    rootSuperFillBoost: lerp(1.38, 1.0, t),
    rootSuperMinRadius: lerp(14, 6, t),
    nestedSuperRimScale: lerp(0.58, 1.0, t),
    nestedSuperFillScale: lerp(0.52, 1.0, t),
    nodeOpacityScale: lerp(0.32, 1.0, t),
    nodeMinRadius: lerp(2.3, 5.5, t),
    nodeGlowScale: lerp(0.52, 1.0, t),
    edgeOpacityScale: lerp(0.2, 1.0, t),
    superEdgeOpacityScale: lerp(0.46, 1.0, t),
    edgeWidthScale: lerp(0.55, 1.0, t),
    arrowSizeScale: lerp(0.52, 1.0, t),
    showEdgeSparks: s >= thresholds.macroMaxScale,
  };
}
