import type { PreparingStepDto } from "../../api/conversion-dto";
import { scope } from "./state";

export function suggestedFileNameFor(sourceFileName: string): string {
  const withoutExtension = sourceFileName.replace(/\.(laz|las|pcd|ply|e57)$/i, "");
  return `${withoutExtension}.copc.laz`;
}

export function reportPreparing(id: number, preparing: PreparingStepDto): void {
  scope.postMessage({
    type: "convert-progress",
    id,
    progress: { phase: "preparing", preparing },
  });
}
