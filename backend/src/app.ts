import { Hono } from 'hono';
import { cors } from 'hono/cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

import usersRouter from './routes/users.ts';
import employeesRouter from './routes/employees.ts';
import leavesRouter from './routes/leaves.ts';
import overtimeRouter from './routes/overtime.ts';
import schedulesRouter from './routes/schedules.ts';
import settingsRouter from './routes/settings.ts';
import rbacRouter from './routes/rbac.ts';
import timesheetsRouter from './routes/timesheets.ts';
import webhooksRouter from './routes/webhooks.ts';
import quotesRouter from './routes/quotes.ts';
import dashboardRouter from './routes/dashboard.ts';
import timeRouter from './routes/time.ts';
import documentsRouter from './routes/documents.ts';
import onboardingRouter from './routes/onboarding.ts';
import teamsRouter from './routes/teams.ts';
import { prisma } from './db.ts';
import { auditLog } from './middleware/auth.ts';

/**
 * The Hono app shared by both runtimes. Entry points:
 *   - index.ts  – Bun server (local dev, Docker), also serves the built frontend
 *   - worker.ts – Cloudflare Worker (frontend served by Workers Static Assets)
 */

export interface JWTPayload {
  userId: number;
  email: string;
  role: string;
}

export const app = new Hono();

// The managed Postgres pooler occasionally drops an idle socket. A retry turns
// that into a brief blip instead of a failed sign-in.
const TRANSIENT_DB_ERROR =
  /ECONNRESET|Connection terminated|Connection closed|Can't reach database server|P1001|P1017/i;

async function withDbRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: any;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;
      const transient =
        error?.code === 'ECONNRESET' || TRANSIENT_DB_ERROR.test(String(error?.message ?? ''));
      if (!transient || attempt === attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
  throw lastError;
}

// CORS for local development (frontend on different port)
app.use('/api/*', cors());

app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

app.get('/api/auth/me', async (c) => {
  const token = c.req.header('authorization')?.replace('Bearer ', '');
  if (!token) return c.json({ error: 'No token provided' }, 401);

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key') as JWTPayload;

    // The token alone is not enough: a session must still exist (password
    // resets and self-service changes delete sessions).
    const session = await withDbRetry(() =>
      prisma.session.findFirst({
        where: {
          token,
          userId: decoded.userId,
          expiresAt: { gt: new Date() },
        },
      }),
    );
    if (!session) return c.json({ error: 'Invalid or expired session' }, 401);

    const user = await withDbRetry(() =>
      prisma.user.findUnique({
        where: { id: decoded.userId },
        include: { employee: true },
      }),
    );

    if (!user) return c.json({ error: 'User not found' }, 404);

    return c.json({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      employee: user.employee,
    });
  } catch (error) {
    return c.json({ error: 'Invalid token' }, 401);
  }
});

app.post('/api/auth/login', async (c) => {
  const { email, password } = await c.req.json();

  const user = await withDbRetry(() =>
    prisma.user.findUnique({
      where: { email },
      include: { employee: true },
    }),
  );

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return c.json({ error: 'Invalid credentials' }, 401);
  }

  const token = jwt.sign(
    { userId: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET || 'your-secret-key',
    { expiresIn: '24h' }
  );

  // Upsert keyed on the token so a retried request can't duplicate the session.
  await withDbRetry(() =>
    prisma.session.upsert({
      where: { token },
      create: {
        userId: user.id,
        token,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
      update: {},
    }),
  );

  return c.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      employee: user.employee,
    },
  });
});

app.post('/api/auth/logout', async (c) => {
  const token = c.req.header('authorization')?.replace('Bearer ', '');
  if (token) {
    await prisma.session.deleteMany({ where: { token } });
  }
  return c.json({ message: 'Logged out successfully' });
});

/**
 * Self-service password change. Used for the one-time change required at the
 * first sign-in and after an admin resets the password.
 */
app.post('/api/auth/change-password', async (c) => {
  const token = c.req.header('authorization')?.replace('Bearer ', '');
  if (!token) return c.json({ error: 'No token provided' }, 401);

  const session = await withDbRetry(() =>
    prisma.session.findFirst({
      where: { token, expiresAt: { gt: new Date() } },
    }),
  );
  if (!session) return c.json({ error: 'Invalid or expired session' }, 401);

  const { currentPassword, newPassword } = await c.req.json();
  const next = String(newPassword ?? '');

  if (next.length < 6) {
    return c.json({ error: 'New password must be at least 6 characters' }, 400);
  }

  const user = await withDbRetry(() => prisma.user.findUnique({ where: { id: session.userId } }));
  if (!user) return c.json({ error: 'User not found' }, 404);

  const matches = currentPassword
    ? await bcrypt.compare(String(currentPassword), user.passwordHash)
    : false;
  if (!matches) return c.json({ error: 'Current password is incorrect' }, 400);

  const passwordHash = await bcrypt.hash(next, 10);
  await withDbRetry(() =>
    prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
      },
    }),
  );

  // Keep the session that made the change, sign the account out everywhere else.
  await withDbRetry(() =>
    prisma.session.deleteMany({ where: { userId: user.id, token: { not: token } } }),
  );

  await auditLog(user.id, 'UPDATE', 'user', user.id, null, { passwordChanged: true });

  return c.json({ message: 'Password updated' });
});

app.route('/api/users', usersRouter);
app.route('/api/employees', employeesRouter);
app.route('/api/leaves', leavesRouter);
app.route('/api/overtime', overtimeRouter);
app.route('/api/schedules', schedulesRouter);
app.route('/api/settings', settingsRouter);
app.route('/api/rbac', rbacRouter);
app.route('/api/timesheets', timesheetsRouter);
app.route('/api/webhooks', webhooksRouter);
app.route('/api/quotes', quotesRouter);
app.route('/api/dashboard', dashboardRouter);
app.route('/api/time', timeRouter);
app.route('/api', documentsRouter);
app.route('/api', onboardingRouter);
app.route('/api/teams', teamsRouter);

export default app;
