import { useState } from 'react';
import { Share } from 'lucide-react';

// Safari can delete a website's notes when it goes unvisited for a week. Apps opened from the Home
// Screen are left alone, but they start empty, so this has to be said before someone writes much.
// `standalone` exists only in Safari, and is true when the app was opened from the Home Screen.
const inSafariTab = () => navigator.maxTouchPoints > 1 && (navigator as { standalone?: boolean }).standalone === false;

export function HomeScreenNote({ hasNotes }: { hasNotes: boolean }) {
  const [shown, setShown] = useState(() => inSafariTab() && !sessionStorage.getItem('home-note'));
  if (!shown) return null;
  return (
    <aside className="home-note" aria-label="Add to Home Screen">
      <strong>Add Inkove to your Home Screen{hasNotes ? '' : ' before you start'}</strong>
      <p>Tap <Share size={16} strokeWidth={2} aria-label="Share" /> in Safari, then <b>Add to Home Screen</b>, and always open Inkove from that icon. It works offline there. In Safari, notes can be deleted if you don't visit for a week.</p>
      {hasNotes && <p>The notes here won't move by themselves. Make a backup in <b>Settings and backup</b>, then add it in the app on your Home Screen.</p>}
      <button className="plain" onClick={() => { sessionStorage.setItem('home-note', 'hidden'); setShown(false); }}>Hide for now</button>
    </aside>
  );
}
