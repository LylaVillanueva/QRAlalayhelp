import { colors } from '../constants/theme';
import React from 'react';
import { Image, TouchableOpacity, View, StyleSheet } from 'react-native';
import { radius } from '../constants/theme';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

const placeholder = require('../assets/default-avatar.jpg');

/**
 * A person's photo, or the standard placeholder when there isn't one.
 * Pass `onChangePress` to show a "Change photo" button underneath.
 */
// Every person photo is a 1:1 square with slightly rounded corners, cropped
// to fill (never stretched). The side comes from the style's width.
function squareStyle(style) {
  const flat = StyleSheet.flatten(style) || {};
  const side = flat.width || flat.height || 60;
  return [flat, { width: side, height: side, borderRadius: Math.max(radius.sm - 2, Math.round(side * 0.16)), overflow: 'hidden' }];
}

export default function Avatar({ uri, style, name, onChangePress, changeLabel }) {
  const { t } = useAccessibilitySettings();
  const label = changeLabel || t('changePhoto');
  const image = (
    <Image
      source={uri ? { uri } : placeholder}
      defaultSource={placeholder}
      resizeMode="cover"
      style={squareStyle(style)}
      accessible={!!name}
      accessibilityRole="image"
      accessibilityLabel={name ? (uri ? t('photoOfName', { name }) : t('noPhotoOfName', { name })) : undefined}
    />
  );
  if (!onChangePress) return image;
  return (
    <View style={styles.wrap}>
      {image}
      <TouchableOpacity
        style={styles.change}
        onPress={onChangePress}
        accessibilityRole="button"
        accessibilityLabel={name ? t('changePhotoFor', { name }) : label}
        hitSlop={8}
      >
        <FontAwesome5 name="camera" size={12} color={colors.primary} />
        <Text style={styles.changeText}>{label}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  change: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, paddingVertical: 6, paddingHorizontal: 10, minHeight: 48 },
  changeText: { fontSize: 13, fontFamily: 'Poppins_500Medium', color: colors.primary },
});
