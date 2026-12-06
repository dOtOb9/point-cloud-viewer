import { useSyncExternalStore } from "react";
import type { PreviewProgram } from "../../app/preview-layer-effects";
import { Dialog } from "../dialogs/Dialog";
import { DIALOG_ERROR_BUTTON_CLASS, DIALOG_TERTIARY_BUTTON_CLASS } from "../dialogs/dialog-styles";

export function PreviewRemovalDialog({ preview }: { preview: PreviewProgram }) {
  const model = useSyncExternalStore(preview.subscribe, preview.getModel);
  const dismiss = () => preview.dispatch({ type: "previewRemovalDismissed" });
  return (
    <Dialog
      open={model.confirmingRemovalOf !== null}
      title="変換も中止します"
      accent="error"
      onClose={dismiss}
      footer={
        <>
          <button type="button" onClick={dismiss} className={DIALOG_TERTIARY_BUTTON_CLASS}>
            キャンセル
          </button>
          <button
            type="button"
            onClick={() => preview.dispatch({ type: "previewRemovalConfirmed" })}
            className={DIALOG_ERROR_BUTTON_CLASS}
            data-testid="preview-removal-confirm"
          >
            中止して削除
          </button>
        </>
      }
    >
      <p className="text-sm">この下見は変換の途中です。下見を削除すると、変換も中止します。</p>
    </Dialog>
  );
}
