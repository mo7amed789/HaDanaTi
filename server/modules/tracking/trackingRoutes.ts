import { Router } from 'express';
import { db } from '../../db/database';
import { requireAuth, requireNurseryRole, AuthenticatedRequest, logAudit } from '../../middleware/auth';

export const trackingRouter = Router({ mergeParams: true });

trackingRouter.use(requireAuth);

/**
 * Live trip tracking (driver → server → parent).
 *
 * Retention: a child's positions are only kept for the trip that used them.
 *   - when a trip ends, its whole trail is deleted 24h later (RETENTION_HOURS)
 *   - any single position older than 12h is deleted regardless of trip state
 * purgeOldPositions() runs on every write and on every parent read, which is where
 * retention is enforced. There is no other copy of a position anywhere.
 */
const RETENTION_HOURS = 24;
const POSITION_MAX_AGE_HOURS = 12;
const NEAR_HOME_METERS = 150;
const DEMO_STEP_MS = 2500;
const DEMO_STEPS = 44;

function purgeOldPositions() {
  const endedCutoff = new Date(Date.now() - RETENTION_HOURS * 3600e3).toISOString();
  db.prepare(`
    DELETE FROM trip_positions
    WHERE trip_id IN (SELECT id FROM trips WHERE ended_at IS NOT NULL AND ended_at < ?)
  `).run(endedCutoff);
  const ageCutoff = new Date(Date.now() - POSITION_MAX_AGE_HOURS * 3600e3).toISOString();
  db.prepare('DELETE FROM trip_positions WHERE recorded_at < ?').run(ageCutoff);
}

function haversine(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(s)));
}

interface TripRow {
  id: string;
  nursery_id: string;
  driver_user_id: string;
  vehicle_label: string | null;
  status: string;
  direction: string;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
}

const getTrip = (tripId: string, nurseryId: string) =>
  db.prepare('SELECT * FROM trips WHERE id = ? AND nursery_id = ?').get(tripId, nurseryId) as TripRow | undefined;

const getTripChildren = (tripId: string) =>
  db.prepare(`
    SELECT tc.child_id, c.first_name, c.last_name, cl.name AS classroom_name,
           COALESCE(tc.home_lat, c.home_lat) AS home_lat,
           COALESCE(tc.home_lng, c.home_lng) AS home_lng,
           COALESCE(tc.home_label, c.home_label) AS home_label
    FROM trip_children tc
    JOIN children c ON c.id = tc.child_id
    LEFT JOIN classrooms cl ON cl.id = c.classroom_id
    WHERE tc.trip_id = ?
    ORDER BY tc.rowid
  `).all(tripId) as Array<{
    child_id: string; first_name: string; last_name: string; classroom_name: string | null;
    home_lat: number | null; home_lng: number | null; home_label: string | null;
  }>;

function trailFor(tripId: string, limit = 240) {
  return db.prepare(`
    SELECT lat, lng, recorded_at, source FROM trip_positions
    WHERE trip_id = ? ORDER BY recorded_at ASC LIMIT ?
  `).all(tripId, limit) as Array<{ lat: number; lng: number; recorded_at: string; source: string }>;
}

function tripPayload(trip: TripRow, childId?: string) {
  const kids = getTripChildren(trip.id);
  const trail = trailFor(trip.id);
  const last = trail[trail.length - 1] || null;
  const driver = db.prepare('SELECT full_name, phone FROM users WHERE id = ?').get(trip.driver_user_id) as
    | { full_name: string; phone: string }
    | undefined;

  const children = kids.map((k) => {
    const distance = last && k.home_lat != null && k.home_lng != null
      ? haversine(last.lat, last.lng, k.home_lat, k.home_lng)
      : null;
    return {
      id: k.child_id,
      firstName: k.first_name,
      lastName: k.last_name,
      classroomName: k.classroom_name,
      home: k.home_lat != null && k.home_lng != null
        ? { lat: k.home_lat, lng: k.home_lng, label: k.home_label }
        : null,
      distanceToHomeMeters: distance,
      nearHome: distance != null && distance <= NEAR_HOME_METERS,
    };
  });

  const focus = childId ? children.find((c) => c.id === childId) : children[0];

  return {
    trip: {
      id: trip.id,
      status: trip.status,
      direction: trip.direction,
      vehicleLabel: trip.vehicle_label,
      startedAt: trip.started_at,
      endedAt: trip.ended_at,
      driverName: driver?.full_name || null,
      driverPhone: driver?.phone || null,
    },
    tripChildren: children,
    focusChildId: focus?.id || null,
    lastPosition: last,
    trail: trail.map((p) => [p.lat, p.lng] as [number, number]),
    distanceToHomeMeters: focus?.distanceToHomeMeters ?? null,
    nearHome: Boolean(focus?.nearHome),
    nearHomeThresholdMeters: NEAR_HOME_METERS,
    retentionHours: RETENTION_HOURS,
  };
}

