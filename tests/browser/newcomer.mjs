// What someone new sees when they open the link in Safari on an iPad, and in the app from the Home Screen.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('newcomer');
const seen = text => c.js(`document.querySelector('#root').innerText.includes(${JSON.stringify(text)})`);
// Chrome has no navigator.standalone, so this stands in for Safari.
const as = async standalone => {
  const { result } = await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'standalone', { value: ${standalone}, configurable: true })` });
  await c.send('Page.reload'); await sleep(300); await c.until('document.querySelector("#root > :not(.before-app)")', 'the app');
  return () => c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: result.identifier });
};
const undo = await as(false);
t.ok('Safari: asked to add it to the Home Screen first', await seen('Add Inkove to your Home Screen before you start'));
t.ok('told where notes are kept', await seen('Your notes stay on this device'));
await c.shot('20-newcomer.png');
await c.click('New folder'); await c.type('Physics'); await c.key('Enter'); await sleep(150);
t.ok('with notes: told that they do not move by themselves', await seen("The notes here won't move by themselves"));
await c.shot('21-newcomer-notes.png');
await c.click('Hide for now');
t.ok('it can be hidden', !await seen('Add Inkove to your Home Screen'));
await c.js('sessionStorage.clear()'); await undo(); await as(true);
t.ok('not shown in the app from the Home Screen', await seen('Physics') && !await seen('Add Inkove to your Home Screen'));
// Google sends the browser back with its answer in the address
await c.js(`localStorage.setItem('google-state', 'inkove-trial'); localStorage.setItem('google-return', '#/trash'); 0`);
await c.send('Page.navigate', { url: `${process.argv[2]}?state=inkove-trial&error=access_denied` }); await c.until(`document.body.innerText.includes('Google Drive was not connected.')`, 'what came of signing in', 9000);
t.ok('back from Google, it says what came of it and shows the screen from before', await c.js(`location.hash === '#/trash' && !location.search`), await c.js('location.href'));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
