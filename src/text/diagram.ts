// Draws Mermaid diagrams. Loaded the first time a diagram comes near the screen, and only then.
import mermaid, { MermaidError } from 'mermaid';

// Strict: no scripts, no clicks and no links that run something, whatever the code says.
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, fontFamily: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' });
let count = 0;
/** Whether a part of Mermaid did not load, such as the one for this kind of diagram. In the words of Chrome, Safari and Firefox. */
const missing = (e: unknown): boolean => e instanceof Error && (/(dynamically imported|importing a) module|preload css/i.test(e.message) || missing(e.cause));
/** The diagram as a picture, or what is wrong with its code, in a line. Fails when a part did not load. */
export async function drawDiagram(text: string, dark: boolean): Promise<{ svg: string } | { error: string }> {
  try {
    // Its own name each time, so that two drawings of the same code on one screen keep their own styles.
    // Greys like the page around it. The code can still ask for other colours.
    return { svg: (await mermaid.render(`diagram-${++count}`, text, { config: { theme: dark ? 'classic-dark' : 'neutral' } })).svg };
  } catch (error) {
    if (missing(error)) throw error;
    if (error instanceof MermaidError) return { error: error.line ? `Line ${error.line}: ${error.shortMessage}` : error.shortMessage };
    return { error: (error instanceof Error ? error.message : String(error)).split('\n').slice(0, 4).join('\n') };
  }
}
