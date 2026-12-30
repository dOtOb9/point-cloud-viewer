import type { Store } from "../../app/store";
import { useStore } from "../../state/useStore";
import { Dialog } from "./Dialog";
import { DIALOG_ERROR_BUTTON_CLASS, DIALOG_TERTIARY_BUTTON_CLASS } from "./dialog-styles";

export function ExitDialog({ asking, onExit }: { asking: Store<boolean>; onExit: () => void }) {
  const open = useStore(asking);
  const cancel = () => asking.set(false);
  return (
    <Dialog
      open={open}
      title="アプリを終了しますか？"
      accent="error"
      onClose={cancel}
      footer={
        <>
          <button type="button" onClick={cancel} className={DIALOG_TERTIARY_BUTTON_CLASS}>
            キャンセル
          </button>
          <button type="button" onClick={onExit} className={DIALOG_ERROR_BUTTON_CLASS} data-testid="exit-confirm">
            終了する
          </button>
        </>
      }
    >
      <p className="text-sm">開いているレイヤー、計測の結果、変換の途中のファイルは残りません。必要なものは、先に保存してください。</p>
    </Dialog>
  );
}
