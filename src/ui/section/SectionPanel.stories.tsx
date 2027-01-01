import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { addLayerToList, createLayerContext } from "../../app/layer-operations";
import { newHistory } from "../../app/section-math";
import { createSectionViewContext, INITIAL_SECTION_VIEW_STATE } from "../../app/section-view";
import type { SectionPoints } from "../../datasource/api/section-profile";
import type { SectionLineState, ViewerLayer } from "../../state/layers";
import { useStore } from "../../state/useStore";
import { SectionPanel } from "./SectionPanel";

const LENGTH_M = 40;
const POINT_COUNT = 6000;
const WORDS_PER_POINT = 3;
const BUILDING = { from: 14, to: 24, height: 8 };

function groundHeight(s: number): number {
  return 2 + s * 0.08 + Math.sin(s / 4) * 0.4;
}

function scatter(i: number, seed: number): number {
  const spread = Math.sin((i + 1) * seed) * 43758.5453;
  return spread - Math.floor(spread);
}

function inventedPoints(): SectionPoints {
  const floats = new Float32Array(POINT_COUNT * WORDS_PER_POINT);
  for (let i = 0; i < POINT_COUNT; i += 1) {
    const s = scatter(i, 12.9898) * LENGTH_M;
    const onBuilding = i % 4 === 0 && s > BUILDING.from && s < BUILDING.to;
    const aboveGround = onBuilding ? scatter(i, 78.233) * BUILDING.height : scatter(i, 39.425) * 0.25;
    floats[i * WORDS_PER_POINT] = s;
    floats[i * WORDS_PER_POINT + 1] = groundHeight(s) + aboveGround;
  }
  return {
    count: POINT_COUNT,
    thinned: false,
    hasColor: false,
    sRange: { min: 0, max: LENGTH_M },
    zRange: { min: 1.5, max: 14 },
    floats,
    words: new Uint32Array(floats.buffer),
  };
}

function inventedGroundLine(): SectionLineState {
  const points = new Float32Array(Array.from({ length: LENGTH_M + 1 }, (_, s) => [s, groundHeight(s)]).flat());
  const line = { points, groundPoints: POINT_COUNT, cells: LENGTH_M };
  return { original: line, history: newHistory(line) };
}

function sectionLayer(line: SectionLineState | undefined): ViewerLayer {
  const layer = {
    id: "layer-1",
    name: "作り物の点群 断面",
    info: { crs: { name: "平面直角座標系", kind: "plane-rectangular", horizontalUnitToMeter: 1, verticalUnitToMeter: 1 } },
    section: { a: [0, 0, 0], b: [LENGTH_M, 0, 0], up: [0, 0, 1], thickness: 1, sourceLayerId: "source", linePreset: "ground", line },
  };
  return layer as unknown as ViewerLayer;
}

function openedPanelContexts(line: SectionLineState | undefined) {
  const layers = createLayerContext({
    getRenderer: () => null,
    getSource: () => null,
    lastLayerRemoved: () => {},
    reportError: () => {},
  });
  addLayerToList(layers, sectionLayer(line));
  const section = createSectionViewContext(
    { getSource: () => null, getLayersState: layers.state.get, reportError: () => {}, setSectionLineHistory: () => {} },
    { ...INITIAL_SECTION_VIEW_STATE, openLayerId: "layer-1", points: inventedPoints() },
  );
  return { layers, section };
}

function OpenedSectionPanel({ line }: { line: SectionLineState | undefined }) {
  const [{ layers, section }] = useState(() => openedPanelContexts(line));
  const sectionView = useStore(section.state);
  return <SectionPanel layers={layers} section={{ sectionView, sectionContext: section }} glassEnabled={false} />;
}

const meta = {
  component: OpenedSectionPanel,
} satisfies Meta<typeof OpenedSectionPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithGroundLine: Story = { args: { line: inventedGroundLine() } };
export const WithoutGroundLine: Story = { args: { line: undefined } };
