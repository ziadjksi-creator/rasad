/**
 * Fits whatever UI the AI Studio project ships to a phone, from the outside: no component is edited,
 * and anything not recognised simply keeps its original look.
 */
import { closeTopLayer } from './app/layers';
import { canShare, shareBlob } from './share';

const LAYOUT_KEY = 'rasad.layout';
const layout = (): 'cards' | 'table' => {
  try { return localStorage.getItem(LAYOUT_KEY) === 'table' ? 'table' : 'cards'; } catch { return 'cards'; }
};

function applyLayout(): void {
  document.documentElement.dataset.layout = layout();
}

/** Wide tables become cards: tag them and copy each column's header onto its cells for the labels. */
function tagTables(): void {
  for (const table of document.querySelectorAll<HTMLTableElement>('main table')) {
    const heads = [...table.querySelectorAll('thead th')];
    if (heads.length < 6) continue;
    const kind = heads[0].querySelector('input[type=checkbox]') ? 'products' : 'list';
    if (table.dataset.phone !== kind) table.dataset.phone = kind;
    const labels = heads.map((th) => (th.firstElementChild && !th.querySelector('input') ? th.firstElementChild.textContent : th.textContent)?.trim() || '');
    for (const row of table.tBodies[0]?.rows || []) {
      if (row.cells.length !== heads.length) continue;
      for (let i = 0; i < labels.length; i++) {
        const cell = row.cells[i];
        if (cell.dataset.label !== labels[i]) cell.dataset.label = labels[i];
      }
    }
  }
}

/** The user's own price, small, on every product he looks at. Drawn by CSS from data-own, so React never notices. */
const ownPrices = new Map<string, number | null>();
let asking = false;
function tagOwnPrices(): void {
  const spots: [HTMLElement, string][] = [];
  for (const row of document.querySelectorAll<HTMLTableRowElement>('main table[data-phone="products"] tbody tr')) {
    const id = row.cells[1]?.querySelector('.font-mono')?.textContent?.trim();
    if (id) spots.push([row.cells[1], id]);
  }
  const drawer = document.querySelector('[aria-label="إغلاق النافذة"]')?.parentElement?.querySelector('aside');
  const title = drawer?.querySelector('h2');
  const open = drawer?.querySelector('.font-mono')?.textContent?.trim();
  if (title && open) spots.push([title, open]);
  const unknown = new Set<string>();
  for (const [el, id] of spots) {
    const price = ownPrices.get(id);
    if (price === undefined) unknown.add(id);
    const text = price ? `سعري ${price.toFixed(2)}` : '';
    if ((el.dataset.own || '') !== text) {
      if (text) el.dataset.own = text;
      else delete el.dataset.own;
    }
  }
  if (!unknown.size || asking) return;
  asking = true;
  fetch('/api/phone/own/prices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [...unknown] }) })
    .then((r) => r.json())
    .then((got: Record<string, number | null>) => { for (const id of unknown) ownPrices.set(id, got[id] ?? null); })
    .catch(() => { for (const id of unknown) ownPrices.set(id, null); })
    .finally(() => { asking = false; tagOwnPrices(); });
}

/** Filters fold away behind one button, and the page knows whether there is any product yet. */
function tagScreen(): void {
  const root = document.documentElement;
  const sort = document.querySelector('main select[aria-label="ترتيب النتائج"]');
  const row = sort?.parentElement;
  if (row && !row.classList.contains('phone-filters')) {
    row.classList.add('phone-filters');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'phone-filters-toggle';
    btn.onclick = () => root.toggleAttribute('data-filters');
    const own = document.createElement('button');
    own.type = 'button';
    own.className = 'phone-own-home';
    own.textContent = 'قارن أسعاري بالسوق';
    own.onclick = () => dispatchEvent(new Event('phone:own'));
    row.before(own, btn);
  }
  if (row) {
    const active = [...row.querySelectorAll('select')].filter((s) => s.selectedIndex > 0).length;
    const label = active ? `الفلاتر والترتيب (${active})` : 'الفلاتر والترتيب';
    const btn = row.previousElementSibling as HTMLElement | null;
    if (btn?.className === 'phone-filters-toggle' && btn.textContent !== label) btn.textContent = label;
  }
  const search = document.querySelector('main input[type=search]');
  const empty = Boolean(search && !document.querySelector('main tbody td:nth-child(3)') && /\/\s*0(?!\d)/.test(document.querySelector('main')?.textContent?.slice(0, 600) || ''));
  root.toggleAttribute('data-empty', empty);
  root.toggleAttribute('data-manual', Boolean(document.querySelector('main textarea')));
}

/** The row of numbers on top of the first screen. */
function tagKpis(): void {
  const label = [...document.querySelectorAll('main span, main div')].find((e) => e.childElementCount === 0 && /^(اكتمال الفحص التلقائي|المنتجات المفحوصة)/.test(e.textContent?.trim() || ''));
  const grid = label?.closest('.grid, [class*="grid-cols"]');
  if (grid && !grid.classList.contains('lk-kpis')) grid.classList.add('lk-kpis');
}

/** Version and layout switch, at the bottom of the side menu. */
function addMenuFooter(version: string): void {
  const aside = document.querySelector('aside nav')?.parentElement;
  if (!aside || aside.querySelector('.phone-footer')) return;
  const box = document.createElement('div');
  box.className = 'phone-footer';
  const draw = (): void => {
    box.innerHTML = `<button type="button">عرض المنتجات: <b>${layout() === 'cards' ? 'بطاقات' : 'جدول'}</b></button>
      <div>إصدار التطبيق <span dir="ltr">${version}</span></div>`;
    box.querySelector('button')!.onclick = () => {
      try { localStorage.setItem(LAYOUT_KEY, layout() === 'cards' ? 'table' : 'cards'); } catch { /* private mode */ }
      applyLayout();
      draw();
    };
  };
  draw();
  aside.append(box);
  // Among the menu's own entries, not under them
  const own = document.createElement('button');
  own.type = 'button';
  own.className = 'phone-own-menu';
  own.textContent = 'أسعاري والسوق';
  own.onclick = () => {
    [...document.querySelectorAll<HTMLElement>('button[aria-label="إغلاق القائمة"]')].find(onScreen)?.click();
    dispatchEvent(new Event('phone:own'));
  };
  aside.querySelector('nav')!.after(own);
  aside.setAttribute('data-own-menu', '');
}

const onScreen = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
};

