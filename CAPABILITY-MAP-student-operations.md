# Capability Map: Student Operations

| Module | Responsibility | Depends on |
|---|---|---|
| `classroom-crud` | Prevent duplicate creates, update/delete classes, preserve tenant and assignment rules | Existing tenant authorization |
| `teacher-attendance` | Teacher check-in/check-out, attendance by teacher ID, working-day rules | `classroom-crud`, existing attendance |
| `child-identity` | Stable child ID in every attendance, report, trip, parent, and invoice flow | Existing children API |
| `student-billing` | Auto-create monthly child invoices, start date, mid-month proration, idempotent invoice generation | `child-identity`, billing schema |
| `working-calendar` | Nursery-specific five-day calendar, Friday/Saturday closure, date validation | `teacher-attendance`, `student-billing` |
| `nursery-customization` | Manager-controlled tenant settings for identity, calendar, billing, attendance, notifications, and operational defaults | Existing tenant authorization |

Build order: `classroom-crud` → `child-identity` → `teacher-attendance` → `working-calendar` → `student-billing`.

## Nursery customization scope

The nursery manager can customize only the active nursery's settings:

- nursery name, logo, phone, address, city, and display preferences;
- working days, weekend days, holidays, timezone, and attendance cut-off times;
- billing cycle, child monthly fee, proration policy, due date, currency display, and late-payment rules;
- attendance statuses, check-in/check-out requirements, pickup rules, and absence policy;
- class defaults such as capacity and age ranges;
- notification preferences and message templates;
- operational defaults such as report publication, parent visibility, and transport options.

The manager must not customize platform-owner permissions, other nurseries, audit history, user identity records, or security controls such as JWT/CORS/rate-limit secrets.

## Initial assumptions to validate

1. The nursery workweek is Sunday through Thursday; Friday and Saturday are closed.
2. The child record's existing database `id` becomes the stable child identifier exposed by all APIs; names remain display-only.
3. Double-submit protection should be server-side and client-side: an idempotency key for create requests plus a disabled/in-flight UI state.
4. Class deletion should be blocked when it has enrolled children or historical records; the manager must reassign/archive the class first.
5. Teacher attendance should use the authenticated teacher/user ID and `child_id`, never a name.

## Open decision

The current plans define a nursery-level monthly price and a maximum child count, but they do not define the per-child tuition amount. Before implementing automatic invoices, confirm whether the monthly child amount is:

- a fixed amount configured per nursery/child;
- the plan monthly price divided by the plan child capacity; or
- another amount entered/configured by the nursery manager.

The proration formula and invoice due date depend on this decision.
