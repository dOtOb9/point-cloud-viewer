import type { PcvPlugin } from "../plugin-api";
import { dtmPlugin } from "./dtm";
import { exportPlugin } from "./export";
import { mapPlugin } from "./map";
import { viewPlugin } from "./view";

export const builtinPlugins: readonly PcvPlugin[] = [
  exportPlugin,
  viewPlugin,
  dtmPlugin,
  mapPlugin,
];
