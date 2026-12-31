// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { INITIAL_PREVIEW_MODEL } from "../app/preview-layer";
import type { ShellDialogsContext } from "../app/shell-dialogs";
import { useShellDialogs } from "./useShellDialogs";
import type { ViewerStatus } from "./viewer-status";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type Viewer = Parameters<typeof useShellDialogs>[0];

function viewerWith(status: ViewerStatus, errorCount: number, toolRunning: boolean): Viewer {
  return {
    status,
    errors: { gpuErrors: Array.from({ length: errorCount }, (_, id) => ({ id })) },
    tools: { toolProgress: toolRunning ? {} : null },
    preview: { getModel: () => INITIAL_PREVIEW_MODEL, subscribe: () => () => {}, dispatch: () => {} },
  } as unknown as Viewer;
}

it("opens the dialogs when the viewer starts converting, fails or runs a tool", () => {
  let dialogs: ShellDialogsContext | null = null;
  function Probe({ viewer }: { viewer: Viewer }) {
    dialogs = useShellDialogs(viewer);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const show = (viewer: Viewer) => {
    act(() => root.render(<Probe viewer={viewer} />));
    return dialogs?.state.get();
  };

  expect(show(viewerWith({ kind: "idle" }, 0, false))).toMatchObject({ conversionOpen: false, errors: null });
  dialogs!.state.set({ ...dialogs!.state.get(), toolProgressOpen: false });
  expect(show(viewerWith({ kind: "converting" }, 0, false))).toMatchObject({ conversionOpen: true, errors: null, toolProgressOpen: false });
  expect(show(viewerWith({ kind: "ready" }, 1, false))).toMatchObject({ errors: "current", toolProgressOpen: false });
  expect(show(viewerWith({ kind: "ready" }, 1, true))).toMatchObject({ toolProgressOpen: true });
  act(() => root.unmount());
});
