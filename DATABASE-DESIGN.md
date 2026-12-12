# تصميم قاعدة بيانات «حضانتي» (Hadanaty)

قاعدة البيانات: SQLite عبر `node:sqlite`، الملف `data/hadanaty.db`، والتعريف كله في `server/db/database.ts`.
هذا المستند يشرح الجداول الموجودة كما هي: الغرض، الحقول المهمة، والعلاقات.
لا توجد جداول جديدة. الإضافات محدودة بالفهارس الناقصة فقط.

**ملفات مساعدة:** `SCHEMA.sql` فيه جمل `CREATE TABLE` لـSQLite، و`SCHEMA.sqlserver.sql` نفس الجداول لـSQL Server، و`ERD.html` فيه الرسم البياني.

## 1. مبادئ التصميم

| المبدأ | التطبيق |
|---|---|
| عزل المستأجرين | كل جدول تشغيلي فيه `nursery_id` مربوط بـ `nurseries(id) ON DELETE CASCADE`. |
| المفاتيح | `id TEXT PRIMARY KEY` (نص وليس رقم متزايد). |
| المبالغ | أعداد صحيحة بالقروش `amount_piastres`. لا أرقام عشرية للمال. |
| التواريخ | نص ISO 8601: `YYYY-MM-DD` أو التاريخ والوقت الكامل. |
| التكامل المرجعي | `PRAGMA foreign_keys = ON` + `ON DELETE CASCADE` أو `SET NULL`. |
| منع التكرار | قيد `UNIQUE` على كل زوج منطقي (مثل: طفل + يوم في الحضور). |
| السجل المالي | السداد يُلغى بسطر عكسي (`is_reversal`) ولا يُحذف. |
| التتبع | العمليات المهمة تُسجَّل في `audit_logs`. |

## 2. خريطة العلاقات (ERD)

```mermaid
erDiagram
  users ||--o{ nursery_memberships : "عضو"
  nurseries ||--o{ nursery_memberships : "أعضاء"
  saas_plans ||--o{ nursery_subscriptions : "باقة"
  nurseries ||--|| nursery_subscriptions : "اشتراك"
  nurseries ||--o{ subscription_payments : "تحصيل المنصة"
  nurseries ||--o{ classrooms : "فصول"
  users ||--o{ teacher_classroom_assignments : "معلم"
  classrooms ||--o{ teacher_classroom_assignments : ""
  classrooms ||--o{ children : "أطفال"
  users ||--o{ parent_child_links : "ولي أمر"
  children ||--o{ parent_child_links : ""
  children ||--o{ authorized_pickups : "مصرح لهم"
  children ||--o{ attendance_records : "حضور"
  children ||--o{ daily_reports : "تقرير يومي"
  children ||--o{ absence_notices : "غياب"
  children ||--o{ contact_change_requests : "تحديث بيانات"
  children ||--o{ child_fee_invoices : "فواتير"
  child_fee_invoices ||--o{ child_fee_payments : "مدفوعات"
  nurseries ||--o{ announcements : "إعلانات"
  nurseries ||--o{ trips : "رحلات النقل"
  trips ||--o{ trip_children : "أطفال الرحلة"
  trips ||--o{ trip_positions : "مسار"
```

## 3. الجداول (23)

### 3.1 المنصة والاشتراكات
| الجدول | الغرض | حقول مفتاحية |
|---|---|---|
| `users` | كل من يدخل النظام | `email UNIQUE`, `password_hash`, `is_platform_owner` |
| `nurseries` | الحضانة كمستأجر مستقل | `subdomain UNIQUE`, `status` |
| `nursery_memberships` | دور المستخدم في الحضانة | `role`, `UNIQUE(user_id, nursery_id, role)` |
| `saas_plans` | باقات المنصة | `max_children`, `monthly_price_piastres` |
| `nursery_subscriptions` | اشتراك الحضانة | `status`, `current_period_end` |
| `subscription_payments` | تحصيل اشتراك المنصة | `amount_piastres`, `reference_no` |

### 3.2 الفصول والأطفال
| الجدول | الغرض | حقول مفتاحية |
|---|---|---|
| `classrooms` | فصول الحضانة | `capacity`, `min_age_months`, `max_age_months` |
| `teacher_classroom_assignments` | معلم ← فصل | `UNIQUE(teacher_user_id, classroom_id)` |
| `children` | بيانات الطفل والملاحظات الطبية | `classroom_id`, `allergies`, `status`, `home_lat/lng` |
| `parent_child_links` | ولي الأمر ← الطفل | `relationship`, `UNIQUE(parent_user_id, child_id)` |
| `authorized_pickups` | المصرح لهم باستلام الطفل | `national_id`, `is_primary` |

