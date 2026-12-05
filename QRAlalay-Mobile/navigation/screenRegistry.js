import AdminHomeScreen from '../screens/official/HomeScreen';
import AdminResidentScreen from '../screens/official/ResidentScreen';
import AdminAlertScreen from '../screens/official/AlertScreen';
import AdminSettingsScreen from '../screens/official/SettingsScreen';
import AdminScannerScreen from '../screens/shared/ScannerScreen';
import AdminEnrollNewResident from '../screens/official/EnrollNewResidentScreen';
import AdminEditResidentInfo from '../screens/official/EditResidentInfoScreen';
import AdminProfileScreen from '../screens/official/ProfileScreen';
import AdminAuditLogScreen from '../screens/official/AuditLogScreen';
import AdminAlertDetails from '../screens/official/AlertDetailsScreen';
import AdminAssignResponder from '../screens/official/AssignResponderScreen';
import AdminManageUsers from '../screens/official/ManageUsersScreen';
import AdminAddUser from '../screens/official/AddUserScreen';
import AdminUserDetails from '../screens/official/UserDetailsScreen';
import GuardianHomeScreen from '../screens/guardian/HomeScreen';
import GuardianResidentScreen from '../screens/guardian/ResidentScreen';
import GuardianAlertScreen from '../screens/guardian/AlertScreen';
import GuardianSettingsScreen from '../screens/guardian/SettingsScreen';
import GuardianScannerScreen from '../screens/shared/ScannerScreen';
import GuardianProfileScreen from '../screens/guardian/ProfileScreen';
import GuardianConfirmationScreen from '../screens/guardian/ConfirmationScreen';
import GuardianAlertDetails from '../screens/guardian/AlertDetailsScreen';
import GuardianEmergencyHelpScreen from '../screens/guardian/EmergencyHelpScreen';
import ResponderHomeScreen from '../screens/responder/HomeScreen';
import ResponderAlertScreen from '../screens/responder/AlertScreen';
import ResponderSettingsScreen from '../screens/responder/SettingsScreen';
import ResponderScannerScreen from '../screens/shared/ScannerScreen';
import ResponderProfileScreen from '../screens/responder/ProfileScreen';
import ResponderConfirmationScreen from '../screens/responder/ConfirmationScreen';
import ResponderAlertDetails from '../screens/responder/AlertDetailsScreen';
import ResponderIncidentScreen from '../screens/responder/IncidentScreen';
import ResponderIncidentReportScreen from '../screens/responder/IncidentReportScreen';
import ResponderSubmittedIncidentReportScreen from '../screens/responder/SubmittedIncidentReportScreen';
import LegalScreen from "../screens/shared/LegalScreen";
import AccessibilityOptionsScreen from "../screens/shared/AccessibilityOptionsScreen";
import QrScanResultScreen from '../screens/shared/QrScanResultScreen';
import NotificationInboxScreen from '../screens/shared/NotificationInboxScreen';

export const roleScreens = {
  barangay_official: {
  Home: AdminHomeScreen,
  ResidentScreen: AdminResidentScreen,
  AlertScreen: AdminAlertScreen,
  SettingsScreen: AdminSettingsScreen,
  ScannerScreen: AdminScannerScreen,
  QrScanResult: QrScanResultScreen,
  EnrollNewResident: AdminEnrollNewResident,
  EditResidentInfo: AdminEditResidentInfo,
  ProfileScreen: AdminProfileScreen,
  AuditLogScreen: AdminAuditLogScreen,
  AlertDetails: AdminAlertDetails,
  AssignResponder: AdminAssignResponder,
  ManageUsers: AdminManageUsers,
  AddUser: AdminAddUser,
  UserDetails: AdminUserDetails,
  Legal: LegalScreen,
  AccessibilityOptions: AccessibilityOptionsScreen,
  NotificationInbox: NotificationInboxScreen,
  },
  guardian: {
  Home: GuardianHomeScreen,
  ResidentScreen: GuardianResidentScreen,
  AlertScreen: GuardianAlertScreen,
  SettingsScreen: GuardianSettingsScreen,
  ScannerScreen: GuardianScannerScreen,
  QrScanResult: QrScanResultScreen,
  ProfileScreen: GuardianProfileScreen,
  ConfirmationScreen: GuardianConfirmationScreen,
  AlertDetails: GuardianAlertDetails,
  EmergencyHelp: GuardianEmergencyHelpScreen,
  Legal: LegalScreen,
  AccessibilityOptions: AccessibilityOptionsScreen,
  NotificationInbox: NotificationInboxScreen,
  },
  barangay_responder: {
  Home: ResponderHomeScreen,
  AlertScreen: ResponderAlertScreen,
  SettingsScreen: ResponderSettingsScreen,
  ScannerScreen: ResponderScannerScreen,
  QrScanResult: QrScanResultScreen,
  ProfileScreen: ResponderProfileScreen,
  ConfirmationScreen: ResponderConfirmationScreen,
  AlertDetails: ResponderAlertDetails,
  IncidentScreen: ResponderIncidentScreen,
  IncidentReportScreen: ResponderIncidentReportScreen,
  SubmittedIncidentReportScreen: ResponderSubmittedIncidentReportScreen,
  NotificationInbox: NotificationInboxScreen,
  Legal: LegalScreen,
  AccessibilityOptions: AccessibilityOptionsScreen,
  },
};
