// Parts of the app loaded when first needed, so the first download is smaller.
import { lazy, type ComponentType } from 'react';

const RELOADED = 'asm:lazyReloaded';

/**
 * A component loaded on first use. If its file is gone (a tab left open across a new deploy asks
 * for the old file name), the page reloads once to pick up the new version.
 */
export function lazyPart<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(() =>
    load().then(
      (component) => {
        sessionStorage.removeItem(RELOADED);
        return { default: component };
      },
      (err) => {
        if (!sessionStorage.getItem(RELOADED)) {
          sessionStorage.setItem(RELOADED, '1');
          location.reload();
        }
        throw err;
      },
    ),
  );
}
