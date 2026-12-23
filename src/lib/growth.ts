/*
 * Datenmodell des Wachstumsbaums. Jede Variante eines Pakets ist ein Ast.
 * Die Stufe ergibt sich aus den Wiederholungsabständen der Stellungen dieser Variante (siehe srs.ts STEPS):
 *   knospe  noch nie geübt
 *   lernend begonnen, aber noch nicht jede eigene Stellung einmal richtig
 *   bronze  jede eigene Stellung mindestens einmal richtig
 *   silber  jede Stellung mit Abstand von mindestens 7 Tagen
 *   gold    jede Stellung mit Abstand von mindestens 35 Tagen
 * Unabhängig von der Stufe kann ein Ast fällige Wiederholungen haben: Dann welkt er, bis er geübt ist.
 */
import type { Priority } from './pack';

export type Stage = 'knospe' | 'lernend' | 'bronze' | 'silber' | 'gold';
export const STAGES: Stage[] = ['knospe', 'lernend', 'bronze', 'silber', 'gold'];
export const STAGE_NAME: Record<Stage, string> = { knospe: 'Knospe', lernend: 'Wächst', bronze: 'Bronze', silber: 'Silber', gold: 'Gold' };

export interface Branch {
  id: string;
  parent: string | null;
  name: string;
  priority: Priority;
  /** Halbzüge der Variante; bestimmt die Länge des Asts */
  plies: number;
  /** Halbzug, an dem der Ast abzweigt */
  fork: number;
  stage: Stage;
  /** Fortschritt zur nächsten Stufe, 0 bis 1 */
  progress: number;
  /** fällige Stellungen in dieser Variante */
  due: number;
  /** Stellungen, die zu dieser Variante gehören (eigene Züge) */
  size: number;
}

export interface TreeModel {
  packId: string;
  name: string;
  branches: Branch[];
}

/** Was sich seit dem letzten Ansehen verändert hat; der Baum spielt dazu eine Animation ab */
export interface GrowthEvent {
  branch: string;
  kind: 'spross' | 'stufe' | 'gegossen';
  from?: Stage;
  to?: Stage;
}
