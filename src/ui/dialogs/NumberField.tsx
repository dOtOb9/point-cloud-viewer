import type { ReactNode } from "react";

export function NumberField({
  label,
  value,
  onChange,
  min,
  step = "any",
  wide = false,
  testId,
}: {
  label: ReactNode;
  value: string;
  onChange: (text: string) => void;
  min?: number;
  step?: number | "any";
  wide?: boolean;
  testId?: string;
}) {
  return (
    <label className={`${wide ? "col-span-2 " : ""}flex flex-col gap-1 text-sm`}>
      {label}
      <input
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded border border-slate-300 bg-transparent px-2 text-sm dark:border-slate-600"
        data-testid={testId}
      />
    </label>
  );
}
