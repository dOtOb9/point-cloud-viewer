import { useState, type RefObject } from "react";
import { createDisplayContext, type DeviceDefaults, type DisplayContext, type DisplayRenderer } from "../app/display-settings";
import { defaultRenderSettings, readDeviceProfileInput } from "../renderer/device-profile";

export function useDisplayContext(inputs: { rendererRef: RefObject<DisplayRenderer | null> }): { display: DisplayContext; deviceDefaults: DeviceDefaults } {
  const [deviceDefaults] = useState(() => defaultRenderSettings(readDeviceProfileInput()));
  const [display] = useState(() => createDisplayContext(deviceDefaults, () => inputs.rendererRef.current));
  return { display, deviceDefaults };
}
