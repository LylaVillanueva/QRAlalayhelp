// Translated labels for values stored in English (stages, resident types,
// safety observations, relationships). The stored values never change; only
// what is shown follows the language setting.
const STAGE_KEYS = { open: 'stageOpen', pending: 'stagePending', escalated: 'stageEscalated', closed: 'stageClosed' };
const TYPE_KEYS = { 'Senior Citizen': 'seniorCitizen', 'Person with Disability': 'personWithDisability',
  'Senior Citizen and Person with Disability': 'seniorAndPwd', Resident: 'residentLabel' };

// Care recipient categories. Stored values stay in English (existing records
// use them); someone who is both is stored once with the combined value, so
// each person is counted once in totals and appears under both filters.
export const SENIOR = 'Senior Citizen';
export const PWD = 'Person with Disability';
export const SENIOR_AND_PWD = 'Senior Citizen and Person with Disability';
export const CARE_CATEGORIES = [
  { value: SENIOR, key: 'seniorCitizen' },
  { value: PWD, key: 'personWithDisability' },
  { value: SENIOR_AND_PWD, key: 'seniorAndPwd' },
];
export function isSenior(type) { return type === SENIOR || type === SENIOR_AND_PWD; }
export function isPwd(type) { return type === PWD || type === SENIOR_AND_PWD; }
// Unique people: total counts each person once; seniors and PWD each
// include people who are both, and `both` says how many overlap.
export function careRecipientCounts(people) {
  return {
    total: people.length,
    seniors: people.filter((person) => isSenior(person.type)).length,
    pwd: people.filter((person) => isPwd(person.type)).length,
    both: people.filter((person) => person.type === SENIOR_AND_PWD).length,
  };
}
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
