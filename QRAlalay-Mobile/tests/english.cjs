// Test helper: loads constants/translations.js without a bundler, and turns
// t('key') calls in screen source back into their English text so the
// source checks in these tests read the same as before translation.
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../constants/translations.js'), 'utf8')
  .replace(/export const translations =/, 'const translations =')
  .replace(/export function translate/, 'function translate');
// eslint-disable-next-line no-new-func
const { translations, translate } = new Function(`${source}\nreturn { translations, translate };`)();

// t('key') becomes "English text"; t('key', { ... }) keeps its arguments
// (so checks on the values passed in still work) with the key replaced by
// its English text.
function english(screenSource) {
  return screenSource
    .replace(/\bt\('([A-Za-z0-9_]+)'\)/g, (match, key) => {
      const text = translations.en[key];
      return text == null ? match : JSON.stringify(text);
    })
    .replace(/\bt\('([A-Za-z0-9_]+)',/g, (match, key) => {
      const text = translations.en[key];
      return text == null ? match : `t(${JSON.stringify(text)},`;
    });
}

function readEnglish(relativePath) {
  return english(fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8'));
}

module.exports = { translations, translate, english, readEnglish };
