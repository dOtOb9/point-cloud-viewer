import {
  refreshConvertedFiles,
  removableFiles,
  removeConvertedFilesAndRefresh,
  totalSizeBytes,
  type ConvertedFilesContext,
} from "../../../app/converted-files";
import { useStore } from "../../../state/useStore";
import { SettingsPageDialog, type PageProps } from "../SettingsPageDialog";
import { toGiBLabel } from "../storage-size-label";

export function ConvertedFilesDialog({ convertedFiles, ...page }: PageProps & { convertedFiles: ConvertedFilesContext }) {
  const { files, error } = useStore(convertedFiles.state);
  const removable = removableFiles(files ?? []);
  return (
    <SettingsPageDialog {...page} title="変換結果の保存領域" widthClass="max-w-2xl">
      <p className="text-xs opacity-60">
        点群を速く開くため、変換結果をアプリのフォルダに残している。消しても元のファイルは残り、次に開くときに変換し直す。手元に残したい点群は「書き出す」で保存する。
      </p>
      {error !== null && (
        <p role="alert" data-testid="converted-files-error" className="text-xs">
          {error}
        </p>
      )}
      {files === null ? (
        error === null && <p className="text-xs opacity-60">読み込み中…</p>
      ) : (
        <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-700">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold opacity-70">
              変換結果({files.length}件、{toGiBLabel(totalSizeBytes(files))})
            </p>
            {removable.length > 0 && (
              <button
                type="button"
                onClick={() => void removeConvertedFilesAndRefresh(convertedFiles, removable)}
                data-testid="converted-remove-all"
                className="shrink-0 whitespace-nowrap rounded border border-slate-300 px-2 py-0.5 text-xs dark:border-slate-600"
              >
                {removable.length === files.length ? "すべて消す" : "開いていないものをすべて消す"}
              </button>
            )}
          </div>
          {files.length === 0 ? (
            <p className="mt-1 opacity-60">無し</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1">
              {files.map((file) => (
                <li key={file.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono" title={file.name}>
                    {file.name}
                  </span>
                  <span className="shrink-0 whitespace-nowrap opacity-70">{toGiBLabel(file.sizeBytes)}</span>
                  {file.inUse ? (
                    <span className="shrink-0 opacity-70">開いている</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void removeConvertedFilesAndRefresh(convertedFiles, [file])}
                      className="shrink-0 rounded border border-slate-300 px-1.5 py-0.5 text-xs dark:border-slate-600"
                    >
                      消す
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => void refreshConvertedFiles(convertedFiles)}
        className="self-start rounded border border-slate-300 px-2 py-1 text-xs dark:border-slate-600"
      >
        更新
      </button>
    </SettingsPageDialog>
  );
}
