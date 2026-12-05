import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { translate } from '../constants/translations';
import { AppAlert } from '../services/dialog';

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
    AppAlert.warning(t('permissionNeeded'), source === 'camera' ? t('allowCameraAccess') : t('allowPhotoAccess'));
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
 * Shows the photo bottom sheet (Take photo / Choose from gallery / Remove
 * photo / Cancel) and runs `save`
 * (pass allowRemove: false where a photo is required, e.g. residents)
 * with the new photo (base64 JPEG) or null to remove it.
 */
export function changePhoto({ title, hasPhoto, save, allowRemove = true, t = english, consent = null }) {
  const run = async (source) => {
    try {
      const image = source === 'remove' ? null : await pick(source, t);
      if (image === null && source !== 'remove') return;
      await save(image, consent);
    } catch (err) {
      AppAlert.error(t('photoNotSaved'), err.message || t('pleaseTryAgain'));
    }
  };
  if (Platform.OS === 'web') {
    run('library');
    return;
  }
  const buttons = [
    { text: t('takePhoto'), icon: 'camera', onPress: () => run('camera') },
    { text: t('chooseFromGallery'), icon: 'images', onPress: () => run('library') },
    ...(hasPhoto && allowRemove ? [{ text: t('removePhoto'), icon: 'trash-alt', style: 'destructive', onPress: () => run('remove') }] : []),
    { text: t('cancel'), style: 'cancel' },
  ];
  AppAlert.alert(title || t('profilePhoto'), undefined, buttons, { cancelable: true, layout: 'sheet', tone: 'input' });
}

// Resident photos use a separate confirmation flow from account avatars. The
// recording official selects the consent source and how it was confirmed, then
// attests that the source was checked before the picker is opened.
export function changeResidentPhoto({ title, hasPhoto, save, allowedSources = ['resident', 'authorized_representative'], t = english }) {
  const chooseMethod = (source) => {
    const finish = (method) => {
      const consent = { source, method, authorityConfirmed: true };
      const openPicker = () => changePhoto({
        title, hasPhoto, allowRemove: false, t, consent,
        save: (image, evidence) => save(image, evidence),
      });
      AppAlert.alert(t('photoConsentConfirmTitle'), t('photoConsentConfirmBody'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t('photoConsentConfirmed'), onPress: openPicker },
      ]);
    };
    AppAlert.alert(t('photoConsentMethodTitle'), undefined, [
      { text: t('photoConsentVerbal'), onPress: () => finish('in_person_verbal') },
      { text: t('photoConsentWritten'), onPress: () => finish('written_consent') },
      { text: t('cancel'), style: 'cancel' },
    ], { layout: 'choices', tone: 'input' });
  };

  if (allowedSources.length === 1) {
    chooseMethod(allowedSources[0]);
    return;
  }
  AppAlert.alert(t('photoConsentSourceTitle'), undefined, [
    ...(allowedSources.includes('resident') ? [{ text: t('photoConsentSourceRecipient'), onPress: () => chooseMethod('resident') }] : []),
    ...(allowedSources.includes('authorized_representative') ? [{ text: t('photoConsentSourceRepresentative'), onPress: () => chooseMethod('authorized_representative') }] : []),
    { text: t('cancel'), style: 'cancel' },
  ], { layout: 'choices', tone: 'input' });
}
