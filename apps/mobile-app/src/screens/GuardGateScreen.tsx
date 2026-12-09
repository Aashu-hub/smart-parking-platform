import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  apiRequest,
  GuardExpectedFeed,
  GuardVerifyVerdict,
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

const MAIN_GATE_ID = '01937a10-0001-7000-8000-000000000002';
const REAR_GATE_ID = '01937a10-0001-7000-8000-000000000003';

export function GuardGateScreen() {
  const { apiBaseUrl } = useAuth();
  const [guardToken, setGuardToken] = useState<string | null>(null);
  const [scanInput, setScanInput] = useState('');
  const [tab, setTab] = useState<'expected' | 'inside' | 'alerts'>('expected');
  const [feed, setFeed] = useState<GuardExpectedFeed | null>(null);
  const [loading, setLoading] = useState(false);
  const [verdict, setVerdict] = useState<
    { ok: true; data: GuardVerifyVerdict } | { ok: false; code: string; message: string } | null
  >(null);

  const ensureGuardToken = async (): Promise<string | null> => {
    if (guardToken) return guardToken;
    const res = await apiRequest<{ access_token: string }>(
      apiBaseUrl,
      '/api/v1/auth/guard/login',
      {
        method: 'POST',
        body: {
          society_code: 'soc_prestige_01',
          guard_code: 'guard01',
          pin: '123456',
          device_fingerprint: 'rn-guard-tablet-1',
        },
      },
    );
    if (res.success && res.data) {
      setGuardToken(res.data.access_token);
      return res.data.access_token;
    }
    return null;
  };

  const refreshFeed = async () => {
    setLoading(true);
    try {
      const token = await ensureGuardToken();
      if (!token) return;
      const res = await apiRequest<GuardExpectedFeed>(
        apiBaseUrl,
        '/api/v1/gate/expected-arrivals',
        { token },
      );
      if (res.success && res.data) setFeed(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshFeed();
  }, []);

  const handleVerify = async () => {
    const raw = scanInput.trim();
    if (!raw) return;
    const token = await ensureGuardToken();
    if (!token) return;

    const body = raw.startsWith('SPV1.')
      ? { qr_payload: raw, gate_id: MAIN_GATE_ID, scan_direction: 'ENTRY' }
      : { gate_code: raw, gate_id: MAIN_GATE_ID, scan_direction: 'ENTRY' };

    const res = await apiRequest<GuardVerifyVerdict>(apiBaseUrl, '/api/v1/gate/verify-qr', {
      method: 'POST',
      token,
      body,
    });

    if (res.success && res.data) {
      setVerdict({ ok: true, data: res.data });
    } else {
      setVerdict({
        ok: false,
        code: res.error?.code || 'DENIED',
        message: res.error?.message || 'Invalid visitor pass.',
      });
    }
    refreshFeed();
  };

  const handleCheckIn = async (passId: string) => {
    const token = await ensureGuardToken();
    if (!token) return;
    await apiRequest(apiBaseUrl, '/api/v1/gate/sessions/check-in', {
      method: 'POST',
      token,
      body: { pass_id: passId, gate_id: MAIN_GATE_ID, plate_verified: true },
    });
    setVerdict(null);
    setScanInput('');
    refreshFeed();
  };

  const handleCheckOut = async (bookingId: string) => {
    const token = await ensureGuardToken();
    if (!token) return;
    await apiRequest(apiBaseUrl, '/api/v1/gate/sessions/check-out', {
      method: 'POST',
      token,
      body: { booking_id: bookingId, gate_id: REAR_GATE_ID },
    });
    refreshFeed();
  };

  return (
    <View style={styles.container}>
      <View style={styles.scannerBox}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>Guard Gate Scanner</Text>
          <View style={styles.onlinePill}>
            <Text style={styles.onlineText}>ONLINE</Text>
          </View>
        </View>
        <TextInput
          style={styles.input}
          placeholder="Enter Gate Code (PK-XXXX-XX) or QR"
          placeholderTextColor="#94A3B8"
          value={scanInput}
          onChangeText={setScanInput}
          autoCapitalize="characters"
        />
        <Pressable style={styles.verifyBtn} onPress={handleVerify}>
          <Text style={styles.verifyBtnText}>VERIFY ENTRY PASS</Text>
        </Pressable>

        {verdict && (
          <View
            style={[
              styles.verdictCard,
              {
                backgroundColor: verdict.ok ? '#14532D' : '#7F1D1D',
                borderColor: verdict.ok ? COLORS.green : COLORS.red,
              },
            ]}
          >
            {verdict.ok ? (
              <>
                <Text style={styles.verdictLabelOk}>VALID PASS</Text>
                <Text style={styles.verdictPlate}>{verdict.data.vehicle_plate}</Text>
                <Text style={styles.verdictSub}>
                  Slot {verdict.data.assigned_slot_code} · {verdict.data.visitor_display_name}
                </Text>
                <Pressable
                  style={styles.confirmBtn}
                  onPress={() => handleCheckIn(verdict.data.pass_id)}
                >
                  <Text style={styles.verifyBtnText}>CONFIRM ENTRY</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.verdictLabelErr}>ACCESS DENIED ({verdict.code})</Text>
                <Text style={styles.verdictSub}>{verdict.message}</Text>
              </>
            )}
          </View>
        )}
      </View>

      <View style={styles.tabs}>
        <Pressable
          style={[styles.tab, tab === 'expected' && styles.tabActive]}
          onPress={() => setTab('expected')}
        >
          <Text style={styles.tabText}>Expected ({feed?.expected_next.length ?? 0})</Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'inside' && styles.tabActive]}
          onPress={() => setTab('inside')}
        >
          <Text style={styles.tabText}>Inside ({feed?.inside_now.length ?? 0})</Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'alerts' && styles.tabActive]}
          onPress={() => setTab('alerts')}
        >
          <Text style={styles.tabText}>Alerts ({feed?.recent_alerts.length ?? 0})</Text>
        </Pressable>
      </View>

      {loading && !feed ? (
        <ActivityIndicator color="#38BDF8" style={{ marginTop: 20 }} />
      ) : tab === 'alerts' ? (
        <FlatList
          data={feed?.recent_alerts ?? []}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={<Text style={styles.emptyText}>No security alerts this shift.</Text>}
          renderItem={({ item }) => (
            <View style={[styles.rowCard, { borderColor: COLORS.red }]}>
              <Text style={{ color: '#FCA5A5', fontWeight: '800' }}>
                {item.severity} — {item.alert_type}
              </Text>
              <Text style={styles.rowSub}>{item.created_at}</Text>
            </View>
          )}
        />
      ) : (
        <FlatList
          data={tab === 'expected' ? feed?.expected_next ?? [] : feed?.inside_now ?? []}
          keyExtractor={(item) => item.booking_id}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {tab === 'expected' ? 'No expected arrivals yet.' : 'No vehicles currently inside.'}
            </Text>
          }
          renderItem={({ item }) => (
            <View style={styles.rowCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowPlate}>{item.vehicle_plate}</Text>
                <Text style={styles.rowSub}>
                  {item.visitor_display_name} · Slot {item.slot_code} · Code {item.gate_code}
                </Text>
              </View>
              {tab === 'expected' && item.pass_id ? (
                <Pressable style={styles.smallGreenBtn} onPress={() => handleCheckIn(item.pass_id!)}>
                  <Text style={styles.smallBtnText}>Check In</Text>
                </Pressable>
              ) : (
                <Pressable
                  style={styles.smallAmberBtn}
                  onPress={() => handleCheckOut(item.booking_id)}
                >
                  <Text style={styles.smallBtnText}>Exit</Text>
                </Pressable>
              )}
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B1120', padding: 16 },
  scannerBox: {
    backgroundColor: COLORS.navyLight,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 14,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  onlinePill: { backgroundColor: '#14532D', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  onlineText: { color: '#86EFAC', fontSize: 11, fontWeight: '800' },
  input: {
    backgroundColor: COLORS.navy,
    borderWidth: 1,
    borderColor: '#475569',
    borderRadius: 10,
    color: COLORS.white,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    marginTop: 12,
  },
  verifyBtn: {
    backgroundColor: COLORS.blue,
    minHeight: 56,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  confirmBtn: {
    backgroundColor: COLORS.green,
    minHeight: 52,
    width: '100%',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  verifyBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 15 },
  verdictCard: { marginTop: 12, borderRadius: 12, padding: 14, borderWidth: 2, alignItems: 'center' },
  verdictLabelOk: { color: '#86EFAC', fontWeight: '800', fontSize: 13 },
  verdictLabelErr: { color: '#FCA5A5', fontWeight: '800', fontSize: 13 },
  verdictPlate: { color: COLORS.white, fontSize: 26, fontWeight: '800', marginVertical: 4 },
  verdictSub: { color: '#E2E8F0', fontSize: 13, textAlign: 'center' },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: COLORS.navyLight, alignItems: 'center' },
  tabActive: { backgroundColor: COLORS.blue },
  tabText: { color: COLORS.white, fontWeight: '700', fontSize: 12 },
  rowCard: {
    backgroundColor: COLORS.navyLight,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowPlate: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  rowSub: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  smallGreenBtn: { backgroundColor: COLORS.green, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  smallAmberBtn: { backgroundColor: COLORS.amber, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  smallBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 13 },
  emptyText: { color: '#94A3B8', textAlign: 'center', marginTop: 24, fontSize: 14 },
});
