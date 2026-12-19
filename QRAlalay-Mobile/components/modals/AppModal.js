// Dialog with custom content (forms, record details), drawn with the shared
// QRAlalay DialogFrame. Plain messages use AppAlert (services/dialog.js).
import React from 'react';
import DialogFrame from '../dialogs/DialogFrame';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

// actions: [{ label, onPress, variant: 'primary' | 'danger' | 'plain', disabled }]
// The main action is shown first; 'plain' actions (Cancel, Close) come last.
export default function AppModal({ visible, title, message, onClose, children, actions, tone }) {
  const { t } = useAccessibilitySettings();
  const given = actions && actions.length ? actions : [{ label: t('gotIt'), onPress: onClose, variant: 'primary' }];
  const main = given.filter((action) => action.variant !== 'plain');
  const plain = given.filter((action) => action.variant === 'plain');
  const ordered = [...main, ...plain].map((action) => ({
    ...action, variant: action.variant === 'plain' ? (main.length ? 'text' : 'primary') : action.variant || 'primary',
  }));
  const inferred = tone || (given.some((action) => action.variant === 'danger') ? 'warning' : 'info');
  return (
    <DialogFrame visible={!!visible} tone={inferred} title={title} message={message} actions={ordered}
      onRequestClose={onClose}>
      {children}
    </DialogFrame>
  );
}
