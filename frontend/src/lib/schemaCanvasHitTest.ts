export interface ProjectedNodeAnchor {
  label: string;
  sx: number;
  sy: number;
  radius: number;
}

export interface ProjectedSuperAnchor {
  label: string;
  /** Header text anchor X (Venn mode) or supertype star X (IS_A mode). */
  lx: number;
  /** Header text anchor Y (Venn mode) or supertype star Y (IS_A mode). */
  ly: number;
  /** Half-width of header hit box (Venn mode) or star hit radius (IS_A mode). */
  hitR: number;
  /** Venn container center X (Venn mode) or supertype star X (IS_A mode). */
  sx: number;
  /** Venn container center Y (Venn mode) or supertype star Y (IS_A mode). */
  sy: number;
  /** Venn container radius on screen (Venn mode) or star outer halo radius (IS_A mode). */
  screenR: number;
  /** Containment nesting depth (0 = root, 1+ = nested). */
  depth: number;
  /** Optional collapse/expand toggle button center & hit radius on the supertype header/badge. */
  toggleX?: number;
  toggleY?: number;
  toggleR?: number;
  /** True when this supertype is currently collapsed into a compact badge. */
  collapsed?: boolean;
  /** Camera-space depth (zCam) of the supertype center for 3D cursor-anchored zooming. */
  zCam?: number;
}

export interface ConnectEndpointHit {
  kind: "node" | "supertype";
  label: string;
  /** Primary screen coordinate for preview line anchoring. */
  x: number;
  y: number;
  /** Center & radius of the highlight ring drawn around the hovered target. */
  ringX: number;
  ringY: number;
  ringR: number;
  /** For supertype hits, indicates whether the pointer hit the header/star or the Venn container. */
  hitPart?: "header" | "container";
}

export const CONNECT_DRAG_THRESHOLD_PX = 4;
const VENN_RIM_HIT_PADDING_PX = 6;

/**
 * Hit-test supertype headers (Venn mode) or elevated stars (IS_A mode),
 * prioritizing inner nested supertypes (higher depth) over outer ones.
 */
export function hitSuperHeader<T extends ProjectedSuperAnchor>(
  supers: readonly T[],
  localX: number,
  localY: number,
  excludeLabel?: string
): T | null {
  const sorted = [...supers].sort((a, b) => b.depth - a.depth);
  for (const s of sorted) {
    if (excludeLabel && s.label === excludeLabel) continue;
    if (Math.abs(localX - s.lx) <= s.hitR && Math.abs(localY - s.ly) <= 18) {
      return s;
    }
  }
  return null;
}

/**
 * Hit-test the collapse/expand toggle icon on supertype headers or collapsed badges.
 */
export function hitSuperCollapseToggle<T extends ProjectedSuperAnchor>(
  supers: readonly T[],
  localX: number,
  localY: number
): T | null {
  const sorted = [...supers].sort((a, b) => b.depth - a.depth);
  for (const s of sorted) {
    if (s.toggleX === undefined || s.toggleY === undefined) continue;
    const r = Math.max(10, s.toggleR ?? 11);
    const dx = localX - s.toggleX;
    const dy = localY - s.toggleY;
    if (dx * dx + dy * dy <= r * r) {
      return s;
    }
  }
  return null;
}

/**
 * Hit-test Venn supertype container rim or interior, prioritizing the innermost
 * (deepest / smallest) nested container so child supertypes are always reachable
 * inside their parent container.
 */
export function hitSuperVennContainer<T extends ProjectedSuperAnchor>(
  supers: readonly T[],
  localX: number,
  localY: number,
  hierarchyMode: "venn" | "isa",
  excludeLabel?: string,
  rimPadding = VENN_RIM_HIT_PADDING_PX
): T | null {
  if (hierarchyMode !== "venn") return null;
  const sorted = [...supers].sort(
    (a, b) => b.depth - a.depth || a.screenR - b.screenR
  );
  for (const s of sorted) {
    if (excludeLabel && s.label === excludeLabel) continue;
    const dx = localX - s.sx;
    const dy = localY - s.sy;
    const r = s.screenR + rimPadding;
    if (dx * dx + dy * dy <= r * r) return s;
  }
  return null;
}

/**
 * Resolve any valid relationship source/target under `(localX, localY)` for
 * Connect mode and Shift+Drag:
 * 1. Concrete node orbs (front-most first) always take priority over enclosing Venn containers.
 * 2. Supertype headers (Venn) or stars (IS_A), innermost first.
 * 3. Supertype Venn container rim/interior (Venn mode), innermost/smallest first.
 */
export function resolveConnectEndpoint(
  nodes: readonly ProjectedNodeAnchor[],
  supers: readonly ProjectedSuperAnchor[],
  localX: number,
  localY: number,
  hierarchyMode: "venn" | "isa"
): ConnectEndpointHit | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const item = nodes[i];
    const dx = localX - item.sx;
    const dy = localY - item.sy;
    const hitR = Math.max(item.radius + 10, 18);
    if (dx * dx + dy * dy <= hitR * hitR) {
      return {
        kind: "node",
        label: item.label,
        x: item.sx,
        y: item.sy,
        ringX: item.sx,
        ringY: item.sy,
        ringR: Math.max(item.radius + 6, 20),
      };
    }
  }

  const headerHit = hitSuperHeader(supers, localX, localY);
  if (headerHit) {
    return {
      kind: "supertype",
      label: headerHit.label,
      x: headerHit.lx,
      y: headerHit.ly,
      ringX: hierarchyMode === "venn" ? headerHit.sx : headerHit.lx,
      ringY: hierarchyMode === "venn" ? headerHit.sy : headerHit.ly,
      ringR: hierarchyMode === "venn" ? headerHit.screenR : Math.max(20, headerHit.screenR),
      hitPart: "header",
    };
  }

  const containerHit = hitSuperVennContainer(supers, localX, localY, hierarchyMode);
  if (containerHit) {
    return {
      kind: "supertype",
      label: containerHit.label,
      x: containerHit.sx,
      y: containerHit.sy,
      ringX: containerHit.sx,
      ringY: containerHit.sy,
      ringR: containerHit.screenR,
      hitPart: "container",
    };
  }

  return null;
}

/**
 * Determine whether releasing a connection drag should create a relationship.
 * - Distinct endpoints (`sourceLabel !== targetLabel`) always connect on release.
 * - Same endpoint (`sourceLabel === targetLabel`) creates a self-loop only when
 *   the pointer moved past `CONNECT_DRAG_THRESHOLD_PX`, so a stationary click
 *   selects the item instead of accidentally adding a self-loop.
 */
export function shouldCommitConnection(
  sourceLabel: string | null,
  targetLabel: string | null,
  moved: boolean
): boolean {
  if (!sourceLabel || !targetLabel) return false;
  if (sourceLabel !== targetLabel) return true;
  return moved;
}