/** Android back: close what is open, then return to the first tab. False when there is nothing left. */
export function goBack(): boolean {
  if (closeTopLayer()) return true;
  const close = [...document.querySelectorAll<HTMLElement>('button[aria-label^="إغلاق"]')].reverse().find(onScreen);
  if (close) {
    close.click();
    return true;
  }
  // Pasting box opened from the start screen: back returns there
  if (document.documentElement.matches('[data-empty][data-manual]')) {
    const toggle = [...document.querySelectorAll<HTMLElement>('main button')].find((b) => /باركودات يدوي/.test(b.textContent || ''));
    if (toggle) {
      toggle.click();
      return true;
    }
  }
  const home = document.querySelector<HTMLElement>('aside nav button');
  const others = [...document.querySelectorAll('aside nav button')].slice(1);
  if (home && others.some((b) => b.className !== home.className && others.filter((o) => o.className === b.className).length === 1 && others.length > 1)) {
    home.click();
    return true;
  }
  return false;
}

export function adaptUi(version: string): void {
  // The bottom bar would sit on the keyboard and cover the field being typed in
  const typing = (): void => void document.documentElement.toggleAttribute('data-typing',
    Boolean(document.activeElement?.matches('textarea, input:not([type=checkbox], [type=radio], [type=file])')));
  addEventListener('focusin', typing);
  addEventListener('focusout', () => setTimeout(typing, 120)); // a tap on a button must land before the bar returns
  addEventListener('phone:own-file', () => { ownPrices.clear(); tagOwnPrices(); });
  applyLayout();
  let queued = false;
  let ran = 0;
  const pass = (): void => {
    queued = false;
    ran = performance.now();
    tagTables();
    tagScreen();
    tagKpis();
    tagOwnPrices();
    addMenuFooter(version);
  };
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    // At once after a pause, at most five times a second while the page keeps changing
    const wait = 200 - (performance.now() - ran);
    if (wait > 0) setTimeout(() => requestAnimationFrame(pass), wait);
    else requestAnimationFrame(pass);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Android greys out .xlsx files when the picker is given a list of extensions
  document.addEventListener('click', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'file') e.target.removeAttribute('accept');
  }, true);

  // A new tab starts at its top, not where the previous one was scrolled to
  document.addEventListener('click', (e) => {
    if ((e.target as Element).closest?.('aside nav button')) scrollTo(0, 0);
  });
  document.addEventListener('change', (e) => {
    if (e.target instanceof HTMLSelectElement) requestAnimationFrame(tagScreen);
  });

  if (!canShare()) return;
  const blobs = new Map<string, Blob>();
  const create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (obj: Blob | MediaSource) => {
    const url = create(obj);
    if (obj instanceof Blob) {
      blobs.set(url, obj);
      setTimeout(() => blobs.delete(url), 60_000);
    }
    return url;
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    const blob = this.download ? blobs.get(this.href) : undefined;
    if (blob) void shareBlob(this.download, blob);
    else click.call(this);
  };
}
