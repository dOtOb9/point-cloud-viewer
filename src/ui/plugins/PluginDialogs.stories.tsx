import type { Meta, StoryObj } from "@storybook/react-vite";
import { createElement } from "react";
import type { PluginHostCore } from "../../core/plugin-host";
import { DtmDialogBody } from "../../plugins/dtm/view/DtmDialogBody";
import { DtmDialogFooter } from "../../plugins/dtm/view/DtmDialogFooter";
import { dtmProgramShowing } from "../../plugins/dtm/view/story-program";
import { PluginDialogs } from "./PluginDialogs";

function hostShowingDtm(program: ReturnType<typeof dtmProgramShowing>): PluginHostCore {
  const spec = {
    title: "DTM",
    render: () => createElement(DtmDialogBody, { program }),
    footer: () => createElement(DtmDialogFooter, { program }),
  };
  const state = { dialogs: [{ key: 1, pluginId: "pcv.dtm", item: spec }] };
  return { getState: () => state, subscribe: () => () => {}, closeDialog: () => {}, report: () => {} } as unknown as PluginHostCore;
}

function scrollDialogToItsEnd() {
  for (const element of document.querySelectorAll('[role="dialog"] *')) element.scrollTop = element.scrollHeight;
}

const meta = { component: PluginDialogs } satisfies Meta<typeof PluginDialogs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Standard: Story = { name: "DTM の標準の設定", args: { host: hostShowingDtm(dtmProgramShowing({ unit: "m" })) } };
export const Details: Story = {
  name: "DTM の詳細設定（下まで送った所）",
  args: { host: hostShowingDtm(dtmProgramShowing({ unit: "m", form: { showDetails: true } })) },
  play: scrollDialogToItsEnd,
};
export const Invalid: Story = { name: "DTM の入力の誤り", args: { host: hostShowingDtm(dtmProgramShowing({ unit: "m", form: { cellSize: "0" } })) } };
export const Feet: Story = { name: "DTM の ft の表示", args: { host: hostShowingDtm(dtmProgramShowing({ unit: "ft" })) } };
