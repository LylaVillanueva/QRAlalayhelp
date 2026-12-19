// Small friendly drawings for the branded dialogs, one per tone. Decorative:
// the title and message carry the meaning, so these are hidden from screen readers.
import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { brandTones, palette } from '../../constants/theme';

const B = brandTones;

export const TONE_COLORS = {
  info: B.blue, email: B.blue, confirm: B.blue, progress: B.blue, input: B.blue,
  success: B.green, error: B.coral, warning: B.yellow,
};

export default function DialogIllustration({ tone = 'info', size = 54 }) {
  const common = { width: size, height: size, viewBox: '0 0 64 64', accessible: false, importantForAccessibility: 'no-hide-descendants' };
  switch (tone) {
    case 'email':
      return <Svg {...common}>
        <Rect x={8} y={16} width={48} height={34} rx={6} fill="#FFFFFF" stroke={B.blue.accent} strokeWidth={3} />
        <Path d="M10 19l22 17 22-17" fill="none" stroke={B.blue.accent} strokeWidth={3} strokeLinejoin="round" />
        <Circle cx={52} cy={14} r={8} fill={palette.PAG_ASA_YELLOW} />
        <Path d="M48.5 14l2.5 2.5 4.5-5" fill="none" stroke={palette.DEEP_NAVY} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>;
    case 'success':
      return <Svg {...common}>
        <Path d="M32 54S12 42 12 26a11 11 0 0120-6.3A11 11 0 0152 26c0 16-20 28-20 28z" fill="#FFFFFF" stroke={B.green.accent} strokeWidth={3} strokeLinejoin="round" />
        <Path d="M23 31l6 6 12-13" fill="none" stroke={B.green.ink} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>;
    case 'error':
      return <Svg {...common}>
        <Path d="M18 46h28a10 10 0 001-20 14 14 0 00-27-3A11 11 0 0018 46z" fill="#FFFFFF" stroke={B.coral.accent} strokeWidth={3} strokeLinejoin="round" />
        <Path d="M32 28v8M32 41v.5" stroke={B.coral.ink} strokeWidth={3.6} strokeLinecap="round" />
      </Svg>;
    case 'warning':
      return <Svg {...common}>
        <Path d="M32 10L56 52H8z" fill="#FFFFFF" stroke={B.yellow.accent} strokeWidth={3} strokeLinejoin="round" />
        <Path d="M32 26v12M32 45v.5" stroke={B.coral.ink} strokeWidth={3.6} strokeLinecap="round" />
      </Svg>;
    case 'confirm':
      return <Svg {...common}>
        <Path d="M12 14h40a4 4 0 014 4v22a4 4 0 01-4 4H30l-10 9v-9h-8a4 4 0 01-4-4V18a4 4 0 014-4z" fill="#FFFFFF" stroke={B.blue.accent} strokeWidth={3} strokeLinejoin="round" />
        <Path d="M27 25a5 5 0 119 3c-2 1.5-4 2.4-4 5M32 38v.5" fill="none" stroke={B.blue.ink} strokeWidth={3.2} strokeLinecap="round" />
      </Svg>;
    case 'input':
      return <Svg {...common}>
        <Rect x={12} y={10} width={34} height={44} rx={5} fill="#FFFFFF" stroke={B.blue.accent} strokeWidth={3} />
        <Path d="M19 22h20M19 30h14" stroke={B.blue.ink} strokeWidth={3} strokeLinecap="round" />
        <Path d="M38 46l14-14 5 5-14 14h-5z" fill={palette.PAG_ASA_YELLOW} stroke={palette.DEEP_NAVY} strokeWidth={2.4} strokeLinejoin="round" />
      </Svg>;
    default:
      return <Svg {...common}>
        <Circle cx={32} cy={32} r={22} fill="#FFFFFF" stroke={B.blue.accent} strokeWidth={3} />
        <Path d="M32 21v.5M32 29v14" stroke={B.blue.ink} strokeWidth={3.8} strokeLinecap="round" />
        <Circle cx={50} cy={14} r={5} fill={palette.KALIGTASAN_GREEN} />
      </Svg>;
  }
}
