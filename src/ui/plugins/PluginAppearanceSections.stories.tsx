import type { Meta, StoryObj } from "@storybook/react-vite";
import { createElement } from "react";
import { fakePluginHost } from "../../core/fake-plugin-host";
import type { Program } from "../../plugin-api";
import type { ViewModel, ViewMsg } from "../../plugins/view/model";
import { ViewpointSection } from "../../plugins/view/view/ViewpointSection";
import { PluginAppearanceSections } from "./PluginAppearanceSections";

const viewpointModel: ViewModel = { pointCloud: true, view: { projection: "perspective", preset: "top", rendererHasLayers: true } };

const viewpointProgram: Program<ViewModel, ViewMsg> = {
  getModel: () => viewpointModel,
  dispatch: () => {},
  subscribe: () => () => {},
};

function hostShowingViewpoint() {
  const host = fakePluginHost();
  host.activateAll([
    {
      id: "pcv.view",
      name: "視点",
      apiVersion: 1,
      activate: (pluginHost) => (pluginHost.appearanceSections.add({ render: () => createElement(ViewpointSection, { program: viewpointProgram }) }), () => {}),
    },
  ]);
  return host;
}

const meta = {
  component: PluginAppearanceSections,
  parameters: { controls: { include: [] } },
} satisfies Meta<typeof PluginAppearanceSections>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Viewpoint: Story = { name: "視点の節", args: { host: hostShowingViewpoint() } };
export const Empty: Story = { name: "節が無い", args: { host: fakePluginHost() } };
