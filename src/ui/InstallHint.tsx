// Hinweis nur für iPhone und iPad: Safari löscht den Speicher einer Seite nach sieben Tagen ohne Besuch, also auch den
// Lernstand. Als App auf dem Home-Bildschirm bleibt er erhalten. Beide Speicher sind getrennt, deshalb kommt der Hinweis
// schon vor dem ersten Lernen. https://webkit.org/tracking-prevention/
import { useState } from 'react';
import { href } from './router';

const KEY = 'eroeffnungstrainer.homescreen';

/** „iPhone“ oder „iPad“, wenn die App dort in einem normalen Browserfenster läuft, sonst null */
export function iosTab(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { standalone?: boolean } = navigator, standalone = matchMedia('(display-mode: standalone)').matches): 'iPhone' | 'iPad' | null {
  if (nav.standalone || standalone) return null;
  if (/iPhone|iPod/.test(nav.userAgent)) return 'iPhone';
  // iPads geben sich als Mac aus, haben aber einen Touchscreen
  return /iPad/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1) ? 'iPad' : null;
}

/** learned = es gibt schon einen Lernstand, der mit umziehen muss */
export function InstallHint({ learned = false }: { learned?: boolean }) {
  const [device] = useState(() => iosTab());
  const [gone, setGone] = useState(() => learned && localStorage.getItem(KEY) === 'aus');
  if (!device || gone) return null;
  return (
    <div className="note warn install" role="note">
      <p>
        <b>{learned ? 'Schütze deinen Lernstand:' : `Auf dem ${device} zuerst:`}</b> Tippe auf „Teilen“ (manchmal hinter „…“), dann auf „Zum Home-Bildschirm“, und öffne die App ab jetzt von dort. Im Browser löscht dein {device} den Lernstand nach sieben Tagen ohne Besuch.
      </p>
      {learned && (
        <>
          <p>
            Dein bisheriger Lernstand zieht nicht von selbst um: Sichere ihn vorher unter <a href={href('daten')}>Daten</a> als Datei und lade sie dort in der neuen App.
          </p>
          <button
            onClick={() => {
              localStorage.setItem(KEY, 'aus');
              setGone(true);
            }}
          >
            Verstanden
          </button>
        </>
      )}
    </div>
  );
}
