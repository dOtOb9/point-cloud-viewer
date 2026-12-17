import { FolderOpen } from "lucide-react";
import { openFiles, type OpenFilesContext } from "../../../app/open-files";
import { pickFilesToOpen } from "../../../datasource/file-picker";
import { isFileOpenBusy, openButtonLabel, type ViewerStatus } from "../../../state/viewer-status";
import { ToolbarButton } from "../ToolbarButton";

interface Props {
  status: ViewerStatus;
  fileOpenContext: OpenFilesContext;
}

export function OpenFileButton({ status, fileOpenContext }: Props) {
  const busy = isFileOpenBusy(status);

  async function pickAndOpen() {
    try {
      const picked = await pickFilesToOpen();
      if (picked && picked.length > 0) await openFiles(fileOpenContext, picked);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      fileOpenContext.reportError(`ファイルを選ぶダイアログを開けませんでした: ${message}`, "file-dialog");
    }
  }

  return (
    <ToolbarButton
      icon={FolderOpen}
      label={openButtonLabel(status)}
      title="ファイルを開く"
      primary
      disabled={busy}
      testId="open-button"
      onClick={() => void pickAndOpen()}
    />
  );
}
