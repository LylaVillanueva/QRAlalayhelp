// Public project information and policy descriptions for the current prototype.
// The personal information controller designation and final policy review remain
// subject to confirmation with the capstone adviser.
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
  purpose: 'community assistance and resident reunification',
});

export const EFFECTIVE_DATE = 'Draft — pending capstone adviser review';
const CONTACT = PROJECT_IDENTITY.supportPrivacyEmail;

export const LEGAL_PAGES = {
  about: {
    title: 'About QRAlalay',
    sections: [
      {
        heading: 'Purpose',
        body: `${PROJECT_IDENTITY.projectName} supports ${PROJECT_IDENTITY.purpose}.`,
      },
      {
        heading: 'Project identity',
        body: `${PROJECT_IDENTITY.systemClassification}, developed by ${PROJECT_IDENTITY.developer} as an ${PROJECT_IDENTITY.projectClassification} at ${PROJECT_IDENTITY.academicInstitution}.`,
      },
      {
        heading: 'Study context',
        body: `The study location is ${PROJECT_IDENTITY.studyLocation}. QR technology facilitates coordinated assistance among community members, guardians, barangay officials, and responders. This academic and study context does not mean TUP or Barangay 206 officially operates, endorses, or owns QRAlalay.`,
      },
      {
        heading: 'Inspired by bayanihan',
        body: 'Inspired by the Filipino spirit of bayanihan, QRAlalay aims to promote accessible, technology-assisted community care.',
      },
      {
        heading: 'Capstone System Prototype',
        body: 'QRAlalay is a Capstone System Prototype. It is not an official emergency dispatch service or a substitute for professional emergency assistance.',
      },
      {
        heading: 'Tagline',
        body: PROJECT_IDENTITY.tagline,
      },
      {
        heading: 'Inquiries',
        body: 'For support and privacy inquiries, contact:',
        email: CONTACT,
        website: PROJECT_IDENTITY.officialWebsite,
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      {
        heading: 'Project and policy status',
        body: `${PROJECT_IDENTITY.projectName} is a ${PROJECT_IDENTITY.systemClassification} developed by ${PROJECT_IDENTITY.developer} as an ${PROJECT_IDENTITY.projectClassification} at ${PROJECT_IDENTITY.academicInstitution}. The study location is ${PROJECT_IDENTITY.studyLocation}. Neither TUP nor Barangay 206 is represented as operating, endorsing, or owning the project. The designated personal information controller remains subject to confirmation with the capstone adviser; this draft does not assign that designation.`,
      },
      {
        heading: 'What a scanned card shows',
        body: 'Scanning a card shows whether the card is active and which barangay issued it. A resident’s display name or assistance instructions appear only if the barangay has approved showing them. The site does not show a resident’s home address, medical information, or a guardian’s phone number. It shows only public barangay contact information that has been confirmed for display.',
      },
      {
        heading: 'What we collect when you request assistance',
        body: 'The note and landmark you type; the time of the request; and a protected (hashed) form of your network address used to limit misuse. Location choices are separate and optional. (1) One-time GPS: after you confirm, your device sends one coordinate, accuracy value and capture time with the request. The point is your phone’s location, not a confirmed resident location. It expires when the request ends, no later than 30 minutes afterward, or sooner if removed. (2) Estimated address: this is a separate, unchecked choice. If selected, QRAlalay sends coordinates rounded to about 10 meters from its server to Photon, a public reverse-geocoding demo using OpenStreetMap data. Photon receives the rounded coordinates and QRAlalay server address, but not your phone IP, name, QR token or request credentials. The estimate is saved with the point and returned only to people authorized for the case. The public demo can be throttled, changed or unavailable; a lookup failure does not block your request. (3) Live location: after a separate confirmation, your device sends accepted updates at most once every 15 seconds while the page is open. Sharing stops when you stop it, hide or leave the page, the request is cancelled, the case closes, or the session expires. Hiding the page pauses updates; Resume requires another explicit action. (4) Location Summary retention: available only after a separate consent when a versioned, bounded policy is approved and enabled. If enabled, only the initial reported location and the last shared location (with their saved estimated addresses) may remain visible to authorized same-barangay officials, assigned responders and verified linked guardians for the disclosed assistance-record purpose and period, including after sharing stops, request withdrawal or case closure. Movement history and intermediate GPS updates are not stored. This choice can be withdrawn to erase the saved Location Summary. Location Summary retention is currently disabled pending documented review; indefinite retention is not configured. The assistance request works without GPS, address lookup, live sharing or Location Summary retention. Notes, manually entered landmarks, and non-coordinate audit records follow separate controls. You do not create an account and the form does not ask for your name.',
      },
      {
        heading: 'Who can see it',
        body: 'Access is restricted by the backend to authorized accounts and the responder assigned to a request, according to their role and the system’s authorization rules. Information is not used for advertising or sold.',
      },
      {
        heading: 'Private photos',
        body: 'Recipient photos are stored in private storage and are not included in public QR results. They can be viewed only by an active account that is allowed to view that Recipient: the Recipient’s own account where one is linked, a same-barangay official, a verified linked guardian, or a responder assigned to a case they can access. An optional account photo is visible to its account holder and active same-barangay officials. When the photo belongs to an assigned responder, people who are authorized to view that responder’s case may also view it. Photos do not grant access to any account, resident, or case. Photo links are time-limited.',
      },
      {
        heading: 'Map and address services',
        body: 'The mobile case map uses MapLibre with OpenFreeMap map tiles. A tile provider receives the map area and coordinates needed to display the map; QRAlalay does not send resident names, QR credentials or assistance-request credentials to the tile provider. Opening Get Directions launches an external Google Maps URL with the selected coordinates, so Google receives those coordinates. When a bystander separately opts in to estimated address lookup, QRAlalay’s server sends only coordinates rounded to about 10 meters to Photon, which uses OpenStreetMap data. Photon receives the QRAlalay server address, not the bystander’s phone IP or request credentials. The returned estimate is stored with its matching point and shown only in role- and barangay-authorized case views. Lookup may be unavailable or throttled; the request and coordinate fallback continue to work. © OpenStreetMap contributors. A map pin or estimated address may be approximate and does not establish the Recipient’s exact location.',
      },
      {
        heading: 'Your browser',
        body: 'This site stores random request codes in your browser’s session storage so a retried request is not sent twice and so you can cancel or check your own request. It also remembers your language choice. It uses no advertising or analytics trackers, and its fonts are served from this site.',
      },
      {
        heading: 'Retention',
        body: 'Assistance requests are retained in the system’s records. Formal retention periods remain under review and will be updated after confirmation with the capstone adviser and relevant stakeholders.',
      },
      {
        heading: 'Privacy inquiries and requests',
        body: 'For questions or requests concerning personal information, contact the QRAlalay Student Research Team. The person or organization designated as personal information controller has not yet been confirmed with the capstone adviser.',
        email: CONTACT,
      },
    ],
  },
  terms: {
    title: 'Terms of Service',
    sections: [
      {
        heading: 'Prototype service',
        body: 'QRAlalay is a Capstone System Prototype for community assistance and resident reunification. It is not an official emergency dispatch service or a substitute for professional emergency assistance.',
      },
      {
        heading: 'Use for genuine assistance only',
        body: 'Use a QRAlalay card only to request help for the resident who carries it. False or prank requests can divert attention from people who need help.',
      },
      {
        heading: 'Emergency services',
        body: 'Sending a request does not guarantee that help will arrive or say when it will arrive. Delivery depends on network connections and service availability. If anyone is in immediate danger, contact professional emergency services directly.',
      },
      {
        heading: 'Accuracy and privacy',
        body: 'Describe only what you see. Do not include your own or the resident’s sensitive personal details in a public assistance note.',
      },
      {
        heading: 'Availability and changes',
        body: 'The prototype may be interrupted for maintenance or by outages outside the project team’s control. If these terms change, this page and its review date will be updated.',
      },
      {
        heading: 'Contact',
        body: 'For support or questions about these terms, contact:',
        email: CONTACT,
      },
    ],
  },
};
