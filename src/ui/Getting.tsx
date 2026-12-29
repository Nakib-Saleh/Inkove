// While a backup or an export gets the pictures and PDFs that are not on this device: how far it is, and a way to go on without them.
import type { Borrowing } from '../data/borrow';
import { HERE } from '../data/room';
import { size } from './files';

export const Getting = ({ is }: { is: Borrowing }) => <>
  Getting what is not on {HERE}: {is.all - is.left + 1} of {is.all}{is.size > 0 && ` (${size(is.got)} of ${size(is.size)})`}… <button className="link" onClick={is.skip}>Go on without {is.left > 1 ? 'them' : 'it'}</button>
</>;
