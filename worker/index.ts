import { readRequest, runChain, ResponseShim, Router } from './express-lite';
import { setD1 } from '../server/db/database';

import { authRouter } from '../server/modules/identity/authRoutes';
import { platformRouter } from '../server/modules/platform/platformRoutes';
import { nurseryRouter } from '../server/modules/nurseries/nurseryRoutes';
import { classroomRouter } from '../server/modules/classrooms/classroomRoutes';
import { childrenRouter } from '../server/modules/children/childrenRoutes';
import { attendanceRouter } from '../server/modules/attendance/attendanceRoutes';
import { reportRouter } from '../server/modules/reports/reportRoutes';
import { billingRouter } from '../server/modules/billing/billingRoutes';
import { announcementRouter } from '../server/modules/announcements/announcementRoutes';
import { parentRequestRouter } from '../server/modules/parentRequests/parentRequestRoutes';
import { trackingRouter } from '../server/modules/tracking/trackingRoutes';

interface Env {
  DB: any;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

// Same mounting as server.ts: several routers share the /api/nurseries prefix,
// so they are tried in order until one matches the method and path.
const mounts: Array<{ base: string; router: Router }> = [
  { base: '/api/auth', router: authRouter },
  { base: '/api/platform', router: platformRouter },
  { base: '/api/nurseries', router: nurseryRouter },
  { base: '/api/nurseries', router: classroomRouter },
  { base: '/api/nurseries', router: childrenRouter },
  { base: '/api/nurseries', router: attendanceRouter },
  { base: '/api/nurseries', router: reportRouter },
  { base: '/api/nurseries', router: billingRouter },
  { base: '/api/nurseries', router: announcementRouter },
  { base: '/api/nurseries', router: parentRequestRouter },
  { base: '/api/nurseries', router: trackingRouter },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    if (url.pathname === '/api/health') {
      return json({ status: 'ok', product: 'حضانتي (Hadanaty)', version: '1.0.0-mvp' });
    }

    setD1(env.DB);

    const incoming = await readRequest(request);
    for (const mount of mounts) {
      if (incoming.path !== mount.base && !incoming.path.startsWith(mount.base + '/')) continue;
      const rest = incoming.path.slice(mount.base.length) || '/';
      const match = mount.router.match(incoming.method, rest);
      if (!match) continue;

      const res = new ResponseShim();
      const req = { ...incoming, params: match.params };
      try {
        await runChain(match.handlers, req, res);
      } catch (err) {
        console.error('[route]', incoming.method, incoming.path, err);
        if (!res.done) return json({ error: 'حدث خطأ غير متوقع' }, 500);
      }
      if (res.done) return res.toResponse();
      return json({ error: 'لا يوجد رد من الخدمة' }, 500);
    }

    return json({ error: 'Not found' }, 404);
  },
};