// ------------------------------------------------------------------ list / create
trackingRouter.get('/:nurseryId/trips', requireNurseryRole(['admin', 'teacher', 'driver']), (req, res) => {
  const nurseryId = req.params.nurseryId;
  purgeOldPositions();
  const trips = db.prepare(`
    SELECT t.*, u.full_name AS driver_name,
      (SELECT COUNT(*) FROM trip_children tc WHERE tc.trip_id = t.id) AS children_count,
      (SELECT COUNT(*) FROM trip_positions tp WHERE tp.trip_id = t.id) AS positions_count
    FROM trips t
    JOIN users u ON u.id = t.driver_user_id
    WHERE t.nursery_id = ?
    ORDER BY t.created_at DESC
    LIMIT 30
  `).all(nurseryId);
  res.json({ trips });
});

trackingRouter.post('/:nurseryId/trips', requireNurseryRole(['admin', 'driver']), (req: AuthenticatedRequest, res) => {
  const nurseryId = req.params.nurseryId;
  const { childIds, vehicleLabel, direction, homes } = req.body as {
    childIds?: string[]; driverUserId?: string; vehicleLabel?: string; direction?: string;
    homes?: Array<{ childId?: string; label?: string; lat?: number | null; lng?: number | null }>;
  };
  // A driver creates only their own trips.
  const driverUserId = req.membership!.role === 'driver' ? req.user!.id : (req.body.driverUserId as string | undefined);

  if (!Array.isArray(childIds) || childIds.length === 0 || !driverUserId) {
    return res.status(400).json({ error: 'اختر الأطفال والسائق أولاً' });
  }

  const driver = db.prepare(`
    SELECT u.id FROM users u JOIN nursery_memberships m ON m.user_id = u.id
    WHERE u.id = ? AND m.nursery_id = ? AND m.is_active = 1 AND m.role = 'driver'
  `).get(driverUserId, nurseryId);
  if (!driver) return res.status(400).json({ error: 'السائق غير معتمد في هذه الحضانة' });

  const tripId = `trip-${Date.now()}`;
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO trips (id, nursery_id, driver_user_id, vehicle_label, status, direction, created_at)
              VALUES (?, ?, ?, ?, 'not_started', ?, ?)`)
    .run(tripId, nurseryId, driverUserId, vehicleLabel || null, direction === 'to_nursery' ? 'to_nursery' : 'to_home', now);

  const insertChild = db.prepare(`INSERT OR IGNORE INTO trip_children (id, nursery_id, trip_id, child_id, home_lat, home_lng, home_label)
                                   VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const homeByChild = new Map((Array.isArray(homes) ? homes : []).map((h) => [String(h?.childId), h]));
  const updateChildHome = db.prepare('UPDATE children SET home_label = ?, home_lat = ?, home_lng = ? WHERE id = ? AND nursery_id = ?');
  for (const childId of childIds) {
    const child = db.prepare('SELECT id, home_lat, home_lng, home_label FROM children WHERE id = ? AND nursery_id = ?')
      .get(childId, nurseryId) as { id: string; home_lat: number | null; home_lng: number | null; home_label: string | null } | undefined;
    if (!child) continue;
    const home = homeByChild.get(String(childId));
    const label = home?.label?.trim() || child.home_label;
    const lat = home?.lat ?? child.home_lat;
    const lng = home?.lng ?? child.home_lng;
    insertChild.run(`tc-${tripId}-${childId}`, nurseryId, tripId, childId, lat, lng, label);
    if (home) updateChildHome.run(label ?? null, lat ?? null, lng ?? null, childId, nurseryId);
  }

  logAudit(req.user!.id, 'CREATE_TRIP', 'trip', tripId, nurseryId, { childIds, driverUserId, direction });
  res.status(201).json({ success: true, tripId, message: 'تم إنشاء الرحلة' });
});

