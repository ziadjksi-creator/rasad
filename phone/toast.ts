let el: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Messages from the phone layer itself (updates, files); the app has its own toast for the rest. */
export function toast(text: string): void {
  if (!el) {
    el = document.createElement('div');
    el.className = 'phone-toast';
    el.setAttribute('role', 'status'); // read aloud by the phone's screen reader
    document.body.append(el);
  }
  el.textContent = text;
  el.dataset.show = '1';
  clearTimeout(timer);
  timer = setTimeout(() => el && delete el.dataset.show, Math.max(3000, text.length * 65));
}
