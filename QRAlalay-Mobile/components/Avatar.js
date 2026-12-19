import { colors } from '../constants/theme';
import React from 'react';
import { Image, TouchableOpacity, View, StyleSheet } from 'react-native';
import { radius } from '../constants/theme';
import { FontAwesome5 } from '@expo/vector-icons';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

const placeholder = require('../assets/default-avatar.jpg');

// The camera badge: a 30 dp blue circle (26 dp plus a 2 dp white ring) on the
// photo's bottom-right corner, hanging BADGE_OUTSET outside it so it never
// covers the face. The pressable area around it is TARGET × TARGET.
export const BADGE_SIZE = 30;
export const BADGE_OUTSET = 6;
export const TARGET = 48;
// How far the touch target reaches past the photo's right and bottom edges.
const REACH = TARGET / 2 - (BADGE_SIZE / 2 - BADGE_OUTSET);
// Extra room the photo takes on the right and bottom, so the touch target
// stops short of the name and chips beside it.
const EDGE_ROOM = 4;
// Android only delivers touches inside a view's bounds, so the wrapper is
// padded to contain the whole target; negative margins keep its layout
// footprint at EDGE_ROOM.
const PULL_BACK = REACH - EDGE_ROOM;

/**
 * A person's photo, or the standard placeholder when there isn't one.
 * Pass `onChangePress` only where the viewer may change this photo: it adds
 * the camera badge that opens the photo choices. Without it, no badge.
 */
// Every person photo is a 1:1 square with slightly rounded corners, cropped
// to fill (never stretched). The side comes from the style's width.
function squareStyle(flat) {
  const side = flat.width || flat.height || 60;
  return [flat, { width: side, height: side, borderRadius: Math.max(radius.sm - 2, Math.round(side * 0.16)), overflow: 'hidden' }];
}

// Margins and self-alignment belong to the wrapper when there is a badge, so
// the badge is placed against the photo itself.
const OUTER_KEYS = /^(margin|alignSelf$)/;
function splitStyle(flat) {
  const outer = {}; const inner = {};
  for (const [key, value] of Object.entries(flat)) (OUTER_KEYS.test(key) ? outer : inner)[key] = value;
  const side = (key, axis) => outer[key] ?? outer[axis] ?? outer.margin ?? 0;
  outer.marginRight = side('marginRight', 'marginHorizontal') - PULL_BACK;
  outer.marginBottom = side('marginBottom', 'marginVertical') - PULL_BACK;
  return [outer, inner];
}

export default function Avatar({ uri, style, name, onChangePress, changeLabel }) {
  const { t } = useAccessibilitySettings();
  const flat = StyleSheet.flatten(style) || {};
  const [outer, inner] = onChangePress ? splitStyle(flat) : [null, flat];
  const image = (
    <Image
      source={uri ? { uri } : placeholder}
      defaultSource={placeholder}
      resizeMode="cover"
      style={squareStyle(inner)}
      accessible={!!name}
      accessibilityRole="image"
      accessibilityLabel={name ? (uri ? t('photoOfName', { name }) : t('noPhotoOfName', { name })) : undefined}
    />
  );
  if (!onChangePress) return image;
  return (
    <View style={[styles.wrap, outer]}>
      {image}
      <TouchableOpacity
        style={styles.target}
        onPress={onChangePress}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={changeLabel || (name ? t('changePhotoFor', { name }) : t('changeProfilePhoto'))}
      >
        <View style={styles.badge}>
          <FontAwesome5 name="camera" size={12} color={colors.onPrimary} solid />
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative', paddingRight: REACH, paddingBottom: REACH },
  target: { position: 'absolute', right: 0, bottom: 0, width: TARGET, height: TARGET,
    alignItems: 'center', justifyContent: 'center' },
  badge: { width: BADGE_SIZE, height: BADGE_SIZE, borderRadius: BADGE_SIZE / 2, backgroundColor: colors.brand,
    borderWidth: 2, borderColor: colors.onPrimary, alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.25, shadowRadius: 3, elevation: 3 },
});
