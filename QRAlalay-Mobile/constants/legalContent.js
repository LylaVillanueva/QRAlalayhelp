// Confirmed project identity. Legal review and personal information controller
// designation remain pending with the capstone adviser.
export const PROJECT_IDENTITY = Object.freeze({
  projectName: 'QRAlalay',
  developer: 'QRAlalay Student Research Team',
  academicInstitution: 'Technological University of the Philippines (TUP)',
  studyLocation: 'Barangay 206, Tondo, Manila, Philippines',
  projectClassification: 'Undergraduate Capstone Project',
  systemClassification: 'Capstone System Prototype',
  supportPrivacyEmail: 'qralalayhelp@gmail.com',
  officialWebsite: 'https://www.qralalay.app',
  tagline: 'Teknolohiya na may malasakit.',
  purpose: 'Community assistance and resident reunification',
});

export const EFFECTIVE_DATE = 'Draft — pending capstone adviser review';
export const PRIVACY_CONTACT_EMAIL = PROJECT_IDENTITY.supportPrivacyEmail;

export const PRIVACY_POLICY = [
  {
    heading: 'Who this covers',
    body:
      `QRAlalay is a ${PROJECT_IDENTITY.systemClassification} developed by ${PROJECT_IDENTITY.developer} as an ${PROJECT_IDENTITY.projectClassification} at ${PROJECT_IDENTITY.academicInstitution}. The study location is ${PROJECT_IDENTITY.studyLocation}. ` +
      'Naming the institution and study location does not mean that TUP or Barangay 206 officially operates, endorses, or owns QRAlalay. The designated personal information controller remains subject to confirmation with the capstone adviser. This policy covers barangay officials, ' +
      'guardians, barangay responders, and members of the public who scan a resident’s QR code. Accounts are provisioned by ' +
      'barangay staff — there is no public sign-up.',
  },
  {
    heading: 'What we collect',
    body:
      'Account holders: full name, phone number or email (used as a login identifier), and role. ' +
      'Residents (entered by authorized staff): full name, birth date, phone number, home address, resident category, assistance instructions, public-disclosure settings, and a private photo. Resident category and assistance instructions may reveal sensitive information and require careful handling. Guardian records also include the approved relationship and contact details. Public scans show card status, issuing barangay, confirmed public barangay contact information, and a display name or assistance instructions only when public disclosure has been approved. ' +
      'When someone requests assistance, the request may include a note and landmark. Location uses three separate, optional choices. (1) One-time GPS: after the requester confirms, one coordinate and accuracy value are captured and sent with the request. A device-provided estimated address may be saved with the same point. The temporary copy expires within 30 minutes, or sooner if removed, cancelled or closed. (2) Live sharing: only after a separate confirmation, the device sends accepted updates at most once every 15 seconds while the app is open. Sharing stops when the requester stops it, the request is cancelled, the case closes, the session expires, or the app is backgrounded; Resume requires a new explicit action. (3) Location Summary retention: a separate, unchecked choice is available only when a versioned, bounded policy is enabled. If chosen, only the initial reported location and the last shared location, with their estimated addresses, may remain available to authorized same-barangay officials, assigned responders and verified linked guardians for the disclosed purpose and period, including after sharing stops, request withdrawal or case closure. Movement history and intermediate GPS updates are not stored. The requester can withdraw this consent to erase the saved Location Summary or contact qralalayhelp@gmail.com to request deletion. Location Summary retention is currently disabled pending documented review; indefinite retention is not configured. A request works without GPS, live sharing or Location Summary retention. Every point is the requester’s reported device location, not a confirmed resident location. Manual landmarks and non-coordinate audit records follow separate case-record controls. The service also processes technical request data to prevent abuse and keep an audit trail.',
  },
  {
    heading: 'How it’s used',
    body:
      'Solely to run the emergency-alert workflow: notifying a resident’s guardian and barangay staff when a QR code is ' +
      'used to submit an emergency alert, coordinating a responder, and keeping an audit trail of that response. We do not use this data for ' +
      'advertising, and we do not sell it.',
  },
  {
    heading: 'Private photos',
    body:
      'Care Recipient photos are stored in private storage and are not included in public QR results. They can be viewed only by an active account that is allowed to view that Care Recipient: the Care Recipient’s own account where one is linked, a same-barangay official, a verified linked guardian, or a responder assigned to a case they can access. An optional account photo is visible to its account holder and active same-barangay officials. When the photo belongs to an assigned responder, people who are authorized to view that responder’s case may also view it. Photos do not grant access to any account, resident, or case. Photo links are time-limited.',
  },
  {
    heading: 'Who we share it with',
    body:
      'The backend uses Supabase authentication, database, private photo storage, and server functions. The current mobile sign-in screen requests an email verification code; delivery depends on the configured Supabase Auth email provider. Phone sign-in is not currently enabled in the mobile interface. Profile photos are stored privately and displayed through time-limited links. The app can register a device for push notifications, but delivery depends on notification configuration, permissions, network access, and the barangay service. QR cards can be issued and securely re-exported when the required backend functions are deployed. The MapLibre case map uses OpenFreeMap tiles; its provider receives the map area and coordinates needed to display tiles, not resident names, QR credentials, or assistance-request credentials. Get Directions opens an external Google Maps URL with the selected coordinates. Reverse geocoding uses the device platform service when available; its provider may use network services under the device settings and provider terms. An estimated address is protected with its matching coordinate and is returned only through authorized assistance-history reads. The estimate is not sent to map tile providers.',
  },
  {
    heading: 'What an anonymous scanner sees',
    body:
      'A public QR response shows whether the card is active, the issuing barangay, confirmed barangay contact numbers, and the resident display name or assistance instructions only when the barangay has approved public disclosure. It does not return the resident’s home address, medical notes, guardian contact details, or full record. Anyone with an active QR card can view this limited response.',
  },
  {
    heading: 'How long we keep it',
    body:
      'Account and resident records are kept for as long as the account is active with the barangay. Incident and scan ' +
      'history is kept as part of the barangay’s response record. We are working on formal retention limits for older ' +
      'records; this section will be updated once those are in place.',
  },
  {
    heading: 'Your rights',
    body:
      'For privacy questions or requests concerning personal information, contact the QRAlalay Student Research Team. Because resident records are entered and managed by barangay staff, a guardian or resident may also raise a correction request with their barangay office. The designated personal information controller is pending confirmation with the capstone adviser.',
    email: PRIVACY_CONTACT_EMAIL,
  },
  {
    heading: 'Security',
    body:
      'The mobile sign-in flow uses Supabase Auth email verification codes and then checks that the account has an active QRAlalay profile. Do not share verification codes. Access to resident data is restricted by account role and barangay authorization. An authorized official approves a guardian relationship when linking it; a guardian must also satisfy email-confirmation and account-activation requirements before resident access is available. Responders receive scoped case access.',
  },
];

