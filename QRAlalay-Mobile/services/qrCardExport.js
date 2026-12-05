import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { buildQrCardHtml } from '../utils/qrCardHtml';

// Reads the PNG from a react-native-qrcode-svg ref (set via getRef).
function qrImageFromRef(qrRef) {
  return new Promise((resolve, reject) => {
    if (!qrRef?.current?.toDataURL) {
      reject(new Error('The QR image is not ready yet.'));
      return;
    }
    qrRef.current.toDataURL((base64) => {
      if (base64) resolve(`data:image/png;base64,${base64}`);
      else reject(new Error('Could not prepare the QR image.'));
    });
  });
}

// Downloads the holder's photo and embeds it as a data URL so the PDF never
// depends on a network image while printing. Any failure just prints the card
// with the placeholder.
async function photoDataUrl(photoUrl) {
  if (!photoUrl || typeof photoUrl !== 'string') return null;
  try {
    const response = await fetch(photoUrl);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!/^image\/(png|jpe?g|webp)$/.test(blob.type || '')) return null;
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result.replace(/^data:image\/jpg;/, 'data:image/jpeg;') : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function printHtmlOnWeb(html) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('Web printing is unavailable in this environment.'));
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.srcdoc = html;
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 1000);
        resolve();
      } catch (err) {
        iframe.remove();
        reject(err);
      }
    };
    document.body.appendChild(iframe);
  });
}

// Exports the already-issued QR card as a printable PDF. It never issues,
// replaces or revokes a card. Web prints only the card HTML in a hidden iframe;
// Android/iOS open the Android print dialog or iOS share sheet so the card can be saved/printed.
export async function exportQrCard(qrRef, { photoUrl } = {}) {
  const qrImage = await qrImageFromRef(qrRef);
  const html = buildQrCardHtml(qrImage, { photoDataUrl: await photoDataUrl(photoUrl) });
  if (Platform.OS === 'web') {
    await printHtmlOnWeb(html);
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (!uri?.startsWith('file://')) throw new Error('The printable QR card could not be saved on this device.');
  // On Android, sending the Expo Print cache URI through the share sheet can
  // fail its file-provider read check. Open Android's print UI with the PDF;
  // users can save it with the system "Save as PDF" destination.
  if (Platform.OS === 'android') {
    await Print.printAsync({ uri });
    return;
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Save or print QR card', UTI: '.pdf' });
  } else {
    await Print.printAsync({ uri });
  }
}
