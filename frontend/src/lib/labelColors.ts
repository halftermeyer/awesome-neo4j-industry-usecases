import type { ExtractedGraphSchema } from "./schemaArtifacts";
import type { UseCaseGraphPayload } from "../types/demo";

export const SHARED_LABEL_PALETTE = [
  "#5dd8ff", // Cyan
  "#4fe39a", // Emerald
  "#ffd36b", // Gold
  "#b9a6ff", // Violet
  "#ffa24d", // Amber
  "#ff6b81", // Coral
  "#38bdf8", // Sky
  "#a3e635", // Lime
  "#f472b6", // Rose
];

/**
 * Single deterministic source of truth for :Label -> color across:
 *   - 3D Electric Wave Stage (ElectricWaveStage.tsx)
 *   - Visual Graph Model / Schema Viewer (GraphModelView.tsx)
 *   - Node Inspector badges (NodeInspector.tsx)
 */
export function buildLabelColorMap(
  graph: UseCaseGraphPayload,
  industryColor: string
): Map<string, string> {
  const orderedLabels: string[] = [];
  const seen = new Set<string>();

  // 1. Root node label first so the primary domain entity carries the industry accent
  const rootNode = graph.nodes.find((n) => n.id === graph.rootId);
  if (rootNode && !seen.has(rootNode.label)) {
    seen.add(rootNode.label);
    orderedLabels.push(rootNode.label);
  }

  // 2. Remaining observed node labels in deterministic order
  for (const n of graph.nodes) {
    if (!seen.has(n.label)) {
      seen.add(n.label);
      orderedLabels.push(n.label);
    }
  }

  // 3. Any declared schema labels not present in the sample
  for (const lbl of graph.useCase.labels || []) {
    if (!seen.has(lbl)) {
      seen.add(lbl);
      orderedLabels.push(lbl);
    }
  }

  const map = new Map<string, string>();
  // Avoid duplicating industryColor in the fallback palette
  const palette = SHARED_LABEL_PALETTE.filter(
    (c) => c.toLowerCase() !== industryColor.toLowerCase()
  );

  orderedLabels.forEach((label, idx) => {
    if (idx === 0) {
      map.set(label, industryColor || SHARED_LABEL_PALETTE[0]);
    } else {
      map.set(label, palette[(idx - 1) % palette.length]);
    }
  });

  return map;
}

/**
 * Deterministic :Label -> color map for standalone ExtractedGraphSchema instances
 * (such as the Ontology Viewer where there is no UseCaseGraphPayload).
 */
export function buildSchemaLabelColorMap(
  schema: ExtractedGraphSchema,
  accentColor = SHARED_LABEL_PALETTE[0]
): Map<string, string> {
  const map = new Map<string, string>();
  const palette = SHARED_LABEL_PALETTE.filter(
    (c) => c.toLowerCase() !== accentColor.toLowerCase()
  );

  schema.nodeTypes.forEach((nt, idx) => {
    if (idx === 0) {
      map.set(nt.label, accentColor || SHARED_LABEL_PALETTE[0]);
    } else {
      map.set(nt.label, palette[(idx - 1) % palette.length]);
    }
  });

  return map;
}
