import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { apiRequest, AuthUser, Vehicle } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

type AuthTab = 'login' | 'signup' | 'otp';

export function LoginSignupScreen() {
  const { apiBaseUrl, setSession, setVehicles } = useAuth();
  const [tab, setTab] = useState<AuthTab>('login');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  // Email Login state
  const [loginEmail, setLoginEmail] = useState('rohan.commuter@example.com');
  const [loginPassword, setLoginPassword] = useState('Parking@123');

  // Sign Up state
  const [fullName, setFullName] = useState('Priya Sharma');
  const [signupEmail, setSignupEmail] = useState(
    `commuter_${Math.floor(1000 + Math.random() * 9000)}@example.com`,
  );
  const [signupPassword, setSignupPassword] = useState('Parking@123');
  const [role, setRole] = useState<'COMMUTER' | 'RESIDENT'>('COMMUTER');

  // OTP state
  const [phone, setPhone] = useState('+919876543210');
  const [otpCode, setOtpCode] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);

  const finishAuth = async (token: string, user: AuthUser) => {
    setSession(token, user);
    const vehRes = await apiRequest<Vehicle[]>(apiBaseUrl, '/api/v1/vehicles', { token });
    if (vehRes.success && vehRes.data) {
      setVehicles(vehRes.data);
    }
  };

  const handleEmailLogin = async () => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ access_token: string; user: AuthUser }>(
        apiBaseUrl,
        '/api/v1/auth/login',
        { method: 'POST', body: { email: loginEmail, password: loginPassword } },
      );
      if (!res.success || !res.data) {
        setStatusMsg({ text: res.error?.message || 'Login failed', isError: true });
      } else {
        await finishAuth(res.data.access_token, res.data.user);
      }
    } catch {
      setStatusMsg({ text: 'Could not connect to server.', isError: true });
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ access_token: string; user: AuthUser }>(
        apiBaseUrl,
        '/api/v1/auth/register',
        {
          method: 'POST',
          body: { full_name: fullName, email: signupEmail, password: signupPassword, role },
        },
      );
      if (!res.success || !res.data) {
        setStatusMsg({ text: res.error?.message || 'Sign up failed', isError: true });
      } else {
        await finishAuth(res.data.access_token, res.data.user);
      }
    } catch {
      setStatusMsg({ text: 'Could not connect to server.', isError: true });
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ expires_in: number; dev_otp_code?: string }>(
        apiBaseUrl,
        '/api/v1/auth/otp/request',
        { method: 'POST', body: { phone_e164: phone } },
      );
      if (!res.success || !res.data) {
        setStatusMsg({ text: res.error?.message || 'OTP request failed', isError: true });
      } else {
        setOtpRequested(true);
        if (res.data.dev_otp_code) {
          setOtpCode(res.data.dev_otp_code);
          setStatusMsg({
            text: `Demo OTP: ${res.data.dev_otp_code} (expires in ${res.data.expires_in}s)`,
            isError: false,
          });
        } else {
          setStatusMsg({ text: 'OTP sent to your phone.', isError: false });
        }
      }
    } catch {
      setStatusMsg({ text: 'Could not connect to server.', isError: true });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ access_token: string; user: AuthUser }>(
        apiBaseUrl,
        '/api/v1/auth/otp/verify',
        { method: 'POST', body: { phone_e164: phone, otp_code: otpCode } },
      );
      if (!res.success || !res.data) {
        setStatusMsg({ text: res.error?.message || 'OTP verification failed', isError: true });
      } else {
        await finishAuth(res.data.access_token, res.data.user);
      }
    } catch {
      setStatusMsg({ text: 'Could not connect to server.', isError: true });
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>SMART PARKING MOBILE</Text>
        <Text style={styles.title}>Safe Daytime Parking &amp; Digital Gate Passes</Text>
        <Text style={styles.subtitle}>
          Sign in to find nearby society parking, list your empty bay, or open the Guard Gate
          Scanner.
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.tabs}>
          {(['login', 'signup', 'otp'] as AuthTab[]).map((t) => (
            <Pressable
              key={t}
              style={[styles.tab, tab === t && styles.tabActive]}
              onPress={() => {
                setTab(t);
                setStatusMsg(null);
              }}
            >
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                {t === 'login' ? 'Log In' : t === 'signup' ? 'Sign Up' : 'Phone OTP'}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === 'login' && (
          <View>
            <Text style={styles.label}>Email Address</Text>
            <TextInput
              style={styles.input}
              value={loginEmail}
              onChangeText={setLoginEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              value={loginPassword}
              onChangeText={setLoginPassword}
              secureTextEntry
            />
            <Pressable style={styles.primaryBtn} onPress={handleEmailLogin} disabled={loading}>
              {loading ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.primaryBtnText}>Log In</Text>
              )}
            </Pressable>
          </View>
        )}

        {tab === 'signup' && (
          <View>
            <Text style={styles.label}>Full Name</Text>
            <TextInput style={styles.input} value={fullName} onChangeText={setFullName} />
            <Text style={styles.label}>Email Address</Text>
            <TextInput
              style={styles.input}
              value={signupEmail}
              onChangeText={setSignupEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              value={signupPassword}
              onChangeText={setSignupPassword}
              secureTextEntry
            />
            <Text style={styles.label}>Account Role</Text>
            <View style={styles.roleRow}>
              {(['COMMUTER', 'RESIDENT'] as const).map((r) => (
                <Pressable
                  key={r}
                  style={[styles.roleChip, role === r && styles.roleChipActive]}
                  onPress={() => setRole(r)}
                >
                  <Text style={[styles.roleChipText, role === r && styles.roleChipTextActive]}>
                    {r === 'COMMUTER' ? 'Commuter' : 'Resident'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable style={styles.primaryBtn} onPress={handleSignup} disabled={loading}>
              {loading ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.primaryBtnText}>Create Account</Text>
              )}
            </Pressable>
          </View>
        )}

        {tab === 'otp' && (
          <View>
            <Text style={styles.label}>Mobile Number</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />
            <Pressable style={styles.outlineBtn} onPress={handleRequestOtp} disabled={loading}>
              <Text style={styles.outlineBtnText}>Send 6-Digit OTP</Text>
            </Pressable>

            {otpRequested && (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.label}>Enter OTP Code</Text>
                <TextInput
                  style={styles.input}
                  value={otpCode}
                  onChangeText={setOtpCode}
                  keyboardType="number-pad"
                />
                <Pressable style={styles.greenBtn} onPress={handleVerifyOtp} disabled={loading}>
                  <Text style={styles.primaryBtnText}>Verify OTP &amp; Continue</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {statusMsg && (
          <View
            style={[
              styles.msgBox,
              { backgroundColor: statusMsg.isError ? COLORS.redBg : COLORS.blueBg },
            ]}
          >
            <Text
              style={[
                styles.msgText,
                { color: statusMsg.isError ? COLORS.red : COLORS.blue },
              ]}
            >
              {statusMsg.text}
            </Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: COLORS.bg, padding: 20, justifyContent: 'center' },
  hero: {
    backgroundColor: COLORS.navy,
    borderRadius: 18,
    padding: 22,
    marginBottom: 18,
  },
  eyebrow: { color: '#38BDF8', fontSize: 11, fontWeight: '800', letterSpacing: 1, marginBottom: 6 },
  title: { color: COLORS.white, fontSize: 24, fontWeight: '800', marginBottom: 8 },
  subtitle: { color: '#CBD5E1', fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 4,
    marginBottom: 16,
  },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  tabActive: { backgroundColor: COLORS.white },
  tabText: { fontSize: 13, fontWeight: '700', color: COLORS.muted },
  tabTextActive: { color: COLORS.navy },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.slate, marginBottom: 6, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    backgroundColor: COLORS.white,
    color: COLORS.navy,
  },
  roleRow: { flexDirection: 'row', gap: 10, marginTop: 4, marginBottom: 8 },
  roleChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  roleChipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  roleChipText: { fontWeight: '700', color: COLORS.slate },
  roleChipTextActive: { color: COLORS.white },
  primaryBtn: {
    backgroundColor: COLORS.blue,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  greenBtn: {
    backgroundColor: COLORS.green,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  outlineBtn: {
    borderWidth: 1,
    borderColor: COLORS.blue,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  outlineBtnText: { color: COLORS.blue, fontWeight: '700', fontSize: 15 },
  primaryBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 15 },
  msgBox: { marginTop: 14, padding: 12, borderRadius: 10 },
  msgText: { fontSize: 13, fontWeight: '600' },
});
