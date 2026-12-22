import * as upstream from 'studio:matcher';
import { isRejectedTitle } from '../rejects';
import { strictCap } from './strict';
// Everything the AI Studio matcher exports, with a stricter score for name matches
export * from 'studio:matcher';

export const scoreCandidate: typeof upstream.scoreCandidate = (target, title, ...rest) => {
  const r = upstream.scoreCandidate(target, title, ...rest);
  if (isRejectedTitle(target.original, title)) return { ...r, score: 0, exactBarcode: false };
  if (r.exactBarcode) return r;
  return { ...r, score: Math.min(r.score, strictCap(target.original, title)) };
};
