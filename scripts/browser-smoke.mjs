// Real-browser smoke test for the dev server path (Vitest/happy-dom cannot catch Vite prebundling bugs).
// Usage: npm run test:browser   (uses local Edge by default; override with M3E_BROWSER_CHANNEL=chrome)
import { chromium } from 'playwright';
import { createServer } from 'vite';

let server;
let browser;
try {
  server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 4199, strictPort: false } });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error('Vite did not report a local URL');
  browser = await chromium.launch({ channel: process.env.M3E_BROWSER_CHANNEL || 'msedge', headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push('[pageerror] ' + error.name + ': ' + error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push('[console.error] ' + message.text()); });
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('.seed-tile', { timeout: 20000 });
  const styled = await page.evaluate(() => ({
    font: getComputedStyle(document.body).fontFamily,
    rules: [...document.styleSheets].reduce((count, sheet) => { try { return count + sheet.cssRules.length; } catch { return count; } }, 0),
    save: document.getElementById('saveStateText')?.textContent,
  }));
  if (!styled.font.includes('Roboto Flex') || styled.rules < 50) throw new Error('Page appears unstyled: ' + JSON.stringify(styled));
  if (styled.save !== '已保存在本机') throw new Error('Boot did not finish: ' + styled.save);
  await page.locator('#viewEditorBtn').click();
  await page.waitForSelector('#editorMain:not([hidden])', { timeout: 5000 });
  await page.waitForSelector('#canvasEmpty', { state: 'visible', timeout: 5000 });
  if (await page.locator('#canvasEmpty md-gb-button').count()) throw new Error('Empty state should not duplicate the top toolbar actions');
  if (await page.locator('#actualSizeBtn').count()) throw new Error('Duplicate 100% toolbar button should be removed; use the zoom label dblclick / Ctrl+0');
  if (await page.locator('#toolRect').count() || await page.locator('#toolEllipse').count()) throw new Error('Duplicate rectangle/ellipse tools should be removed');
  if (await page.locator('#exportScale').count()) throw new Error('Ambiguous export multiplier select should be removed');
  const roleSelectTag = await page.locator('#shapeFillRole').evaluate((el) => el.tagName);
  if (roleSelectTag !== 'MD-OUTLINED-SELECT') throw new Error('Color role must use md-outlined-select, got ' + roleSelectTag);
  const roleOptionCount = await page.locator('#shapeFillRole md-select-option').count();
  if (roleOptionCount < 20) throw new Error('Color role select should expose all role options, got ' + roleOptionCount);
  const customOptionHidden = await page.locator('#shapeFillRole md-select-option[value="__custom__"]').evaluate((el) => el.hidden);
  if (!customOptionHidden) throw new Error('custom colour option remains hidden behind the separate hex field');
  await page.locator('#toolText').click();
  const canvasBox = await page.locator('#designCanvas').boundingBox();
  if (!canvasBox) throw new Error('Canvas bounding box missing');
  await page.mouse.click(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
  await page.waitForSelector('#textEditor:not([hidden])', { timeout: 5000 });
  const listTag = await page.locator('#editorLayerList').evaluate((el) => el.tagName);
  if (listTag !== 'MD-LIST') throw new Error('Layer list must be md-list, got ' + listTag);
  const layerItemTag = await page.locator('#editorLayerList > md-list-item.editor-layer-row').first().evaluate((el) => el.tagName);
  if (layerItemTag !== 'MD-LIST-ITEM') throw new Error('Layer row must be md-list-item, got ' + layerItemTag);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#textEditor', { state: 'hidden', timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.locator('#openDocSizeBtn').click();
  await page.waitForSelector('#docSizeDialogWidth', { state: 'visible', timeout: 5000 });
  await page.locator('#docSizeDialogCancel').click();
  await page.locator('#toolShapeLibrary').click();
  await page.waitForSelector('.shape-tile', { state: 'visible', timeout: 5000 });
  const tileCount = await page.locator('#shapeLibraryGrid .shape-tile').count();
  if (tileCount !== 35) throw new Error('Expected 35 MD3 shapes, got ' + tileCount);
  const basicCount = await page.locator('#basicShapeGrid .basic-shape-tile').count();
  if (basicCount !== 10) throw new Error('Expected 10 basic shapes/lines, got ' + basicCount);
  const nestedScroll = await page.evaluate(() => {
    const grid = document.getElementById('shapeLibraryGrid');
    if (!grid) throw new Error('shapeLibraryGrid missing');
    const style = getComputedStyle(grid);
    return { overflowY: style.overflowY, scrollable: grid.scrollHeight > grid.clientHeight + 1 };
  });
  if (nestedScroll.scrollable || nestedScroll.overflowY === 'auto' || nestedScroll.overflowY === 'scroll') throw new Error('Nested scroll in shape library: ' + JSON.stringify(nestedScroll));
  await page.locator('#shapeLibraryClose').click();
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('✓ real browser: styled UI loaded, sample analysis finished, editor/text overlay, artboard-size dialog, 35 MD3 shapes and 10 basic shapes/lines opened with no console errors');
} catch (error) {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server) await server.close().catch(() => undefined);
}
