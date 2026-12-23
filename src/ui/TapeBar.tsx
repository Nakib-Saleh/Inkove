// Covering and showing everything under tape at once, for testing yourself.
import { showAll, useTape, type Taped } from '../ink/tape';

export function TapeButtons({ on }: { on: Taped }) {
  const { covered, shown } = useTape(on);
  return (
    <div className="tape-buttons" role="group" aria-label="Tape">
      <button disabled={covered} onClick={() => showAll(false, on)}>Cover all</button>
      <button disabled={shown} onClick={() => showAll(true, on)}>Show all</button>
    </div>
  );
}
