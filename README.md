# Smart Parking & Visitor Access Management Platform

A complete platform that helps residential societies and commercial complexes rent out unused daytime parking spaces to nearby commuters, while giving gate security guards fast, tamper-proof digital QR passes for every visiting vehicle.

## Project Progress — 100% Complete (All 7 Milestones)

- [x] **Step 1 — Project Foundation & Calculators**: Shared rules, fare/tax/refund/overstay calculators, and tamper-proof QR pass signer/verifier.
- [x] **Step 2 — Database & Sample Data**: Ready-to-run database structure, Docker setup, and realistic sample data (2 societies, 4 gates, 20 parking slots, and 5 test accounts).
- [x] **Step 3 — User Accounts & Society Setup**: Sign-up/login (phone OTP, email/password, guard tablet PIN), vehicle garage, society onboarding, resident slot approvals, and strict privacy/access rules.
- [x] **Step 4 — Search, Bookings & Payments**: Location-based parking search, 5-minute slot holds, double-booking prevention, payment confirmation, cancellations/refunds, and balanced revenue-split accounting.
- [x] **Step 5 — QR Gate Passes & Entry/Exit Tracking**: 7-step QR verification, replay/screenshot protection, entry/exit sessions, overstay alerts, offline gate sync, notifications, and admin reports.
- [x] **Step 6 — Web & Mobile Applications**: Interactive Commuter/Resident App (`/commuter`), Security Guard Gate Tablet (`/guard`), and Society Admin Console (`/admin`).
- [x] **Step 7 — Full Testing & Quality Verification**: All unit, concurrency, RBAC, ledger, security, and full end-to-end tests passing.

## Quick Start

Requires **Node.js 22+**.

```bash
# Run all automated tests
npm run test:all

# Start the platform (API + all 3 interactive portals) on http://localhost:4000
npm run dev:api
```

Once running, open in your browser:
- **Commuter & Resident App:** http://localhost:4000/commuter
- **Security Guard Gate Tablet:** http://localhost:4000/guard
- **Society Admin Console:** http://localhost:4000/admin
