import { useEffect, useState, type RefObject } from "react";
import { createDisplayContext, type DeviceDefaults, type DisplayContext, type DisplayRenderer } from "../app/display-settings";
import { defaultRenderSettings, readDeviceProfileInput } from "../renderer/device-profile";
import { applyMotionAttribute, readStoredAnimationEnabled } from "./motion-setting";
import { getLocalStorage } from "./setting-storage";

export function useDisplayContext(inputs: { rendererRef: RefObject<DisplayRenderer | null> }): { display: DisplayContext; deviceDefaults: DeviceDefaults } {
  const [deviceDefaults] = useState(() => defaultRenderSettings(readDeviceProfileInput()));
  const [display] = useState(() =>
    createDisplayContext(deviceDefaults, readStoredAnimationEnabled(getLocalStorage()), () => inputs.rendererRef.current),
  );
  useEffect(() => applyMotionAttribute(document.documentElement, display.settings.get().animationEnabled), [display]);
  return { display, deviceDefaults };
}
