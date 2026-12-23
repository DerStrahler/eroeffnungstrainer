import { createRoot } from 'react-dom/client';
// Schriften liegen im Paket und werden mit ausgeliefert: keine Anfrage an fremde Server (Lizenz OFL 1.1)
import '@fontsource-variable/nunito';
import '@fontsource-variable/fraunces/soft.css';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './styles.css';
import { App } from './App';

// Kurse und Rätsel werden erst bei Bedarf geladen. Ist inzwischen eine neue Fassung online, gibt es die alten Dateien
// nicht mehr: dann einmal neu laden, statt mit einem Fehler stehen zu bleiben
addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('neu-geladen') ?? 0);
  if (!navigator.onLine || Date.now() - last < 60_000) return;
  sessionStorage.setItem('neu-geladen', String(Date.now()));
  location.reload();
});

createRoot(document.getElementById('root')!).render(<App />);
