import { describe, expect, it, vi } from "vitest";
import type { ConversionPreview } from "../api/DataSource";
import { createPreviewRelay, toConversionPreview, type ConversionPreviewDto, type PreviewAccess } from "./conversion-preview";

function previewDto(conversionId: number, key: string, replacements: ConversionPreviewDto["replacements"] = []): ConversionPreviewDto {
  return {
    conversion_id: conversionId,
    total_points: 2_000_000,
    has_color: true,
    bounds_min: [0, 0, 0],
    bounds_max: [10, 10, 1],
    nodes: [{ key, position_key: key.split("@")[0], point_count: 5, bounds_min: [0, 0, 0], bounds_max: [1, 1, 1] }],
    replacements,
  };
}

function fakeAccess(): PreviewAccess & { readNode: ReturnType<typeof vi.fn>; discard: ReturnType<typeof vi.fn> } {
  return {
    readNode: vi.fn(async () => new ArrayBuffer(4)),
    discard: vi.fn(async () => {}),
  };
}

describe("toConversionPreview", () => {
  it("maps the event to the DataSource shape with positionKey and the replacements", () => {
    const preview = toConversionPreview(
      previewDto(3, "cell-1-2@g2", [{ old_key: "cell-1-2@g1", new_key: "cell-1-2@g2" }]),
      fakeAccess(),
    );
    expect(preview.conversionId).toBe(3);
    expect(preview.totalPoints).toBe(2_000_000);
    expect(preview.hasColor).toBe(true);
    expect(preview.nodes).toEqual([
      { key: "cell-1-2@g2", positionKey: "cell-1-2", pointCount: 5, boundsMin: [0, 0, 0], boundsMax: [1, 1, 1] },
    ]);
    expect(preview.replacements).toEqual([{ oldKey: "cell-1-2@g1", newKey: "cell-1-2@g2" }]);
  });

  it("reads and discards on the conversion the preview belongs to", async () => {
    const access = fakeAccess();
    const preview = toConversionPreview(previewDto(3, "cell-0-0@g1"), access);
    await preview.readNode("cell-0-0@g1");
    await preview.discard();
    expect(access.readNode).toHaveBeenCalledWith(3, "cell-0-0@g1");
    expect(access.discard).toHaveBeenCalledWith(3);
  });
});

describe("createPreviewRelay", () => {
  it("holds the previews that arrive before the conversion id is known and hands over only that conversion's, in order", () => {
    const received: ConversionPreview[] = [];
    const relay = createPreviewRelay((p) => received.push(p), fakeAccess());
    relay.receive(previewDto(4, "cell-0-0@g1"));
    relay.receive(previewDto(5, "cell-9-9@g1"));
    relay.receive(previewDto(5, "cell-9-9@g2"));
    expect(received).toEqual([]);

    relay.follow(5);
    relay.receive(previewDto(4, "cell-0-0@g2"));
    relay.receive(previewDto(5, "cell-9-9@g3"));

    expect(received.map((p) => p.nodes[0].key)).toEqual(["cell-9-9@g1", "cell-9-9@g2", "cell-9-9@g3"]);
  });

  it("hands over nothing when the conversion has no id", () => {
    const received: ConversionPreview[] = [];
    const relay = createPreviewRelay((p) => received.push(p), fakeAccess());
    relay.receive(previewDto(1, "cell-0-0@g1"));
    relay.follow(null);
    relay.receive(previewDto(1, "cell-0-0@g2"));
    expect(received).toEqual([]);
  });
});
