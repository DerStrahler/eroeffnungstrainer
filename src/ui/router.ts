import { useSyncExternalStore } from 'react';

const sub = (f: () => void) => {
  addEventListener('hashchange', f);
  return () => removeEventListener('hashchange', f);
};
export const useRoute = (): string[] => {
  const h = useSyncExternalStore(sub, () => location.hash);
  return h.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
};
export const href = (...parts: string[]): string => `#/${parts.map(encodeURIComponent).join('/')}`;
export const go = (...parts: string[]): void => {
  location.hash = href(...parts);
};
export const replace = (...parts: string[]): void => {
  history.replaceState(null, '', href(...parts));
  dispatchEvent(new HashChangeEvent('hashchange'));
};
