import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { apiRequest, SocietySearchItem, VisitorPassInfo } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

const START_TIME = '2026-12-01T04:30:00Z';
const END_TIME = '2026-12-01T08:30:00Z';
const FALLBACK_VEHICLE_ID = '01937a99-1122-7000-8000-000000000009';

export function CommuterSearchScreen() {
  const { apiBaseUrl, accessToken, vehicles } = useAuth();
  const [vehicleType, setVehicleType] = useState<'SEDAN' | 'HATCHBACK' | 'SUV' | 'EV_FOUR_WHEELER'>(
    'SEDAN',
  );
  const [evOnly, setEvOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [bookingIdInProgress, setBookingIdInProgress] = useState<string | null>(null);
  const [societies, setSocieties] = useState<SocietySearchItem[]>([]);
  const [activePass, setActivePass] = useState<{
    pass: VisitorPassInfo;
    societyName: string;
    slotCode: string;
  } | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const searchParking = async () => {
    if (!accessToken) return;
    setLoading(true);
    setErrorText(null);
    try {
      const url = `/api/v1/parking/search?lat=12.9716&lng=77.5946&radius_m=5000&start_time=${START_TIME}&end_time=${END_TIME}&vehicle_type=${vehicleType}${evOnly ? '&ev=true' : ''}`;
      const res = await apiRequest<SocietySearchItem[]>(apiBaseUrl, url, { token: accessToken });
      if (res.success && res.data) {
        setSocieties(res.data);
      } else {
        setErrorText(res.error?.message || 'Failed to load societies');
      }
    } catch {
      setErrorText('Network error while searching parking.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    searchParking();
  }, [vehicleType, evOnly]);

  const handleBookNow = async (item: SocietySearchItem) => {
    if (!accessToken) return;
    setBookingIdInProgress(item.society_id);
    setErrorText(null);
    try {
      const detail = await apiRequest<{ available_slots: Array<{ id: string; slot_code: string }> }>(
        apiBaseUrl,
        `/api/v1/parking/societies/${item.society_id}?start_time=${START_TIME}&end_time=${END_TIME}&vehicle_type=${vehicleType}`,
        { token: accessToken },
      );
      const slot = detail.data?.available_slots?.[0];
      if (!slot) {
        setErrorText('No free slot left in this society.');
        return;
      }

      const selectedVehicleId = vehicles.find((v) => v.is_default)?.id ?? vehicles[0]?.id ?? FALLBACK_VEHICLE_ID;

      const hold = await apiRequest<{ booking_id: string; booking_ref: string }>(
        apiBaseUrl,
        '/api/v1/bookings/hold',
        {
          method: 'POST',
          token: accessToken,
          body: {
            slot_id: slot.id,
            vehicle_id: selectedVehicleId,
            start_time: START_TIME,
            end_time: END_TIME,
          },
        },
      );
      if (!hold.success || !hold.data) {
        setErrorText(hold.error?.message || 'Could not reserve slot.');
        return;
      }

      const intent = await apiRequest<{ gateway_order_id: string; amount_minor: number }>(
        apiBaseUrl,
        `/api/v1/bookings/${hold.data.booking_id}/payment-intent`,
        {
          method: 'POST',
          token: accessToken,
          extraHeaders: { 'Idempotency-Key': `mobile-${Date.now()}` },
        },
      );
      if (!intent.success || !intent.data) {
        setErrorText(intent.error?.message || 'Payment intent failed.');
        return;
      }

      await apiRequest(apiBaseUrl, '/api/v1/dev/simulate-payment', {
        method: 'POST',
        body: {
          gateway_order_id: intent.data.gateway_order_id,
          amount_minor: intent.data.amount_minor,
        },
      });

      const passRes = await apiRequest<VisitorPassInfo>(
        apiBaseUrl,
        `/api/v1/bookings/${hold.data.booking_id}/pass`,
        { token: accessToken },
      );
      if (passRes.success && passRes.data) {
        setActivePass({
          pass: passRes.data,
          societyName: item.name,
          slotCode: slot.slot_code,
        });
        searchParking();
      } else {
        setErrorText(passRes.error?.message || 'Could not load QR pass.');
      }
    } catch {
      setErrorText('Booking failed due to network error.');
    } finally {
      setBookingIdInProgress(null);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.filterCard}>
        <Text style={styles.heading}>Find Nearby Verified Parking</Text>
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
        <View style={styles.evRow}>
          <Text style={styles.evLabel}>EV Charging Only</Text>
          <Switch value={evOnly} onValueChange={setEvOnly} trackColor={{ true: COLORS.blue }} />
        </View>
      </View>

      {errorText && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorText}</Text>
        </View>
      )}

      {activePass && (
        <View style={styles.passCard}>
          <Text style={styles.passBadge}>CONFIRMED — DIGITAL QR VISITOR PASS</Text>
          <Text style={styles.gateCode}>{activePass.pass.gate_code}</Text>
          <Text style={styles.passDetails}>
            {activePass.societyName} · Slot {activePass.slotCode} · Ref {activePass.pass.booking_ref}
          </Text>
          <Text style={styles.passHint} numberOfLines={2}>
            QR Token: {activePass.pass.qr_payload}
          </Text>
        </View>
      )}

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.blue} style={{ marginTop: 28 }} />
      ) : (
        <FlatList
          data={societies}
          keyExtractor={(item) => item.society_id}
          contentContainerStyle={{ paddingBottom: 24 }}
          renderItem={({ item }) => (
            <View style={styles.societyCard}>
              <View style={styles.societyHeader}>
                <Text style={styles.societyName}>{item.name}</Text>
                <View style={styles.slotBadge}>
                  <Text style={styles.slotBadgeText}>{item.available_slot_count} free</Text>
                </View>
              </View>
              <Text style={styles.meta}>
                {item.distance_meters}m away · {item.walking_eta_minutes} min walk ·{' '}
                {item.cancellation_policy} cancel
              </Text>
              <Text style={styles.price}>
                ₹{(item.starting_hourly_minor / 100).toFixed(0)}/hr{' '}
                <Text style={styles.estTotal}>
                  (Est. total ₹{(item.estimated_total_minor / 100).toFixed(2)})
                </Text>
              </Text>
              <Pressable
                style={styles.bookBtn}
                onPress={() => handleBookNow(item)}
                disabled={bookingIdInProgress === item.society_id}
              >
                {bookingIdInProgress === item.society_id ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <Text style={styles.bookBtnText}>Reserve &amp; Pay Now</Text>
                )}
              </Pressable>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg, padding: 16 },
  filterCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  heading: { fontSize: 18, fontWeight: '800', color: COLORS.navy, marginBottom: 10 },
  chipRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 10 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
  },
  chipActive: { backgroundColor: COLORS.navy },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  chipTextActive: { color: COLORS.white },
  evRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  evLabel: { fontSize: 14, fontWeight: '600', color: COLORS.slate },
  passCard: {
    backgroundColor: COLORS.navy,
    borderRadius: 16,
    padding: 18,
    alignItems: 'center',
    marginBottom: 12,
  },
  passBadge: { color: '#86EFAC', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  gateCode: { color: '#38BDF8', fontSize: 30, fontWeight: '800', marginVertical: 8 },
  passDetails: { color: '#E2E8F0', fontSize: 13, textAlign: 'center' },
  passHint: { color: '#94A3B8', fontSize: 11, marginTop: 8, textAlign: 'center' },
  societyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  societyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  societyName: { fontSize: 16, fontWeight: '800', color: COLORS.navy, flex: 1 },
  slotBadge: {
    backgroundColor: COLORS.greenBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  slotBadgeText: { color: '#166534', fontSize: 12, fontWeight: '700' },
  meta: { fontSize: 13, color: COLORS.muted, marginTop: 6 },
  price: { fontSize: 18, fontWeight: '800', color: COLORS.navy, marginVertical: 10 },
  estTotal: { fontSize: 13, fontWeight: '400', color: COLORS.muted },
  bookBtn: {
    backgroundColor: COLORS.blue,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  bookBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 14 },
  errorBox: { backgroundColor: COLORS.redBg, padding: 12, borderRadius: 10, marginBottom: 12 },
  errorText: { color: COLORS.red, fontWeight: '600', fontSize: 13 },
});