export const TERMS_OF_SERVICE = [
  {
    heading: 'Accounts',
    body:
      'QRAlalay accounts are created by barangay staff for verified officials, guardians, and responders. You’re ' +
      'responsible for keeping the device you sign in with secure, and for the accuracy of information you submit through ' +
      'your account.',
  },
  {
    heading: 'Not a replacement for emergency services',
    body:
      'QRAlalay helps coordinate a barangay-level response. It is not a substitute for calling 911 or your local emergency ' +
      'hotline directly, and alert delivery depends on network connectivity, device settings, and notification permissions ' +
      '— in a life-threatening situation, always contact emergency services first.',
  },
  {
    heading: 'Acceptable use',
    body:
      'Use the app only for its intended purpose: enrolling and monitoring residents, and responding to genuine QR-code ' +
      'scans. Submitting false alerts, or accessing resident data outside your role’s responsibilities, may result in your ' +
      'account being deactivated by your barangay office.',
  },
  {
    heading: 'Service availability',
    body:
      'We aim to keep the app available, but it may be interrupted for maintenance or by factors outside our control ' +
      '(network outages, third-party service downtime). We’ll work to restore service as quickly as possible.',
  },
  {
    heading: 'Changes to these terms',
    body:
      'If these terms change in a way that affects how your data is used, we’ll update this screen and the effective ' +
      'date below.',
  },
  {
    heading: 'Contact',
    body: 'For support or questions about these terms, contact:',
    email: PRIVACY_CONTACT_EMAIL,
  },
];

export const ABOUT_QRALALAY = [
  {
    heading: 'Purpose',
    body: `${PROJECT_IDENTITY.projectName} supports ${PROJECT_IDENTITY.purpose.toLowerCase()}.`,
  },
  {
    heading: 'Project identity',
    body: `${PROJECT_IDENTITY.systemClassification}, developed by ${PROJECT_IDENTITY.developer} as an ${PROJECT_IDENTITY.projectClassification} at ${PROJECT_IDENTITY.academicInstitution}.`,
  },
  {
    heading: 'Designed for the community',
    body:
      `The study location is ${PROJECT_IDENTITY.studyLocation}. QR technology facilitates coordinated assistance among community members, guardians, barangay officials, and responders. Naming TUP and Barangay 206 describes the academic and study context only; it does not claim that either officially operates, endorses, or owns QRAlalay.`,
  },
  {
    heading: 'Inspired by bayanihan',
    body:
      'Inspired by the Filipino spirit of bayanihan, QRAlalay aims to promote accessible, technology-assisted community care.',
  },
  {
    heading: 'System prototype',
    body:
      `${PROJECT_IDENTITY.systemClassification}. It is not an official emergency dispatch service or a substitute for professional emergency assistance.`,
  },
  {
    heading: 'Tagline',
    body: PROJECT_IDENTITY.tagline,
  },
  {
    heading: 'Inquiries',
    body: 'For support and privacy inquiries, contact:',
    email: PRIVACY_CONTACT_EMAIL,
    website: PROJECT_IDENTITY.officialWebsite,
  },
];
