import React from 'react';
import SharedConfirmationScreen from "../shared/ConfirmationScreen";

const NOT_SAFE_NOTES = ['responderNotSafeNote1', 'responderNotSafeNote2', 'notSafeLaterNote'];

export default function ConfirmationScreen(props) {
  return <SharedConfirmationScreen {...props} role="responder" notSafeNotes={NOT_SAFE_NOTES} />;
}
