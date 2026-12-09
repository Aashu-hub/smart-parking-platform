import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

const PRESTIGE_SOCIETY_ID = '01937a10-0001-7000-8000-000000000001';
const PRESTIGE_B1_ZONE_ID = '01937a20-0001-7000-8000-000000000001';

export function ResidentSlotScreen() {
  const { apiBaseUrl } = useAuth();
  const [slotCode, setSlotCode] = useState('B1-305');
  const [hourlyRateRs, setHourlyRateRs] = useState('65');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const handleSubmitSlot = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      // Authenticate as Resident Arjun for demo listing
      const loginRes = await apiRequest<{ access_token: string }>(apiBaseUrl, '/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'arjun.resident@example.com', password: 'Parking@123' },
      });
      if (!loginRes.success || !loginRes.data) {
        setFeedback({ text: 'Resident login failed.', isError: true });
        return;
      }

      const rateMinor = Math.round(Number(hourlyRateRs || '60') * 100);
      const res = await apiRequest<{ slot_code: string; approval_status: string }>(
        apiBaseUrl,
        `/api/v1/societies/${PRESTIGE_SOCIETY_ID}/slots`,
        {
          method: 'POST',
          token: loginRes.data.access_token,
          body: {
            zone_id: PRESTIGE_B1_ZONE_ID,
            slot_code: slotCode,
            allowed_vehicle_types: ['HATCHBACK', 'SEDAN'],
            hourly_rate_minor: rateMinor,
          },
        },
      );

      if (!res.success || !res.data) {
        setFeedback({ text: res.error?.message || 'Could not submit slot.', isError: true });
      } else {
        setFeedback({
          text: `Slot ${res.data.slot_code} submitted! Status: ${res.data.approval_status} (Waiting for Society Admin approval).`,
          isError: false,
        });
      }
    } catch {
      setFeedback({ text: 'Network error while submitting slot.', isError: true });
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.badge}>RESIDENT SPACE OWNER</Text>
        <Text style={styles.title}>List Your Empty Daytime Bay</Text>
        <Text style={styles.subtitle}>
          Earn 80% of net slot earnings while you are at work. Every bay requires Society Admin
          approval before commuters can book it.
        </Text>

        <Text style={styles.label}>Bay / Slot Code</Text>
        <TextInput style={styles.input} value={slotCode} onChangeText={setSlotCode} />

        <Text style={styles.label}>Hourly Rate (₹)</Text>
        <TextInput
          style={styles.input}
          value={hourlyRateRs}
          onChangeText={setHourlyRateRs}
          keyboardType="numeric"
        />

        <Pressable style={styles.submitBtn} onPress={handleSubmitSlot} disabled={loading}>
          {loading ? (
            <ActivityIndicator color={COLORS.white} />
          ) : (
            <Text style={styles.submitBtnText}>Submit Bay for Admin Approval</Text>
          )}
        </Pressable>

        {feedback && (
          <View
            style={[
              styles.msgBox,
              { backgroundColor: feedback.isError ? COLORS.redBg : COLORS.greenBg },
            ]}
          >
            <Text style={{ color: feedback.isError ? COLORS.red : '#166534', fontWeight: '600' }}>
              {feedback.text}
            </Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: COLORS.bg, padding: 16 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  badge: { color: COLORS.green, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginBottom: 6 },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.navy, marginBottom: 6 },
  subtitle: { fontSize: 14, color: COLORS.muted, lineHeight: 20, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.slate, marginTop: 10, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.navy,
  },
  submitBtn: {
    backgroundColor: COLORS.green,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 18,
  },
  submitBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 15 },
  msgBox: { marginTop: 14, padding: 12, borderRadius: 10 },
});
