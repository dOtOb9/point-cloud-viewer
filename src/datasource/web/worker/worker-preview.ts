import type { ConversionPreviewDto } from "../../shared/conversion-preview";
import type { PreviewRequest, WorkerResponse } from "../web-protocol";

export const PREVIEW_PUBLISH_INTERVAL_MS = 500;
export const MAX_ENDED_PREVIEWS_HELD = 1;

export interface PreviewStoreHandle {
  publish(): unknown;
  readNode(key: string): Uint8Array | undefined;
  free(): void;
}

export interface PreviewStarter {
  startPreview(conversionId: number, cap: number): PreviewStoreHandle | undefined;
}

export interface PreviewPublisher {
  afterBatch(): void;
  flush(): void;
}

export const NO_PREVIEW_PUBLISHER: PreviewPublisher = { afterBatch: () => {}, flush: () => {} };

export function isPreviewPublishDue(lastSentAtMs: number | null, nowMs: number, intervalMs: number): boolean {
  return lastSentAtMs === null || nowMs - lastSentAtMs >= intervalMs;
}

export function createPreviewPublisher(
  store: PreviewStoreHandle,
  send: (preview: ConversionPreviewDto) => void,
  now: () => number,
  intervalMs: number = PREVIEW_PUBLISH_INTERVAL_MS,
): PreviewPublisher {
  let lastSentAtMs: number | null = null;
  const publishNow = () => {
    const preview = store.publish() as ConversionPreviewDto | null;
    if (!preview) return;
    send(preview);
    lastSentAtMs = now();
  };
  return {
    afterBatch: () => {
      if (isPreviewPublishDue(lastSentAtMs, now(), intervalMs)) publishNow();
    },
    flush: publishNow,
  };
}

export function flushAfterFailure(publisher: PreviewPublisher): void {
  try {
    publisher.flush();
  } catch (e) {
    console.error("[preview] the last preview could not be sent after the conversion failed", e);
  }
}

interface HeldPreview {
  conversionId: number;
  store: PreviewStoreHandle | null;
  ended: boolean;
}

export interface WorkerPreviews {
  register(conversionId: number, store: PreviewStoreHandle | null): void;
  markEnded(conversionId: number): void;
  discard(conversionId: number): boolean;
  readNode(conversionId: number, key: string): Uint8Array | undefined;
  heldConversionIds(): number[];
}

export function createWorkerPreviews(maxEndedHeld: number = MAX_ENDED_PREVIEWS_HELD): WorkerPreviews {
  let held: HeldPreview[] = [];
  return {
    register(conversionId, store) {
      const endedWithStore = held.filter((h) => h.ended && h.store !== null).length;
      let toDrop = Math.max(0, endedWithStore - maxEndedHeld);
      held = held.filter((h) => {
        if (!h.ended) return true;
        if (h.store === null) return false;
        if (toDrop > 0) {
          toDrop--;
          h.store.free();
          return false;
        }
        return true;
      });
      held.push({ conversionId, store, ended: false });
    },
    markEnded(conversionId) {
      for (const h of held) if (h.conversionId === conversionId) h.ended = true;
    },
    discard(conversionId) {
      const before = held.length;
      held = held.filter((h) => {
        if (h.conversionId !== conversionId) return true;
        h.store?.free();
        return false;
      });
      return held.length !== before;
    },
    readNode(conversionId, key) {
      return held.find((h) => h.conversionId === conversionId)?.store?.readNode(key);
    },
    heldConversionIds: () => held.map((h) => h.conversionId),
  };
}

export function startConversionPreview(
  previews: WorkerPreviews,
  converter: PreviewStarter,
  conversionId: number,
  previewPointCap: number | null,
  send: (preview: ConversionPreviewDto) => void,
  now: () => number,
): PreviewPublisher {
  const store = previewPointCap === null ? null : (converter.startPreview(conversionId, previewPointCap) ?? null);
  previews.register(conversionId, store);
  return store ? createPreviewPublisher(store, send, now) : NO_PREVIEW_PUBLISHER;
}

function ownBuffer(bytes: Uint8Array): ArrayBuffer {
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  return (whole ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer;
}

export function answerPreviewRequest(
  previews: WorkerPreviews,
  request: PreviewRequest,
): { response: WorkerResponse; transfer: Transferable[] } {
  if (request.type === "previewDiscard") {
    previews.discard(request.conversionId);
    return { response: { type: "preview-discarded", id: request.id }, transfer: [] };
  }
  const bytes = previews.readNode(request.conversionId, request.key);
  if (!bytes) return { response: { type: "readNode-stale", id: request.id }, transfer: [] };
  const buffer = ownBuffer(bytes);
  return { response: { type: "preview-node", id: request.id, buffer }, transfer: [buffer] };
}
