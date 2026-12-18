import { useEffect, useState } from "react";
import { openFiles, type OpenFilesContext } from "../app/open-files";
import { onFilesDroppedToOpen } from "../datasource/file-picker";

export function useFileDrop(fileOpenContext: OpenFilesContext): boolean {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    onFilesDroppedToOpen((items) => void openFiles(fileOpenContext, items), setDragging)
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch((e: unknown) => console.error("onFilesDroppedToOpen failed", e));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [fileOpenContext]);

  return dragging;
}
