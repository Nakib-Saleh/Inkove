import { useEffect, useState } from 'react';
import { PanelLeft } from 'lucide-react';
import { useRoute } from './route';
import { IconButton, Overlays } from './ui/bits';
import { Folder, Trash } from './ui/Folder';
import { NotebookView } from './ui/NotebookView';
import { SearchBox } from './ui/SearchBox';
import { Settings } from './ui/Settings';
import { Sidebar } from './ui/Sidebar';

const narrow = () => innerWidth < 1000;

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
      <Overlays />
    </div>
  );
}
