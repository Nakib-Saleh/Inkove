import { createRoot } from 'react-dom/client';
import { App } from './App';
import { onSaveProblem, otherTab, Replaced } from './data/db';
import { loadLibrary } from './data/library';
import { watchErrors } from './report';
import { applyTheme, readTheme } from './ui/theme';
import { notify } from './ui/bits';
import { quickButtons } from './ui/press';
import { startFolders } from './folders/status';
import './styles.css';

watchErrors();
applyTheme(readTheme());
quickButtons();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(readTheme()));

// Safari ignores the "no zoom" setting in the page, and can leave the page shifted after typing.
document.addEventListener('gesturestart', e => e.preventDefault());
addEventListener('focusout', () => setTimeout(() => { const on = document.activeElement; if (!(on instanceof HTMLInputElement || on instanceof HTMLTextAreaElement || (on instanceof HTMLElement && on.isContentEditable))) scrollTo(0, 0); }, 50));

onSaveProblem(error => {
  if (error instanceof Replaced) { otherTab.isNewer(); return; }   // the reason is already shown, and a backup can't help
  console.error(error);
  const full = error instanceof DOMException && error.name === 'QuotaExceededError';
  notify(full ? 'This device is out of storage, so your last change was not saved. Free some space, then make a backup.'
    : 'Your last change could not be saved. Make a backup from Settings, then reopen the app.', undefined, 'problem');
});
// After an update, only one version of the app can use the notes at a time.
otherTab.isNewer = () => notify('Inkove was updated in another tab. Reload this one to continue.', { label: 'Reload', run: () => location.reload() }, 'problem');

const root = createRoot(document.getElementById('root')!);
otherTab.mustClose = () => root.render(<div className="page"><div className="empty"><p>Inkove has been updated. Close your other Inkove tabs, and it will open here.</p></div></div>);
loadLibrary().then(() => {
  root.render(<App />);
  // Folders linked to folders on this computer, for AI tools, are kept up to date from a moment later.
  setTimeout(startFolders, 2000);
  if (import.meta.env.MODE === 'lan') void import('./data/from-trial').then(m => m.bringTrialPages()).catch(console.error);
  // Syncing starts a moment later, so that it never slows down opening the app.
  void (/[?&]state=inkove-/.test(location.search) ? import('./sync/google').then(m => m.finishSignIn()).catch(() => 'Signing in to Google did not finish. Try again.') : Promise.resolve(null)).then(said => {
    if (said) notify(said, undefined, 'problem'); else if (said === '') notify('Google Drive is connected. Your notes will sync.');
    setTimeout(() => void import('./sync/engine').then(m => m.startSync()).catch(console.error), said === null ? 1500 : 0);
  });
}, error => {
  console.error(error);
  root.render(<div className="page"><div className="empty"><p>Inkove could not open its storage. Private browsing can cause this. Your notes have not been changed.</p><button className="solid" onClick={() => location.reload()}>Try again</button></div></div>);
});

// Ask the browser not to clear the notes when the device runs low on space.
void navigator.storage?.persist?.().catch(() => {});
// Keeps a copy of the app on the device, so it opens without internet.
if (import.meta.env.PROD) void navigator.serviceWorker?.register('./sw.js').catch(e => console.warn('Offline copy not available:', e.message));
