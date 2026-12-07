import * as obsidianCanvases from '../../../scripts/playground/obsidianCanvases.mts';

export type ObsidianCanvases = typeof obsidianCanvases;

export function obsidianCanvasesLoaded(): Promise<ObsidianCanvases> {
  return Promise.resolve(obsidianCanvases);
}
