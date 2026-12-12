import { AppException, Env, Row, all, audit, batch, isBlank, newId, nowIso, one, run, stmt } from './env';
import { NurseryContext } from './security';
import { haversineMeters } from './rules';
import { notifyParentsForTrip, notifyUsers } from './handlers-notifications';
import { optionalText, requireEnum, requireText } from './validation';

type Body = Record<string, any>;

const NEAR_HOME_METERS = 150;
const RETENTION_HOURS = 24;

interface TripChildRow {
  child_id: string; first_name: string; last_name: string; classroom_name: string | null;
  home_lat: number | null; home_lng: number | null; home_label: string | null;
}

export function selectParentFocusChild(children: Array<{ id?: unknown }>, requestedChildId: string | null): string | null {
  const focusChildId = requestedChildId && requestedChildId.trim() !== ''
    ? requestedChildId
    : (children[0] ? String(children[0].id) : null);
  if (focusChildId && !children.some((child) => String(child.id) === focusChildId)) {
    throw AppException.forbidden('ليس لديك صلاحية الاطلاع على رحلات هذا الطفل');
  }
  return focusChildId;
}

async function getTrip(env: Env, nurseryId: string, tripId: string): Promise<Row> {
  const trip = await one<Row>(env, 'SELECT * FROM trips WHERE id = ? AND nursery_id = ?', tripId, nurseryId);
  if (!trip) throw AppException.notFound('الرحلة غير موجودة');
  return trip;
}

async function tripChildren(env: Env, tripId: string): Promise<TripChildRow[]> {
  return all<TripChildRow>(env,
    `SELECT tc.child_id AS child_id, c.first_name AS first_name, c.last_name AS last_name,
            cl.name AS classroom_name, tc.home_lat AS home_lat, tc.home_lng AS home_lng, tc.home_label AS home_label
       FROM trip_children tc
       JOIN children c ON c.id = tc.child_id
       LEFT JOIN classrooms cl ON cl.id = c.classroom_id
      WHERE tc.trip_id = ?`,
    tripId);
}

async function buildTripPayload(env: Env, trip: Row, focusChildId: string | null) {
  const kids = await tripChildren(env, String(trip.id));
  const trailRows = await all<Row>(env,
    'SELECT lat, lng, recorded_at, source FROM trip_positions WHERE trip_id = ? ORDER BY recorded_at ASC LIMIT 240',
    trip.id);
  const last = trailRows.length ? trailRows[trailRows.length - 1] : null;
  const driver = await one<Row>(env, 'SELECT full_name, phone FROM users WHERE id = ?', trip.driver_user_id);

  const children = kids.map((k) => {
    const distance = last && k.home_lat !== null && k.home_lng !== null
      ? haversineMeters(Number(last.lat), Number(last.lng), k.home_lat, k.home_lng)
      : null;
    return {
      id: k.child_id,
      firstName: k.first_name,
      lastName: k.last_name,
      classroomName: k.classroom_name,
      home: k.home_lat !== null && k.home_lng !== null
        ? { lat: k.home_lat, lng: k.home_lng, label: k.home_label }
        : null,
      distanceToHomeMeters: distance,
      nearHome: distance !== null && distance <= NEAR_HOME_METERS,
    };
  });

  const focus = focusChildId ? children.find((c) => c.id === focusChildId) : children[0];

  return {
    trip: {
      id: trip.id,
      status: trip.status,
      direction: trip.direction,
      vehicleLabel: trip.vehicle_label ?? null,
      startedAt: trip.started_at ?? null,
      endedAt: trip.ended_at ?? null,
      driverName: driver?.full_name ?? null,
      driverPhone: driver?.phone ?? null,
    },
    tripChildren: children,
    focusChildId: focus?.id ?? null,
    lastPosition: last ? { lat: last.lat, lng: last.lng, recorded_at: last.recorded_at, source: last.source } : null,
    trail: trailRows.map((p) => [Number(p.lat), Number(p.lng)]),
    distanceToHomeMeters: focus?.distanceToHomeMeters ?? null,
    nearHome: focus?.nearHome ?? false,
    nearHomeThresholdMeters: NEAR_HOME_METERS,
    retentionHours: RETENTION_HOURS,
  };
}

