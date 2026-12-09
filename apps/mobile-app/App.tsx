import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { LoginSignupScreen } from './src/screens/LoginSignupScreen';
import { CommuterSearchScreen } from './src/screens/CommuterSearchScreen';
import { ResidentSlotScreen } from './src/screens/ResidentSlotScreen';
import { GuardGateScreen } from './src/screens/GuardGateScreen';
import { ProfileVehicleScreen } from './src/screens/ProfileVehicleScreen';
import { COLORS } from './src/theme';

type TabKey = 'commuter' | 'resident' | 'guard' | 'profile';

function MainShell() {
  const { accessToken, user } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('commuter');

  if (!accessToken || !user) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar style="light" />
        <LoginSignupScreen />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>Smart Parking</Text>
        <Text style={styles.topUser}>{user.full_name}</Text>
      </View>

      <View style={styles.body}>
        {activeTab === 'commuter' && <CommuterSearchScreen />}
        {activeTab === 'resident' && <ResidentSlotScreen />}
        {activeTab === 'guard' && <GuardGateScreen />}
        {activeTab === 'profile' && <ProfileVehicleScreen />}
      </View>

      <View style={styles.bottomBar}>
        {(
          [
            ['commuter', 'Parking'],
            ['resident', 'Resident'],
            ['guard', 'Guard Gate'],
            ['profile', 'Profile'],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            style={[styles.navItem, activeTab === key && styles.navItemActive]}
            onPress={() => setActiveTab(key)}
          >
            <Text style={[styles.navLabel, activeTab === key && styles.navLabelActive]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <MainShell />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.navy },
  topBar: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topTitle: { color: COLORS.white, fontSize: 17, fontWeight: '800' },
  topUser: { color: '#94A3B8', fontSize: 13, fontWeight: '600' },
  body: { flex: 1, backgroundColor: COLORS.bg },
  bottomBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  navItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10 },
  navItemActive: { backgroundColor: COLORS.blueBg },
  navLabel: { fontSize: 12, fontWeight: '700', color: COLORS.muted },
  navLabelActive: { color: COLORS.blue },
});
