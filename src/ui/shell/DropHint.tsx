import { glassSurfaceClass } from "../common/glass";

export function DropHint({ glassEnabled }: { glassEnabled: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/40">
      <p className={`rounded-2xl ${glassSurfaceClass(glassEnabled)} px-6 py-4 text-lg font-semibold shadow-2xl`}>
        ここにドロップして開く
      </p>
    </div>
  );
}