export async function listTrips(env: Env, nurseryId: string) {
  const trips = await all<Row>(env,
    'SELECT * FROM trips WHERE nursery_id = ? ORDER BY created_at DESC LIMIT 30', nurseryId);
  if (!trips.length) return { trips: [] };
  const tripIds = trips.map((t) => String(t.id));
  const ph = tripIds.map(() => '?').join(',');
  const drivers = await all<Row>(env, `SELECT id, full_name FROM users WHERE id IN (${ph})`, ...[...new Set(trips.map((t) => String(t.driver_user_id)))]);
  const driverMap = new Map(drivers.map((d) => [String(d.id), String(d.full_name)]));
  const childCounts = await all<Row>(env, `SELECT trip_id, COUNT(*) AS c FROM trip_children WHERE trip_id IN (${ph}) GROUP BY trip_id`, ...tripIds);
  const posCounts = await all<Row>(env, `SELECT trip_id, COUNT(*) AS c FROM trip_positions WHERE trip_id IN (${ph}) GROUP BY trip_id`, ...tripIds);
  const cc = new Map(childCounts.map((r) => [String(r.trip_id), Number(r.c)]));
  const pc = new Map(posCounts.map((r) => [String(r.trip_id), Number(r.c)]));
  return {
    trips: trips.map((t) => ({
      id: t.id,
      nursery_id: t.nursery_id,
      driver_user_id: t.driver_user_id,
      vehicle_label: t.vehicle_label ?? null,
      status: t.status,
      direction: t.direction,
      started_at: t.started_at ?? null,
      ended_at: t.ended_at ?? null,
      created_at: t.created_at,
      driver_name: driverMap.get(String(t.driver_user_id)) ?? null,
      children_count: cc.get(String(t.id)) ?? 0,
      positions_count: pc.get(String(t.id)) ?? 0,
    })),
  };
}

export async function createTrip(env: Env, ctx: NurseryContext, body: Body) {
  const childIds: string[] = Array.isArray(body?.childIds) ? [...new Set(body.childIds.map(String).filter(Boolean))] : [];
  if (!childIds.length || isBlank(body?.driverUserId)) throw AppException.bad('اختر الأطفال والسائق أولاً');
  if (childIds.length > 100) throw AppException.bad('الحد الأقصى للأطفال في الرحلة الواحدة ١٠٠ طفل');
  // A driver can only create their own trips. An admin assigns any approved driver.
  const driverUserId = requireText(ctx.role === 'driver' ? ctx.userId : body.driverUserId, 'السائق/المرافق', 1, 80);
  const vehicleLabel = optionalText(body?.vehicleLabel, 'وصف الحافلة', 60);
  const direction = isBlank(body?.direction)
    ? 'to_home'
    : requireEnum(body.direction, ['to_nursery', 'to_home'] as const, 'اتجاه الرحلة غير صالح');
  const approved = await one(env,
    `SELECT m.id FROM nursery_memberships m JOIN users u ON u.id = m.user_id
      WHERE u.id = ? AND m.nursery_id = ? AND m.is_active = 1 AND m.role = 'driver'`,
    driverUserId, ctx.nurseryId);
  if (!approved) throw AppException.bad('السائق غير معتمد في هذه الحضانة');

  const tripId = newId('trip');
  const stmts: D1PreparedStatement[] = [
    stmt(env,
      `INSERT INTO trips (id, nursery_id, driver_user_id, vehicle_label, status, direction, created_at)
       VALUES (?, ?, ?, ?, 'not_started', ?, ?)`,
      tripId, ctx.nurseryId, driverUserId, vehicleLabel, direction, nowIso()),
  ];
  const ph = childIds.map(() => '?').join(',');
  const kids = await all<Row>(env,
    `SELECT id, home_lat, home_lng, home_label FROM children WHERE nursery_id = ? AND id IN (${ph})`, ctx.nurseryId, ...childIds);
  const homeList: Array<{ childId?: unknown; label?: unknown; lat?: unknown; lng?: unknown }> = Array.isArray(body?.homes) ? body.homes : [];
  const homeByChild = new Map(homeList.map((h) => [String(h?.childId), h]));
  for (const child of kids) {
    const home = homeByChild.get(String(child.id));
    const label = optionalText(home?.label, 'عنوان المنزل', 200) ?? (child.home_label ? String(child.home_label) : null);
    const lat = home?.lat !== undefined && home?.lat !== null && home?.lat !== '' && Number.isFinite(Number(home.lat))
      ? Number(home.lat)
      : (child.home_lat === null || child.home_lat === undefined ? null : Number(child.home_lat));
    const lng = home?.lng !== undefined && home?.lng !== null && home?.lng !== '' && Number.isFinite(Number(home.lng))
      ? Number(home.lng)
      : (child.home_lng === null || child.home_lng === undefined ? null : Number(child.home_lng));
    stmts.push(stmt(env,
      'INSERT INTO trip_children (id, nursery_id, trip_id, child_id, home_lat, home_lng, home_label) VALUES (?, ?, ?, ?, ?, ?, ?)',
      `tc-${tripId}-${child.id}`, ctx.nurseryId, tripId, child.id, lat, lng, label));
    // Remember the address for the next trips.
    if (home) stmts.push(stmt(env,
      'UPDATE children SET home_label = ?, home_lat = ?, home_lng = ? WHERE id = ? AND nursery_id = ?',
      label, lat, lng, child.id, ctx.nurseryId));
  }
  await batch(env, stmts);
  await audit(env, ctx.userId, 'CREATE_TRIP', 'trip', tripId, ctx.nurseryId, { childIds: body.childIds, driverUserId: body.driverUserId, direction: body.direction });
  await notifyUsers(env, [String(body.driverUserId)], { nurseryId: ctx.nurseryId, type: 'trip', title: 'تم تكليفك برحلة نقل', body: 'تم إنشاء رحلة نقل جديدة وأصبحت جاهزة للمراجعة.', targetTab: 'driver_trips', entityType: 'trip', entityId: tripId });
  return { success: true, tripId, message: 'تم إنشاء الرحلة' };
}

