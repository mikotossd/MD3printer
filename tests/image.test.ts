// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { ImageImportError, MAX_FILE_BYTES, formatBytes, sanitizeSvgText, readImageFile } from '../src/lib/image';

describe('image import safety helpers', () => {
  it('sanitizes scripts, event handlers and external references from SVG', () => {
    const dirty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><script>alert(1)</script><foreignObject><div>bad</div></foreignObject><image href="https://evil.example/a.png"/><image href="data:image/png;base64,AAAA"/><path onload="alert(2)" d="M0 0h10v10z" fill="#f00" style="fill:url(https://evil.example/x)"/></svg>';
    const clean = sanitizeSvgText(dirty);
    expect(clean.width).toBe(200);
    expect(clean.height).toBe(100);
    expect(clean.svg).not.toContain('<script');
    expect(clean.svg).not.toContain('foreignObject');
    expect(clean.svg).not.toContain('onload');
    expect(clean.svg).not.toContain('https://evil.example');
    expect(clean.svg).toContain('data:image/png;base64,AAAA');
    expect(clean.svg).toContain('width="200"');
  });

  it('rejects invalid SVG XML', () => {
    expect(() => sanitizeSvgText('<svg><broken>')).toThrowError(ImageImportError);
  });

  it('rejects non-images before decoding', async () => {
    await expect(readImageFile(new File(['hello'], 'note.txt', { type: 'text/plain' }))).rejects.toMatchObject({ code: 'NOT_IMAGE' });
  });

  it('rejects empty and oversized files with friendly errors', async () => {
    await expect(readImageFile(new File([], 'empty.png', { type: 'image/png' }))).rejects.toMatchObject({ code: 'EMPTY' });
    const huge = new File([new Uint8Array(MAX_FILE_BYTES + 1)], 'huge.png', { type: 'image/png' });
    await expect(readImageFile(huge)).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('formats byte counts for the source cards', () => {
    expect(formatBytes(10)).toBe('10 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');
  });
});
