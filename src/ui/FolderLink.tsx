// The window of a linked folder: how it is doing, the changes made in it with a way to undo each, and unlinking.
import { useEffect, useState } from 'react';
import { update, useItem } from '../data/library';
import { canLink, folders, startFolders, useLinkStatus, type LinkState } from '../folders/status';
import type { Change } from '../folders/state';
import { ago, choose, confirm, Dialog, notify } from './bits';
import './folder-link.css';

const SAYS: Record<LinkState, string> = {
  starting: 'Getting ready…',
  ready: 'Up to date.',
  working: 'Bringing up to date…',
  paused: 'Many notes disappeared from the folder at once.',
  lost: 'The folder can\'t be found on this computer. It may have been moved, renamed or deleted.',
  denied: 'The browser does not let Inkove change that folder.',
  big: 'The folder has too many files for a folder of notes.',
  trashed: 'This folder is in the Trash, so its notes are not kept up to date.',
  failed: 'Something went wrong.',
  asking: 'The browser needs your OK to use the folder again.',
  elsewhere: 'Another Inkove tab keeps it up to date.',
};

/** Links a folder, asking first whether what is in the folder on the computer comes into Inkove. */
export async function linkFolder(id: string, title: string) {
  const said = await (await folders()).linkFolder(id, (n, name) => choose(`Add what is in "${name}"?`, `It has ${n} ${n === 1 ? 'file' : 'files'} that can become notes: Markdown files, notebooks and PDFs. Added, they become notes, and their files are written again the way Inkove writes them. Left, they stay as they are, and only files added later become notes.`, 'Add them', 'Leave them'));
  if (said) notify(said, undefined, 'problem'); else if (said === '') notify(`"${title || 'Untitled'}" is linked. Your AI tools can work on its notes in that folder.`);
}

export default function FolderLink({ id, onClose }: { id: string; onClose: () => void }) {
  const item = useItem(id), status = useLinkStatus(id), [list, setList] = useState<Change[]>([]), [busy, setBusy] = useState(false);
  const here = canLink() && !!status, state = status?.state;
  useEffect(() => { if (here) void folders().then(m => m.changes(id)).then(setList).catch(console.error); }, [id, here, status?.at]);
  // On the computer that has the link, it starts a moment after Inkove opens: now, if not yet.
  useEffect(() => { if (!status) startFolders(); }, [status]);
  if (!item) return null;
  const name = item.title || 'Untitled', act = (f: () => Promise<unknown>) => { setBusy(true); void f().catch((error: unknown) => { console.error(error); notify('That did not work. Try again.', undefined, 'problem'); }).finally(() => setBusy(false)); };
  const unlink = async () => {
    if (!await confirm('Unlink this folder?', here ? `The files stay on your computer, but they no longer change with the notes in "${name}", and AI tools there can't change your notes any more.`
      : `The files stay on the other computer, but they no longer change with the notes in "${name}". Use this when that computer is no longer used.`, 'Unlink')) return;
    if (here) await (await folders()).unlinkFolder(id); else update(id, { linked: null });
    onClose();
  };
  return (
    <Dialog title="Linked folder" onClose={onClose} className="small folder-link">
      {here ? <>
        <p>The notes in <b>{name}</b> are also files in the folder <b>{item.linked}</b> on this computer. AI tools that work there, such as Claude Code or Antigravity, can read them, write on them and add new ones. The files <b>AGENTS.md</b> and <b>CLAUDE.md</b> there tell them how.</p>
        <p className={`link-state ${state}`}>{SAYS[state!]}{status?.note && state === 'failed' ? ` ${status.note}` : ''}</p>
        {state === 'asking' && <div className="row"><button className="solid" disabled={busy} onClick={() => act(async () => { if (!await (await folders()).reconnect(id)) notify('Inkove still has no permission to use the folder.'); })}>Allow again</button></div>}
        {state === 'paused' && <div className="row"><button className="solid" disabled={busy} onClick={() => act(async () => (await folders()).answer(id, true))}>Move them to the Trash</button><button className="plain" disabled={busy} onClick={() => act(async () => (await folders()).answer(id, false))}>Put their files back</button></div>}
        {(state === 'lost' || state === 'denied') && <div className="row"><button className="solid" disabled={busy} onClick={() => act(() => linkFolder(id, item.title))}>Choose the folder again…</button></div>}
        <h3>Changes made in the folder</h3>
        {list.length ? <ul className="ai-changes">{list.map(c => (
          <li key={c.id}><span>{c.title}</span><small>{ago(c.at)}</small>
            {c.undone ? <em>Undone</em> : <button className="plain" disabled={busy} onClick={() => act(async () => { await (await folders()).undo(id, c); setList(await (await folders()).changes(id)); })}>Undo</button>}</li>
        ))}</ul> : <p className="quiet">None yet. What AI tools change in the folder shows here, and can be undone.</p>}
        <p className="quiet">Notes you hide from AI, in their menu, are not in the folder. Inkove has to be open on this computer, in Chrome or Edge, to keep the folder up to date.</p>
      </> : <p>The notes in <b>{name}</b> are also files in the folder <b>{item.linked}</b> on another computer, where AI tools can work on them. They are kept up to date while Inkove is open there.</p>}
      <div className="row end">
        <button className="plain danger" disabled={busy} onClick={() => void unlink()}>Unlink</button>
        <button className="solid" onClick={onClose}>Done</button>
      </div>
    </Dialog>
  );
}
