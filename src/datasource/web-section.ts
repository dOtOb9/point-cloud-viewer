import { decodeSectionLine, type SectionGroundLine, type SectionLineRequest } from "./section-line";
import { decodeSectionProfile, type SectionLineInput, type SectionPoints } from "./section-profile";
import type { ToolOptions } from "./tools";
import { askProcessing, type WebContext } from "./web-context";
import {
  buildCloseRequest,
  buildOpenRequest,
  buildSectionLineStartRequest,
  buildSectionProfileRequest,
  type WorkerResponse,
} from "./web-protocol";
import { expectAnswer } from "./worker-connection";

export interface WebSections {
  cloudOpened(cloudId: number, file: File): void;
  closeCloud(cloudId: number): Promise<WorkerResponse> | null;
  readProfile(cloudId: number, line: SectionLineInput, cap: number): Promise<SectionPoints>;
  computeLine(cloudId: number, line: SectionLineInput, request: SectionLineRequest, options: ToolOptions): Promise<SectionGroundLine>;
}

export function createWebSections(ctx: WebContext): WebSections {
  const openFiles = new Map<number, File>();
  const openingForProcessing = new Map<number, Promise<unknown>>();

  function openForProcessing(cloudId: number): Promise<unknown> {
    const alreadyOpening = openingForProcessing.get(cloudId);
    if (alreadyOpening && ctx.processingWorker.reopenFailureOf(cloudId) === null) return alreadyOpening;
    const file = openFiles.get(cloudId);
    if (!file) throw new Error("断面のレイヤーが閉じられています");
    const opening = askProcessing(ctx, buildOpenRequest(ctx.nextRequestId(), cloudId, file));
    openingForProcessing.set(cloudId, opening);
    opening.catch(() => openingForProcessing.delete(cloudId));
    return opening;
  }

  return {
    cloudOpened(cloudId, file) {
      openFiles.set(cloudId, file);
    },

    closeCloud(cloudId) {
      openFiles.delete(cloudId);
      if (!openingForProcessing.delete(cloudId)) return null;
      return askProcessing(ctx, buildCloseRequest(ctx.nextRequestId(), cloudId));
    },

    async readProfile(cloudId, line, cap) {
      const opened = openForProcessing(cloudId);
      const read = askProcessing(ctx, buildSectionProfileRequest(ctx.nextRequestId(), cloudId, line, cap));
      const [response] = await Promise.all([read, opened]);
      return decodeSectionProfile(expectAnswer(response, "section-profile-result", "readSectionProfile").buffer);
    },

    async computeLine(cloudId, line, request, options) {
      ctx.processingWorker.replaceIfTrapped(ctx.jobs.activeId());
      const opened = openForProcessing(cloudId);
      const id = ctx.nextRequestId();
      try {
        const computed = ctx.jobs.startSectionLine(id, options.onProgress);
        ctx.processingWorker.post(buildSectionLineStartRequest(id, cloudId, line, request), id);
        const [buffer] = await Promise.all([computed, opened]);
        return decodeSectionLine(buffer);
      } finally {
        ctx.jobs.release(id);
      }
    },
  };
}
