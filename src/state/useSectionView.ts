import { useState, type RefObject } from "react";
import { setLayerSectionLineHistory, type LayerContext } from "../app/layer-operations";
import { createSectionViewContext, type SectionViewContext, type SectionViewState } from "../app/section-view";
import type { DataSource } from "../datasource/api/DataSource";
import { useStore } from "./useStore";

export type SectionViewInputs = Pick<SectionViewContext, "reportError"> & {
  sourceRef: RefObject<DataSource | null>;
  layers: LayerContext;
};

export interface SectionViewHook {
  sectionView: SectionViewState;
  sectionContext: SectionViewContext;
}

export function useSectionView(inputs: SectionViewInputs): SectionViewHook {
  const [sectionContext] = useState(() =>
    createSectionViewContext({
      getSource: () => inputs.sourceRef.current,
      getLayersState: inputs.layers.state.get,
      reportError: inputs.reportError,
      setSectionLineHistory: (id, history) => setLayerSectionLineHistory(inputs.layers, id, history),
    }),
  );
  const sectionView = useStore(sectionContext.state);
  return { sectionView, sectionContext };
}
