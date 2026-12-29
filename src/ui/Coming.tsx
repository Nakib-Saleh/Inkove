// Over an open notebook whose PDF is not on this device: that it is on its way and how far it is, or why it doesn't come.
import { comingNow, useComing } from '../data/coming';
import { HERE } from '../data/room';
import { signedIn } from '../sync/google';
import './coming.css';

export const inMB = (n: number) => !n ? '0' : n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;

export default function ComingBar({ files, what }: { files: string[]; what: 'PDF' | 'picture' }) {
  useComing();
  const all = files.flatMap(f => comingNow(f) ?? []), is = all.find(c => c.state === 'coming') ?? all[0];
  if (!is) return null;
  const { state, got, size } = is;
  return (
    <p className="coming" role="status">
      {state === 'coming' ? !size ? `Getting the ${what}…` : <>Getting the {what}: {inMB(got)} of {inMB(size)}<progress value={got} max={size} aria-label={`Getting the ${what}`} /></>
        : state === 'full' ? `There is no room for the ${what} on ${HERE}. Free some space, or set a limit in Settings.`
        : state === 'later' ? navigator.onLine ? `The ${what} did not come through. Inkove tries again by itself.` : `You are offline. The ${what} comes when you are online again.`
        : signedIn() ? `The ${what} is not in Google Drive yet. Open Inkove on the device that has it, and it comes.`
        : `The ${what} is not on this device. Connect Google Drive in Settings, or open Inkove on the device that has it.`}
    </p>
  );
}