// ------------------------------------------------------------------ driver actions
trackingRouter.post('/:nurseryId/trips/:tripId/start', requireNurseryRole(['admin', 'driver', 'teacher']), (req: AuthenticatedRequest, res) => {
  const { nurseryId, tripId } = req.params;
  const trip = getTrip(tripId, nurseryId);
  if (!trip) return res.status(404).json({ error: 'الرحلة غير موجودة' });
  if (trip.status === 'arrived') return res.status(400).json({ error: 'الرحلة انتهت بالفعل' });

  db.prepare("UPDATE trips SET status = 'on_the_way', started_at = COALESCE(started_at, ?) WHERE id = ?")
    .run(new Date().toISOString(), tripId);
  logAudit(req.user!.id, 'START_TRIP', 'trip', tripId, nurseryId, {});
  res.json({ success: true, message: 'بدأت الرحلة، وموقعك بيتبعت لأولياء الأمور' });
});

trackingRouter.post('/:nurseryId/trips/:tripId/positions', requireNurseryRole(['admin', 'driver', 'teacher']), (req: AuthenticatedRequest, res) => {
  const { nurseryId, tripId } = req.params;
  const { lat, lng } = req.body as { lat?: number; lng?: number };
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'إحداثيات غير صالحة' });
  }
  const trip = getTrip(tripId, nurseryId);
  if (!trip) return res.status(404).json({ error: 'الرحلة غير موجودة' });
  if (trip.status === 'not_started') return res.status(400).json({ error: 'الرحلة لم تبدأ بعد' });
  if (trip.status === 'arrived') return res.status(400).json({ error: 'الرحلة انتهت' });

  purgeOldPositions();
  db.prepare(`INSERT INTO trip_positions (id, nursery_id, trip_id, lat, lng, recorded_at, source)
              VALUES (?, ?, ?, ?, ?, ?, 'gps')`)
    .run(`pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, nurseryId, tripId, lat, lng, new Date().toISOString());

  res.json({ success: true });
});

trackingRouter.post('/:nurseryId/trips/:tripId/arrive', requireNurseryRole(['admin', 'driver', 'teacher']), (req: AuthenticatedRequest, res) => {
  const { nurseryId, tripId } = req.params;
  const trip = getTrip(tripId, nurseryId);
  if (!trip) return res.status(404).json({ error: 'الرحلة غير موجودة' });
  stopDemo(tripId);
  db.prepare("UPDATE trips SET status = 'arrived', ended_at = ? WHERE id = ?").run(new Date().toISOString(), tripId);
  logAudit(req.user!.id, 'ARRIVE_TRIP', 'trip', tripId, nurseryId, {});
  res.json({ success: true, message: 'تم إنهاء الرحلة، وسيتم حذف المسار بعد ٢٤ ساعة' });
});

trackingRouter.get('/:nurseryId/trips/:tripId', requireNurseryRole(['admin', 'driver', 'teacher']), (req, res) => {
  const trip = getTrip(req.params.tripId, req.params.nurseryId);
  if (!trip) return res.status(404).json({ error: 'الرحلة غير موجودة' });
  res.json(tripPayload(trip));
});

// ------------------------------------------------------------------ demo simulator
/**
 * Scripted demo route: no driver, no GPS. The server walks a fixed polyline that ends at
 * the child's saved home, writing a position every DEMO_STEP_MS so the parent screen can
 * animate it exactly like a real trip. State lives in memory; a restart just stops it.
 */
const demoTimers = new Map<string, NodeJS.Timeout>();

function stopDemo(tripId: string) {
  const timer = demoTimers.get(tripId);
  if (timer) {
    clearInterval(timer);
    demoTimers.delete(tripId);
  }
}

function buildDemoRoute(homeLat: number, homeLng: number): Array<[number, number]> {
  // a plausible drive: start ~2.4 km north-west of home, three bends, then the door
  const controls: Array<[number, number]> = [
    [homeLat + 0.0210, homeLng - 0.0185],
    [homeLat + 0.0148, homeLng - 0.0120],
    [homeLat + 0.0102, homeLng - 0.0062],
    [homeLat + 0.0046, homeLng - 0.0075],
    [homeLat + 0.0012, homeLng - 0.0020],
    [homeLat, homeLng],
  ];
  const pts: Array<[number, number]> = [];
  const perSegment = Math.ceil(DEMO_STEPS / (controls.length - 1));
  for (let s = 0; s < controls.length - 1; s++) {
    const [aLat, aLng] = controls[s];
    const [bLat, bLng] = controls[s + 1];
    for (let i = 0; i < perSegment; i++) {
      const t = i / perSegment;
      pts.push([aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t]);
    }
  }
  pts.push([homeLat, homeLng]);
  return pts;
}

trackingRouter.post('/:nurseryId/trips/:tripId/demo/start', requireNurseryRole(['admin', 'driver', 'teacher', 'parent']), (req: AuthenticatedRequest, res) => {
  const { nurseryId, tripId } = req.params;
  const trip = getTrip(tripId, nurseryId);
  if (!trip) return res.status(404).json({ error: 'الرحلة غير موجودة' });

  const kids = getTripChildren(tripId);
  const wantedChildId = (req.body as { childId?: string } | undefined)?.childId;
  const home = (wantedChildId && kids.find((k) => k.child_id === wantedChildId && k.home_lat != null && k.home_lng != null))
    || kids.find((k) => k.home_lat != null && k.home_lng != null);
  if (!home) return res.status(400).json({ error: 'لا يوجد عنوان سكن محفوظ لهذه الرحلة' });

  // a parent may only drive the demo for their own child's trip
  if (req.membership?.role === 'parent') {
    const linked = db.prepare(`
      SELECT 1 FROM parent_child_links
      WHERE parent_user_id = ? AND nursery_id = ? AND child_id IN (SELECT child_id FROM trip_children WHERE trip_id = ?)
    `).get(req.user!.id, nurseryId, tripId);
    if (!linked) return res.status(403).json({ error: 'هذه الرحلة ليست لطفلك' });
  }

  stopDemo(tripId);
  purgeOldPositions();
  db.prepare('DELETE FROM trip_positions WHERE trip_id = ?').run(tripId);
  db.prepare("UPDATE trips SET status = 'on_the_way', started_at = ?, ended_at = NULL WHERE id = ?")
    .run(new Date().toISOString(), tripId);

  const route = buildDemoRoute(home.home_lat as number, home.home_lng as number);
  let step = 0;
  const timer = setInterval(() => {
    const point = route[Math.min(step, route.length - 1)];
    // small lateral jitter so it reads like a vehicle, not a ruler
    const jitter = step > 0 && step < route.length - 1 ? (Math.random() - 0.5) * 0.00018 : 0;
    db.prepare(`INSERT INTO trip_positions (id, nursery_id, trip_id, lat, lng, recorded_at, source)
                VALUES (?, ?, ?, ?, ?, ?, 'demo')`)
      .run(`pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, nurseryId, tripId, point[0] + jitter, point[1] + jitter, new Date().toISOString());
    step++;
    if (step >= route.length) {
      stopDemo(tripId);
      db.prepare("UPDATE trips SET status = 'arrived', ended_at = ? WHERE id = ?").run(new Date().toISOString(), tripId);
    }
  }, DEMO_STEP_MS);

  demoTimers.set(tripId, timer);
  logAudit(req.user!.id, 'START_DEMO_TRIP', 'trip', tripId, nurseryId, { steps: route.length });
  res.json({ success: true, steps: route.length, stepMs: DEMO_STEP_MS, message: 'بدأ العرض التجريبي' });
});

