import type { ReactNode } from "react";

export function RenderedByPlugin({ render }: { render: () => ReactNode }) {
  return <>{render()}</>;
}
