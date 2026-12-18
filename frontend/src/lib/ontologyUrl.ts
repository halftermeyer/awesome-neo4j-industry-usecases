/**
 * Pure URL hash helpers for deep-linking into the Ontology Viewer (#ontology-viewer)
 * with a pre-selected example. Compatible with GitHub Pages static hosting.
 *
 * Canonical format:
 *   #ontology-viewer?example=<id>
 *
 * Accepted aliases:
 *   #/ontology-viewer?example=<id>
 *   #ontology-viewer?ontology=<id>
 *   #/ontology-viewer?ontology=<id>
 *   #ontology-viewer/<id>
 *   #/ontology-viewer/<id>
 */

function safeDecode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function parseOntologyExampleFromHash(
  rawHash: string,
  validExampleIds: ReadonlySet<string>
): string | undefined {
  const withoutHash = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  const queryIdx = withoutHash.indexOf("?");
  const rawPath = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const rawQuery = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : "";

  const normalizedPath = rawPath.replace(/^\/+/, "").replace(/\/+$/, "");
  const isRoot = normalizedPath === "ontology-viewer";
  const isSubpath = normalizedPath.startsWith("ontology-viewer/");
  if (!isRoot && !isSubpath) {
    return undefined;
  }

  let candidate: string | undefined;

  if (rawQuery) {
    const params = new URLSearchParams(rawQuery);
    const paramValue = params.get("example") ?? params.get("ontology");
    if (paramValue !== null && paramValue.trim().length > 0) {
      candidate = paramValue.trim();
    }
  }

  if (!candidate && isSubpath) {
    const segment = normalizedPath.slice("ontology-viewer/".length).split("/")[0];
    const decoded = safeDecode(segment);
    if (decoded && decoded.trim().length > 0) {
      candidate = decoded.trim();
    }
  }

  if (!candidate || !validExampleIds.has(candidate)) {
    return undefined;
  }
  return candidate;
}

export function resolveOntologyExampleId(
  rawHash: string,
  validExampleIds: ReadonlySet<string>,
  defaultExampleId: string
): string {
  return parseOntologyExampleFromHash(rawHash, validExampleIds) ?? defaultExampleId;
}

export function buildOntologyViewerHash(exampleId?: string | null): string {
  const trimmed = exampleId?.trim();
  if (!trimmed) {
    return "#ontology-viewer";
  }
  return `#ontology-viewer?example=${encodeURIComponent(trimmed)}`;
}
