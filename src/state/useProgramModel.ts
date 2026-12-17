import { useSyncExternalStore } from "react";
import type { Program } from "../app/tea";

export function useProgramModel<Model, Msg>(program: Program<Model, Msg>): Model {
  return useSyncExternalStore(program.subscribe, program.getModel);
}
