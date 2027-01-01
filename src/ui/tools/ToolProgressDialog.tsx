import { cancelTool } from "../../app/point-cloud-tools";
import { toolProgressWording } from "../../app/tool-progress-wording";
import type { PointCloudTools } from "../../state/usePointCloudTools";
import { Dialog } from "../dialogs/Dialog";
import { DIALOG_BUTTON_CLASS } from "../dialogs/dialog-styles";

export function ToolProgressDialog({ tools, open, onCollapse }: { tools: PointCloudTools; open: boolean; onCollapse: () => void }) {
  const progress = tools.toolProgress;
  const ratio = progress && progress.totalPoints > 0 ? Math.min(1, progress.pointsRead / progress.totalPoints) : 0;
  const wording = progress ? toolProgressWording(progress) : null;
  return (
    <Dialog
      open={open && progress !== null}
      title={wording?.heading ?? ""}
      accent="secondary"
      onClose={onCollapse}
      footer={
        <button type="button" onClick={() => cancelTool(tools.toolContext)} className={DIALOG_BUTTON_CLASS} data-testid="tool-cancel">
          キャンセル
        </button>
      }
    >
      <p className="break-words text-sm" data-testid="tool-progress-title">
        {progress?.title ?? ""}
      </p>
      {wording?.detail ? (
        <>
          <p className="text-sm">{wording.detail}</p>
          <div className="h-2 w-full overflow-hidden rounded bg-tertiary/25">
            <div className="h-full w-full origin-left bg-secondary transition-transform duration-(--motion-progress) ease-linear" style={{ transform: `scaleX(${ratio})` }} />
          </div>
        </>
      ) : (
        <p className="text-sm opacity-70">準備しています…</p>
      )}
      {progress?.notes?.map((note) => (
        <p key={note} className="break-words text-sm">
          {note}
        </p>
      ))}
      {wording?.footnote && <p className="text-xs opacity-70">{wording.footnote}</p>}
    </Dialog>
  );
}
