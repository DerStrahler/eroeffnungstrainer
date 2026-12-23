import type { Stage } from '../lib/growth';
import { STAGE_NAME } from '../lib/growth';

export const medalClass = (s: Stage): string => (s === 'gold' ? 'gold' : s === 'silber' ? 'silver' : s === 'bronze' ? 'bronze' : 'none');

export function Medal({ stage, label = true }: { stage: Stage; label?: boolean }) {
  return (
    <span className={`medal ${medalClass(stage)}`} title={STAGE_NAME[stage]}>
      {label ? STAGE_NAME[stage] : <span className="sr">{STAGE_NAME[stage]}</span>}
    </span>
  );
}

export function MedalCounts({ c }: { c: Record<Stage, number> }) {
  return (
    <span className="medals">
      {(['gold', 'silber', 'bronze'] as Stage[]).map((s) => (
        <span key={s} className={`medal ${medalClass(s)}`} title={STAGE_NAME[s]}>
          {c[s]} <span className="sr">{STAGE_NAME[s]}</span>
        </span>
      ))}
    </span>
  );
}
