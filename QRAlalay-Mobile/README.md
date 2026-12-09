# QRAlalay Mobile

QRAlalay is a **Capstone System Prototype** for community assistance and resident reunification, developed by the QRAlalay Student Research Team as an Undergraduate Capstone Project at the Technological University of the Philippines (TUP). The study location is Barangay 206, Tondo, Manila, Philippines. TUP and Barangay 206 are not represented as the project's official operators, endorsers, or owners. Public support and privacy inquiries: [qralalayhelp@gmail.com](mailto:qralalayhelp@gmail.com) · [www.qralalay.app](https://www.qralalay.app). Tagline: “Teknolohiya na may malasakit.”

Expo SDK 57 / React Native app for barangay officials, guardians and responders.
It signs in with email one-time codes and reads and writes data through the
hosted Supabase project (Project B) using its database functions and Edge
Functions. The public bystander page is a separate app (`../QRAlalay-Web`,
published at https://www.qralalay.app).

## Run on a phone

Requires Node.js 22.13 or newer. Expo Go can run the application flows, but it
does not include MapLibre Native; the location card keeps its requester list,
coordinates, and directions fallback there. The interactive map requires a
custom EAS/native build that includes MapLibre.

```sh
npm install
npx expo start --lan
```

In Expo Go choose **Enter URL manually** and open `exp://<this Mac's LAN IP>:8081`
(both devices on the same Wi-Fi). If the network blocks device-to-device
traffic, use `npx expo start --tunnel`.

Local configuration lives in `.env` (ignored by Git; see `.env.example`):

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key>
EXPO_PUBLIC_BACKEND_MODE=supabase
EXPO_PUBLIC_MAP_STYLE_URL=https://tiles.openfreemap.org/styles/liberty
```

Only the publishable key belongs here; Expo puts `EXPO_PUBLIC_*` values into
the app bundle. Without `EXPO_PUBLIC_BACKEND_MODE=supabase` the app uses the
legacy Express API at `EXPO_PUBLIC_API_BASE_URL`, which is kept until its
retirement is approved.

The interactive case map uses MapLibre Native with the public OpenFreeMap
style. It requires no map API key, registration, or billing card. OpenStreetMap
and OpenMapTiles attribution is displayed in the map card. OpenFreeMap is an
as-is public service without an availability guarantee; if its tiles fail, the
location details and external directions remain available.

## Folder structure

```text
App.js, index.js       Expo entry, fonts and providers
assets/                Icons and images used by app.json and screens
components/            Shared UI: AppText, AppTextInput, Avatar, ScreenState, ui, CaseLocationCard
  audit/               Activity Log timeline & filter components
  dialogs/             In-app branded dialog host and modal components
  modals/              AppModal (base dialog), IncidentLogModal, ReasonPromptModal
  tabs/                TabBar and role tab button configs (Official, Guardian, Responder)
constants/             theme.js (palette, type, spacing), translations, legal text, audit types
contexts/              AppDataContext (live data and actions), AccessibilitySettingsContext
hooks/                 useSession, useResidentProfile, useNotificationPrefs
navigation/            AppNavigator and the per-role screen registry
screens/
  auth/                Start, sign-in and permissions
  official/            Barangay official dashboard, residents, users, alerts, QR cards
  guardian/            Wards, alerts, safety observations, emergency help
  responder/           Assignments, safety observations, incident reports
  shared/              Scanner, confirmation, legal, accessibility, public emergency help, public scan page
services/              Backend and device communication: api (backend switch), supabaseApi,
                       supabase client, appData, sessions, notifications, push, QR PDF export
utils/                 Record mappers (models), labels, case timeline, audit export,
                       QR card HTML, photo picking, location history & map helpers
tests/                 Node test runner suites (no network)
```

Screens never call Supabase directly; they go through `services/api.js`.

## Colours

All colours come from `constants/theme.js`. The approved palette is exported
as `palette`; screens use the role-based `colors` tokens:

| Role | Token | Value |
|---|---|---|
| Brand, navigation | `colors.primary` | `#176B87` |
| Urgent, escalation, destructive | `colors.alert` (icons, borders), `colors.alertInk` (text, filled buttons) | `#E94F50`, `#B42B2C` |
| Pending, warning | `colors.warning` (fills), `colors.warningInk` (text) | `#F4C430`, `#7A5A00` |
| Verified, safe, success | `colors.successBase`, `colors.successInk` | `#2E9B70`, `#1E7353` |
| Background, surface | `colors.background`, `colors.surface` | `#F5F7FA`, `#FFFFFF` |
| Text | `colors.textPrimary`, `colors.textSecondary` | `#243442`, `#64748B` |
| Borders | `colors.border` | `#E2E8F0` |

The `*Ink` shades exist because the base red, green and yellow are below the
4.5:1 contrast needed for normal-size text. Status pills always carry a text
label, so status never depends on colour alone. Add new colours to the theme
rather than as literals in a screen.

## Checks

```sh
npm test                 # unit and contract tests in tests/
npx expo install --check # SDK 57 dependency versions
```

Bundling and live behaviour (sign-in, QR issue/export, assistance workflow)
are verified on a phone through Expo Go.

## Notifications

Expo Go and web skip the native push module, and the push toggle is hidden
there. Remote push needs a development build, an EAS project ID and push
credentials. In-app refresh and Realtime updates work in Expo Go.
