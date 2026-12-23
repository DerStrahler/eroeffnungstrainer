import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { analyse, type Report } from '../lib/analysis';
import { useStore } from '../lib/store';
import { applyFilter, buildTree } from '../lib/tree';
import type { Color, Game, Tree } from '../lib/types';

interface Data {
  games: Game[];
  trees: Record<Color, Tree>;
  reports: Record<Color, Report>;
  byId: Map<string, Game>;
}
const Ctx = createContext<Data | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const all = useStore((s) => s.games);
  const filter = useStore((s) => s.settings.filter);
  const maxMove = useStore((s) => s.settings.maxMove);
  const evals = useStore((s) => s.evals);
  const v = useStore((s) => s.evalsV);
  const base = useMemo(() => {
    const games = applyFilter(all, filter);
    return {
      games,
      byId: new Map(games.map((g) => [g.id, g])),
      trees: { white: buildTree(games, 'white', maxMove * 2), black: buildTree(games, 'black', maxMove * 2) },
    };
  }, [all, filter, maxMove]);
  const data = useMemo(
    () => ({
      ...base,
      reports: { white: analyse(base.trees.white, base.games, 'white', evals), black: analyse(base.trees.black, base.games, 'black', evals) },
    }),
    // v zeigt an, dass sich der Inhalt von evals geändert hat
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, evals, v],
  );
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export function useData(): Data {
  const d = useContext(Ctx);
  if (!d) throw new Error('DataProvider fehlt');
  return d;
}
