import type { WorkerResponse } from "../web-protocol";

export function translateForTool(message: WorkerResponse, toolRequestIds: Set<number>): WorkerResponse | null {
  if (!("id" in message) || !toolRequestIds.has(message.id)) return message;
  switch (message.type) {
    case "convert-progress":
      return message.progress.phase === "reading"
        ? {
            type: "tool-progress",
            id: message.id,
            pointsRead: message.progress.points_read,
            totalPoints: message.progress.total_points,
          }
        : null;
    case "convert-done":
      toolRequestIds.delete(message.id);
      return {
        type: "tool-done",
        id: message.id,
        outputName: message.outputName,
        pointCount: message.pointCount,
        warnings: message.warnings ?? [],
      };
    case "convert-failed":
      toolRequestIds.delete(message.id);
      return {
        type: "tool-failed",
        id: message.id,
        message: message.message,
        cancelled: message.cancelled,
      };
    default:
      return message;
  }
}
