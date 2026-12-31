import type { ConversionPreview, PreviewNodeInfo } from "../api/DataSource";

export interface PreviewNodeDto {
  key: string;
  position_key: string;
  point_count: number;
  bounds_min: [number, number, number];
  bounds_max: [number, number, number];
}

export interface ConversionPreviewDto {
  conversion_id: number;
  total_points: number;
  has_color: boolean;
  bounds_min: [number, number, number];
  bounds_max: [number, number, number];
  nodes: PreviewNodeDto[];
  replacements: { old_key: string; new_key: string }[];
}

export interface PreviewAccess {
  readNode(conversionId: number, key: string): Promise<ArrayBuffer>;
  discard(conversionId: number): Promise<void>;
}

function toPreviewNodeInfo(dto: PreviewNodeDto): PreviewNodeInfo {
  return {
    key: dto.key,
    positionKey: dto.position_key,
    pointCount: dto.point_count,
    boundsMin: dto.bounds_min,
    boundsMax: dto.bounds_max,
  };
}

export function toConversionPreview(dto: ConversionPreviewDto, access: PreviewAccess): ConversionPreview {
  const conversionId = dto.conversion_id;
  return {
    conversionId,
    totalPoints: dto.total_points,
    hasColor: dto.has_color,
    boundsMin: dto.bounds_min,
    boundsMax: dto.bounds_max,
    nodes: dto.nodes.map(toPreviewNodeInfo),
    replacements: dto.replacements.map((r) => ({ oldKey: r.old_key, newKey: r.new_key })),
    readNode: (key) => access.readNode(conversionId, key),
    discard: () => access.discard(conversionId),
  };
}

export interface PreviewRelay {
  receive(dto: ConversionPreviewDto): void;
  follow(conversionId: number | null): void;
}

export function createPreviewRelay(
  onPreview: (preview: ConversionPreview) => void,
  access: PreviewAccess,
): PreviewRelay {
  let followed: { conversionId: number | null } | null = null;
  const arrivedBeforeTheIdWasKnown: ConversionPreviewDto[] = [];
  const deliver = (dto: ConversionPreviewDto) => onPreview(toConversionPreview(dto, access));
  return {
    receive(dto) {
      if (followed === null) {
        arrivedBeforeTheIdWasKnown.push(dto);
        return;
      }
      if (dto.conversion_id === followed.conversionId) deliver(dto);
    },
    follow(conversionId) {
      followed = { conversionId };
      for (const dto of arrivedBeforeTheIdWasKnown.splice(0)) {
        if (dto.conversion_id === conversionId) deliver(dto);
      }
    },
  };
}
