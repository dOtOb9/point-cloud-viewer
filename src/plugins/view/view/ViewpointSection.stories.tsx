import type { Program } from "../../../plugin-api";
import type { ViewModel, ViewMsg } from "../model";
import { ViewpointSection } from "./ViewpointSection";

function programShowing(model: ViewModel): Program<ViewModel, ViewMsg> {
  return { getModel: () => model, dispatch: () => {}, subscribe: () => () => {} };
}

export default { component: ViewpointSection };

export const TopOrthographic = {
  name: "上・平行投影",
  args: { program: programShowing({ pointCloud: true, view: { projection: "orthographic", preset: "top", rendererHasLayers: true } }) },
};
export const FreePerspective = {
  name: "自由・透視投影",
  args: { program: programShowing({ pointCloud: true, view: { projection: "perspective", preset: null, rendererHasLayers: true } }) },
};
export const NoPointCloud = {
  name: "点群が無い（押せない）",
  args: { program: programShowing({ pointCloud: false, view: { projection: "perspective", preset: null, rendererHasLayers: false } }) },
};
