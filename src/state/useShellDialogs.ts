import { useLayoutEffect, useState } from "react";
import { createShellDialogsContext, openDialogsForChanges, watchedForDialogs, type ShellDialogsContext } from "../app/shell-dialogs";
import { useProgramModel } from "./useProgramModel";
import type { CopcViewerState } from "./viewer-types";

export function useShellDialogs(viewer: Pick<CopcViewerState, "status" | "errors" | "tools" | "preview">): ShellDialogsContext {
  const [dialogs] = useState(createShellDialogsContext);
  const watched = watchedForDialogs({
    status: viewer.status,
    errorCount: viewer.errors.gpuErrors.length,
    toolRunning: viewer.tools.toolProgress !== null,
    preview: useProgramModel(viewer.preview),
  });
  useLayoutEffect(() => openDialogsForChanges(dialogs, watched));
  return dialogs;
}
