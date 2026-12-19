// Writes an Activity Log export (PDF or CSV) to a private temporary folder
// and opens the phone's share options. The document is built from records
// the caller has already loaded completely (utils/auditLog.js).
//
// Temporary files live only in the app's private cache folder
// (activity-exports/). Earlier exports are deleted before each new one and
// whenever the Activity Log opens, so at most one copy is ever kept.
import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { buildAuditCsv, buildAuditPdfHtml, exportFileName } from '../utils/auditLog';
import { FONT_400, FONT_600, FONT_700, LOGO } from '../utils/qrCardHtml';

const FOLDER = 'activity-exports';

function exportFolder() {
  return new Directory(Paths.cache, FOLDER);
}

export function cleanupAuditExports() {
  if (Platform.OS === 'web') return;
  try {
    const folder = exportFolder();
    if (folder.exists) folder.delete();
  } catch (error) {
    console.warn('Old activity exports could not be removed:', error?.message);
  }
}

function downloadOnWeb(content, name, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = name; link.rel = 'noopener';
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printOnWeb(html) {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    Object.assign(iframe.style, { position: 'fixed', width: '0', height: '0', border: '0' });
    iframe.srcdoc = html;
    iframe.onload = () => {
      try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); setTimeout(() => iframe.remove(), 1000); resolve(); }
      catch (error) { iframe.remove(); reject(error); }
    };
    document.body.appendChild(iframe);
  });
}

// format: 'pdf' | 'csv'. Resolves when the share sheet (or print dialog) has
// been opened; rejects with a readable error otherwise.
export async function shareAuditExport({ format, entries, t, meta }) {
  const name = exportFileName(meta.generatedAt, format);
  if (format === 'csv') {
    const csv = buildAuditCsv(entries, t, meta);
    if (Platform.OS === 'web') { downloadOnWeb(csv, name, 'text/csv;charset=utf-8'); return; }
    cleanupAuditExports();
    const folder = exportFolder();
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, name);
    file.create({ overwrite: true });
    file.write(csv);
    if (!(await Sharing.isAvailableAsync())) throw new Error(t('auditShareUnavailable'));
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: t('auditShareTitle'), UTI: 'public.comma-separated-values-text' });
    return;
  }

  const html = buildAuditPdfHtml(entries, t, meta, { logo: LOGO, fonts: { 400: FONT_400, 600: FONT_600, 700: FONT_700 } });
  if (Platform.OS === 'web') { await printOnWeb(html); return; }
  cleanupAuditExports();
  // A4 at 72 points per inch.
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  if (!uri?.startsWith('file://')) throw new Error(t('auditExportNotSaved'));
  const printed = new File(uri);
  const folder = exportFolder();
  folder.create({ intermediates: true, idempotent: true });
  const file = new File(folder, name);
  await printed.copy(file);
  try { printed.delete(); } catch { /* the print cache is cleared by the system */ }
  try {
    if (!(await Sharing.isAvailableAsync())) throw new Error('share unavailable');
    await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: t('auditShareTitle'), UTI: 'com.adobe.pdf' });
  } catch (error) {
    // Some Android versions refuse to share from the cache; the system print
    // dialog can still save the PDF ("Save as PDF") or print it.
    if (Platform.OS !== 'android') throw error;
    await Print.printAsync({ uri: file.uri });
  }
}
