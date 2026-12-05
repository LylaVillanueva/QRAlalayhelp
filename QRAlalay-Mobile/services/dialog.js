// QRAlalay's branded replacement for React Native's Alert.alert.
//
//   AppAlert.alert(title, message, buttons, options)
//
// takes the same arguments as Alert.alert, so callbacks, cancel buttons and
// destructive buttons behave as before. The <DialogHost /> mounted in App.js
// draws the dialog. Extra options:
//   tone: 'info' | 'success' | 'error' | 'warning' | 'confirm' | 'email'
//         (chosen from the buttons when omitted: a destructive button means
//         'warning', a cancel button means 'confirm', otherwise 'info')
//   cancelable: Android back or the backdrop dismisses it (as in Alert.alert)
//   onDismiss: called after a cancelable dismissal
//   layout: 'choices' lists the options in the given order with equal weight
//           (short pickers inside a dialog)
//           'sheet' shows the options as rows in a branded bottom sheet,
//           with Cancel last (Take photo / Choose from gallery). A button
//           may carry an `icon` (a FontAwesome 5 name) for its row.
//
// AppAlert.progress(title, message) shows a non-dismissable processing dialog
// and returns a function that closes it.
//
// Rules: one dialog at a time, in order; an identical dialog that is already
// showing or waiting is not added again; a button works once, so a double tap
// cannot run an action twice; nothing closes on a timer.

const LAYOUTS = ['actions', 'choices', 'sheet'];
const listeners = new Set();
let queue = [];
let nextId = 1;

function emit() {
  const current = queue[0] || null;
  listeners.forEach((listener) => listener(current));
}

export function inferTone(buttons = [], tone) {
  if (tone) return tone;
  if (buttons.some((button) => button?.style === 'destructive')) return 'warning';
  if (buttons.length > 1 && buttons.some((button) => button?.style === 'cancel')) return 'confirm';
  return 'info';
}

function toneUnlessDestructive(buttons, tone) {
  return Array.isArray(buttons) && buttons.some((button) => button?.style === 'destructive') ? 'warning' : tone;
}

function sameDialog(a, b) {
  return a.kind === b.kind && a.title === b.title && a.message === b.message;
}

function push(dialog) {
  const existing = queue.find((item) => sameDialog(item, dialog));
  if (existing) return existing.id;
  queue = [...queue, dialog];
  if (queue.length === 1) emit();
  return dialog.id;
}

export function closeDialog(id) {
  const wasCurrent = queue[0]?.id === id;
  queue = queue.filter((item) => item.id !== id);
  if (wasCurrent) emit();
}

export const AppAlert = {
  alert(title, message, buttons, options = {}) {
    const list = Array.isArray(buttons) && buttons.length ? buttons.filter(Boolean) : [];
    return push({
      id: nextId++, kind: 'alert', title: title == null ? '' : String(title),
      message: message == null ? '' : String(message), buttons: list,
      tone: inferTone(list, options.tone), cancelable: options.cancelable === true,
      onDismiss: typeof options.onDismiss === 'function' ? options.onDismiss : null,
      layout: LAYOUTS.includes(options.layout) ? options.layout : 'actions',
    });
  },
  // Same arguments as alert(), with the tone chosen by intent. A destructive
  // button still makes the dialog a warning.
  success(title, message, buttons, options = {}) { return AppAlert.alert(title, message, buttons, { ...options, tone: toneUnlessDestructive(buttons, 'success') }); },
  error(title, message, buttons, options = {}) { return AppAlert.alert(title, message, buttons, { ...options, tone: toneUnlessDestructive(buttons, 'error') }); },
  warning(title, message, buttons, options = {}) { return AppAlert.alert(title, message, buttons, { ...options, tone: 'warning' }); },
  email(title, message, buttons, options = {}) { return AppAlert.alert(title, message, buttons, { ...options, tone: 'email' }); },
  progress(title, message) {
    const id = push({ id: nextId++, kind: 'progress', title: title == null ? '' : String(title),
      message: message == null ? '' : String(message), buttons: [], tone: 'progress', cancelable: false, onDismiss: null });
    return () => closeDialog(id);
  },
};

// Runs a button: closes the dialog first (as Alert.alert does), then calls
// its onPress once. Returns false when the dialog was already handled.
export function pressDialogButton(dialog, button) {
  if (!dialog || dialog.handled || queue[0]?.id !== dialog.id) return false;
  dialog.handled = true;
  closeDialog(dialog.id);
  if (typeof button?.onPress === 'function') button.onPress();
  return true;
}

// Android back / backdrop. A cancel button runs as if pressed; otherwise only
// a cancelable dialog closes. Critical messages stay until acknowledged.
export function dismissDialog(dialog) {
  if (!dialog || dialog.kind === 'progress') return false;
  const cancel = dialog.buttons.find((button) => button?.style === 'cancel');
  if (cancel) return pressDialogButton(dialog, cancel);
  if (!dialog.cancelable || dialog.handled) return false;
  dialog.handled = true;
  closeDialog(dialog.id);
  dialog.onDismiss?.();
  return true;
}

// Alert.alert buttons → dialog actions. The main action comes first and is
// filled (red when destructive); extra actions are outlined; Cancel is a
// plain text button last, so it is never the most prominent choice.
export function dialogActions(buttons, gotItLabel, layout = 'actions') {
  if (!buttons.length) return [{ button: { text: gotItLabel }, variant: 'primary' }];
  const cancel = buttons.filter((button) => button.style === 'cancel');
  const others = buttons.filter((button) => button.style !== 'cancel');
  if (layout === 'choices') {
    return [
      ...others.map((button) => ({ button, variant: button.style === 'destructive' ? 'danger' : 'secondary' })),
      ...cancel.map((button) => ({ button, variant: 'text' })),
    ];
  }
  const main = others[others.length - 1];
  const ordered = main ? [main, ...others.slice(0, -1)] : [];
  return [
    ...ordered.map((button) => ({
      button,
      variant: button === main ? (button.style === 'destructive' ? 'danger' : 'primary')
        : button.style === 'destructive' ? 'danger' : 'secondary',
    })),
    ...cancel.map((button) => ({ button, variant: others.length ? 'text' : 'primary' })),
  ];
}

// Bottom-sheet rows: every non-cancel button in the given order (red when
// destructive), then the Cancel button, if any, shown apart at the bottom.
export function sheetChoices(buttons) {
  return {
    options: buttons.filter((button) => button.style !== 'cancel')
      .map((button) => ({ button, danger: button.style === 'destructive' })),
    cancel: buttons.find((button) => button.style === 'cancel') || null,
  };
}

export function subscribeDialogs(listener) {
  listeners.add(listener);
  listener(queue[0] || null);
  return () => listeners.delete(listener);
}

// Test helper.
export function resetDialogsForTests() {
  queue = [];
  emit();
}
