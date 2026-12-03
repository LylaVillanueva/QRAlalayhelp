import { spacing, colors } from '../../constants/theme';
import React, { useMemo, useState } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import TabBar from "../../components/tabs/TabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { ActionButton, Chip, EmptyState } from "../../components/CaseParts";
import { FilterChips, ResidentRow, SearchField } from "../../components/ListParts";
import { residentTypeLabel } from '../../utils/labels';

const STAFF_TYPES = ['Guardian', 'Responder', 'Barangay Official'];

export default function ResidentScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { residents } = useAppData();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');

  const people = useMemo(() => residents.filter((resident) => !STAFF_TYPES.includes(resident.type)), [residents]);
  // Residents without a stored photo cannot get a new QR card or be edited
  // until one is added (registration incomplete, or registered before photos
  // were required).
  const photoNeeded = (resident) => !resident.photoUrl;

  const filteredResidents = useMemo(() => people.filter((resident) => {
    const matchesSearch = `${resident.name} ${resident.address || ''}`.toLowerCase().includes(searchQuery.trim().toLowerCase());
    const matchesType = activeFilter === 'all' || (activeFilter === 'photo' ? photoNeeded(resident) : resident.type === activeFilter);
    return matchesSearch && matchesType;
  }), [people, searchQuery, activeFilter]);

  const missingPhotos = people.filter(photoNeeded).length;
  const filters = [
    { key: 'all', label: t('all'), count: people.length },
    { key: 'Senior Citizen', label: t('seniorCitizen') },
    { key: 'Person with Disability', label: t('personWithDisability') },
    ...(missingPhotos ? [{ key: 'photo', label: t('photoNeeded'), count: missingPhotos }] : []),
  ];

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('residents')} />
      <View style={styles.controls}>
        <SearchField value={searchQuery} onChangeText={setSearchQuery} placeholder={t('searchNameOrAddress')} />
        <FilterChips items={filters} value={activeFilter} onChange={setActiveFilter} />
      </View>

      <FlatList
        data={filteredResidents}
        keyExtractor={(resident) => resident.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: resident }) => (
          <ResidentRow resident={resident} typeLabel={residentTypeLabel(resident.type, t)}
            onPress={() => navigation.navigate('ProfileScreen', { residentId: resident.id })}
            badge={photoNeeded(resident) ? <Chip label={t('photoNeeded')} tone="pending" icon="camera" /> : null} />
        )}
        ListEmptyComponent={<EmptyState icon="user-slash" title={t('noResidentsFound')} body={t('noResidentsFoundBody')} />}
      />

      <View style={styles.footer}>
        <ActionButton label={t('registerResident')} icon="user-plus" onPress={() => navigation.navigate('EnrollNewResident')} />
      </View>
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  controls: { paddingHorizontal: spacing.screen - 4, paddingTop: 4 },
  list: { paddingHorizontal: spacing.screen - 4, paddingBottom: 16 },
  footer: { paddingHorizontal: spacing.screen - 4, paddingTop: 10, paddingBottom: 12 },
});
