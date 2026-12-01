import { Hono } from 'hono';
import { authMiddleware, requireRole, auditLog } from '../middleware/auth.ts';
import { prisma } from '../db.ts';
import { checkIn, checkOut, getToday, closeUnclosed } from '../services/timeService.ts';

/**
 * Self-service time clock. Any authenticated user with an employee profile can
 * read today's state and check in/out; closing stale days is for managers.
 */
const timeRouter = new Hono();
timeRouter.use('/*', authMiddleware);

async function currentEmployee(c: any) {
  return prisma.employee.findUnique({ where: { userId: c.user.userId } });
}

timeRouter.get('/today', async (c) => {
  const employee = await currentEmployee(c);
  if (!employee) return c.json({ error: 'No employee profile found' }, 400);
  return c.json(await getToday(employee.id));
});

timeRouter.post('/check-in', async (c) => {
  const employee = await currentEmployee(c);
  if (!employee) return c.json({ error: 'No employee profile found' }, 400);

  const summary = await checkIn(employee.id, 'WEB');
  await auditLog(c.user!.userId, summary.id ? 'UPDATE' : 'CREATE', 'time_log', summary.id, null, summary);
  return c.json(summary);
});

timeRouter.post('/check-out', async (c) => {
  const employee = await currentEmployee(c);
  if (!employee) return c.json({ error: 'No employee profile found' }, 400);

  const summary = await checkOut(employee.id, 'WEB');
  await auditLog(c.user!.userId, 'UPDATE', 'time_log', summary.id, null, summary);
  return c.json(summary);
});

timeRouter.post('/close-unclosed', requireRole('ADMIN', 'MANAGER'), async (c) => {
  const closed = await closeUnclosed();
  await auditLog(c.user!.userId, 'UPDATE', 'time_log', null, null, { closed });
  return c.json({ closed });
});

export default timeRouter;
