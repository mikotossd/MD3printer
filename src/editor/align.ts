import type { ArtDocument, Layer } from '../types';
import { layerWorldBounds } from './model';

export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';
export type DistributeMode = 'horizontal' | 'vertical';

/**
 * Aligns layers:
 * - When a single layer is provided, aligns relative to the artboard bounds [0, doc.width] x [0, doc.height].
 * - When 2+ layers are provided, aligns relative to their combined world bounding box.
 */
export function alignLayers(layers: Layer[], doc: Pick<ArtDocument, 'width' | 'height'>, mode: AlignMode): boolean {
  if (!layers.length) return false;
  const boxes = layers.map((layer) => layerWorldBounds(layer));
  let minX: number;
  let maxX: number;
  let minY: number;
  let maxY: number;
  if (layers.length === 1) {
    minX = 0;
    maxX = doc.width;
    minY = 0;
    maxY = doc.height;
  } else {
    minX = Math.min(...boxes.map((box) => box.x));
    maxX = Math.max(...boxes.map((box) => box.x + box.width));
    minY = Math.min(...boxes.map((box) => box.y));
    maxY = Math.max(...boxes.map((box) => box.y + box.height));
  }
  let changed = false;
  layers.forEach((layer, index) => {
    const box = boxes[index];
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = minX - box.x;
    else if (mode === 'right') dx = maxX - (box.x + box.width);
    else if (mode === 'centerX') dx = (minX + maxX) / 2 - (box.x + box.width / 2);
    else if (mode === 'top') dy = minY - box.y;
    else if (mode === 'bottom') dy = maxY - (box.y + box.height);
    else dy = (minY + maxY) / 2 - (box.y + box.height / 2);
    if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
      layer.x += dx;
      layer.y += dy;
      changed = true;
    }
  });
  return changed;
}

/**
 * Evenly distributes 3+ layers horizontally or vertically by spacing gaps between world bounding boxes,
 * keeping the first and last layers fixed.
 */
export function distributeLayers(layers: Layer[], mode: DistributeMode): boolean {
  if (layers.length < 3) return false;
  const items = layers.map((layer) => ({ layer, box: layerWorldBounds(layer) }));
  let changed = false;
  if (mode === 'horizontal') {
    items.sort((a, b) => a.box.x - b.box.x);
    const first = items[0].box;
    const last = items[items.length - 1].box;
    const totalSpan = last.x + last.width - first.x;
    const sumWidths = items.reduce((acc, item) => acc + item.box.width, 0);
    const gap = (totalSpan - sumWidths) / (items.length - 1);
    let cursor = first.x + first.width + gap;
    for (let i = 1; i < items.length - 1; i += 1) {
      const dx = cursor - items[i].box.x;
      if (Math.abs(dx) > 0.001) {
        items[i].layer.x += dx;
        changed = true;
      }
      cursor += items[i].box.width + gap;
    }
  } else {
    items.sort((a, b) => a.box.y - b.box.y);
    const first = items[0].box;
    const last = items[items.length - 1].box;
    const totalSpan = last.y + last.height - first.y;
    const sumHeights = items.reduce((acc, item) => acc + item.box.height, 0);
    const gap = (totalSpan - sumHeights) / (items.length - 1);
    let cursor = first.y + first.height + gap;
    for (let i = 1; i < items.length - 1; i += 1) {
      const dy = cursor - items[i].box.y;
      if (Math.abs(dy) > 0.001) {
        items[i].layer.y += dy;
        changed = true;
      }
      cursor += items[i].box.height + gap;
    }
  }
  return changed;
}
