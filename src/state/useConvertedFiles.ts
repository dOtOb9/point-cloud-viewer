import { useState } from "react";
import { createConvertedFilesContext, type ConvertedFilesContext, type ConvertedFilesDeps } from "../app/converted-files";
import { listConvertedFiles, removeConvertedFiles } from "../datasource/tauri/tauri";

export function useConvertedFiles(reportError: ConvertedFilesDeps["reportError"]): ConvertedFilesContext {
  const [context] = useState(() =>
    createConvertedFilesContext({ list: listConvertedFiles, remove: removeConvertedFiles, reportError }),
  );
  return context;
}
