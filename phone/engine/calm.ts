/**
 * He comes first. A finger on the screen puts the background work to sleep: reading shops and finding names go
 * on a second after the last touch. Never for longer than eight seconds at a time, so an update still ends.
 */
const REST = 1000;
const LONGEST = 8000;
let touched = 0;
export const touch = (): void => { touched = Date.now(); };
export async function calm(): Promise<void> {
  const from = Date.now();
  for (let left = touched + REST - from; left > 0 && Date.now() - from < LONGEST; left = touched + REST - Date.now()) await new Promise((r) => setTimeout(r, Math.min(left, 400)));
}
