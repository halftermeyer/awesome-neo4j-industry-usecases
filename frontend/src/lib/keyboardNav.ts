export type NavViewMode = "atlas" | "list" | "stage" | "ontology-viewer";

export type ArrowNavAction =
  | "beat-next"
  | "beat-prev"
  | "tour-next"
  | "tour-prev"
  | null;

export interface ArrowKeyInput {
  key: string;
  view: NavViewMode;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

/**
 * Resolves ArrowLeft / ArrowRight navigation semantics.
 *
 * Inside a use-case view ("stage"):
 * - ArrowRight / ArrowLeft step through beats (slides) within the current UC.
 * - Shift+ArrowRight / Shift+ArrowLeft switch to the next / previous UC.
 *
 * Inside the ontology viewer ("ontology-viewer"):
 * - Arrow keys do not hijack navigation into the guided tour.
 *
 * Outside a use-case view ("atlas" / "list"):
 * - ArrowRight / ArrowLeft step through the tour playlist.
 */
export function resolveArrowKeyAction({
  key,
  view,
  shiftKey = false,
  metaKey = false,
  ctrlKey = false,
  altKey = false,
}: ArrowKeyInput): ArrowNavAction {
  if (metaKey || ctrlKey || altKey) return null;
  if (key !== "ArrowRight" && key !== "ArrowLeft") return null;
  if (view === "ontology-viewer") return null;

  const isRight = key === "ArrowRight";
  if (view === "stage") {
    if (shiftKey) {
      return isRight ? "tour-next" : "tour-prev";
    }
    return isRight ? "beat-next" : "beat-prev";
  }

  return isRight ? "tour-next" : "tour-prev";
}
