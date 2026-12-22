/** Open phone layers (scanner, sheets), newest last: the Android back button closes them one by one. */
const layers: (() => void)[] = [];
export function pushLayer(close: () => void): () => void {
  layers.push(close);
  return () => {
    const i = layers.lastIndexOf(close);
    if (i >= 0) layers.splice(i, 1);
  };
}
export function closeTopLayer(): boolean {
  const close = layers.pop(); // popped now, so two quick back presses close two layers
  close?.();
  return Boolean(close);
}
