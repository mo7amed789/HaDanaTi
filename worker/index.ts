import { AppException, Env } from './env';
import { AuthUser, loadCurrentUser, nurseryContext, requirePlatformOwner } from './security';
import { ensurePlatformOwner, login, me, switchMembership } from './handlers-auth';
import { addPickup, createChild, getChild, linkParent, listChildren, updateChild } from './handlers-children';
import { assignTeacher, createClassroom, deleteClassroom, listClassrooms, removeTeacher, updateClassroom } from './handlers-classrooms';
import { getDashboard, getDetails, getNurserySettings, updateSettings } from './handlers-nursery';
import { checkIn, checkOut, listAttendance, markAbsent } from './handlers-attendance';
import { archiveReport, batchSharedActivity, listReports, parentTimeline, upsertReport } from './handlers-reports';
import { cancelInvoice, createInvoice, getReceipt, listInvoices, recordPayment, reversePayment, updateInvoice } from './handlers-billing';
import { addPosition, arriveTrip, createTrip, getTripDetail, listTrips, parentTrips, startTrip } from './handlers-tracking';
import { createNursery, getStats, listAuditLogs, listNurseries, listPlans, recordSubscriptionPayment, updateNursery } from './handlers-platform';
import { acknowledgeAbsence, listAbsenceNotices, reviewContactChange, submitAbsenceNotice, submitContactChange, listContactChangeRequests } from './handlers-parent-requests';
import { createAnnouncement, deleteAnnouncement, listAnnouncements, markAnnouncementRead, updateAnnouncement } from './handlers-announcements';
import { createStaffMember, listStaff, registerNursery, removeStaffMember, setStaffActive } from './handlers-registration';
import { isAllowedCorsOrigin, parseJsonBody } from './input-security';
import { APP_VERSION } from './version';
import { exceptionPayload } from './exceptions';
import { listNotifications, markAllNotificationsRead, markNotificationRead } from './handlers-notifications';
import { GlobalRateLimiter } from './rate-limit';

interface RouteResult { status: number; body: any; }

const ok = (body: any): RouteResult => ({ status: 200, body });
const created = (body: any): RouteResult => ({ status: 201, body });

async function readJson(request: Request): Promise<Record<string, any>> {
  const text = await request.text();
  return parseJsonBody(text);
}

function cookieHeader(token: string): string {
  return `hadanaty_token=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${7 * 24 * 3600}; SameSite=Lax; Secure`;
}

// Best-effort in-memory login throttle per isolate (complements Cloudflare
// rate-limiting rules at the edge; isolates reset occasionally, so this is
// a second layer, not the only one).
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_TRACKED_LOGIN_IPS = 1000;
async function loginAllowed(env: Env, request: Request): Promise<boolean> {
  const ip = request.headers.get('CF-Connecting-IP') ?? request.headers.get('X-Forwarded-For') ?? 'unknown';
  if (env.GLOBAL_RATE_LIMITER) {
    const id = env.GLOBAL_RATE_LIMITER.idFromName(`login:${ip}`);
    const response = await env.GLOBAL_RATE_LIMITER.get(id).fetch('https://rate-limit.internal/check', {
      method: 'POST',
      body: JSON.stringify({ limit: 20, periodSeconds: 60 }),
    });
    if (!response.ok) return false;
    const decision = await response.json() as { success?: boolean };
    return decision.success === true;
  }
  if (env.LOGIN_RATE_LIMITER) {
    const decision = await env.LOGIN_RATE_LIMITER.limit({ key: `login:${ip}` });
    if (!decision.success) return false;
  }
  const now = Date.now();
  if (loginAttempts.size > MAX_TRACKED_LOGIN_IPS) {
    for (const [k, v] of loginAttempts) {
      if (v.resetAt < now) loginAttempts.delete(k);
    }
  }
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count++;
  return entry.count <= 20;
}

export { GlobalRateLimiter };

const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org",
  "connect-src 'self' https://api.open-meteo.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

function applySecurityHeaders(headers: Headers, requestUrl: string, isHtml = false): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', isHtml ? 'strict-origin-when-cross-origin' : 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  try {
    if (new URL(requestUrl).protocol === 'https:') {
      headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  } catch { /* ignore invalid URL */ }
  if (isHtml) {
    headers.set('Content-Security-Policy', HTML_CSP);
  }
}

function jsonResponse(result: RouteResult, request: Request, env?: Env): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  applySecurityHeaders(headers, request.url, false);
  const origin = request.headers.get('Origin');
  if (origin && isAllowedCorsOrigin(request.url, origin, env?.CORS_ALLOWED_ORIGINS)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    headers.set('Vary', 'Origin');
  }
  return new Response(JSON.stringify(result.body), { status: result.status, headers });
}

