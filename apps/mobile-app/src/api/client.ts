// Reusable API Client connecting React Native directly to our existing Backend APIs

export const DEFAULT_API_BASE_URL = 'https://smart-parking-platform-wwuk.vercel.app';

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface AuthUser {
  id: string;
  phone_e164: string | null;
  email: string | null;
  full_name: string;
  global_roles: string[];
  is_active: boolean;
  overdue_balance_minor: number;
}

export interface Vehicle {
  id: string;
  plate_raw: string;
  plate_normalized: string;
  vehicle_type: string;
  make_model: string | null;
  is_default: boolean;
}

export interface SocietySearchItem {
  society_id: string;
  name: string;
  slug: string;
  distance_meters: number;
  walking_eta_minutes: number;
  available_slot_count: number;
  starting_hourly_minor: number;
  estimated_total_minor: number;
  currency: string;
  cancellation_policy: string;
  amenities: {
    covered: boolean;
    ev_charging: boolean;
    guard_24x7: boolean;
  };
}

export interface VisitorPassInfo {
  pass_id: string;
  booking_id: string;
  booking_ref: string;
  qr_payload: string;
  gate_code: string;
  valid_from: string;
  valid_until: string;
  status: string;
}

export interface GuardExpectedItem {
  booking_id: string;
  booking_ref: string;
  pass_id: string | null;
  gate_code: string | null;
  visitor_display_name: string;
  vehicle_plate: string;
  vehicle_type: string;
  zone_name: string;
  slot_code: string;
  start_time: string;
  end_time: string;
  status: string;
}

export interface GuardAlertItem {
  id: string;
  alert_type: string;
  severity: string;
  created_at: string;
}

export interface GuardExpectedFeed {
  society_id: string;
  synced_at: string;
  expected_next: GuardExpectedItem[];
  inside_now: GuardExpectedItem[];
  recent_alerts: GuardAlertItem[];
}

export interface GuardVerifyVerdict {
  verdict: 'VALID';
  pass_id: string;
  booking_id: string;
  booking_ref: string;
  visitor_display_name: string;
  vehicle_plate: string;
  vehicle_type: string;
  assigned_zone: string;
  assigned_slot_code: string;
  next_action: string;
}

export async function apiRequest<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
    token?: string | null;
    body?: unknown;
    extraHeaders?: Record<string, string>;
  } = {},
): Promise<ApiEnvelope<T>> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.extraHeaders ?? {}),
  };

  const response = await fetch(`${cleanBase}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const json = (await response.json()) as ApiEnvelope<T>;
  return json;
}