trackingRouter.post('/:nurseryId/trips/:tripId/demo/stop', requireNurseryRole(['admin', 'driver', 'teacher', 'parent']), (req, res) => {
  stopDemo(req.params.tripId);
  res.json({ success: true });
});

// ------------------------------------------------------------------ parent view
trackingRouter.get('/:nurseryId/parent/trips', requireNurseryRole(['parent']), (req: AuthenticatedRequest, res) => {
  const nurseryId = req.params.nurseryId;
  const user = req.user!;
  purgeOldPositions();

  const children = db.prepare(`
    SELECT c.id, c.first_name, c.last_name FROM children c
    JOIN parent_child_links l ON l.child_id = c.id
    WHERE l.parent_user_id = ? AND l.nursery_id = ?
    ORDER BY c.first_name
  `).all(user.id, nurseryId) as Array<{ id: string; first_name: string; last_name: string }>;

  const childId = (req.query.childId as string) || children[0]?.id;
  if (!childId) return res.json({ children, trip: null });

  // the live trip for this child, else the most recent one today
  const trip = db.prepare(`
    SELECT t.* FROM trips t
    JOIN trip_children tc ON tc.trip_id = t.id
    WHERE t.nursery_id = ? AND tc.child_id = ?
      AND t.status IN ('not_started', 'on_the_way')
    ORDER BY t.created_at DESC LIMIT 1
  `).get(nurseryId, childId) as TripRow | undefined
    || db.prepare(`
      SELECT t.* FROM trips t
      JOIN trip_children tc ON tc.trip_id = t.id
      WHERE t.nursery_id = ? AND tc.child_id = ? AND t.created_at > ?
      ORDER BY t.created_at DESC LIMIT 1
    `).get(nurseryId, childId, new Date(Date.now() - 24 * 3600e3).toISOString()) as TripRow | undefined;

  if (!trip) return res.json({ children, trip: null });

  res.json({ children, ...tripPayload(trip, childId) });
});
