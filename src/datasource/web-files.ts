export interface WebFiles {
  register(file: File): string;
  registered(key: string): File | undefined;
  ofCloud: Map<number, File>;
}

export function createWebFiles(): WebFiles {
  const files = new Map<string, File>();
  let nextNumber = 0;
  return {
    register(file) {
      const key = `file:${nextNumber++}`;
      files.set(key, file);
      return key;
    },
    registered: (key) => files.get(key),
    ofCloud: new Map(),
  };
}
