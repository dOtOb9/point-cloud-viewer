import type { ComponentType } from "react";
import { DtmDialogBody } from "./DtmDialogBody";
import { dtmProgramShowing } from "./story-program";

export default { component: DtmDialogBody };

const shrunkToFit = [
  (Story: ComponentType) => (
    <div style={{ zoom: 0.55 }}>
      <Story />
    </div>
  ),
];

export const Standard = { name: "標準の設定", args: { program: dtmProgramShowing({ unit: "m" }) } };
export const Details = { name: "詳細設定", decorators: shrunkToFit, args: { program: dtmProgramShowing({ unit: "m", form: { showDetails: true } }) } };
export const Invalid = { name: "入力の誤り", args: { program: dtmProgramShowing({ unit: "m", form: { cellSize: "0" } }) } };
export const Feet = { name: "ft の表示", decorators: shrunkToFit, args: { program: dtmProgramShowing({ unit: "ft", form: { showDetails: true } }) } };
