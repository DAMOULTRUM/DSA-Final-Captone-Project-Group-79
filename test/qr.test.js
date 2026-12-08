import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/js/qr.js', import.meta.url), 'utf8');

function loadBrowserEncoder() {
  const browserGlobal = {};
  browserGlobal.window = browserGlobal;
  vm.runInNewContext(source, browserGlobal);
  return browserGlobal.window.qrcode;
}

test('vendored QR encoder exposes the required browser API and returns valid unique images', () => {
  const qrcode = loadBrowserEncoder();
  assert.equal(typeof qrcode, 'function');

  const ticketData = ['ticket-reference-1', 'ticket-reference-2'];
  const dataUrls = ticketData.map((value) => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();

    const dataUrl = qr.createDataURL(6, 4);
    assert.match(dataUrl, /^data:image\/gif;base64,/);
    const imageBytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    assert.match(imageBytes.subarray(0, 6).toString('ascii'), /^GIF8[79]a$/);
    assert.ok(imageBytes.readUInt16LE(6) > 0);
    assert.match(qr.createImgTag(6, 4), /^<img /);
    assert.match(qr.createSvgTag(6, 4), /^<svg /);
    return dataUrl;
  });

  assert.notEqual(dataUrls[0], dataUrls[1]);
});
