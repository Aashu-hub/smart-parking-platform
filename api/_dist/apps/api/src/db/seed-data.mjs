// Canonical Local Development Seed Loader (PRD Section 17.2)

import { randomUUID } from 'node:crypto';
import {
  CancellationPolicy,
  GateType,
  GlobalRole,
  KybStatus,
  MembershipVerificationStatus,
  SlotApprovalStatus,
  SlotOccupancyState,
  SlotOwnershipType,
  SocietyRole,
  SocietyType,
  VehicleType,
} from '../../../../packages/shared-types/src/index.mjs';
import { PlatformStore, hashSecret } from './store.mjs';

export const SEED_IDS = {
  users: {
    commuter: '01937000-0000-7000-8000-000000000001',
    resident: '01937000-0000-7000-8000-000000000002',
    societyAdmin: '01937000-0000-7000-8000-000000000003',
    guard: '01937000-0000-7000-8000-000000000004',
    platformAdmin: '01937000-0000-7000-8000-000000000005',
    society2Admin: '01937000-0000-7000-8000-000000000006',
  },
  vehicles: {
    commuterSedan: '01937a99-1122-7000-8000-000000000009',
  },
  societies: {
    prestige: '01937a10-0001-7000-8000-000000000001',
    techpark: '01937a10-0002-7000-8000-000000000002',
  },
  gates: {
    prestigeMain: '01937a10-0001-7000-8000-000000000002',
    prestigeRear: '01937a10-0001-7000-8000-000000000003',
    techparkNorth: '01937a10-0002-7000-8000-000000000002',
    techparkSouth: '01937a10-0002-7000-8000-000000000003',
  },
  zones: {
    prestigeB1: '01937a20-0001-7000-8000-000000000001',
    prestigePodium: '01937a20-0001-7000-8000-000000000002',
    techparkB1: '01937a20-0002-7000-8000-000000000001',
    techparkOpen: '01937a20-0002-7000-8000-000000000002',
  },
}         ;

