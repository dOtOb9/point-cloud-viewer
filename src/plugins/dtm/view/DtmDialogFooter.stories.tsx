import type { ComponentType } from "react";
import { DtmDialogFooter } from "./DtmDialogFooter";
import { dtmProgramShowing } from "./story-program";

export default {
  component: DtmDialogFooter,
  decorators: [
    (Story: ComponentType) => (
      <div className="flex max-w-lg justify-end gap-2">
        <Story />
      </div>
    ),
  ],
};

export const Enabled = { name: "作れる", args: { program: dtmProgramShowing({ unit: "m" }) } };
export const Disabled = { name: "作れない", args: { program: dtmProgramShowing({ unit: "m", form: { cellSize: "" } }) } };
