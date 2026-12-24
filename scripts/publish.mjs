// Bereitet die Veröffentlichung auf GitHub Pages vor. Lädt selbst nichts hoch, sondern nennt am Ende die Befehle dafür.
//
// Aufruf: node scripts/publish.mjs <GitHub-Konto> [Projektname]
//
// Ergebnis in .online/ (steht in .gitignore), beides ohne die Vorgeschichte dieses Projekts:
//   quelle/  Zweig main:     der Quellcode des letzten Commits, ohne private Notizen
//   seite/   Zweig gh-pages: die fertige App, gebaut aus genau diesem Quellcode
// Beim nächsten Mal kommt je ein Commit dazu, damit genügt ein normales Hochladen.
//
// Vorher muss es eine Datei .privat geben: je Zeile ein Wort, das nie nach außen darf (Benutzernamen, Mail-Namen).
// Findet das Skript eines davon oder einen Schlüssel aus .env.local, bricht es ab.
import { execFileSync, execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [account = '', repo = 'eroeffnungstrainer'] = process.argv.slice(2);
if (!/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(account) || !/^[\w.-]+$/.test(repo)) {
  console.error('Aufruf: node scripts/publish.mjs <GitHub-Konto> [Projektname]');
  process.exit(1);
}
const SOURCE_URL = `https://github.com/${account}/${repo}`;
const SITE_URL = `https://${account.toLowerCase()}.github.io/${repo}/`;

/** Bleibt daheim: Recherchenotizen mit Statistik aus eigenen Partien, die Liste offener Punkte und Einstellungen dieses Rechners */
const PRIVATE = ['.claude', '.recherche', 'docs/offene-punkte.md', ...['caro-kann', 'club-stats', 'leningrad-dutch', 'lichess-oauth', 'london'].map((n) => `docs/research/${n}.md`)];

const stop = (text) => {
  console.error(`ABBRUCH: ${text}`);
  process.exit(1);
};
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

if (git('.', 'status', '--porcelain', '--untracked-files=no')) stop('Es gibt Änderungen ohne Commit. Veröffentlicht wird nur, was committet ist.');
if (!existsSync('.privat')) stop('Die Datei .privat fehlt (je Zeile ein Wort, das nie nach außen darf).');
const words = readFileSync('.privat', 'utf8').split(/\r?\n/).map((w) => w.trim().toLowerCase()).filter(Boolean);
if (!words.length) stop('Die Datei .privat ist leer.');
const secrets = existsSync('.env.local') ? [...readFileSync('.env.local', 'utf8').matchAll(/^\s*[\w.]+\s*=\s*["']?([^"'\r\n]{8,})/gm)].map((m) => m[1].trim()) : [];

/** Alle Dateien eines Ordners, ohne Git und Bibliotheken */
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (['.git', 'node_modules'].includes(e.name) ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
function scan(dir) {
  const hits = [];
  const files = walk(dir);
  for (const f of files) {
    const raw = readFileSync(f).toString('latin1');
    if (secrets.some((s) => raw.includes(s)) || /lip_[A-Za-z0-9]{16,}/.test(raw)) hits.push(`${f}: Zugangsschlüssel`);
    // Die öffentliche Adresse selbst ist erlaubt, auch wenn das Konto wie ein privates Wort heißt
    const text = `${f}\n${raw}`.replaceAll(SOURCE_URL, '').replaceAll(SITE_URL, '').toLowerCase();
    words.forEach((w, i) => text.includes(w) && hits.push(`${f}: Wort Nr. ${i + 1} aus .privat`));
  }
  if (hits.length) stop(`Privates gefunden, nichts ist fertig vorbereitet:\n  ${hits.join('\n  ')}`);
  return files.length;
}

/** Leert den Ordner bis auf seine Git-Daten und legt ihn beim ersten Mal an */
function prepare(dir, branch) {
  mkdirSync(dir, { recursive: true });
  for (const n of readdirSync(dir)) if (n !== '.git') rmSync(join(dir, n), { recursive: true, force: true });
  if (!existsSync(join(dir, '.git'))) git(dir, 'init', '-q', '-b', branch);
  // Neutraler Absender statt des Namens aus den Einstellungen dieses Rechners
  git(dir, 'config', 'user.name', 'Eröffnungstrainer');
  git(dir, 'config', 'user.email', 'eroeffnungstrainer@example.invalid');
  git(dir, 'config', 'core.autocrlf', 'false');
  if (git(dir, 'remote')) git(dir, 'remote', 'set-url', 'origin', `${SOURCE_URL}.git`);
  else git(dir, 'remote', 'add', 'origin', `${SOURCE_URL}.git`);
}
function commit(dir, message) {
  git(dir, 'add', '-A');
  if (!git(dir, 'status', '--porcelain')) return console.log(`${dir}: unverändert`);
  git(dir, 'commit', '-q', '-m', message, '-m', 'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>');
  console.log(`${dir}: ${git(dir, 'log', '-1', '--format=%h %s')}`);
}

const src = '.online/quelle';
const site = '.online/seite';
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;

prepare(src, 'main');
execFileSync('git', ['archive', '--format=tar', '-o', '.online/quelle.tar', 'HEAD']);
execFileSync('tar', ['-xf', 'quelle.tar', '-C', 'quelle'], { cwd: '.online' });
rmSync('.online/quelle.tar');
for (const p of PRIVATE) rmSync(join(src, p), { recursive: true, force: true });
console.log(`Quellcode: ${scan(src)} Dateien, nichts Privates gefunden`);

// Aus der sauberen Kopie bauen: beweist, dass der veröffentlichte Quellcode vollständig ist
const run = (cmd) => execSync(cmd, { cwd: src, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, SOURCE_URL, SITE_URL } });
run('npm ci --prefer-offline --no-audit --no-fund');
run('npm run build');
prepare(site, 'gh-pages');
cpSync(join(src, 'dist'), site, { recursive: true });
// Sonst ließe GitHub Dateien weg, deren Name mit einem Unterstrich beginnt
writeFileSync(join(site, '.nojekyll'), '');
console.log(`Fertige App: ${scan(site)} Dateien, nichts Privates gefunden`);

commit(src, `Eröffnungstrainer ${version}`);
commit(site, `Eröffnungstrainer ${version}`);
console.log(`
Vorbereitet, noch nichts hochgeladen. Hochladen mit:
  git -C ${src} push -u origin main
  git -C ${site} push -u origin gh-pages
Quellcode: ${SOURCE_URL}
App:       ${SITE_URL}`);
