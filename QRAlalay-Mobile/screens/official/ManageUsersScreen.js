import { spacing, colors } from '../../constants/theme';
import React, { useMemo, useState } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import TabBar from "../../components/tabs/OfficialTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import { ActionButton, Chip, EmptyState } from "../../components/CaseParts";
import { FilterChips, ResidentRow, SearchField } from "../../components/ListParts";

const ROLE_KEYS = { Guardian: 'roleGuardian', 'Barangay Responder': 'roleResponder', 'Barangay Official': 'roleOfficial' };

export default function ManageUsers({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { users, residents } = useAppData();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  const filteredUsers = useMemo(() => users.filter((user) => {
    const matchesQuery = `${user.name} ${user.phone} ${user.email || ''}`.toLowerCase().includes(query.toLowerCase());
    const matchesFilter = filter === 'all'
      || (filter === 'inactive' ? user.status !== 'Active'
        : filter === 'active' ? user.status === 'Active'
          : user.role === filter);
    return matchesQuery && matchesFilter;
  }), [users, query, filter]);

  const inactive = users.filter((user) => user.status !== 'Active').length;
  const filters = [
    { key: 'all', label: t('all'), count: users.length },
    { key: 'active', label: t('active'), count: users.filter((user) => user.status === 'Active').length },
    ...Object.entries(ROLE_KEYS).map(([role, key]) => ({ key: role, label: t(key), count: users.filter((user) => user.role === role).length })),
    ...(inactive ? [{ key: 'inactive', label: t('inactive'), count: inactive }] : []),
  ];

  // A guardian's line names their wards; other roles show their mobile number.
  const detail = (user) => {
    if (user.role !== 'Guardian') return user.phone;
    const wards = (user.wardIds || []).map((wardId) => residents.find((resident) => resident.id === wardId)?.name).filter(Boolean);
    return wards.length ? t('wardsList', { names: wards.join(', ') }) : t('noWardLinked');
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('manageUsers')} subtitle={t('manageUsersSubtitle')} onBack={() => navigation.goBack()} />
      <View style={styles.controls}>
        <SearchField value={query} onChangeText={setQuery} placeholder={t('searchUsers')} />
        <FilterChips items={filters} value={filter} onChange={setFilter} />
      </View>

      <FlatList
        data={filteredUsers}
        keyExtractor={(user) => user.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: user }) => (
          <ResidentRow resident={{ name: user.name, photoUrl: user.photoUrl, address: detail(user) }}
            typeLabel={ROLE_KEYS[user.role] ? t(ROLE_KEYS[user.role]) : user.role}
            onPress={() => navigation.navigate('UserDetails', { userId: user.id })}
            badge={<Chip label={user.status === 'Active' ? t('active') : t('inactive')} tone={user.status === 'Active' ? 'success' : 'neutral'} />} />
        )}
        ListEmptyComponent={<EmptyState icon="user-slash" title={t('noUsersFound')} body={t('noUsersFoundBody')} />}
      />

      <View style={styles.footer}>
        <ActionButton label={t('addAccount')} icon="user-plus" onPress={() => navigation.navigate('AddUser')} />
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
