import { typography, spacing, colors } from "../../constants/theme";
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, View, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import BrandHeader from "../../components/BrandHeader";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import { AppAlert } from '../../services/dialog';

export default function ScannerScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const scannedRef = useRef(false);
  const focused = useIsFocused();

  useFocusEffect(useCallback(() => {
    scannedRef.current = false;
    setScanned(false);
    setCameraReady(false);
    setCameraError(false);
    return () => { scannedRef.current = true; };
  }, []));

  function handleBarcodeScanned({ data }) {
    if (scannedRef.current) return;
    scannedRef.current = true;
    setScanned(true);
    const value = typeof data === 'string' ? data : '';
    const token = value.match(/\/scan\/([^/?#]+)/)?.[1];
    if (token) { navigation.navigate('QrScanResult', { token }); return; }
    const match = value.match(/resident\/([^/?#]+)/);
    if (match) {
      navigation.navigate('QrScanResult', { residentId: match[1] });
    } else {
      AppAlert.error(t('qrUnrecognized'), t('qrUnrecognizedBody'), [
        { text: t('ok'), onPress: () => { scannedRef.current = false; setScanned(false); } },
      ]);
    }
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('scanQrTitle')} subtitle={t('scanQrSubtitle')} onBack={() => navigation.goBack()} />

      <View style={styles.fieldContent}>
        <View style={styles.scanBox}>
          {!permission ? (
            <View style={styles.boxFallback}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.permissionText}>{t('checkingCamera')}</Text>
            </View>
          ) : !permission.granted ? (
            <View style={styles.boxFallback}>
              <Text style={styles.permissionText}>{t('cameraPermissionNeeded')}</Text>
              <TouchableOpacity
                style={styles.permissionButton}
                accessibilityRole="button"
                onPress={permission.canAskAgain === false ? () => Linking.openSettings().catch(() => {}) : requestPermission}
              >
                <Text style={styles.permissionButtonText}>{permission.canAskAgain === false ? t('openSettings') : t('allowCamera')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.previewFrame}>
              {focused && <CameraView
                key={cameraAttempt}
                style={styles.cameraPreview}
                facing="back"
                onBarcodeScanned={scanned ? undefined : handleBarcodeScanned}
                onCameraReady={() => setCameraReady(true)}
                onMountError={() => { setCameraReady(false); setCameraError(true); }}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              />}
              {!cameraReady && focused && <View style={styles.loadingOverlay}>
                {cameraError ? <>
                  <Text style={styles.loadingText}>{t('cameraUnavailable')}</Text>
                  <TouchableOpacity style={styles.rescanButton} accessibilityRole="button" onPress={() => { setCameraError(false); setCameraAttempt((attempt) => attempt + 1); }}>
                    <Text style={styles.rescanButtonText}>{t('retryCamera')}</Text>
                  </TouchableOpacity>
                </> : <>
                  <ActivityIndicator color={colors.onPrimary} />
                  <Text style={styles.loadingText}>{t('openingCamera')}</Text>
                </>}
              </View>}
              <View pointerEvents="none" style={styles.scanFrame} />
              {scanned && (
                <View style={styles.rescanOverlay}>
                  <TouchableOpacity style={styles.rescanButton} accessibilityRole="button" onPress={() => { scannedRef.current = false; setScanned(false); }}>
                    <Text style={styles.rescanButtonText}>{t('scanAnother')}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        </View>
        <Text style={styles.subheading}>{t('keepQrInFrame')}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screen, paddingBottom: 0, paddingTop: 4 },
  back: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.primary, marginBottom: 4, marginTop: 0, minHeight: 48, paddingVertical: 4},
  heading: { fontSize: typography.title, fontFamily: 'Poppins_700Bold', textAlign: 'center' , marginBottom: 8 },
  heading1: { fontSize: typography.section, fontFamily: 'Poppins_600SemiBold', marginBottom: 12 , marginTop: spacing.section },
  subheading: { fontSize: typography.body, fontFamily: 'Poppins_500Medium', color: colors.textSecondary, marginBottom: 20, textAlign: 'center' },

  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginBottom: 20,
  },
  fieldContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
    paddingTop: 4,
  },

  scanBox: {
    width: 320,
    height: 320,
    maxWidth: '100%',
    borderRadius: 20,
    marginBottom: 24,
    overflow: 'hidden',
    backgroundColor: '#17242c',
  },
  previewFrame: { flex: 1, width: '100%', height: '100%', overflow: 'hidden', borderRadius: 15, backgroundColor: '#17242c' },
  cameraPreview: { flex: 1, width: '100%', height: '100%' },
  scanFrame: {
    ...StyleSheet.absoluteFillObject,
    margin: 16,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.95)',
    borderRadius: 12,
    backgroundColor: 'transparent',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1,
    backgroundColor: 'rgba(23,36,44,0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: { color: colors.onPrimary, fontFamily: 'Poppins_500Medium', fontSize: typography.detail },
  rescanOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  boxFallback: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },

  permissionText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: typography.detail,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 10,
  },
  permissionButton: {
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  permissionButtonText: {
    color: colors.onPrimary,
    fontFamily: 'Poppins_500Medium',
    fontSize: typography.detail,
  },

  rescanButton: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  rescanButtonText: {
    color: colors.onPrimary,
    fontFamily: 'Poppins_500Medium',
    fontSize: typography.detail,
  },
});
