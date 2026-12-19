const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english } = require('./english.cjs');
const source = (file) => english(fs.readFileSync(path.join(__dirname, file), 'utf8'));

test('scanner mounts the real CameraView only while focused and gives permission and camera-ready feedback', () => {
  const scanner = source('../screens/shared/ScannerScreen.js');
  assert.match(scanner, /<CameraView/);
  assert.match(scanner, /focused && <CameraView/);
  assert.match(scanner, /onCameraReady=\{\(\) => setCameraReady\(true\)\}/);
  assert.match(scanner, /Checking camera permission/);
  assert.match(scanner, /Camera permission needed/);
  assert.match(scanner, /Opening camera/);
  assert.match(scanner, /pointerEvents="none" style=\{styles\.scanFrame\}/);
});

test('scanner debounces repeated QR events and routes to an explicit result screen', () => {
  const scanner = source('../screens/shared/ScannerScreen.js');
  assert.match(scanner, /if \(scannedRef\.current\) return/);
  assert.match(scanner, /scannedRef\.current = true/);
  assert.match(scanner, /navigation\.navigate\('QrScanResult'/);
  assert.doesNotMatch(scanner, /navigation\.navigate\('BystanderLanding'/);
});

test('scan result requires a separate explicit assistance action and authorized profile resolution', () => {
  const result = source('../screens/shared/QrScanResultScreen.js');
  assert.match(result, /api\.resolveResidentQr\(token\)/);
  assert.match(result, /Request Assistance/);
  assert.match(result, /navigation\.push\('BystanderLanding'/);
  assert.match(result, /Scanning does not create an assistance case/);
});
