import { useEffect, useRef, useState } from 'react';
import { Download, Send, Upload } from 'lucide-react';
import { makeBackup, restoreBackup } from '../data/backup';
import { Dialog, count, notify } from './bits';
import { handOver, size } from './files';
import { sendReport } from '../report';
import { SyncSettings } from './SyncSettings';
import { WritingSettings } from './WritingSettings';

export type Theme = 'system' | 'light' | 'dark';
export const readTheme = () => (localStorage.getItem('theme') ?? 'system') as Theme;
export function applyTheme(theme: Theme) {
  localStorage.setItem('theme', theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#202020' : '#ffffff');
}

export function Settings({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useState(readTheme), [busy, setBusy] = useState(''), [ready, setReady] = useState<Blob | null>(null);
  const [used, setUsed] = useState<number | null>(null), file = useRef<HTMLInputElement>(null);
  const last = Number(localStorage.getItem('backup')) || null;
  useEffect(() => { void navigator.storage?.estimate?.().then(e => setUsed(e.usage ?? null), () => {}); }, []);

  const make = async () => {
    setBusy('Making the backup…');
    try { setReady(await makeBackup()); } catch (e) { console.error(e); notify('The backup could not be made. Your notes are unchanged.'); }
    setBusy('');
  };
  // A second tap, because iPadOS only opens the share sheet directly from a tap.
  const keep = async () => {
    if (!ready || !await handOver(ready, `Inkove ${new Date().toISOString().slice(0, 10)}.zip`)) return;
    localStorage.setItem('backup', String(Date.now()));
    setReady(null);
    notify('Backup saved');
  };
  const load = async (f: File) => {
    setBusy('Adding the backup…');
    try {
      const r = await restoreBackup(f);
      notify(r.added + r.copies ? `Added ${count(r.added + r.copies, 'item')} from the backup${r.copies ? `. ${count(r.copies, 'notebook')} had changed, so both versions are kept` : ''}` : 'Everything in this backup is already here');
      onClose();
    } catch (e) { notify(e instanceof Error ? e.message : 'The backup could not be read.'); }
    setBusy('');
  };
  return (
    <Dialog title="Settings and backup" onClose={onClose}>
      <section>
        <h3>Appearance</h3>
        <div className="choice" role="group" aria-label="Appearance">{(['system', 'light', 'dark'] as const).map(t =>
          <button key={t} aria-pressed={theme === t} onClick={() => { setTheme(t); applyTheme(t); }}>{{ system: 'Match device', light: 'Light', dark: 'Dark' }[t]}</button>)}</div>
      </section>
      <WritingSettings />
      <SyncSettings />
      <section>
        <h3>Backup</h3>
        <p>Your notes are stored on this device{used ? ` (${size(used)})` : ''}. A backup is one file with everything in it, including your PDFs. Keep a copy somewhere else, such as iCloud Drive or your laptop.</p>
        <p className="quiet">{last ? `Last backup: ${new Date(last).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}` : 'No backup made yet.'}</p>
        <div className="row">
          {ready ? <button className="solid" onClick={() => void keep()}><Download size={17} strokeWidth={1.75} />Save the file ({size(ready.size)})</button>
            : <button className="solid" disabled={!!busy} onClick={() => void make()}><Download size={17} strokeWidth={1.75} />Make a backup</button>}
          <button className="plain" disabled={!!busy} onClick={() => file.current!.click()}><Upload size={17} strokeWidth={1.75} />Add from a backup</button>
        </div>
        <input ref={file} type="file" accept=".zip,application/zip" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f); }} />
        <p className="quiet" role="status">{busy || 'Adding a backup never replaces or removes what is already here.'}</p>
      </section>
      {import.meta.env.MODE === 'lan' && <section>
        <h3>Test report</h3>
        <p>Sends writing speed and any errors to the laptop. It does not include your notes.</p>
        <button className="plain" onClick={() => void sendReport().then(notify)}><Send size={17} strokeWidth={1.75} />Send to laptop</button>
      </section>}
      <div className="row end">
        <a className="quiet privacy-link" href="./privacy.html" target="_blank" rel="noopener">Privacy</a>
        <button className="plain" onClick={onClose}>Done</button>
      </div>
    </Dialog>
  );
}
