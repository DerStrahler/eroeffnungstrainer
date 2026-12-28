import { TIME_CLASSES } from '../lib/echo';
import { useStore } from '../lib/store';
import { Progress, TC, num } from './bits';

/** Einstellungen des Partie-Echos: welche Partien zählen und ob neue Gegnerzüge von selbst ins Repertoire kommen */
export function EchoOptions() {
  const tcs = useStore((s) => s.settings.echoTcs);
  const grow = useStore((s) => s.settings.echoGrow);
  const setTcs = useStore((s) => s.setEchoTcs);
  const setGrow = useStore((s) => s.setEchoGrow);
  return (
    <div className="echo-options">
      <div className="chips" role="group" aria-label="Diese Partien zählen im Partie-Echo">
        <span className="muted">Diese Partien zählen:</span>
        {TIME_CLASSES.map((tc) => {
          const on = tcs.includes(tc);
          return (
            <button key={tc} type="button" className="chip" aria-pressed={on} onClick={() => void setTcs(TIME_CLASSES.filter((x) => (x === tc ? !on : tcs.includes(x))))}>
              {TC[tc]}
            </button>
          );
        })}
      </div>
      <button type="button" className="switch" role="switch" aria-checked={grow} onClick={() => setGrow(!grow)}>
        Neue Gegnerzüge automatisch ins Repertoire aufnehmen
      </button>
      <EchoGrowth />
    </div>
  );
}

/** Was die automatische Aufnahme gerade tut und was dabei herausgekommen ist */
function EchoGrowth() {
  const growing = useStore((s) => s.growing);
  const grown = useStore((s) => s.grown);
  const arrowing = useStore((s) => s.arrowing);
  if (growing) return <Progress value={growing.done} max={growing.total} label={`Neue Äste wachsen: ${num(growing.done)} von ${num(growing.total)}`} />;
  return (
    <>
      {grown > 0 && (
        <p className="small muted" role="status">
          {grown === 1 ? 'Ein neuer Ast ist' : `${num(grown)} neue Äste sind`} aus deinen Partien entstanden.
        </p>
      )}
      {arrowing && <Progress value={arrowing.done} max={arrowing.total} label={`Antwortpfeile entstehen: ${num(arrowing.done)} von ${num(arrowing.total)}`} />}
    </>
  );
}
