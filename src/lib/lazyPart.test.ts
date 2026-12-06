import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadOrReload } from './lazyPart';

function fakeStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('loadOrReload (a tab left open across a deploy)', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', fakeStorage());
  });

  it('reloads once when a part fails to load, then gives up and shows the error', async () => {
    const reload = vi.fn();
    const gone = () => Promise.reject(new Error('Failed to fetch dynamically imported module'));
    await expect(loadOrReload(gone, reload)).rejects.toThrow();
    expect(reload).toHaveBeenCalledTimes(1);
    await expect(loadOrReload(gone, reload)).rejects.toThrow();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('allows another reload after a part loads fine again', async () => {
    const reload = vi.fn();
    const gone = () => Promise.reject(new Error('gone'));
    await expect(loadOrReload(gone, reload)).rejects.toThrow();
    expect(await loadOrReload(() => Promise.resolve('part'), reload)).toBe('part');
    await expect(loadOrReload(gone, reload)).rejects.toThrow();
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
