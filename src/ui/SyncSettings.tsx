import { useState } from 'react';
import { Cloud, CloudOff, RefreshCw, Zap } from 'lucide-react';
import { HERE } from '../data/room';
import { deviceName, setDeviceName } from '../sync/clock';
import { cloudKind, googleConfig, setGoogleConfig, signIn, signOut, useTrialCloud } from '../sync/google';
import { fastSyncOn, setSyncStatus, useSyncStatus } from '../sync/status';
import { count, either, notify } from './bits';
import { size } from './files';
import { ago, connectNow, engine, nearText } from './sync-line';

const restart = () => void engine().then(e => e.restartSync());

export function SyncSettings() {
  const s = useSyncStatus(), [name, setName] = useState(deviceName), [fast, setFast] = useState(fastSyncOn);
  const [config, setConfig] = useState(() => googleConfig() ?? { id: '', secret: '' }), [project, setProject] = useState(false);
  const kind = cloudKind(), trial = import.meta.env.MODE === 'lan';
  // Google does not take addresses made of numbers, such as the laptop's Wi-Fi address on the trial.
  const numbers = /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname), named = `https://${location.hostname.replace(/\./g, '-')}.nip.io${location.port ? `:${location.port}` : ''}/`;
  const connect = () => { void signIn().catch((e: Error) => notify(e.message)); };
  const disconnect = async () => {
    // What is only in Drive can't come back without it.
    const space = await import('../sync/space'), away = await space.awayNow();
    if (away.files) {
      const get = await either('Get your files first?', `${away.bytes ? size(away.bytes) : count(away.files, 'file')} of your PDFs and pictures ${away.bytes || away.files > 1 ? 'are' : 'is'} not on ${HERE}. Without Google Drive they can only come from another device that has them.`, 'Get them first', 'Disconnect anyway');
      if (get === null) return;
      if (get) { await space.bringAll(); notify(`Getting everything. Disconnect once it is on ${HERE}.`); return; }
    }
    await signOut(); setSyncStatus({ cloud: 'off', account: '', cloudAt: null }); restart(); notify('Google Drive is no longer connected. Your notes stay on this device.'); };
  const live = s.peers.map(p => p.name).join(', ');
  return (
    <section className="sync">
      <h3>Sync</h3>
      <p>Your notes sync with your other devices: straight away when they are on the same Wi-Fi, and through your Google Drive when they are apart. Inkove only sees its own hidden folder in your Drive.</p>
      <label className="field"><span>This device</span>
        <input value={name} aria-label="Device name" onChange={e => setName(e.target.value)} onBlur={() => { setDeviceName(name); setName(deviceName()); }} />
      </label>

      <div className="sync-line">
        {s.cloud === 'off' ? <CloudOff size={18} strokeWidth={1.75} /> : <Cloud size={18} strokeWidth={1.75} />}
        <div>
          <strong>{kind === 'trial' ? 'Test Drive on the laptop' : 'Google Drive'}</strong>
          <small role="status">{
            s.cloud === 'off' ? 'Not connected' :
            s.cloud === 'busy' ? 'Syncing…' :
            s.cloud === 'signin' ? 'Google asks you to sign in again' :
            s.cloud === 'problem' ? `Waiting: ${s.problem}` :
            `${s.account ? `${s.account}. ` : ''}${s.cloudAt ? `Synced ${ago(s.cloudAt)}` : 'Connected'}`
          }</small>
        </div>
      </div>
      <div className="row">
        {s.cloud === 'off' && <button className="solid" disabled={!googleConfig() || numbers} onClick={connect}>Connect Google Drive</button>}
        {s.cloud === 'off' && trial && <button className="plain" onClick={() => { useTrialCloud(); restart(); }}>Use the test Drive on this laptop</button>}
        {s.cloud === 'signin' && <button className="solid" onClick={connect}>Sign in to Google</button>}
        {s.cloud !== 'off' && s.cloud !== 'signin' && <button className="plain" disabled={s.cloud === 'busy'} onClick={() => void engine().then(e => e.cloudNow(true))}><RefreshCw size={16} strokeWidth={1.75} />Sync now</button>}
        {s.cloud !== 'off' && <button className="plain" onClick={() => void disconnect()}>Disconnect</button>}
      </div>
      {s.cloud === 'off' && numbers && <p className="quiet">Google doesn’t accept an address made of numbers. To use Google Drive here, open <a href={named}>{named}</a> instead.</p>}
      {s.cloud === 'off' && !numbers && !googleConfig() && <p className="quiet">Google Drive needs a free Google project first. Add it under “Google project” below.</p>}

      <label className="check">
        <input type="checkbox" checked={fast} onChange={e => { setFast(e.target.checked); localStorage.setItem('sync-fast', e.target.checked ? 'on' : 'off'); restart(); }} />
        <span>Fast sync on the same Wi-Fi</span>
      </label>
      <p className="quiet" role="status">{
        !fast ? 'Off. Changes still sync through Google Drive.' :
        live ? `Connected to ${live}. Changes appear there straight away.` :
        s.stuck ? `Found ${nearText(s)}, but they couldn’t connect directly. Check that both are on the same Wi-Fi (the same name, as some routers have two), then tap Connect now.` :
        s.near.length ? `Found ${nearText(s)}. Connecting…` :
        s.looking ? 'Looking for your other devices. Open Inkove on them too.' :
        trial ? 'Starting…' : 'Connect Google Drive, so your devices can find each other.'
      }</p>
      {fast && s.looking && !live && <div className="row"><button className="plain" onClick={connectNow}><Zap size={16} strokeWidth={1.75} />Connect now</button></div>}

      <button className="link" aria-expanded={project} onClick={() => setProject(!project)}>Google project</button>
      {project && <div className="project">
        <p className="quiet">Only needed once, to set up syncing through Google Drive. The steps are in SYNC.md in Inkove’s GitHub folder.</p>
        <label className="field"><span>Client ID</span><input value={config.id} aria-label="Client ID" autoComplete="off" spellCheck={false} onChange={e => setConfig({ ...config, id: e.target.value })} /></label>
        <label className="field"><span>Client secret</span><input value={config.secret} aria-label="Client secret" autoComplete="off" spellCheck={false} onChange={e => setConfig({ ...config, secret: e.target.value })} /></label>
        <div className="row"><button className="plain" onClick={() => { setGoogleConfig(config.id.trim() ? config : null); setSyncStatus({}); notify(config.id.trim() ? 'Google project saved' : 'Google project removed'); }}>Save</button></div>
      </div>}
    </section>
  );
}
