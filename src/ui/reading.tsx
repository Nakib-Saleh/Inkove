// Read mode, for studying: the pen and fingers only scroll and zoom, and nothing on the page can change.
// Remembered for each notebook and page, on this device.
import { useSyncExternalStore } from 'react';
import { BookOpen } from 'lucide-react';
import { IconButton, notify } from './bits';

const key = (id: string) => `read:${id}`, listeners = new Set<() => void>();
export const isReading = (id: string) => localStorage.getItem(key(id)) === '1';
export function setReading(id: string, on: boolean) {
  if (on) localStorage.setItem(key(id), '1'); else localStorage.removeItem(key(id));
  listeners.forEach(f => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useReading = (id: string) => useSyncExternalStore(subscribe, () => isReading(id));

export function ReadButton({ id, disabled }: { id: string; disabled?: boolean }) {
  const on = useReading(id);
  return <IconButton icon={BookOpen} label={on ? 'Stop reading, and write again' : 'Read mode: the pen only scrolls'} pressed={on} disabled={disabled}
    className="read-toggle" onClick={() => { setReading(id, !on); notify(on ? null : 'Read mode: nothing here changes until you tap the book again.'); }} />;
}
