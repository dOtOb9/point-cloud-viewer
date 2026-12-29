import type { ToolProgressState } from "./point-cloud-tools";

export interface ToolProgressWording {
  heading: string;
  statusLabel: string;
  detail: string | null;
  footnote: string | null;
}

function ratioOf(progress: ToolProgressState): number {
  return progress.totalPoints > 0 ? Math.min(1, progress.pointsRead / progress.totalPoints) : 0;
}

function statusLabelOf(prefix: string, progress: ToolProgressState): string {
  return progress.totalPoints > 0 ? `${prefix} ${(ratioOf(progress) * 100).toFixed(0)}%` : `${prefix}…`;
}

function toolDetailOf(progress: ToolProgressState, percent: string): string {
  if (progress.showAsPercent) return `計算中: ${percent}%`;
  return `読み込み中: ${progress.pointsRead.toLocaleString()} / ${progress.totalPoints.toLocaleString()} 点（${percent}%）`;
}

export function toolProgressWording(progress: ToolProgressState): ToolProgressWording {
  const percent = (ratioOf(progress) * 100).toFixed(1);
  const known = progress.totalPoints > 0;
  if (progress.isExport) {
    return {
      heading: "点群を書き出しています",
      statusLabel: statusLabelOf("書き出し中", progress),
      detail: known ? `書き出し中: ${percent}%` : null,
      footnote: null,
    };
  }
  return {
    heading: "点群ツールを実行中",
    statusLabel: statusLabelOf("ツール実行中", progress),
    detail: known ? toolDetailOf(progress, percent) : null,
    footnote: "書き出しの間は割合を出せません。キャンセルは読み込みの合間に効きます。",
  };
}
