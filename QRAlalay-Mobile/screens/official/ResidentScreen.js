import { spacing, colors } from '../../constants/theme';
import React, { useMemo, useState } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import TabBar from "../../components/tabs/OfficialTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { ActionButton, Chip, EmptyState, StatStrip } from "../../components/CaseParts";
import { FilterChips, ResidentRow, SearchField } from "../../components/ListParts";
import { careRecipientCounts, isPwd, isSenior, residentTypeLabel } from '../../utils/labels';
import Text from '../../components/AppText';
import { font, typography } from '../../constants/theme';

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
    const matchesType = activeFilter === 'all' || (activeFilter === 'photo' ? photoNeeded(resident)
      : activeFilter === 'senior' ? isSenior(resident.type) : activeFilter === 'pwd' ? isPwd(resident.type) : false);
    return matchesSearch && matchesType;
  }), [people, searchQuery, activeFilter]);

  const missingPhotos = people.filter(photoNeeded).length;
  const counts = careRecipientCounts(people);
  const filters = [
    { key: 'all', label: t('all'), count: counts.total },
    { key: 'senior', label: t('tileSeniors'), count: counts.seniors },
    { key: 'pwd', label: t('tilePwd'), count: counts.pwd },
    ...(missingPhotos ? [{ key: 'photo', label: t('photoNeeded'), count: missingPhotos }] : []),
  ];

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('careRecipients')} subtitle={t('careRecipientsSubtitle')} />
      <View style={styles.controls}>
        <StatStrip items={[
          { label: t('tileTotal'), icon: 'users', count: counts.total, tone: 'info', onPress: () => setActiveFilter('all') },
          { label: t('tileSeniors'), icon: 'user', count: counts.seniors, tone: 'pending', onPress: () => setActiveFilter('senior') },
          { label: t('tilePwd'), icon: 'wheelchair', count: counts.pwd, tone: 'success', onPress: () => setActiveFilter('pwd') },
        ]} />
        {counts.both ? <Text style={styles.bothNote}>{t('careBothNote', { count: counts.both })}</Text> : null}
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
  bothNote: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary, marginTop: -8, marginBottom: 10, marginLeft: 2 },
  list: { paddingHorizontal: spacing.screen - 4, paddingBottom: 16 },
  footer: { paddingHorizontal: spacing.screen - 4, paddingTop: 10, paddingBottom: 12 },
});