export async function startTrip(env: Env, ctx: NurseryContext, tripId: string) {
  const trip = await getTrip(env, ctx.nurseryId, tripId);
  if (trip.status === 'arrived') throw AppException.bad('الرحلة انتهت بالفعل');
  await run(env, 'UPDATE trips SET status = ?, started_at = COALESCE(started_at, ?) WHERE id = ?', 'on_the_way', nowIso(), tripId);
  await audit(env, ctx.userId, 'START_TRIP', 'trip', tripId, ctx.nurseryId, null);
  await notifyParentsForTrip(env, ctx.nurseryId, tripId, { type: 'trip', title: 'بدأت رحلة الحافلة', body: 'بدأت رحلة طفلك ويمكنك متابعة موقعها الآن.', targetTab: 'parent_tracking', entityType: 'trip', entityId: tripId });
  return { success: true, message: 'بدأت الرحلة، وموقعك بيتبعت لأولياء الأمور' };
}

export async function addPosition(env: Env, ctx: NurseryContext, tripId: string, body: Body) {
  const lat = body?.lat !== undefined && body?.lat !== null ? Number(body.lat) : null;
  const lng = body?.lng !== undefined && body?.lng !== null ? Number(body.lng) : null;
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)
    throw AppException.bad('إحداثيات غير صالحة');
  const trip = await getTrip(env, ctx.nurseryId, tripId);
  if (trip.status === 'not_started') throw AppException.bad('الرحلة لم تبدأ بعد');
  if (trip.status === 'arrived') throw AppException.bad('الرحلة انتهت');
  await run(env,
    'INSERT INTO trip_positions (id, nursery_id, trip_id, lat, lng, recorded_at, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId('pos'), ctx.nurseryId, tripId, lat, lng, nowIso(), 'gps');
  return { success: true };
}

export async function arriveTrip(env: Env, ctx: NurseryContext, tripId: string) {
  await getTrip(env, ctx.nurseryId, tripId);
  await run(env, 'UPDATE trips SET status = ?, ended_at = ? WHERE id = ?', 'arrived', nowIso(), tripId);
  await audit(env, ctx.userId, 'ARRIVE_TRIP', 'trip', tripId, ctx.nurseryId, null);
  await notifyParentsForTrip(env, ctx.nurseryId, tripId, { type: 'trip', title: 'وصلت الحافلة', body: 'انتهت رحلة الحافلة ووصلت إلى وجهتها.', targetTab: 'parent_tracking', entityType: 'trip', entityId: tripId });
  return { success: true, message: 'تم إنهاء الرحلة، وسيتم حذف المسار بعد ٢٤ ساعة' };
}

export async function getTripDetail(env: Env, ctx: NurseryContext, tripId: string) {
  const trip = await getTrip(env, ctx.nurseryId, tripId);
  return buildTripPayload(env, trip, null);
}

export async function parentTrips(env: Env, ctx: NurseryContext, childId: string | null) {
  const children = await all<Row>(env,
    `SELECT c.id AS id, c.first_name AS first_name, c.last_name AS last_name
       FROM children c JOIN parent_child_links l ON l.child_id = c.id
      WHERE l.parent_user_id = ? AND l.nursery_id = ? ORDER BY c.first_name`,
    ctx.userId, ctx.nurseryId);
  const focusChildId = selectParentFocusChild(children, childId);
  if (!focusChildId) return { children, trip: null };

  let trip = await one<Row>(env,
    `SELECT t.* FROM trips t JOIN trip_children tc ON tc.trip_id = t.id
      WHERE t.nursery_id = ? AND tc.child_id = ? AND t.status IN ('not_started', 'on_the_way')
      ORDER BY t.created_at DESC LIMIT 1`, ctx.nurseryId, focusChildId);
  if (!trip) {
    const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    trip = await one<Row>(env,
      `SELECT t.* FROM trips t JOIN trip_children tc ON tc.trip_id = t.id
        WHERE t.nursery_id = ? AND tc.child_id = ? AND t.created_at > ?
        ORDER BY t.created_at DESC LIMIT 1`, ctx.nurseryId, focusChildId, cutoff);
  }
  if (!trip) return { children, trip: null };
  const payload = await buildTripPayload(env, trip, focusChildId);
  return { children, ...payload };
}
