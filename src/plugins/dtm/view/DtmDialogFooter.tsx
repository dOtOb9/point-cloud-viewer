import type { Program } from "../../../plugin-api";
import { DIALOG_PRIMARY_BUTTON_CLASS, DIALOG_TERTIARY_BUTTON_CLASS } from "../../../ui/kit";
import { canConfirm, type DtmModel, type DtmMsg } from "../model";
import { useDtmModel } from "./useDtmModel";

export function DtmDialogFooter({ program }: { program: Program<DtmModel, DtmMsg> }) {
  const model = useDtmModel(program);
  return (
    <>
      <button type="button" onClick={() => program.dispatch({ type: "cancelClicked" })} className={DIALOG_TERTIARY_BUTTON_CLASS}>
        キャンセル
      </button>
      <button
        type="button"
        onClick={() => program.dispatch({ type: "confirmClicked" })}
        disabled={!canConfirm(model)}
        className={DIALOG_PRIMARY_BUTTON_CLASS}
        data-testid="dtm-confirm"
      >
        作る
      </button>
    </>
  );
}
