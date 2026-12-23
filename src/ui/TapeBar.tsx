// Covering and showing everything under tape at once, for testing yourself.
import { showAll, useTape } from '../ink/tape';

export function TapeButtons() {
  const { open, except } = useTape(), some = except.size > 0;
  return (
    <div className="tape-buttons" role="group" aria-label="Tape">
      <button disabled={!open && !some} onClick={() => showAll(false)}>Cover all</button>
      <button disabled={open && !some} onClick={() => showAll(true)}>Show all</button>
    </div>
  );
}
