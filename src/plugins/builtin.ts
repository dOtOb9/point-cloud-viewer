import type { PcvPlugin } from "../plugin-api";
import { mapPlugin } from "./map";
import { viewPlugin } from "./view";

export const builtinPlugins: readonly PcvPlugin[] = [viewPlugin, mapPlugin];
