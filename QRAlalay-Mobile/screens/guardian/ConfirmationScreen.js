import React from 'react';
import SharedConfirmationScreen from "../shared/ConfirmationScreen";

const NOT_SAFE_NOTES = ['guardianNotSafeNote1', 'guardianNotSafeNote2', 'notSafeLaterNote'];

export default function ConfirmationScreen(props) {
  return <SharedConfirmationScreen {...props} role="guardian" notSafeNotes={NOT_SAFE_NOTES} />;
}
