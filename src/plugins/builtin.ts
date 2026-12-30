import type { PcvPlugin } from "../plugin-api";
import { exportPlugin } from "./export";
import { mapPlugin } from "./map";
import { viewPlugin } from "./view";

export const builtinPlugins: readonly PcvPlugin[] = [
  exportPlugin,
  viewPlugin,
  mapPlugin,
];