### 3.3 الحضور والتقارير
| الجدول | الغرض | حقول مفتاحية |
|---|---|---|
| `attendance_records` | حضور يومي وانصراف ومن استلم الطفل | `UNIQUE(child_id, date)`, `status` |
| `daily_reports` | التقرير اليومي (مزاج، وجبات، نوم، أنشطة) | `UNIQUE(child_id, date)` |
| `absence_notices` | إخطار غياب من ولي الأمر | `start_date`, `end_date`, `status` |

### 3.4 المال
| الجدول | الغرض | حقول مفتاحية |
|---|---|---|
| `child_fee_invoices` | فاتورة رسوم طفل | `invoice_number UNIQUE`, `amount_piastres`, `due_date`, `status` |
| `child_fee_payments` | سداد أو إلغاء سداد | `receipt_number UNIQUE`, `is_reversal`, `reversal_reason` |

الرصيد المتبقي = `amount_piastres` − مجموع المدفوعات التي `is_reversal = 0`.
الرصيد لا يُخزَّن في عمود؛ يُحسب في الاستعلام ليبقى صحيحاً دائماً.

### 3.5 التواصل والطلبات
| الجدول | الغرض | حقول مفتاحية |
|---|---|---|
| `announcements` | إعلان عام أو لفصل | `classroom_id` (NULL = عام) |
| `announcement_reads` | من قرأ الإعلان | `UNIQUE(announcement_id, user_id)` |
| `contact_change_requests` | طلب تحديث بيانات الطفل | `requested_data_json`, `status` |
| `audit_logs` | سجل النشاط | `action`, `entity_type`, `entity_id`, `details_json` |

### 3.6 النقل والتتبع
| الجدول | الغرض | حقول مفتاحية |
|---|---|---|
| `trips` | رحلة حافلة (ذهاب / عودة) | `status`, `direction`, `driver_user_id` |
| `trip_children` | أطفال الرحلة وعنوان كل بيت | `home_lat`, `home_lng` |
| `trip_positions` | نقاط المسار (تُحذف بعد 24 ساعة) | `lat`, `lng`, `source` |

## 4. الفهارس

الجداول كانت تحتوي على فهرسين فقط (`trip_positions`, `trip_children`). أُضيفت الفهارس التالية لأنها تغطي الاستعلامات المتكررة في الكود:

| الفهرس | الاستعلام الذي يخدمه |
|---|---|
| `attendance_records(nursery_id, date)` | كشف حضور اليوم للحضانة |
| `children(nursery_id, classroom_id, status)` | قائمة أطفال الفصل |
| `child_fee_invoices(nursery_id, status, due_date)` | المتأخرات والمستحقات |
| `child_fee_invoices(child_id)` | فواتير طفل واحد |
| `child_fee_payments(invoice_id)` | حساب المتبقي على فاتورة |
| `audit_logs(nursery_id, created_at)` | آخر الأحداث في السجل |

هذه إضافات أداء فقط. لا تضيف عموداً ولا جدولاً ولا تغيّر أي بيانات.

## 5. نواقص صغيرة (غير مطبقة الآن)

هذه ليست مميزات جديدة، بل أعمدة تُغني عند الحاجة. لم تُضف الآن حتى يبقى التصميم بسيطاً:

1. `updated_at` في الجداول التشغيلية — لمعرفة آخر تعديل على سجل.
2. `users.is_active` — لتعطيل حساب بدل حذفه، فالحذف يمسح ارتباطه في `audit_logs`.
3. `absence_notices.reviewed_by_user_id` — لمعرفة من راجع إخطار الغياب.

## 6. قواعد العمل

1. طفل واحد لا يُسجَّل مرتين في نفس اليوم — `UNIQUE(child_id, date)` في الحضور.
2. السداد لا يتجاوز المتبقي على الفاتورة — يُفحص في `server/modules/billing`.
3. الطفل الذي له فواتير لا يُحذف؛ يُؤرشف بـ `status = 'archived'`.
4. كل استعلام يمر بـ `nursery_id` من الجلسة، فلا تُقرأ بيانات حضانة من حضانة أخرى.