function publicJsonResponse(result: RouteResult, request: Request, env?: Env, browserSeconds = 300, edgeSeconds = 900): Response {
  const response = jsonResponse(result, request, env);
  response.headers.set('Cache-Control', `public, max-age=${browserSeconds}, s-maxage=${edgeSeconds}, stale-while-revalidate=60`);
  return response;
}

async function assetResponse(env: Env, request: Request): Promise<Response> {
  if (!env.ASSETS) return new Response('Asset service unavailable', { status: 503 });
  const response = await env.ASSETS.fetch(request);
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  const pathname = new URL(request.url).pathname;
  const contentType = headers.get('Content-Type') ?? '';
  const isHtml = pathname === '/' || pathname.endsWith('.html') || contentType.includes('text/html');
  applySecurityHeaders(headers, request.url, isHtml);
  if (pathname === '/' || pathname.endsWith('.html')) {
    headers.set('Cache-Control', 'no-cache, must-revalidate');
  } else if (pathname.startsWith('/boot/')) {
    headers.set('Cache-Control', 'public, max-age=86400, s-maxage=604800');
  } else if (/\.[a-f0-9]{8,}\./i.test(pathname)) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function route(env: Env, request: Request, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Public plans (pricing page / registration form). No secrets inside.
  if (path === '/api/public/plans' && method === 'GET') {
    return publicJsonResponse(ok(await listPlans(env)), request, env);
  }
  // Public trial registration: creates nursery + admin + trial, returns a
  // ready login session so the new admin lands straight in the dashboard.
  if (path === '/api/auth/register' && method === 'POST') {
    if (!(await loginAllowed(env, request))) throw AppException.rateLimited('محاولات كثيرة. حاول مرة أخرى بعد قليل');
    const body = await readJson(request);
    const session = await registerNursery(env, body);
    const res = jsonResponse(created({ token: session.token, user: session.user, trialEndsAt: session.trialEndsAt }), request, env);
    res.headers.set('Set-Cookie', cookieHeader(session.token));
    return res;
  }

  // SPA: any non-API GET is a frontend route (or a static asset). Let the
  // assets binding serve it; with not_found_handling=SPA it returns index.html.
  if (!path.startsWith('/api/') && path !== '/api' && method === 'GET' && env.ASSETS) {
    return assetResponse(env, request);
  }

  if (method === 'OPTIONS') {
    const headers = new Headers({
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin',
    });
    applySecurityHeaders(headers, request.url, false);
    const origin = request.headers.get('Origin');
    if (origin && isAllowedCorsOrigin(request.url, origin, env.CORS_ALLOWED_ORIGINS)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Credentials', 'true');
    }
    return new Response(null, { status: 204, headers });
  }

  if (path === '/api/health' && method === 'GET') {
    return jsonResponse(ok({ status: 'ok', product: 'حضانتي (Hadanaty)', version: APP_VERSION, runtime: 'Cloudflare Workers + D1' }), request, env);
  }

  // ---- Auth (no nursery role) ----
  if (path === '/api/auth/login' && method === 'POST') {
    if (!(await loginAllowed(env, request))) throw AppException.rateLimited('محاولات دخول كثيرة. حاول مرة أخرى بعد قليل');
    const body = await readJson(request);
    const session = await login(env, body);
    const res = jsonResponse(ok({ token: session.token, user: session.user }), request, env);
    res.headers.set('Set-Cookie', cookieHeader(session.token));
    return res;
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    const res = jsonResponse(ok({ success: true }), request, env);
    res.headers.set('Set-Cookie', 'hadanaty_token=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax; Secure');
    return res;
  }

  const needsAuth =
    path.startsWith('/api/auth/') ||
    path.startsWith('/api/notifications') ||
    path.startsWith('/api/platform/') ||
    path.startsWith('/api/nurseries/');
  if (!needsAuth) throw AppException.notFound('المسار غير متاح');

  const user: AuthUser = await loadCurrentUser(env, request);
  const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readJson(request) : {};
  const seg = path.split('/').filter(Boolean); // ['api', ...]

  if (seg[1] === 'notifications') {
    if (seg[2] === 'read-all' && method === 'POST') return jsonResponse(ok(await markAllNotificationsRead(env, user)), request, env);
    const readMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
    if (readMatch && method === 'PATCH') return jsonResponse(ok(await markNotificationRead(env, user, decodeURIComponent(readMatch[1]))), request, env);
    if (!seg[2] && method === 'GET') return jsonResponse(ok(await listNotifications(env, user, url.searchParams.get('limit'))), request, env);
    throw AppException.notFound('المسار غير متاح');
  }

  // ---- Auth session ----
  if (seg[1] === 'auth' && seg[2] === 'me' && method === 'GET') return jsonResponse(ok(await me(env, user)), request, env);
  if (seg[1] === 'auth' && seg[2] === 'switch-membership' && method === 'POST') {
    const session = await switchMembership(env, user, body);
    const res = jsonResponse(ok({ token: session.token, activeMembership: session.activeMembership }), request, env);
    res.headers.set('Set-Cookie', cookieHeader(session.token));
    return res;
  }

  // ---- Platform owner (DB flag, never token claim) ----
  if (seg[1] === 'platform') {
    requirePlatformOwner(user);
    const sub = seg[2];
    if (sub === 'stats' && method === 'GET') return jsonResponse(ok(await getStats(env)), request);
    if (sub === 'nurseries' && method === 'GET') return jsonResponse(ok(await listNurseries(env)), request);
    if (sub === 'nurseries' && method === 'POST') return jsonResponse(created(await createNursery(env, user, body)), request);
    if (sub === 'nurseries' && seg[3] && method === 'PATCH') return jsonResponse(ok(await updateNursery(env, user, seg[3], body)), request);
    if (sub === 'plans' && method === 'GET') return jsonResponse(ok(await listPlans(env)), request);
    if (sub === 'subscription-payments' && method === 'POST') return jsonResponse(created(await recordSubscriptionPayment(env, user, body)), request);
    if (sub === 'audit-logs' && method === 'GET') return jsonResponse(ok(await listAuditLogs(env)), request);
    throw AppException.notFound('المسار غير متاح');
  }

  // ---- Nursery routes ----
  if (seg[1] === 'nurseries' && seg[2]) {
    const nurseryId = decodeURIComponent(seg[2]);
    const rest = seg.slice(3).join('/');
    const withRoles = async (roles: string[]) => nurseryContext(env, user, nurseryId, roles);

    // Dashboard / details / settings
    if (rest === 'dashboard' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await getDashboard(env, ctx.nurseryId)), request); }
    if (rest === 'details' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher', 'parent']); return jsonResponse(ok(await getDetails(env, ctx)), request); }
    if (rest === 'settings' && method === 'GET') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await getNurserySettings(env, ctx.nurseryId)), request); }
    if (rest === 'settings' && method === 'PATCH') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await updateSettings(env, ctx, body)), request); }
    if (rest === 'staff' && method === 'GET') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await listStaff(env, ctx)), request); }
    if (rest === 'staff' && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await createStaffMember(env, ctx, body)), request); }
    const staffMatch = rest.match(/^staff\/([^/]+)$/);
    if (staffMatch && method === 'PATCH') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await setStaffActive(env, ctx, decodeURIComponent(staffMatch[1]), body)), request); }
    if (staffMatch && method === 'DELETE') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await removeStaffMember(env, ctx, decodeURIComponent(staffMatch[1]))), request); }

    // Children
    if (rest === 'children' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher', 'parent']); return jsonResponse(ok(await listChildren(env, ctx, url.searchParams.get('classroomId'), url.searchParams.get('status'))), request); }
    if (rest === 'children' && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await createChild(env, ctx, body, request.headers.get('Idempotency-Key'))), request); }
    const childMatch = rest.match(/^children\/([^/]+)$/);
    if (childMatch && method === 'GET') { const ctx = await withRoles(['admin', 'teacher', 'parent']); return jsonResponse(ok(await getChild(env, ctx, decodeURIComponent(childMatch[1]))), request); }
    if (childMatch && method === 'PATCH') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await updateChild(env, ctx, decodeURIComponent(childMatch[1]), body)), request); }
    const pickupMatch = rest.match(/^children\/([^/]+)\/pickups$/);
    if (pickupMatch && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await addPickup(env, ctx, decodeURIComponent(pickupMatch[1]), body)), request); }
    const parentLinkMatch = rest.match(/^children\/([^/]+)\/parents$/);
    if (parentLinkMatch && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await linkParent(env, ctx, decodeURIComponent(parentLinkMatch[1]), body)), request); }

    // Classrooms
    if (rest === 'classrooms' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher', 'parent']); return jsonResponse(ok(await listClassrooms(env, ctx)), request); }
    if (rest === 'classrooms' && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await createClassroom(env, ctx, body, request.headers.get('Idempotency-Key'))), request); }
    const classroomMatch = rest.match(/^classrooms\/([^/]+)$/);
    if (classroomMatch && method === 'PATCH') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await updateClassroom(env, ctx, decodeURIComponent(classroomMatch[1]), body)), request); }
    if (classroomMatch && method === 'DELETE') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await deleteClassroom(env, ctx, decodeURIComponent(classroomMatch[1]))), request); }
    const assignMatch = rest.match(/^classrooms\/([^/]+)\/teachers$/);
    if (assignMatch && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await assignTeacher(env, ctx, decodeURIComponent(assignMatch[1]), body)), request); }
    const removeMatch = rest.match(/^classrooms\/([^/]+)\/teachers\/([^/]+)$/);
    if (removeMatch && method === 'DELETE') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await removeTeacher(env, ctx, decodeURIComponent(removeMatch[1]), decodeURIComponent(removeMatch[2]))), request); }

    // Attendance
    if (rest === 'attendance' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await listAttendance(env, ctx, url.searchParams.get('date'), url.searchParams.get('classroomId'))), request); }
    if (rest === 'attendance/check-in' && method === 'POST') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(created(await checkIn(env, ctx, body)), request); }
    if (rest === 'attendance/check-out' && method === 'POST') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await checkOut(env, ctx, body)), request); }
    if (rest === 'attendance/mark-absent' && method === 'POST') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await markAbsent(env, ctx, body)), request); }

    // Reports
    if (rest === 'reports' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await listReports(env, ctx, url.searchParams.get('date'), url.searchParams.get('classroomId'))), request); }
    if (rest === 'reports' && method === 'POST') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(created(await upsertReport(env, ctx, body)), request); }
    if (rest === 'reports/batch-shared-activity' && method === 'POST') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await batchSharedActivity(env, ctx, body)), request); }
    const reportMatch = rest.match(/^reports\/([^/]+)$/);
    if (reportMatch && method === 'DELETE') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await archiveReport(env, ctx, decodeURIComponent(reportMatch[1]))), request); }
    const timelineMatch = rest.match(/^parent\/child\/([^/]+)\/timeline$/);
    if (timelineMatch && method === 'GET') { const ctx = await withRoles(['parent', 'admin']); return jsonResponse(ok(await parentTimeline(env, ctx, decodeURIComponent(timelineMatch[1]))), request); }

    // Billing
    if (rest === 'invoices' && method === 'GET') { const ctx = await withRoles(['admin', 'parent']); return jsonResponse(ok(await listInvoices(env, ctx, url.searchParams.get('childId'))), request); }
    if (rest === 'invoices' && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await createInvoice(env, ctx, body)), request); }
    const invoiceMatch = rest.match(/^invoices\/([^/]+)$/);
    if (invoiceMatch && method === 'PATCH') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await updateInvoice(env, ctx, decodeURIComponent(invoiceMatch[1]), body)), request); }
    const invoiceCancelMatch = rest.match(/^invoices\/([^/]+)\/cancel$/);
    if (invoiceCancelMatch && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await cancelInvoice(env, ctx, decodeURIComponent(invoiceCancelMatch[1]), body)), request); }
    if (rest === 'payments' && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await recordPayment(env, ctx, body)), request); }
    const reversalMatch = rest.match(/^payments\/([^/]+)\/reversal$/);
    if (reversalMatch && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await reversePayment(env, ctx, decodeURIComponent(reversalMatch[1]), body)), request); }
    const receiptMatch = rest.match(/^receipts\/([^/]+)$/);
    if (receiptMatch && method === 'GET') { const ctx = await withRoles(['admin', 'parent']); return jsonResponse(ok(await getReceipt(env, ctx, decodeURIComponent(receiptMatch[1]))), request); }

    // Announcements
    if (rest === 'announcements' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher', 'parent']); return jsonResponse(ok(await listAnnouncements(env, ctx)), request); }
    if (rest === 'announcements' && method === 'POST') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(created(await createAnnouncement(env, ctx, body)), request); }
    const announcementMatch = rest.match(/^announcements\/([^/]+)$/);
    if (announcementMatch && method === 'PATCH') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await updateAnnouncement(env, ctx, decodeURIComponent(announcementMatch[1]), body)), request); }
    if (announcementMatch && method === 'DELETE') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await deleteAnnouncement(env, ctx, decodeURIComponent(announcementMatch[1]))), request); }
    const readMatch = rest.match(/^announcements\/([^/]+)\/read$/);
    if (readMatch && method === 'POST') { const ctx = await withRoles(['admin', 'teacher', 'parent']); return jsonResponse(ok(await markAnnouncementRead(env, ctx, decodeURIComponent(readMatch[1]))), request); }

    // Parent requests
    if (rest === 'absence-notices' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher', 'parent']); return jsonResponse(ok(await listAbsenceNotices(env, ctx)), request); }
    if (rest === 'absence-notices' && method === 'POST') { const ctx = await withRoles(['parent']); return jsonResponse(created(await submitAbsenceNotice(env, ctx, body)), request); }
    const ackMatch = rest.match(/^absence-notices\/([^/]+)\/acknowledge$/);
    if (ackMatch && method === 'PATCH') { const ctx = await withRoles(['admin', 'teacher']); return jsonResponse(ok(await acknowledgeAbsence(env, ctx, decodeURIComponent(ackMatch[1]))), request); }
    if (rest === 'contact-change-requests' && method === 'GET') { const ctx = await withRoles(['admin', 'parent']); return jsonResponse(ok(await listContactChangeRequests(env, ctx)), request); }
    if (rest === 'contact-change-requests' && method === 'POST') { const ctx = await withRoles(['parent']); return jsonResponse(created(await submitContactChange(env, ctx, body)), request); }
    const reviewMatch = rest.match(/^contact-change-requests\/([^/]+)\/review$/);
    if (reviewMatch && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(ok(await reviewContactChange(env, ctx, decodeURIComponent(reviewMatch[1]), body)), request); }

    // Tracking
    if (rest === 'trips' && method === 'GET') { const ctx = await withRoles(['admin', 'teacher', 'driver']); return jsonResponse(ok(await listTrips(env, ctx.nurseryId)), request); }
    if (rest === 'trips' && method === 'POST') { const ctx = await withRoles(['admin']); return jsonResponse(created(await createTrip(env, ctx, body)), request); }
    const tripAction = rest.match(/^trips\/([^/]+)\/(start|arrive|positions)$/);
    if (tripAction && method === 'POST') {
      const ctx = await withRoles(['admin', 'driver', 'teacher']);
      const tripId = decodeURIComponent(tripAction[1]);
      if (tripAction[2] === 'start') return jsonResponse(ok(await startTrip(env, ctx, tripId)), request);
      if (tripAction[2] === 'arrive') return jsonResponse(ok(await arriveTrip(env, ctx, tripId)), request);
      return jsonResponse(ok(await addPosition(env, ctx, tripId, body)), request);
    }
    const tripMatch = rest.match(/^trips\/([^/]+)$/);
    if (tripMatch && method === 'GET') { const ctx = await withRoles(['admin', 'driver', 'teacher']); return jsonResponse(ok(await getTripDetail(env, ctx, decodeURIComponent(tripMatch[1]))), request); }
    if (rest === 'parent/trips' && method === 'GET') { const ctx = await withRoles(['parent']); return jsonResponse(ok(await parentTrips(env, ctx, url.searchParams.get('childId'))), request); }
  }

  throw AppException.notFound('المسار غير متاح');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const requestId = request.headers.get('CF-Ray') ?? crypto.randomUUID();
    try {
      if (url.pathname.startsWith('/api/') && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
        const res = jsonResponse(
          { status: 500, body: { error: 'Jwt:Secret is not configured. Set the JWT_SECRET secret (32+ chars).', code: 'CONFIGURATION_ERROR', requestId } },
          request,
          env,
        );
        res.headers.set('X-Request-Id', requestId);
        return res;
      }
      // Public GET endpoints and static assets must not create the owner.
      // API paths still bootstrap the owner on first request (login etc.).
      if (url.pathname === '/api/public/plans' || (!url.pathname.startsWith('/api/') && request.method === 'GET')) {
        const response = await route(env, request, url);
        response.headers.set('X-Request-Id', requestId);
        return response;
      }
      await ensurePlatformOwner(env);
      const res = await route(env, request, url);
      res.headers.set('X-Request-Id', requestId);
      return res;
    } catch (e) {
      if (e instanceof AppException) {
        const res = jsonResponse({ status: e.status, body: exceptionPayload(e, requestId) }, request, env);
        res.headers.set('X-Request-Id', requestId);
        return res;
      }
      console.error('Unhandled error', url.pathname, e);
      // SPA fallback: non-API GETs go to the frontend assets.
      if (!url.pathname.startsWith('/api/') && request.method === 'GET' && env.ASSETS) {
        return assetResponse(env, new Request(new URL('/', url.origin), request));
      }
      const res = jsonResponse({ status: 500, body: { error: 'حدث خطأ غير متوقع في الخادم', code: 'INTERNAL_ERROR', requestId } }, request, env);
      res.headers.set('X-Request-Id', requestId);
      return res;
    }
  },
};
