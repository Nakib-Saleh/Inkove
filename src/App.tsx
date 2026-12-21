import { useEffect, useState } from 'react';
import { FileUp, PanelLeft } from 'lucide-react';
import { getItem } from './data/library';
import { useRoute, type Route } from './route';
import { IconButton, Overlays } from './ui/bits';
import { Folder, Trash } from './ui/Folder';
import { NotebookView } from './ui/NotebookView';
import { addPdfs } from './ui/pdf';
import { SearchBox } from './ui/SearchBox';
import { Settings } from './ui/Settings';
import { Sidebar } from './ui/Sidebar';

const narrow = () => innerWidth < 1000;

/** Lets PDFs be dropped anywhere in the window. */
function DropZone({ route }: { route: Route }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const drag = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault(); setOver(false);
      const here = route.at === 'trash' ? undefined : getItem(route.id);
      void addPdfs([...e.dataTransfer!.files], here ? here.kind === 'folder' ? here.id : here.parent : null);
    };
    addEventListener('dragover', drag); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', drag); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, [route]);
  return over ? <div className="drop"><p><FileUp size={22} strokeWidth={1.75} />Drop to add as a notebook</p></div> : null;
}

export function App() {
  const route = useRoute(), [side, setSide] = useState(() => !narrow() && localStorage.getItem('sidebar') !== 'hidden');
  const [search, setSearch] = useState(false), [settings, setSettings] = useState(false);
  const show = (to: boolean) => { setSide(to); if (!narrow()) localStorage.setItem('sidebar', to ? 'shown' : 'hidden'); };
  const picked = () => { if (narrow()) setSide(false); };   // on small screens it covers the page
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.key.toLowerCase() !== 'k' && e.key.toLowerCase() !== 'p')) return;
      e.preventDefault(); setSearch(true);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    // Turning the iPad upright hides the sidebar, since it would cover the page. Turning back restores it.
    const query = matchMedia('(max-width: 999px)'), turned = () => setSide(!query.matches && localStorage.getItem('sidebar') !== 'hidden');
    query.addEventListener('change', turned);
    return () => query.removeEventListener('change', turned);
  }, []);
  const lead = !side && <IconButton icon={PanelLeft} label="Show sidebar" onClick={() => show(true)} />;
  return (
    <div className={`app ${side ? 'with-side' : ''}`}>
      {side && <><Sidebar onClose={() => show(false)} onSearch={() => setSearch(true)} onSettings={() => setSettings(true)} onPick={picked} /><div className="shade" onClick={() => setSide(false)} /></>}
      <main>
        {route.at === 'notebook' ? <NotebookView id={route.id} lead={lead} />
          : <div className="scroll">{lead && <div className="corner">{lead}</div>}{route.at === 'trash' ? <Trash /> : <Folder key={route.id} id={route.id} />}</div>}
      </main>
      {search && <SearchBox onClose={() => setSearch(false)} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
      <DropZone route={route} />
      <Overlays />
    </div>
  );
}
