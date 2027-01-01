export function blockPageZoom(target: EventTarget): () => void {
  const cancelPinchWheel = (e: Event) => {
    if ((e as WheelEvent).ctrlKey) e.preventDefault();
  };
  target.addEventListener("wheel", cancelPinchWheel, { passive: false, capture: true });
  return () => target.removeEventListener("wheel", cancelPinchWheel, { capture: true });
}
