export function buildPreviewNodeRequestPath(conversionId: number, key: string): string {
  return `preview/${conversionId}/${key}`;
}

export function buildNodeRequestPath(generation: number, key: string): string {
  return `${generation}/${key}`;
}
