import { Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { translate } from '../constants/translations';

// Callers pass `t` from useAccessibilitySettings() so prompts follow the
// language setting; English is the fallback.
const english = (key, params) => translate('en', key, params);

// Photos are shrunk on the phone before upload: a 600px JPEG is plenty for a
// profile picture and keeps uploads small on slow mobile data.
const MAX_SIDE = 600;

export async function pickPhoto(source, t = english) {
  return pick(source, t);
}

async function pick(source, t = english) {
  const permission = source === 'camera'
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert(t('permissionNeeded'), source === 'camera' ? t('allowCameraAccess') : t('allowPhotoAccess'));
    return null;
  }
  const options = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.[0]) return null;

  const { uri, width, height } = result.assets[0];
  let manipulator = ImageManipulator.manipulate(uri);
  if (width > 0 && height > 0) {
    const resize = width >= height ? { width: Math.min(width, MAX_SIDE), height: null } : { width: null, height: Math.min(height, MAX_SIDE) };
    manipulator = manipulator.resize(resize);
  }
  const rendered = await manipulator.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  return saved.base64;
}

/**
 * Shows "Take photo / Choose from library / Remove photo" and runs `save`
 * (pass allowRemove: false where a photo is required, e.g. residents)
 * with the new photo (base64 JPEG) or null to remove it.
 */
export function changePhoto({ title, hasPhoto, save, allowRemove = true, t = english }) {
  const run = async (source) => {
    try {
      const image = source === 'remove' ? null : await pick(source, t);
      if (image === null && source !== 'remove') return;
      await save(image);
    } catch (err) {
      Alert.alert(t('photoNotSaved'), err.message || t('pleaseTryAgain'));
    }
  };
  if (Platform.OS === 'web') {
    run('library');
    return;
  }
  // Android's native AlertDialog supports at most 3 buttons; rely on tap-outside/back to cancel when Remove is present.
  const buttons = [
    { text: t('takePhoto'), onPress: () => run('camera') },
    { text: t('chooseFromLibrary'), onPress: () => run('library') },
    ...(hasPhoto && allowRemove ? [{ text: t('removePhoto'), style: 'destructive', onPress: () => run('remove') }] : []),
    ...(!(hasPhoto && allowRemove) || Platform.OS !== 'android' ? [{ text: t('cancel'), style: 'cancel' }] : []),
  ];
  Alert.alert(title || t('profilePhoto'), undefined, buttons, { cancelable: true });
}
