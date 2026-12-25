/** Pixels per page unit in a picture of a page: `res`, or fewer for a page so big that the picture would be too big. */
export const pictureScale = (w: number, h: number, res: number) => Math.min(res, 8000 / Math.max(w, h), Math.sqrt(16e6 / (w * h)));
