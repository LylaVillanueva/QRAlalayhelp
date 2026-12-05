// Shows the AppAlert queue (services/dialog.js) one dialog at a time.
// Mounted once in App.js, inside the accessibility provider.
import React, { useEffect, useState } from 'react';
import DialogFrame from './DialogFrame';
import ChoiceSheet from './ChoiceSheet';
import { dialogActions, dismissDialog, pressDialogButton, subscribeDialogs } from '../../services/dialog';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

export default function DialogHost() {
  const { t } = useAccessibilitySettings();
  const [dialog, setDialog] = useState(null);
  useEffect(() => subscribeDialogs(setDialog), []);
  if (!dialog) return null;
  if (dialog.layout === 'sheet') {
    return <ChoiceSheet key={dialog.id} dialog={dialog} cancelLabel={t('cancel')}
      onPress={(button) => pressDialogButton(dialog, button)} onDismiss={() => dismissDialog(dialog)} />;
  }
  const actions = dialog.kind === 'progress' ? [] : dialogActions(dialog.buttons, t('gotIt'), dialog.layout).map(({ button, variant }) => ({
    label: button.text || t('ok'), variant, onPress: () => pressDialogButton(dialog, button),
  }));
  return (
    <DialogFrame visible key={dialog.id} tone={dialog.tone} title={dialog.title} message={dialog.message}
      actions={actions} alert={dialog.tone === 'error' || dialog.tone === 'warning'}
      onRequestClose={() => dismissDialog(dialog)} />
  );
}
