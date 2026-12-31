export interface ConvertedFile {
  id: string;
  name: string;
  sizeBytes: number;
  inUse: boolean;
}

export interface ConvertedFileDto {
  id: string;
  name: string;
  size_bytes: number;
  in_use: boolean;
}

export function toConvertedFile(dto: ConvertedFileDto): ConvertedFile {
  return { id: dto.id, name: dto.name, sizeBytes: dto.size_bytes, inUse: dto.in_use };
}
