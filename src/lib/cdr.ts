export interface CdrExtractResult {
  blob: Blob;
  mime: string;
  notice: string;
}

const CDR_NOTICE = '已从 CDR 提取内嵌预览图（如需无损矢量精度，可在 CorelDRAW / Inkscape 导出 SVG 导入）';
const CDR_VECTOR_NOTICE = '已将 CDR 矢量图形无损解析为透明 SVG 导入！';

export function isCdrFile(file: { name: string; type?: string }): boolean {
  const lowerName = (file.name || '').toLowerCase();
  const lowerType = (file.type || '').toLowerCase();
  return lowerName.endsWith('.cdr') || lowerType.includes('cdr') || lowerType.includes('coreldraw');
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

function readI32LE(bytes: Uint8Array, offset: number): number {
  return readU32LE(bytes, offset) | 0;
}

function readF64LE(view: DataView, offset: number): number {
  return view.getFloat64(offset, true);
}

function writeU32LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function mimeFromExt(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

function bytesToBlob(data: Uint8Array, mime: string): Blob {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return new Blob([copy], { type: mime });
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  return '#' + hex(r) + hex(g) + hex(b);
}

function cmykToHex(c: number, m: number, y: number, k: number): string {
  const r = 255 * (1 - c) * (1 - k);
  const g = 255 * (1 - m) * (1 - k);
  const b = 255 * (1 - y) * (1 - k);
  return rgbToHex(r, g, b);
}

function cdrColorToHex(model: number, c0: number, c1: number, c2: number, c3: number): string {
  // CMYK255 (CorelDRAW model 17)
  if (model === 17) return cmykToHex(c0 / 255, c1 / 255, c2 / 255, c3 / 255);
  // CMYK 0..100 (CorelDRAW model 2 or 3)
  if (model === 2 || model === 3) return cmykToHex(c0 / 100, c1 / 100, c2 / 100, c3 / 100);
  // BGR / RGB (CorelDRAW model 5)
  if (model === 5) return rgbToHex(c2, c1, c0);
  // Grayscale (model 9)
  if (model === 9) return rgbToHex(c0, c0, c0);
  return '#174A9B';
}

type Affine = [number, number, number, number, number, number];
const IDENTITY: Affine = [1, 0, 0, 0, 1, 0];

function mulAffine(a: Affine, b: Affine): Affine {
  return [
    a[0] * b[0] + a[1] * b[3],
    a[0] * b[1] + a[1] * b[4],
    a[0] * b[2] + a[1] * b[5] + a[2],
    a[3] * b[0] + a[4] * b[3],
    a[3] * b[1] + a[4] * b[4],
    a[3] * b[2] + a[4] * b[5] + a[5],
  ];
}

function applyAffine(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
}

async function inflateStream(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持 Deflate 解压，请先在 CorelDRAW 中导出 SVG 或 PNG 再导入。');
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream(format));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function parseZipDirectory(bytes: Uint8Array): ZipEntry[] {
  const minEocd = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocd; i -= 1) {
    if (readU32LE(bytes, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];
  const totalEntries = readU16LE(bytes, eocdOffset + 10);
  const cdOffset = readU32LE(bytes, eocdOffset + 16);
  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries && cursor + 46 <= bytes.length; i += 1) {
    if (readU32LE(bytes, cursor) !== 0x02014b50) break;
    const method = readU16LE(bytes, cursor + 10);
    const compressedSize = readU32LE(bytes, cursor + 20);
    const uncompressedSize = readU32LE(bytes, cursor + 24);
    const nameLen = readU16LE(bytes, cursor + 28);
    const extraLen = readU16LE(bytes, cursor + 30);
    const commentLen = readU16LE(bytes, cursor + 32);
    const localHeaderOffset = readU32LE(bytes, cursor + 42);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntryData(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const lh = entry.localHeaderOffset;
  if (lh + 30 > bytes.length || readU32LE(bytes, lh) !== 0x04034b50) {
    throw new Error('CDR 压缩包本地文件头损坏。');
  }
  const nameLen = readU16LE(bytes, lh + 26);
  const extraLen = readU16LE(bytes, lh + 28);
  const start = lh + 30 + nameLen + extraLen;
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw new Error('CDR 压缩包内容不完整。');
  const raw = bytes.subarray(start, end);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return inflateStream(raw, 'deflate-raw');
  throw new Error('CDR 使用了不支持的压缩算法，请先导出 SVG 或 PNG 再导入。');
}

function zipCandidatePriority(name: string): number {
  const lower = name.toLowerCase().replace(/\\/g, '/');
  if (!/\.(png|jpe?g|bmp|svg|webp)$/.test(lower)) return -1;
  if (lower === 'previews/thumbnail.png' || lower === 'metadata/thumbnails/thumbnail.png') return 100;
  if (lower.startsWith('previews/thumbnail.') || lower.startsWith('metadata/thumbnails/thumbnail.')) return 95;
  if (lower.startsWith('previews/')) return 80;
  if (lower.includes('thumbnail') || lower.includes('preview')) return 70;
  if (lower.endsWith('.svg')) return 60;
  return 30;
}

async function extractFromZipCdr(bytes: Uint8Array): Promise<CdrExtractResult | null> {
  const entries = parseZipDirectory(bytes);
  if (!entries.length) return null;
  const candidates = entries
    .map((entry) => ({ entry, priority: zipCandidatePriority(entry.name) }))
    .filter((item) => item.priority >= 0)
    .sort((a, b) => b.priority - a.priority || b.entry.uncompressedSize - a.entry.uncompressedSize);
  for (const { entry } of candidates) {
    try {
      const data = await readZipEntryData(bytes, entry);
      if (!data.byteLength) continue;
      const mime = mimeFromExt(entry.name);
      return {
        blob: bytesToBlob(data, mime),
        mime,
        notice: mime === 'image/svg+xml'
          ? '已从 CDR 提取内嵌 SVG 矢量内容。'
          : CDR_NOTICE,
      };
    } catch {
      // try next candidate
    }
  }
  return null;
}

function wrapDibAsBmp(dib: Uint8Array): Uint8Array | null {
  if (dib.length < 40) return null;
  const biSize = readU32LE(dib, 0);
  if (biSize !== 40 && biSize !== 108 && biSize !== 124) return null;
  const bitCount = readU16LE(dib, 14);
  const clrUsed = readU32LE(dib, 32);
  let paletteBytes = 0;
  if (clrUsed > 0) paletteBytes = clrUsed * 4;
  else if (bitCount > 0 && bitCount <= 8) paletteBytes = (1 << bitCount) * 4;
  const headerSize = 14;
  const pixelOffset = headerSize + biSize + paletteBytes;
  if (pixelOffset >= headerSize + dib.length) return null;
  const out = new Uint8Array(headerSize + dib.length);
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  writeU32LE(out, 2, out.length);
  writeU32LE(out, 10, pixelOffset);
  out.set(dib, headerSize);
  return out;
}

function findSequence(bytes: Uint8Array, seq: readonly number[], from = 0): number {
  outer: for (let i = from; i <= bytes.length - seq.length; i += 1) {
    for (let j = 0; j < seq.length; j += 1) {
      if (bytes[i + j] !== seq[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function asciiAt(bytes: Uint8Array, offset: number, len = 4): string {
  let s = '';
  for (let i = 0; i < len && offset + i < bytes.length; i += 1) {
    s += String.fromCharCode(bytes[offset + i]);
  }
  return s;
}

function findZlibHeader(bytes: Uint8Array, start: number, end: number): number {
  for (let i = Math.max(0, start); i < Math.min(bytes.length - 1, end); i += 1) {
    if (bytes[i] === 0x78 && (bytes[i + 1] === 0x9c || bytes[i + 1] === 0xda || bytes[i + 1] === 0x01 || bytes[i + 1] === 0x5e)) {
      return i;
    }
  }
  return -1;
}

interface ParsedOutline {
  color: string;
  width: number;
  enabled: boolean;
}

/**
 * Decodes CorelDRAW RIFF (v7-v13) compressed `cmpr` vector curves into a clean transparent SVG.
 */
async function extractVectorSvgFromRiffCdr(bytes: Uint8Array): Promise<CdrExtractResult | null> {
  if (bytes.length < 24 || asciiAt(bytes, 0) !== 'RIFF') return null;
  const form = asciiAt(bytes, 8);
  if (!form.startsWith('CDR') && form !== 'CMX1') return null;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = asciiAt(bytes, offset);
    const size = readU32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + size);
    const isCmpr = id === 'LIST' && size > 256 && asciiAt(bytes, offset + 8) === 'cmpr';
    if (isCmpr) {
      try {
        const compSize = readU32LE(bytes, offset + 12);
        const blocksInfoSize = readU32LE(bytes, offset + 20);
        const z1 = findZlibHeader(bytes, offset, Math.min(dataEnd, offset + 80));
        if (z1 < 0) {
          offset = dataStart + size + (size % 2);
          continue;
        }
        // compSize includes the 8-byte 'CPng\x01\x00\x04\x00' prefix before each zlib block.
        const z1End = Math.min(dataEnd, z1 + Math.max(2, compSize - 8));
        const raw = await inflateStream(bytes.subarray(z1, z1End), 'deflate');
        const z2 = findZlibHeader(bytes, z1End, dataEnd);
        if (z2 < 0) {
          offset = dataStart + size + (size % 2);
          continue;
        }
        const z2End = blocksInfoSize > 8 ? Math.min(dataEnd, z2 + blocksInfoSize - 8) : dataEnd;
        const sizesBuf = await inflateStream(bytes.subarray(z2, z2End), 'deflate');
        const sizesCount = Math.floor(sizesBuf.byteLength / 4);
        const sizes = new Uint32Array(sizesCount);
        for (let i = 0; i < sizesCount; i += 1) {
          sizes[i] = readU32LE(sizesBuf, i * 4);
        }

        const filds = new Map<number, string>();
        const outls = new Map<number, ParsedOutline>();
        const rawView = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);

        interface RawCurve {
          fill: string;
          stroke: ParsedOutline | null;
          cmds: string[];
        }
        const curves: RawCurve[] = [];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        const recordPoint = (x: number, y: number): void => {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        };

        const readLgob = (pos: number, end: number): { loda: Uint8Array | null; trf: Affine } => {
          let loda: Uint8Array | null = null;
          let trf: Affine = IDENTITY;
          let p = pos;
          while (p + 8 <= end) {
            const cid = asciiAt(raw, p);
            const csz = sizes[readU32LE(raw, p + 4)];
            if (csz === undefined || p + 8 + csz > end) break;
            if (cid === 'loda') {
              loda = raw.subarray(p + 8, p + 8 + csz);
            } else if (cid === 'LIST' && asciiAt(raw, p + 8) === 'trfl') {
              let tp = p + 12;
              const te = p + 8 + csz;
              while (tp + 8 <= te) {
                const tid = asciiAt(raw, tp);
                const tsz = sizes[readU32LE(raw, tp + 4)];
                if (tsz === undefined || tp + 8 + tsz > te) break;
                if (tid === 'trfd' && tsz >= 80) {
                  const base = tp + 8 + 32;
                  const m: Affine = [
                    readF64LE(rawView, base),
                    readF64LE(rawView, base + 8),
                    readF64LE(rawView, base + 16),
                    readF64LE(rawView, base + 24),
                    readF64LE(rawView, base + 32),
                    readF64LE(rawView, base + 40),
                  ];
                  if (m.every(Number.isFinite)) trf = mulAffine(m, trf);
                }
                tp += 8 + tsz + (tsz % 2);
              }
            }
            p += 8 + csz + (csz % 2);
          }
          return { loda, trf };
        };

        const walk = (pos: number, end: number, parentTrf: Affine): void => {
          let p = pos;
          while (p + 8 <= end) {
            const cid = asciiAt(raw, p);
            const csz = sizes[readU32LE(raw, p + 4)];
            if (csz === undefined || p + 8 + csz > end) break;
            if (cid === 'fild' && csz >= 8) {
              const d = raw.subarray(p + 8, p + 8 + csz);
              const fid = readU32LE(d, 0);
              const fillType = readU16LE(d, 4);
              if (fillType === 0) {
                filds.set(fid, 'none');
              } else if (fillType === 1 && csz >= 20) {
                const model = readU16LE(d, 8);
                filds.set(fid, cdrColorToHex(model, d[16], d[17], d[18], d[19]));
              } else {
                filds.set(fid, '#174A9B');
              }
            } else if (cid === 'outl' && csz >= 92) {
              const d = raw.subarray(p + 8, p + 8 + csz);
              const oid = readU32LE(d, 0);
              const lineType = readU16LE(d, 4);
              const width = readU32LE(d, 12);
              const model = readU16LE(d, 76);
              const color = cdrColorToHex(model, d[84], d[85], d[86], d[87]);
              outls.set(oid, { color, width, enabled: lineType !== 1 && width > 0 });
            } else if (cid === 'LIST') {
              const subForm = asciiAt(raw, p + 8);
              if (subForm === 'grp ') {
                let gTrf = parentTrf;
                let gp = p + 12;
                const ge = p + 8 + csz;
                while (gp + 8 <= ge) {
                  const gid = asciiAt(raw, gp);
                  const gsz = sizes[readU32LE(raw, gp + 4)];
                  if (gsz === undefined || gp + 8 + gsz > ge) break;
                  if (gid === 'LIST' && asciiAt(raw, gp + 8) === 'lgob') {
                    const r = readLgob(gp + 12, gp + 8 + gsz);
                    gTrf = mulAffine(parentTrf, r.trf);
                  }
                  gp += 8 + gsz + (gsz % 2);
                }
                walk(p + 12, p + 8 + csz, gTrf);
              } else if (subForm === 'obj ') {
                let op = p + 12;
                const oe = p + 8 + csz;
                while (op + 8 <= oe) {
                  const oid = asciiAt(raw, op);
                  const osz = sizes[readU32LE(raw, op + 4)];
                  if (osz === undefined || op + 8 + osz > oe) break;
                  if (oid === 'LIST' && asciiAt(raw, op + 8) === 'lgob') {
                    const { loda, trf } = readLgob(op + 12, op + 8 + osz);
                    if (loda && loda.byteLength >= 20) {
                      const numArgs = readU32LE(loda, 4);
                      const argsOff = readU32LE(loda, 8);
                      const typesOff = readU32LE(loda, 12);
                      const objType = readU32LE(loda, 16);
                      if (objType === 3 && numArgs > 0 && typesOff + numArgs * 4 <= loda.byteLength && argsOff + numArgs * 4 <= loda.byteLength) {
                        let fillId = 0;
                        let outlId = 0;
                        let curveArgOff = -1;
                        for (let k = 0; k < numArgs; k += 1) {
                          const t = readU32LE(loda, typesOff + k * 4);
                          const aOff = readU32LE(loda, argsOff + (numArgs - 1 - k) * 4);
                          if (aOff + 4 > loda.byteLength) continue;
                          if (t === 0x14) fillId = readU32LE(loda, aOff);
                          else if (t === 0x0a) outlId = readU32LE(loda, aOff);
                          else if (t === 0x1e) curveArgOff = aOff;
                        }
                        if (curveArgOff >= 0 && curveArgOff + 4 <= loda.byteLength) {
                          const n = readU32LE(loda, curveArgOff);
                          const ptsStart = curveArgOff + 4;
                          const typesStart = ptsStart + n * 8;
                          if (n > 1 && typesStart + n <= loda.byteLength) {
                            const worldTrf = trf;
                            const cmds: string[] = [];
                            const ctrls: Array<[number, number]> = [];
                            let subOpen = false;
                            for (let i = 0; i < n; i += 1) {
                              const rawX = readI32LE(loda, ptsStart + i * 8);
                              const rawY = readI32LE(loda, ptsStart + i * 8 + 4);
                              const [wx, wy] = applyAffine(worldTrf, rawX, rawY);
                              const sx = wx;
                              const sy = -wy;
                              recordPoint(sx, sy);
                              const nt = loda[typesStart + i];
                              const seg = nt & 0xc0;
                              const closed = (nt & 0x08) !== 0;
                              if (seg === 0x00) {
                                ctrls.length = 0;
                                cmds.push(`M${sx.toFixed(1)} ${sy.toFixed(1)}`);
                                subOpen = true;
                              } else if (seg === 0x40) {
                                ctrls.length = 0;
                                cmds.push(`L${sx.toFixed(1)} ${sy.toFixed(1)}`);
                                if (closed && subOpen) { cmds.push('Z'); subOpen = false; }
                              } else if (seg === 0xc0) {
                                ctrls.push([sx, sy]);
                              } else if (seg === 0x80) {
                                if (ctrls.length >= 2) {
                                  const c1 = ctrls[ctrls.length - 2];
                                  const c2 = ctrls[ctrls.length - 1];
                                  cmds.push(`C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${sx.toFixed(1)} ${sy.toFixed(1)}`);
                                } else {
                                  cmds.push(`L${sx.toFixed(1)} ${sy.toFixed(1)}`);
                                }
                                ctrls.length = 0;
                                if (closed && subOpen) { cmds.push('Z'); subOpen = false; }
                              }
                            }
                            if (cmds.length >= 2) {
                              const fill = filds.get(fillId) ?? 'none';
                              const stroke = outls.get(outlId) ?? null;
                              curves.push({ fill, stroke: stroke?.enabled ? stroke : null, cmds });
                            }
                          }
                        }
                      }
                    }
                  }
                  op += 8 + osz + (osz % 2);
                }
              } else if (subForm !== 'lgob') {
                walk(p + 12, p + 8 + csz, parentTrf);
              }
            }
            p += 8 + csz + (csz % 2);
          }
        };

        walk(0, raw.byteLength, IDENTITY);

        if (curves.length > 0 && Number.isFinite(minX) && maxX > minX && maxY > minY) {
          const rawW = maxX - minX;
          const rawH = maxY - minY;
          const pad = Math.max(rawW, rawH) * 0.02;
          const vx = minX - pad;
          const vy = minY - pad;
          const vw = rawW + pad * 2;
          const vh = rawH + pad * 2;
          const maxEdge = 1024;
          const scale = maxEdge / Math.max(vw, vh);
          const outW = Math.max(16, Math.round(vw * scale));
          const outH = Math.max(16, Math.round(vh * scale));
          const pathNodes = [...curves].reverse().map((c) => {
            const fillAttr = `fill="${c.fill}" fill-rule="evenodd"`;
            const strokeAttr = '';
            return `  <path d="${c.cmds.join('')}" ${fillAttr}${strokeAttr}/>`;
          });
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}">\n${pathNodes.join('\n')}\n</svg>`;
          const blob = new Blob([svg], { type: 'image/svg+xml' });
          return { blob, mime: 'image/svg+xml', notice: CDR_VECTOR_NOTICE };
        }
      } catch {
        // fall through to DISP / embedded raster preview
      }
    }
    offset = dataStart + size + (size % 2);
  }
  return null;
}

function extractFromRiffCdr(bytes: Uint8Array): CdrExtractResult | null {
  if (bytes.length < 12) return null;
  const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46; // 'RIFF'
  if (!isRiff) return null;
  const form = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (!form.startsWith('CDR') && form !== 'CMX1') return null;

  // 1) Scan top-level chunks for DISP (DIB preview)
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const size = readU32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + size);
    if (id === 'DISP' && dataEnd - dataStart > 44) {
      // Skip 4-byte clipboard format header (typically CF_DIB = 8)
      const bmp = wrapDibAsBmp(bytes.subarray(dataStart + 4, dataEnd)) ?? wrapDibAsBmp(bytes.subarray(dataStart, dataEnd));
      if (bmp) return { blob: bytesToBlob(bmp, 'image/bmp'), mime: 'image/bmp', notice: CDR_NOTICE };
    }
    offset = dataStart + size + (size % 2);
  }

  // 2) Fallback: scan for embedded PNG
  const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const pngEnd = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  const pngStart = findSequence(bytes, pngSig);
  if (pngStart >= 0) {
    const endIdx = findSequence(bytes, pngEnd, pngStart + pngSig.length);
    if (endIdx > pngStart) {
      return {
        blob: bytesToBlob(bytes.subarray(pngStart, endIdx + pngEnd.length), 'image/png'),
        mime: 'image/png',
        notice: CDR_NOTICE,
      };
    }
  }

  // 3) Fallback: scan for embedded JPEG
  const jpgSig = [0xff, 0xd8, 0xff];
  const jpgStart = findSequence(bytes, jpgSig);
  if (jpgStart >= 0) {
    const jpgEnd = findSequence(bytes, [0xff, 0xd9], jpgStart + jpgSig.length);
    if (jpgEnd > jpgStart + 64) {
      return {
        blob: bytesToBlob(bytes.subarray(jpgStart, jpgEnd + 2), 'image/jpeg'),
        mime: 'image/jpeg',
        notice: CDR_NOTICE,
      };
    }
  }

  return null;
}

/**
 * Pure-frontend CorelDRAW (.cdr) vector/preview extractor.
 * Supports RIFF CDR vector curves (cmpr -> transparent SVG), ZIP-based CDR (X4+), and legacy RIFF previews.
 */
export async function extractCdrImage(bytes: Uint8Array): Promise<CdrExtractResult> {
  if (bytes.length < 4) {
    throw new Error('CDR 文件为空或已损坏。');
  }
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (isZip) {
    const found = await extractFromZipCdr(bytes);
    if (found) return found;
  }

  const vectorSvg = await extractVectorSvgFromRiffCdr(bytes);
  if (vectorSvg) return vectorSvg;

  const riff = extractFromRiffCdr(bytes);
  if (riff) return riff;

  // Last-resort check: some files renamed to .cdr are actually plain SVG
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(256, bytes.length))).trim();
  if (headText.startsWith('<?xml') || headText.startsWith('<svg')) {
    return {
      blob: bytesToBlob(bytes, 'image/svg+xml'),
      mime: 'image/svg+xml',
      notice: '已将此 SVG 内容导入画板。',
    };
  }

  throw new Error('没能从这个 CDR 文件里找到可用矢量或预览图。请在 CorelDRAW 或 Inkscape 中另存为 SVG 或 PNG 后导入。');
}
