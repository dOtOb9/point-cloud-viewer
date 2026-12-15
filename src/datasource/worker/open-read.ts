import { WasmCopcFile } from "../../wasm/pcv-wasm/pcv_wasm.js";
import type { CloudInfoDto, HierarchyNodeDto } from "../copc-dto";
import type { OpenSource, SectionProfileRequest } from "../web-protocol";
import { scope, workerState } from "./state";

export function handleOpen(id: number, source: OpenSource): void {
  const openFile =
    source.kind === "file" ? WasmCopcFile.openFile(source.file) : WasmCopcFile.openUrl(source.url);
  workerState.openGeneration += 1;
  workerState.openFiles.set(workerState.openGeneration, openFile);

  const info = openFile.info() as CloudInfoDto;
  const nodes = openFile.hierarchy() as HierarchyNodeDto[];
  scope.postMessage({
    type: "open-result",
    id,
    ok: true,
    info,
    nodes,
    bytesRead: openFile.bytesRead(),
    generation: workerState.openGeneration,
  });
}

export function handleReadNode(id: number, key: string, generation: number): void {
  const openFile = workerState.openFiles.get(generation);
  if (!openFile) {
    scope.postMessage({ type: "readNode-stale", id });
    return;
  }
  const bytes = openFile.readNode(key);
  const buffer = bytes.buffer as ArrayBuffer;
  scope.postMessage(
    {
      type: "readNode-result",
      id,
      ok: true,
      buffer,
      bytesRead: openFile.bytesRead(),
    },
    [buffer],
  );
}

export function handleSectionProfile(request: SectionProfileRequest): void {
  const openFile = workerState.openFiles.get(request.cloudId);
  if (!openFile) {
    throw new Error("断面のレイヤーが閉じられています");
  }
  const bytes = openFile.readSectionProfile(request.line, request.cap);
  const buffer = bytes.buffer as ArrayBuffer;
  scope.postMessage({ type: "section-profile-result", id: request.id, ok: true, buffer }, [buffer]);
}

export function handleClose(id: number, cloudId: number): void {
  const file = workerState.openFiles.get(cloudId);
  if (file) {
    workerState.openFiles.delete(cloudId);
    file.free();
  }
  scope.postMessage({ type: "close-result", id, ok: true });
}
