const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translations, english } = require('./english.cjs');
const source = english(fs.readFileSync(path.join(__dirname, '../components/CaseLocationCard.js'), 'utf8'));

test('View on Map opens a requester-scoped native full-screen map and focuses the selected point', () => {
  assert.match(source, /setExpandedMapVisible\(true\)/);
  assert.match(source, /setSelectedPoint\(recordKey\(targetPoint\)\)/);
  assert.match(source, /<Modal visible=\{expandedMapVisible\}/);
  assert.match(source, /mapPoints\.map\(\(item\) =>/);
  assert.match(source, /expandedCameraRef\.current\.easeTo\(\{ center, zoom: 16/);
  assert.match(source, /onPress=\{\(\) => setSelectedPoint\(recordKey\(item\)\)\}/);
});

test('expanded map exposes accessible controls, selected-point details, and a directions fallback', () => {
  assert.match(source, /zoomTo\(18/);
  assert.match(source, /zoomTo\(12/);
  assert.match(source, /Center on selected location/);
  assert.match(source, /onPress=\{\(\) => void directionsFor\(point\)\}/);
  assert.match(source, /expandedMapUnavailable \? "Map tiles are unavailable" : "Map preview unavailable"/);
  for (const key of ['locExpandMap', 'locCloseMap', 'locZoomIn', 'locZoomOut', 'locRecenterMap']) {
    assert.ok(translations.en[key] && translations.fil[key], `${key} is bilingual`);
  }
});
