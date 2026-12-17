import catalogSnapshot from "../data/snapshots/catalog.json";
import type {
  AgaRunResult,
  AgaStatus,
  CatalogPayload,
  UseCaseGraphPayload,
  WhatIfExecutionResult,
} from "../types/demo";

const snapshotModules = import.meta.glob("../data/snapshots/use-cases/*.json", {
  eager: true,
}) as Record<string, { default: UseCaseGraphPayload }>;

const localSnapshots: Record<string, UseCaseGraphPayload> = {};
for (const [path, mod] of Object.entries(snapshotModules)) {
  const match = path.match(/\/([^/]+)\.json$/);
  if (match) {
    localSnapshots[match[1]] = mod.default;
  }
}

export async function fetchCatalog(): Promise<CatalogPayload> {
  try {
    const resp = await fetch("/api/catalog", { signal: AbortSignal.timeout(2500) });
    if (resp.ok) {
      return (await resp.json()) as CatalogPayload;
    }
  } catch {
    // Seamless static offline fallback
  }
  return {
    ...(catalogSnapshot as unknown as CatalogPayload),
    runtime: {
      mode: "offline",
      neo4jConnected: false,
      dbEngine: "relate-disposable",
      agaConfigured: false,
      agaMemory: "m_4GB",
    },
  };
}

const PRECOMPUTED_APOC_UCS = new Set(["entity-resolution-agnostic", "quote-fraud"]);

export async function fetchUseCaseGraph(id: string): Promise<UseCaseGraphPayload> {
  try {
    const resp = await fetch(`/api/use-cases/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (resp.ok) {
      return (await resp.json()) as UseCaseGraphPayload;
    }
  } catch {
    // Seamless static offline fallback
  }
  const local = localSnapshots[id];
  if (!local) {
    throw new Error(`Use case snapshot not found: ${id}`);
  }
  const clone: UseCaseGraphPayload = JSON.parse(JSON.stringify(local));
  if (PRECOMPUTED_APOC_UCS.has(id)) {
    clone.source = "precomputed-snapshot";
    clone.telemetry = {
      ...clone.telemetry,
      executionMode: "precomputed",
      precomputedReason:
        "Official query uses apoc.text.levenshteinSimilarity; served from precomputed snapshot.",
    };
  } else {
    clone.source = "static-offline-bundle";
  }
  clone.disposableDatabase = clone.disposableDatabase || `uc-${id}`;
  return clone;
}

export async function triggerWhatIf(id: string): Promise<WhatIfExecutionResult> {
  try {
    const resp = await fetch(`/api/use-cases/${encodeURIComponent(id)}/what-if`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ params: { simulated: true } }),
      signal: AbortSignal.timeout(3500),
    });
    if (resp.ok) {
      return (await resp.json()) as WhatIfExecutionResult;
    }
  } catch {
    // Offline fallback
  }
  const local = localSnapshots[id];
  return {
    useCaseId: id,
    database: local.disposableDatabase || `uc-${id}`,
    scenario: local.whatIf,
    resetAfter: true,
    executionMode: "offline-disposable-simulation",
    elapsedMs: 4.9,
  };
}

export async function resetUseCaseDatabase(id: string): Promise<void> {
  try {
    await fetch(`/api/use-cases/${encodeURIComponent(id)}/reset`, {
      method: "POST",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Ignore in offline static bundle
  }
}

export async function runAgaStream(
  id: string,
  onProgress: (stage: string, progress: number, message: string) => void
): Promise<AgaRunResult> {
  try {
    const resp = await fetch(`/api/use-cases/${encodeURIComponent(id)}/aga/stream`);
    if (resp.ok && resp.body) {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalResult: AgaRunResult | null = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";
        for (const chunk of lines) {
          const line = chunk.trim();
          if (line.startsWith("data:")) {
            const payload = JSON.parse(line.slice(5).trim());
            onProgress(payload.stage, payload.progress, payload.message);
            if (payload.result) {
              finalResult = payload.result as AgaRunResult;
            }
          }
        }
      }
      if (finalResult) return finalResult;
    }
  } catch {
    // Offline fallback
  }

  onProgress("session", 25, "Using bundled Aura Graph Analytics snapshot");
  await new Promise((r) => setTimeout(r, 120));
  onProgress("stream", 80, "Streaming precomputed centrality & communities");
  await new Promise((r) => setTimeout(r, 120));
  const local = localSnapshots[id];
  onProgress("complete", 100, "Aura Graph Analytics complete");
  return {
    useCaseId: id,
    algorithm: local.gds.algorithm,
    highlightMetric: local.gds.highlightMetric,
    topFindings: local.gds.topFindings,
    scores: local.nodes.map((n) => ({
      id: n.id,
      title: n.title,
      community: n.community,
      centrality: n.centrality,
      risk: n.risk,
    })),
    mode: "offline-precomputed",
    transport: "offline-snapshot",
    writeMode: "stream-only",
    elapsedMs: 6.2,
    cacheHit: false,
    coalesced: false,
  };
}

export async function fetchAgaStatus(): Promise<AgaStatus> {
  try {
    const resp = await fetch("/api/aga/status", { signal: AbortSignal.timeout(2000) });
    if (resp.ok) return (await resp.json()) as AgaStatus;
  } catch {
    // Offline fallback
  }
  return {
    configured: false,
    localGdsAvailable: false,
    mode: "offline-snapshot",
    sessionName: "neo4j-industry-demos-pool",
    memory: "m_4GB",
    ttlMinutes: 30,
    state: "idle",
    cachedResults: 0,
    coalescedRequests: 0,
    jobsExecuted: 0,
    maxConcurrentJobs: 3,
  };
}

export async function teardownAgaSession(): Promise<void> {
  try {
    await fetch("/api/aga/session", { method: "DELETE", signal: AbortSignal.timeout(2500) });
  } catch {
    // Ignore in offline static bundle
  }
}
