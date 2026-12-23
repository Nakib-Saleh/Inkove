// The tools that are used now and then. Their code is loaded when one of them is chosen first.
import { onTools, tools } from './tools';

let loaded: typeof import('./study') | undefined, asked = false;
/** The code of the tape and the laser pointer, once it is there. */
export const study = () => loaded;
function look() {
  const { tool } = tools();
  if (asked || (tool !== 'tape' && tool !== 'laser')) return;
  asked = true;
  import('./study').then(m => { loaded = m; }, error => { asked = false; console.error(error); });
}
onTools(look); look();
