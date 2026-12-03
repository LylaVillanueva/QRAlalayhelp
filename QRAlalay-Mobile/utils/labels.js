// Translated labels for values stored in English (stages, resident types,
// safety observations, relationships). The stored values never change; only
// what is shown follows the language setting.
const STAGE_KEYS = { open: 'stageOpen', pending: 'stagePending', escalated: 'stageEscalated', closed: 'stageClosed' };
const TYPE_KEYS = { 'Senior Citizen': 'seniorCitizen', 'Person with Disability': 'personWithDisability', Resident: 'residentLabel' };
const OBSERVATION_KEYS = {
  Safe: 'safe', 'Not Safe': 'notSafe', Waiting: 'waiting', 'Unable to verify': 'unableToVerify',
  Unreachable: 'unreachable', 'Not registered': 'notRegistered',
};
const RELATIONSHIP_KEYS = {
  Parent: 'relParent', Grandparent: 'relGrandparent', Child: 'relChild', Grandchild: 'relGrandchild',
  Sibling: 'relSibling', Spouse: 'relSpouse', Guardian: 'relGuardian',
};

export function stageLabel(status, t) { return t(STAGE_KEYS[status] || STAGE_KEYS.open); }
export function residentTypeLabel(type, t) { return TYPE_KEYS[type] ? t(TYPE_KEYS[type]) : type || t('residentLabel'); }
export function observationLabel(value, t) { return OBSERVATION_KEYS[value] ? t(OBSERVATION_KEYS[value]) : value; }
export function relationshipLabel(value, t) { return RELATIONSHIP_KEYS[value] ? t(RELATIONSHIP_KEYS[value]) : value; }