export function seedLocalDataset(store               )       {
  const now = new Date().toISOString();
  const defaultPasswordHash = hashSecret('Parking@123');
  const guardPinHash = hashSecret('123456');

  // 1. Users (5 canonical roles + Society 2 admin for RBAC tenant isolation tests)
  const users = [
    {
      id: SEED_IDS.users.commuter,
      phone_e164: '+919000000001',
      email: 'rohan.commuter@example.com',
      full_name: 'Rohan Kumar',
      password_hash: defaultPasswordHash,
      global_roles: [GlobalRole.COMMUTER],
    },
    {
      id: SEED_IDS.users.resident,
      phone_e164: '+919000000002',
      email: 'arjun.resident@example.com',
      full_name: 'Arjun Mehta',
      password_hash: defaultPasswordHash,
      global_roles: [GlobalRole.RESIDENT, GlobalRole.COMMUTER],
    },
    {
      id: SEED_IDS.users.societyAdmin,
      phone_e164: '+919000000003',
      email: 'meera.admin@prestige.example.com',
      full_name: 'Meera Nair',
      password_hash: defaultPasswordHash,
      global_roles: [GlobalRole.SOCIETY_ADMIN],
    },
    {
      id: SEED_IDS.users.guard,
      phone_e164: '+919000000004',
      email: 'ramesh.guard@prestige.example.com',
      full_name: 'Ramesh Gowda',
      password_hash: defaultPasswordHash,
      global_roles: [GlobalRole.SECURITY_GUARD],
    },
    {
      id: SEED_IDS.users.platformAdmin,
      phone_e164: '+919000000005',
      email: 'platform.admin@smartparking.local',
      full_name: 'Platform SuperAdmin',
      password_hash: defaultPasswordHash,
      global_roles: [GlobalRole.PLATFORM_ADMIN],
    },
    {
      id: SEED_IDS.users.society2Admin,
      phone_e164: '+919000000006',
      email: 'vikram.admin@orion.example.com',
      full_name: 'Vikram Rao',
      password_hash: defaultPasswordHash,
      global_roles: [GlobalRole.SOCIETY_ADMIN],
    },
  ];

  for (const u of users) {
    store.users.set(u.id, {
      ...u,
      is_active: true,
      overdue_balance_minor: 0,
      created_at: now,
      updated_at: now,
    });
  }

  // 2. Default commuter vehicle
  store.vehicles.set(SEED_IDS.vehicles.commuterSedan, {
    id: SEED_IDS.vehicles.commuterSedan,
    user_id: SEED_IDS.users.commuter,
    plate_raw: 'KA 01 AB 1234',
    plate_normalized: 'KA01AB1234',
    vehicle_type: VehicleType.SEDAN,
    make_model: 'Honda City',
    is_default: true,
    created_at: now,
  });

  // 3. Societies
  store.societies.set(SEED_IDS.societies.prestige, {
    id: SEED_IDS.societies.prestige,
    name: 'Prestige Lakeside Towers',
    slug: 'soc_prestige_01',
    society_type: SocietyType.RESIDENTIAL,
    address_line1: '100 Feet Road, Indiranagar',
    city: 'Bengaluru',
    postal_code: '560038',
    timezone: 'Asia/Kolkata',
    lat: 12.9716,
    lng: 77.5946,
    kyb_status: KybStatus.ACTIVE,
    cancellation_policy: CancellationPolicy.FLEXIBLE,
    platform_commission_bps: 1500,
    resident_share_bps: 8000,
    turnaround_buffer_min: 15,
    early_entry_grace_min: 15,
    exit_grace_min: 15,
    gst_tax_id: '29AABCP1234F1Z5',
    created_at: now,
  });

  store.societies.set(SEED_IDS.societies.techpark, {
    id: SEED_IDS.societies.techpark,
    name: 'Orion Commercial Hub',
    slug: 'soc_techpark_02',
    society_type: SocietyType.COMMERCIAL,
    address_line1: 'MG Road Business District',
    city: 'Bengaluru',
    postal_code: '560001',
    timezone: 'Asia/Kolkata',
    lat: 12.9752,
    lng: 77.6011,
    kyb_status: KybStatus.ACTIVE,
    cancellation_policy: CancellationPolicy.MODERATE,
    platform_commission_bps: 1500,
    resident_share_bps: 8000,
    turnaround_buffer_min: 15,
    early_entry_grace_min: 15,
    exit_grace_min: 15,
    gst_tax_id: '29AABCO5678G1Z9',
    created_at: now,
  });

  // 4. Society Memberships
  const memberships = [
    {
      id: '01937b01-0001-7000-8000-000000000001',
      society_id: SEED_IDS.societies.prestige,
      user_id: SEED_IDS.users.resident,
      role: SocietyRole.RESIDENT,
      unit_number: 'Tower B - 704',
      guard_code: null,
      guard_pin_hash: null,
      guard_device_fingerprint: null,
      verification_status: MembershipVerificationStatus.APPROVED,
    },
    {
      id: '01937b01-0002-7000-8000-000000000002',
      society_id: SEED_IDS.societies.prestige,
      user_id: SEED_IDS.users.societyAdmin,
      role: SocietyRole.SOCIETY_ADMIN,
      unit_number: null,
      guard_code: null,
      guard_pin_hash: null,
      guard_device_fingerprint: null,
      verification_status: MembershipVerificationStatus.APPROVED,
    },
    {
      id: '01937b01-0003-7000-8000-000000000003',
      society_id: SEED_IDS.societies.prestige,
      user_id: SEED_IDS.users.guard,
      role: SocietyRole.SECURITY_GUARD,
      unit_number: null,
      guard_code: 'guard01',
      guard_pin_hash: guardPinHash,
      guard_device_fingerprint: null,
      verification_status: MembershipVerificationStatus.APPROVED,
    },
    {
      id: '01937b01-0004-7000-8000-000000000004',
      society_id: SEED_IDS.societies.techpark,
      user_id: SEED_IDS.users.society2Admin,
      role: SocietyRole.SOCIETY_ADMIN,
      unit_number: null,
      guard_code: null,
      guard_pin_hash: null,
      guard_device_fingerprint: null,
      verification_status: MembershipVerificationStatus.APPROVED,
    },
  ];
  for (const m of memberships) store.memberships.set(m.id, m);

  // 5. Gates (4 gates across 2 societies)
  const gates = [
    {
      id: SEED_IDS.gates.prestigeMain,
      society_id: SEED_IDS.societies.prestige,
      name: 'Main Gate',
      gate_type: GateType.BOTH,
      lat: 12.9716,
      lng: 77.5946,
      is_active: true,
    },
    {
      id: SEED_IDS.gates.prestigeRear,
      society_id: SEED_IDS.societies.prestige,
      name: 'Rear Gate',
      gate_type: GateType.EXIT,
      lat: 12.9713,
      lng: 77.5949,
      is_active: true,
    },
    {
      id: SEED_IDS.gates.techparkNorth,
      society_id: SEED_IDS.societies.techpark,
      name: 'North Entry Gate',
      gate_type: GateType.ENTRY,
      lat: 12.9752,
      lng: 77.6011,
      is_active: true,
    },
    {
      id: SEED_IDS.gates.techparkSouth,
      society_id: SEED_IDS.societies.techpark,
      name: 'South Exit Gate',
      gate_type: GateType.EXIT,
      lat: 12.9749,
      lng: 77.6015,
      is_active: true,
    },
  ];
  for (const g of gates) store.gates.set(g.id, g);

  // 6. Zones
  const zones = [
    {
      id: SEED_IDS.zones.prestigeB1,
      society_id: SEED_IDS.societies.prestige,
      name: 'Basement-1',
      level_label: 'B1',
      entry_instructions: 'Enter Main Gate and take ramp to Basement 1 left.',
      allowed_gate_ids: [SEED_IDS.gates.prestigeMain],
    },
    {
      id: SEED_IDS.zones.prestigePodium,
      society_id: SEED_IDS.societies.prestige,
      name: 'Podium-North',
      level_label: 'P1',
      entry_instructions: 'Enter Main Gate and follow signs to Podium North.',
      allowed_gate_ids: [SEED_IDS.gates.prestigeMain],
    },
    {
      id: SEED_IDS.zones.techparkB1,
      society_id: SEED_IDS.societies.techpark,
      name: 'Commercial Basement',
      level_label: 'B1',
      entry_instructions: 'Enter North Entry Gate to Commercial Basement.',
      allowed_gate_ids: [SEED_IDS.gates.techparkNorth],
    },
    {
      id: SEED_IDS.zones.techparkOpen,
      society_id: SEED_IDS.societies.techpark,
      name: 'Open Visitor Bay',
      level_label: 'G',
      entry_instructions: 'Park directly in marked visitor bays near North Entry.',
      allowed_gate_ids: [SEED_IDS.gates.techparkNorth],
    },
  ];
  for (const z of zones) store.zones.set(z.id, z);

  // 7. 20 Parking Slots (10 in Prestige, 10 in Orion) + weekly availability rules
  for (let i = 1; i <= 10; i++) {
    const isResident = i > 5;
    const slotId = `01937b02-0001-7000-8000-0000000000${String(i).padStart(2, '0')}`;
    const slotCode = `B1-${String(i).padStart(3, '0')}`;
    store.slots.set(slotId, {
      id: slotId,
      society_id: SEED_IDS.societies.prestige,
      zone_id: i <= 3 || (i >= 6 && i <= 8) ? SEED_IDS.zones.prestigeB1 : SEED_IDS.zones.prestigePodium,
      owner_user_id: isResident ? SEED_IDS.users.resident : null,
      ownership_type: isResident ? SlotOwnershipType.RESIDENT_OWNED : SlotOwnershipType.SOCIETY_COMMON,
      slot_code: slotCode,
      allowed_vehicle_types: [
        VehicleType.HATCHBACK,
        VehicleType.SEDAN,
        ...(i % 2 === 0 ? [VehicleType.EV_FOUR_WHEELER] : []),
        ...(i <= 5 ? [VehicleType.SUV] : []),
      ],
      is_covered: i <= 3 || isResident,
      has_ev_charging: i === 2 || i === 7,
      hourly_rate_minor: isResident ? 6000 : 5000,
      daily_cap_minor: isResident ? 35000 : 30000,
      overstay_hourly_rate_minor: isResident ? 9000 : 7500,
      min_duration_min: 60,
      increment_min: 30,
      approval_status: SlotApprovalStatus.ACTIVE,
      rejection_reason: null,
      is_paused: false,
      occupancy_state: SlotOccupancyState.AVAILABLE,
      created_at: now,
    });

    // Availability rules: Mon-Fri 08:30-19:30 for resident slots, Mon-Sun 06:00-23:00 for common slots
    const days = isResident ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
    for (const day of days) {
      const ruleId = randomUUID();
      store.availabilityRules.set(ruleId, {
        id: ruleId,
        slot_id: slotId,
        day_of_week: day,
        start_local_time: isResident ? '08:30' : '06:00',
        end_local_time: isResident ? '19:30' : '23:00',
      });
    }
  }

  for (let i = 1; i <= 10; i++) {
    const slotId = `01937b02-0002-7000-8000-0000000000${String(i).padStart(2, '0')}`;
    const slotCode = `OC-${String(i).padStart(3, '0')}`;
    store.slots.set(slotId, {
      id: slotId,
      society_id: SEED_IDS.societies.techpark,
      zone_id: i <= 5 ? SEED_IDS.zones.techparkB1 : SEED_IDS.zones.techparkOpen,
      owner_user_id: null,
      ownership_type: SlotOwnershipType.SOCIETY_COMMON,
      slot_code: slotCode,
      allowed_vehicle_types: [
        VehicleType.TWO_WHEELER,
        VehicleType.HATCHBACK,
        VehicleType.SEDAN,
        VehicleType.SUV,
        VehicleType.EV_FOUR_WHEELER,
      ],
      is_covered: i <= 5,
      has_ev_charging: i === 1 || i === 5,
      hourly_rate_minor: i <= 5 ? 7000 : 5500,
      daily_cap_minor: i <= 5 ? 42000 : 32000,
      overstay_hourly_rate_minor: i <= 5 ? 10500 : 8250,
      min_duration_min: 60,
      increment_min: 30,
      approval_status: SlotApprovalStatus.ACTIVE,
      rejection_reason: null,
      is_paused: false,
      occupancy_state: SlotOccupancyState.AVAILABLE,
      created_at: now,
    });

    for (const day of [0, 1, 2, 3, 4, 5, 6]) {
      const ruleId = randomUUID();
      store.availabilityRules.set(ruleId, {
        id: ruleId,
        slot_id: slotId,
        day_of_week: day,
        start_local_time: '06:00',
        end_local_time: '23:00',
      });
    }
  }
}
