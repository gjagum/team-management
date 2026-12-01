import { prisma } from '../db.ts';
import { checkIn, checkOut } from './timeService.ts';

/**
 * Shared handler for a Slack `message` event (used by both the HTTP Events API
 * webhook and the Socket Mode client). Timekeeping rules live in the
 * time service so Slack and the web app behave identically.
 */
export async function handleSlackEvent(event: any): Promise<void> {
  if (!event || event.type !== 'message' || event.bot_id || !event.text) return;

  const text = String(event.text).toLowerCase().trim();
  const slackId = event.user;

  const employee = await prisma.employee.findUnique({
    where: { slackId },
    include: { user: true },
  });

  if (!employee) {
    // Silence failure if user not found
    console.log(`[SLACK] no employee linked to slackId=${slackId} — ignoring message`);
    return;
  }

  const isCheckIn = text.includes('checkin');
  const isCheckOut = text.includes('checkout');

  if (isCheckIn) {
    const summary = await checkIn(employee.id, 'SLACK');
    if (!summary.alreadyRecorded) {
      console.log(`[SLACK] ${employee.user.fullName} clocked in at ${summary.clockIn}`);
    }
  } else if (isCheckOut) {
    const summary = await checkOut(employee.id, 'SLACK');
    console.log(`[SLACK] ${employee.user.fullName} clocked out at ${summary.clockOut}`);
  }
}

export interface SlashReply {
  text: string;
  /** true = post in the channel; false = only the invoking user sees it */
  inChannel: boolean;
}

/** Slack date token: renders in each viewer's own timezone. */
function slackTime(d: Date): string {
  return `<!date^${Math.floor(d.getTime() / 1000)}^{time}|${d.toISOString().slice(11, 16)} UTC>`;
}

/**
 * Handle Slack slash commands (/checkin, /checkout), over HTTP or Socket Mode.
 * Successful check-ins/outs are posted in the channel; errors are private.
 */
export async function handleSlackSlashCommand(payload: any): Promise<SlashReply> {
  const slackId = payload?.user_id;
  const command = String(payload?.command || '').toLowerCase().trim();
  const privately = (text: string): SlashReply => ({ text, inChannel: false });

  const employee = await prisma.employee.findUnique({
    where: { slackId },
    include: { user: true },
  });

  if (!employee) {
    return privately(
      ":warning: Your Slack account isn't linked to an employee profile yet. Ask an admin to add your Slack ID in Team Management.",
    );
  }

  if (command === '/checkin') {
    const summary = await checkIn(employee.id, 'SLACK');
    if (summary.alreadyRecorded && summary.clockIn) {
      return privately(`You already checked in today at ${slackTime(new Date(summary.clockIn))}.`);
    }
    console.log(`[SLACK] ${employee.user.fullName} checked in at ${summary.clockIn}`);
    return { text: `Hi <@${slackId}>, have a great day!`, inChannel: true };
  }

  if (command === '/checkout') {
    const summary = await checkOut(employee.id, 'SLACK');
    console.log(`[SLACK] ${employee.user.fullName} checked out at ${summary.clockOut}`);
    return { text: `:house: <@${slackId}>, thank you for today.`, inChannel: true };
  }

  return privately(`Unknown command: ${command}`);
}
