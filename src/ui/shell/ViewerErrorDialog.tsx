import { closeErrors, showErrorHistory, type ShellDialogsContext } from "../../app/shell-dialogs";
import type { ErrorLog } from "../../state/useErrorLog";
import { useStore } from "../../state/useStore";
import type { ViewerStatus } from "../../state/viewer-status";
import { ErrorDialog } from "../dialogs/ErrorDialog";

export function ViewerErrorDialog({ status, errors, dialogs }: { status: ViewerStatus; errors: ErrorLog; dialogs: ShellDialogsContext }) {
  const { errors: shown } = useStore(dialogs.state);
  return (
    <ErrorDialog
      open={shown !== null}
      mode={shown ?? "current"}
      onClose={() => closeErrors(dialogs, errors.gpuErrors.map((e) => e.id), errors.dismissGpuError)}
      onShowHistory={() => showErrorHistory(dialogs)}
      current={errors.gpuErrors}
      history={errors.errorHistory}
      viewerError={status.kind === "error" ? status.message : null}
    />
  );
}
