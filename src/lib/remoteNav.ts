export type Direction = 'up' | 'down' | 'left' | 'right';

interface TizenTvInputDeviceApi {
  registerKey?: (keyName: string) => void;
  registerKeyBatch?: (keys: string[]) => void;
}

declare global {
  interface Window {
    tizen?: {
      tvinputdevice?: TizenTvInputDeviceApi;
      power?: {
        request?: (resource: 'SCREEN' | 'CPU', state: 'SCREEN_NORMAL' | 'SCREEN_DIM' | 'CPU_AWAKE') => void;
        release?: (resource: 'SCREEN' | 'CPU') => void;
      };
      application?: {
        getCurrentApplication?: () => { exit?: () => void };
      };
    };
  }
}

const TIZEN_HW_KEYS = [
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'MediaPlayPause',
  'MediaPlay',
  'MediaPause',
  'MediaStop',
  'MediaTrackPrevious',
  'MediaTrackNext',
  'ColorF0Red',
  'ColorF1Green',
  'ColorF2Yellow',
  'ColorF3Blue',
];

export function registerTizenRemoteKeys(): void {
  const api = typeof window !== 'undefined' ? window.tizen?.tvinputdevice : undefined;
  if (!api) return;
  try {
    if (typeof api.registerKeyBatch === 'function') {
      api.registerKeyBatch(TIZEN_HW_KEYS);
    } else if (typeof api.registerKey === 'function') {
      for (const key of TIZEN_HW_KEYS) {
        try {
          api.registerKey(key);
        } catch {
          // ignore unsupported key per TV model
        }
      }
    }
  } catch {
    // non-Tizen environment or restricted permission
  }
}

export function getFocusableElements(container: ParentNode = document): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

export function focusPrimaryInContainer(container: ParentNode = document): HTMLElement | null {
  const preferred = container.querySelector<HTMLElement>('[data-tv-autofocus="true"]:not([disabled])');
  if (preferred) {
    preferred.focus();
    return preferred;
  }
  const all = getFocusableElements(container);
  if (all[0]) {
    all[0].focus();
    return all[0];
  }
  return null;
}

export function findNextSpatialFocusable(
  current: HTMLElement | null,
  direction: Direction,
  container: ParentNode = document,
): HTMLElement | null {
  const candidates = getFocusableElements(container);
  if (candidates.length === 0) return null;

  if (!current || !candidates.includes(current)) {
    return (
      candidates.find((c) => c.getAttribute('data-tv-autofocus') === 'true') ??
      candidates[0]
    );
  }

  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let edgeGap = 0;
    let secondary = 0;
    let sameLane = false;

    if (direction === 'right') {
      if (r.left < cur.left + 8 && dx <= 4) continue;
      if (tx <= cx + 4) continue;
      edgeGap = Math.max(0, r.left - cur.right);
      secondary = Math.abs(dy);
      sameLane = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (direction === 'left') {
      if (r.right > cur.right - 8 && dx >= -4) continue;
      if (tx >= cx - 4) continue;
      edgeGap = Math.max(0, cur.left - r.right);
      secondary = Math.abs(dy);
      sameLane = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (direction === 'down') {
      if (r.top < cur.top + 8 && dy <= 4) continue;
      if (ty <= cy + 4) continue;
      edgeGap = Math.max(0, r.top - cur.bottom);
      secondary = Math.abs(dx);
      sameLane = r.right > cur.left + 4 && r.left < cur.right - 4;
    } else {
      if (r.bottom > cur.bottom - 8 && dy >= -4) continue;
      if (ty >= cy - 4) continue;
      edgeGap = Math.max(0, cur.top - r.bottom);
      secondary = Math.abs(dx);
      sameLane = r.right > cur.left + 4 && r.left < cur.right - 4;
    }

    // Strongly prefer elements aligned in the same row (for left/right) or column (for up/down)
    const lanePenalty = sameLane ? 0 : 1000;
    const score = lanePenalty + edgeGap + secondary * (sameLane ? 0.6 : 3.5);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}
