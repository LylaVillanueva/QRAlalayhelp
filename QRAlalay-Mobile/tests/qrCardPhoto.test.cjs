const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function load() {
  const source = fs.readFileSync(path.join(__dirname, '../utils/qrCardHtml.js'), 'utf8');
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}
const QR = 'data:image/png;base64,SGVsbG8=';

test('printed card embeds the holder photo when one is given', async () => {
  const { buildQrCardHtml } = await load();
  const html = buildQrCardHtml(QR, { photoDataUrl: 'data:image/jpeg;base64,/9j/AAAA' });
  assert.match(html, /<img src="data:image\/jpeg;base64,\/9j\/AAAA" alt="Card holder photo"/);
});

test('printed card shows a placeholder for a missing or non-embedded photo', async () => {
  const { buildQrCardHtml } = await load();
  for (const photoDataUrl of [undefined, null, 'https://example.test/p.jpg', 'data:text/html;base64,PGI+']) {
    const html = buildQrCardHtml(QR, { photoDataUrl });
    assert.doesNotMatch(html, /Card holder photo/);
    assert.doesNotMatch(html, /example\.test|text\/html/);
  }
});
