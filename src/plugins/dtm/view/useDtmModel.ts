import { useSyncExternalStore } from "react";
import type { Program } from "../../../plugin-api";
import type { DtmModel, DtmMsg } from "../model";

export function useDtmModel(program: Program<DtmModel, DtmMsg>): DtmModel {
  return useSyncExternalStore(program.subscribe, program.getModel);
}
