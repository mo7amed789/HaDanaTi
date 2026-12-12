# Implementation Plan: Customizable Nursery Operations

## Objective

Make each nursery manager's operational settings customizable while preserving tenant isolation, then add reliable class CRUD, teacher attendance, stable child IDs, and automatic prorated child invoices.

## Architecture decisions

- Settings are stored per nursery and resolved only after authenticated membership authorization.
- Existing child primary keys remain the canonical child IDs; APIs and UI display names but use IDs for writes and lookups.
- Class creation is protected by an idempotency key and an in-flight UI guard.
- Class deletion is blocked when dependent children or historical records exist; archive/deactivate is the safe alternative.
- Billing uses a nursery default monthly child fee with an optional per-child override.
- Proration uses working days in the nursery calendar, defaulting to Sunday–Thursday with Friday/Saturday closed.
- Automatic invoice creation is idempotent by nursery, child, and billing period.

## Work slices

1. Nursery settings schema/API/UI and working-calendar helpers — implemented.
2. Automatic prorated child invoice generation on Worker child creation — implemented; Express parity remains.
3. Class CRUD, duplicate-submit protection, and safe deletion/archive behavior — implemented.
4. Teacher attendance check-in/check-out using teacher and child IDs — implemented with working-day guard.
5. Child-ID propagation audit across attendance, reports, trips, parents, and invoices.
6. End-to-end regression tests, lint, typecheck, build, audit, and manual verification — local checks passed.

## Risks

| Risk | Mitigation |
|---|---|
| Incorrect financial proration | Pure calendar/proration tests and explicit period fields on invoices |
| Cross-tenant data access | Every settings, child, class, attendance, and invoice query includes authorized `nursery_id` scope |
| Duplicate classes/invoices | Idempotency keys and unique database constraints |
| Historical data deletion | Block destructive deletes when dependent records exist; support archive instead |
| Existing API consumers | Add optional fields and preserve existing response shapes |
