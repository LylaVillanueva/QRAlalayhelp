import { spacing, colors } from '../../constants/theme';
import React, { useMemo, useState } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import GuardianTabBar from "../../components/tabs/GuardianTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { Chip, EmptyState, stageTone } from "../../components/CaseParts";
import { ResidentRow, SearchField } from "../../components/ListParts";
import { residentTypeLabel, stageLabel } from '../../utils/labels';

export default function ResidentScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { users, residents, alerts, account } = useAppData();
  const [searchQuery, setSearchQuery] = useState('');

  const guardianAccount = useMemo(() => users.find((user) => user.id === account.id), [users, account.id]);
  const wardIds = guardianAccount?.wardIds || [];
  const myWards = useMemo(() => residents.filter((resident) => wardIds.includes(resident.id)), [residents, wardIds]);
  const filteredWards = useMemo(() => myWards.filter((ward) => `${ward.name} ${ward.code || ''}`
    .toLowerCase().includes(searchQuery.trim().toLowerCase())), [myWards, searchQuery]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('myResidents')} />
      {myWards.length > 3 ? (
        <View style={styles.controls}>
          <SearchField value={searchQuery} onChangeText={setSearchQuery} placeholder={t('searchName')} />
        </View>
      ) : null}

      <FlatList
        data={filteredWards}
        keyExtractor={(ward) => ward.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: ward }) => {
          const active = alerts.find((alert) => alert.residentId === ward.id && alert.status !== 'closed');
          return (
            <ResidentRow resident={ward} typeLabel={residentTypeLabel(ward.type, t)}
              onPress={() => navigation.navigate('ProfileScreen', { residentId: ward.id })}
              // No badge without a request: no open request does not mean the resident is safe.
              badge={active ? <Chip label={stageLabel(active.status, t)} tone={stageTone(active.status)} /> : null} />
          );
        }}
        ListEmptyComponent={myWards.length === 0
          ? <EmptyState icon="user-friends" title={t('noLinkedResidents')} body={t('noLinkedResidentsBody')} />
          : <EmptyState icon="search" title={t('noResidentsFound')} body={t('tryAnotherName')} />}
      />
      <GuardianTabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  controls: { paddingHorizontal: spacing.screen - 4, paddingTop: 4, paddingBottom: 8 },
  list: { paddingHorizontal: spacing.screen - 4, paddingTop: 8, paddingBottom: 24 },
});
