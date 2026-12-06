// Parts of the app loaded when first needed, so the first download is smaller.
import { lazy, type ComponentType } from 'react';

const RELOADED = 'asm:lazyReloaded';

/**
 * A component loaded on first use. If its file is gone (a tab left open across a new deploy asks
 * for the old file name), the page reloads once to pick up the new version.
 */
export function lazyPart<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(() => loadOrReload(load).then((component) => ({ default: component })));
}

/**
 * Loads a part of the app. On failure the page reloads, but only once per tab until a load works
 * again, so a part that is really broken shows an error instead of reloading forever.
 */
export function loadOrReload<T>(load: () => Promise<T>, reload: () => void = () => location.reload()): Promise<T> {
  return load().then(
    (part) => {
      sessionStorage.removeItem(RELOADED);
      return part;
    },
    (err) => {
      if (!sessionStorage.getItem(RELOADED)) {
        sessionStorage.setItem(RELOADED, '1');
        reload();
      }
      throw err;
    },
  );
}
