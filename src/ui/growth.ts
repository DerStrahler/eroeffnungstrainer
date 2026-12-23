import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { GrowthEvent, TreeModel } from '../lib/growth';
import type { Pack } from '../lib/pack';
import { growthEvents, snapshotOf, treeModel as treeOf } from '../lib/repertoire';
import { useStore } from '../lib/store';

/**
 * Baum eines Pakets mit allem, was seit dem letzten Ansehen gewachsen ist.
 * Die Ereignisse werden beim ersten Anzeigen festgelegt; done() merkt sich den neuen Stand.
 */
export function useGrowth(pack: Pack | undefined): { model: TreeModel | null; events: GrowthEvent[]; done: () => void } {
  const cards = useStore((s) => s.cards);
  const save = useStore((s) => s.saveProgress);
  const model = useMemo(() => (pack ? treeOf(pack, cards) : null), [pack, cards]);
  const [events] = useState(() => (pack && model ? growthEvents(useStore.getState().progress.snaps[pack.id], model) : []));
  const done = useCallback(() => {
    if (!pack || !model) return;
    void save({ snaps: { ...useStore.getState().progress.snaps, [pack.id]: snapshotOf(model) } });
  }, [pack, model, save]);
  // Beim allerersten Ansehen gibt es nichts zu feiern, nur den Stand zu merken. Wachstum gilt als gesehen, sobald es
  // gezeigt wird: Die Animation hat ihre Ereignisse schon, und wer die Seite vorher verlässt, bekommt es nicht doppelt.
  const marked = useRef(false);
  useEffect(() => {
    if (!pack || !model || marked.current) return;
    if (events.length || !useStore.getState().progress.snaps[pack.id]) {
      marked.current = true;
      done();
    }
  }, [pack, model, done, events]);
  return { model, events, done };
}

