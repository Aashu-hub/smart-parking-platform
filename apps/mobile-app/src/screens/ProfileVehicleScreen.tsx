import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { apiRequest, DEFAULT_API_BASE_URL, Vehicle } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

export function ProfileVehicleScreen() {
  const { apiBaseUrl, setApiBaseUrl, accessToken, user, vehicles, setVehicles, logout } = useAuth();
  const [plate, setPlate] = useState('KA 05 MJ 4321');
  const [makeModel, setMakeModel] = useState('Hyundai Creta');
  const [vehicleType, setVehicleType] = useState<'SEDAN' | 'HATCHBACK' | 'SUV' | 'EV_FOUR_WHEELER'>(
    'SEDAN',
  );
  const [message, setMessage] = useState<string | null>(null);

  const handleAddVehicle = async () => {
    if (!accessToken) return;
    setMessage(null);
    const res = await apiRequest<Vehicle>(apiBaseUrl, '/api/v1/vehicles', {
      method: 'POST',
      token: accessToken,
      body: { plate_raw: plate, vehicle_type: vehicleType, make_model: makeModel, is_default: true },
    });
    if (!res.success || !res.data) {
      setMessage(res.error?.message || 'Could not add vehicle.');
      return;
    }
    const listRes = await apiRequest<Vehicle[]>(apiBaseUrl, '/api/v1/vehicles', {
      token: accessToken,
    });
    if (listRes.success && listRes.data) setVehicles(listRes.data);
    setMessage(`Saved ${res.data.plate_normalized} to your garage!`);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>{user?.full_name || 'Account'}</Text>
        <Text style={styles.meta}>
          {user?.email || user?.phone_e164} · Roles: {user?.global_roles.join(', ')}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>My Vehicle Garage</Text>
        {vehicles.map((v) => (
          <View key={v.id} style={styles.vehRow}>
            <Text style={styles.vehPlate}>{v.plate_normalized}</Text>
            <Text style={styles.vehMeta}>
              {v.make_model || v.vehicle_type} {v.is_default ? '· Default' : ''}
            </Text>
          </View>
        ))}

        <Text style={styles.label}>Add License Plate</Text>
        <TextInput
          style={styles.input}
          value={plate}
          onChangeText={setPlate}
          autoCapitalize="characters"
        />
        <Text style={styles.label}>Make &amp; Model</Text>
        <TextInput style={styles.input} value={makeModel} onChangeText={setMakeModel} />

        <View style={styles.chipRow}>
          {(['SEDAN', 'HATCHBACK', 'SUV', 'EV_FOUR_WHEELER'] as const).map((vt) => (
            <Pressable
              key={vt}
              style={[styles.chip, vehicleType === vt && styles.chipActive]}
              onPress={() => setVehicleType(vt)}
            >
              <Text style={[styles.chipText, vehicleType === vt && styles.chipTextActive]}>
                {vt === 'EV_FOUR_WHEELER' ? 'EV' : vt}
              </Text>
            </Pressable>
          ))}
        </View>

        <Pressable style={styles.greenBtn} onPress={handleAddVehicle}>
          <Text style={styles.btnText}>Save Vehicle</Text>
        </Pressable>
        {message && <Text style={styles.msg}>{message}</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Backend Server URL</Text>
        <TextInput
          style={styles.input}
          value={apiBaseUrl}
          onChangeText={setApiBaseUrl}
          autoCapitalize="none"
        />
        <Pressable
          style={styles.outlineBtn}
          onPress={() => setApiBaseUrl(DEFAULT_API_BASE_URL)}
        >
          <Text style={styles.outlineBtnText}>Reset to Live Vercel Backend</Text>
        </Pressable>
      </View>

      <Pressable style={styles.logoutBtn} onPress={logout}>
        <Text style={styles.btnText}>Sign Out</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: COLORS.bg, padding: 16, gap: 14 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.navy },
  meta: { fontSize: 13, color: COLORS.muted, marginTop: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.navy, marginBottom: 10 },
  vehRow: {
    backgroundColor: COLORS.bg,
    padding: 10,
    borderRadius: 10,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  vehPlate: { fontWeight: '800', color: COLORS.navy },
  vehMeta: { color: COLORS.muted, fontSize: 13 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.slate, marginTop: 10, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.navy,
  },
  chipRow: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#F1F5F9' },
  chipActive: { backgroundColor: COLORS.navy },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  chipTextActive: { color: COLORS.white },
  greenBtn: {
    backgroundColor: COLORS.green,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  outlineBtn: {
    borderWidth: 1,
    borderColor: COLORS.blue,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  outlineBtnText: { color: COLORS.blue, fontWeight: '700', fontSize: 13 },
  logoutBtn: {
    backgroundColor: COLORS.red,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 24,
  },
  btnText: { color: COLORS.white, fontWeight: '700', fontSize: 14 },
  msg: { marginTop: 10, color: COLORS.green, fontWeight: '700', fontSize: 13 },
});
