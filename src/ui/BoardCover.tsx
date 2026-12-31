// A whiteboard on the shelf: all that is on it, small, on its own paper. Loaded when there is one to show.
import { useEffect, useRef } from 'react';
import { boxesOf, pagesOf, queued, strokesOf } from '../data/db';
import type { Item, Paper } from '../data/types';
import { drawGround } from '../ink/board-draw';
import { makePicture, savedPicture, type BoardPicture } from '../ink/board-picture';
import { Ink } from '../ink/ink';
import { ready } from '../ink/pictures';
import { free } from '../ink/surface';
import { typedInk } from '../ink/typed';
import { whenSeen } from './Thumb';

const W = 200, H = 148;
function draw(c: HTMLCanvasElement, paper: Paper, p: BoardPicture | null) {
  const dpr = Math.min(2, devicePixelRatio || 1), ctx = c.getContext('2d')!;
  c.width = W * dpr; c.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawGround({ ctx, res: dpr, x: 0, y: 0 }, paper, { x0: 0, y0: 0, x1: W, y1: H }, 1);
  if (!p) return;
  const k = Math.min(W / p.canvas.width, H / p.canvas.height, 0.6 / p.res), w = p.canvas.width * k, h = p.canvas.height * k;
  ctx.imageSmoothingQuality = 'high';
  for (let i = k * dpr < 0.6 ? 2 : 1; i > 0; i--) ctx.drawImage(p.canvas, (W - w) / 2, (H - h) / 2, w, h);   // so small, thin lines would be very pale
  free(p.canvas);
}
/** Drawing a full board takes a moment, so its picture is kept, and only made again when something changed that was not done here. */
export default function BoardCover({ item }: { item: Item }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    const show = async () => {
      const [page] = await pagesOf(item.id), here = () => !gone && !!ref.current;
      if (!page || !here()) return;
      const p = await savedPicture(page.id), old = !p || p.stamp !== item.updated;
      if (here()) draw(ref.current!, page.paper, p); else if (p) free(p.canvas);
      if (!old || !here()) return;
      await queued();
      const recs = await strokesOf(page.id), typed = (await boxesOf(page.id)).map(typedInk);
      await ready(recs);
      if (!here()) return;
      const made = await makePicture(item.id, page, recs.map(r => new Ink(r)), typed);
      if (here()) draw(ref.current!, page.paper, made); else if (made) free(made.canvas);
    };
    const stop = whenSeen(ref.current!, () => void show().catch(console.error));
    return () => { gone = true; stop(); };
  }, [item.id, item.updated]);
  return <canvas ref={ref} className="cover board" width={W} height={H} aria-hidden="true" />;
}
