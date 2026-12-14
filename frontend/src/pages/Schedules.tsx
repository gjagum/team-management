import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useSettings } from '../contexts/SettingsContext';

interface Schedule {
  id: number;
  employeeId: number;
  date: string;
  shiftType: 'MORNING' | 'AFTERNOON' | 'NIGHT' | 'CUSTOM';
  startTime: string;
  endTime: string;
  breakMinutes: number;
  notes: string | null;
}

interface Employee {
  id: number;
  userId: number;
  employeeCode: string;
  user: { id: number; fullName: string };
  team?: { id: number; name: string } | null;
}

const SHIFT_PRESETS: Record<string, { start: string; end: string; label: string }> = {
  MORNING: { start: '06:00', end: '14:00', label: 'Morning' },
  AFTERNOON: { start: '14:00', end: '22:00', label: 'Afternoon' },
  NIGHT: { start: '22:00', end: '06:00', label: 'Night' },
  CUSTOM: { start: '09:00', end: '17:00', label: 'Custom' },
};

const SHIFT_OPTIONS = ['MORNING', 'AFTERNOON', 'NIGHT', 'CUSTOM'] as const;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Monday-first order used by the custom work-week / days-off ranges.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEK_LABELS: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  0: 'Sun',
};

/** Inclusive range in Monday-first week order, wrapping at Sunday. */
function daysInRange(from: number, to: number): number[] {
  const start = WEEK_ORDER.indexOf(from);
  const end = WEEK_ORDER.indexOf(to);
  if (start === -1 || end === -1) return [];
  const days: number[] = [];
  for (let i = start, guard = 0; guard < 7; i = (i + 1) % 7, guard++) {
    days.push(WEEK_ORDER[i]);
    if (i === end) break;
  }
  return days;
}

// Colour language for shifts: Morning orange, Afternoon yellow, Night green, Custom blue.
const SHIFT_STYLES: Record<string, string> = {
  MORNING: 'bg-orange-50 border-orange-200 text-orange-700',
  AFTERNOON: 'bg-yellow-50 border-yellow-200 text-yellow-700',
  NIGHT: 'bg-green-50 border-green-200 text-green-700',
  CUSTOM: 'bg-blue-50 border-blue-200 text-blue-700',
};

const th = 'px-3 py-2 text-left text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] whitespace-nowrap';
const td = 'px-3 py-1 text-xs text-zinc-600 align-middle';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date as YYYY-MM-DD (not UTC). */
function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function datesBetween(startKey: string, endKey: string): Date[] {
  if (!startKey || !endKey) return [];
  const start = new Date(`${startKey}T00:00:00`);
  const end = new Date(`${endKey}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const dates: Date[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    dates.push(new Date(d));
  }
  return dates;
}

function parseHeaderDate(value: string): string | null {
  const v = value.trim();
  const us = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${pad(Number(us[1]))}-${pad(Number(us[2]))}`;
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return iso ? v : null;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** Month calendar used for the Employee view; columns start on the
 * Admin-configured work week start day (Settings → Schedule & Shifts). */
function EmployeeScheduleCalendar({
  monthDate,
  schedules,
  offSet,
  weekStart,
  onPrev,
  onNext,
}: {
  monthDate: Date;
  schedules: Schedule[];
  offSet: Set<number>;
  weekStart: number;
  onPrev: () => void;
  onNext: () => void;
}) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const offset = (firstOfMonth.getDay() - weekStart + 7) % 7;
  const dayLabels = Array.from({ length: 7 }, (_, i) => DAY_NAMES[(weekStart + i) % 7]);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rows = Math.max(5, Math.ceil((offset + daysInMonth) / 7));
  const cells = Array.from(
    { length: rows * 7 },
    (_, i) => new Date(year, month, 1 - offset + i),
  );
  const todayKey = formatDateKey(new Date());
  const monthLabel = monthDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div className="p-4">
      <div className="flex items-center justify-between px-1 pb-3">
        <button type="button" onClick={onPrev} className="p-2 hover:bg-zinc-100 rounded-lg transition-colors">
          <span className="material-symbols-outlined text-zinc-600">chevron_left</span>
        </button>
        <h2 className="text-lg font-black text-on-surface tracking-tight">{monthLabel}</h2>
        <button type="button" onClick={onNext} className="p-2 hover:bg-zinc-100 rounded-lg transition-colors">
          <span className="material-symbols-outlined text-zinc-600">chevron_right</span>
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {dayLabels.map((day) => (
          <div
            key={day}
            className="py-1 text-center text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em]"
          >
            {day}
          </div>
        ))}

        {cells.map((date) => {
          const key = formatDateKey(date);
          const inMonth = date.getMonth() === month;
          const schedule = schedules.find((entry) => entry.date.startsWith(key));
          const isOff = offSet.has(date.getDay());
          const isToday = key === todayKey;

          return (
            <div
              key={key}
              className={`min-h-[74px] rounded-lg border p-2 ${
                inMonth ? 'bg-white border-zinc-200' : 'bg-zinc-50/60 border-zinc-100'
              } ${isOff && inMonth ? 'bg-zinc-50' : ''} ${
                isToday ? 'ring-2 ring-primary/30 border-primary/30' : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-[11px] font-bold ${
                    inMonth ? 'text-zinc-700' : 'text-zinc-300'
                  }`}
                >
                  {date.getDate()}
                </span>
                {isToday && (
                  <span className="text-[8px] font-black uppercase tracking-wider text-primary">Today</span>
                )}
              </div>

              <div className="mt-1.5">
                {schedule ? (
                  <span
                    className={`inline-block rounded-md border px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap ${
                      SHIFT_STYLES[schedule.shiftType] ?? ''
                    }`}
                    title={`${schedule.startTime}–${schedule.endTime}`}
                  >
                    {SHIFT_PRESETS[schedule.shiftType]?.label ?? schedule.shiftType}
                  </span>
                ) : inMonth && isOff ? (
                  <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-300">Off</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Schedules() {
  const { user } = useAuth();
  const { showNotification } = useNotification();
  const { settings: appSettings } = useSettings();

  const now = new Date();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [nameFilters, setNameFilters] = useState<number[]>([]);
  const [nameMenuOpen, setNameMenuOpen] = useState(false);
  const [startDate, setStartDate] = useState(() =>
    formatDateKey(new Date(now.getFullYear(), now.getMonth(), 1)),
  );
  const [endDate, setEndDate] = useState(() =>
    formatDateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  );

  // Bulk autofill for the filtered employees/date range
  const [autofillType, setAutofillType] = useState('');
  const [autofillStart, setAutofillStart] = useState('09:00');
  const [autofillEnd, setAutofillEnd] = useState('17:00');
  const [applying, setApplying] = useState(false);
  const [workFrom, setWorkFrom] = useState(1);
  const [workTo, setWorkTo] = useState(5);
  const [offFrom, setOffFrom] = useState(6);
  const [offTo, setOffTo] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);

  // Custom shift modal
  const [customCell, setCustomCell] = useState<{
    employeeId: number;
    date: string;
    schedule?: Schedule;
  } | null>(null);
  const [customForm, setCustomForm] = useState({ startTime: '09:00', endTime: '17:00', notes: '' });
  const [saving, setSaving] = useState(false);

  const isAdmin = user?.role === 'ADMIN';
  const isEmployee = user?.role === 'EMPLOYEE';
  const canEdit =
    user?.role === 'ADMIN' || user?.role === 'MANAGER' || user?.role === 'TEAM_LEADER';
  const todayKey = formatDateKey(new Date());

  const loadEmployees = useCallback(async () => {
    try {
      if (canEdit) {
        // Scoped by the API: everyone for admins, own team(s) for managers.
        const res = await api.get<Employee[]>('/schedules/employees');
        setEmployees(res.data);
      } else {
        const res = await api.get<Employee>('/employees/me').catch(() => null);
        setEmployees(res ? [res.data] : []);
      }
    } catch (error) {
      console.error('Failed to fetch employees:', error);
    }
  }, [canEdit]);

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<Schedule[]>(
        `/schedules?startDate=${startDate}&endDate=${endDate}`,
      );
      setSchedules(res.data);
    } catch (error) {
      console.error('Failed to fetch schedules:', error);
      showNotification('Failed to load schedule data', 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, showNotification]);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  useEffect(() => {
    loadSchedules();
  }, [loadSchedules]);

  const dates = useMemo(() => datesBetween(startDate, endDate), [startDate, endDate]);

  // Defaults for the custom ranges come from Settings → Schedule & Shifts.
  const workDaysValue = appSettings.find((s) => s.key === 'schedule.work_days')?.value ?? '1,2,3,4,5';
  const daysOffValue = appSettings.find((s) => s.key === 'schedule.days_off')?.value ?? '0,6';
  const weekStartRaw = parseInt(
    appSettings.find((s) => s.key === 'schedule.work_week_start')?.value ?? '1',
    10,
  );
  const weekStart =
    Number.isInteger(weekStartRaw) && weekStartRaw >= 0 && weekStartRaw <= 6 ? weekStartRaw : 1;

  useEffect(() => {
    const parse = (value: string) =>
      new Set(
        value
          .split(',')
          .map((part) => Number(part.trim()))
          .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
      );
    const work = WEEK_ORDER.filter((day) => parse(workDaysValue).has(day));
    if (work.length) {
      setWorkFrom(work[0]);
      setWorkTo(work[work.length - 1]);
    }
    const off = WEEK_ORDER.filter((day) => parse(daysOffValue).has(day));
    if (off.length) {
      setOffFrom(off[0]);
      setOffTo(off[off.length - 1]);
    }
  }, [workDaysValue, daysOffValue]);

  const customWorkDays = useMemo(() => daysInRange(workFrom, workTo), [workFrom, workTo]);
  const customDaysOff = useMemo(() => daysInRange(offFrom, offTo), [offFrom, offTo]);
  const offSet = useMemo(() => new Set(customDaysOff), [customDaysOff]);

  // Days off configured by Admin (Settings → Schedule & Shifts) drive the
  // grid tint, "Off" placeholders and the employee calendar for every role.
  // The Custom Days Off range above only narrows what Autofill applies.
  const settingsOffSet = useMemo(
    () =>
      new Set(
        daysOffValue
          .split(',')
          .map((part) => Number(part.trim()))
          .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
      ),
    [daysOffValue],
  );

  const workingDates = useMemo(
    () =>
      dates.filter(
        (date) => customWorkDays.includes(date.getDay()) && !offSet.has(date.getDay()),
      ),
    [dates, customWorkDays, offSet],
  );

  const employeeMonth = useMemo(() => {
    const parsed = new Date(`${startDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), 1);
    }
    return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
  }, [startDate]);

  const shiftMonth = (delta: number) => {
    const target = new Date(employeeMonth.getFullYear(), employeeMonth.getMonth() + delta, 1);
    setStartDate(formatDateKey(target));
    setEndDate(formatDateKey(new Date(target.getFullYear(), target.getMonth() + 1, 0)));
  };

  const teamOptions = useMemo(() => {
    const map = new Map<number, string>();
    employees.forEach((employee) => {
      if (employee.team) map.set(employee.team.id, employee.team.name);
    });
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [employees]);

  const hasUnassigned = useMemo(() => employees.some((e) => !e.team), [employees]);

  const teamScopedEmployees = useMemo(() => {
    return employees.filter((employee) => {
      if (teamFilter === 'NONE') return !employee.team;
      if (teamFilter === 'ALL') return true;
      return employee.team?.id === Number(teamFilter);
    });
  }, [employees, teamFilter]);

  const visibleEmployees = useMemo(
    () =>
      teamScopedEmployees.filter(
        (employee) => nameFilters.length === 0 || nameFilters.includes(employee.id),
      ),
    [teamScopedEmployees, nameFilters],
  );

  // Drop selections that no longer match the team filter.
  useEffect(() => {
    setNameFilters((prev) =>
      prev.filter((id) => teamScopedEmployees.some((employee) => employee.id === id)),
    );
  }, [teamScopedEmployees]);

  const toggleNameFilter = (id: number) => {
    setNameFilters((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id],
    );
  };

  const getScheduleForCell = (employeeId: number, date: string) =>
    schedules.find((s) => s.employeeId === employeeId && s.date.startsWith(date));

  const savePreset = async (
    employeeId: number,
    date: string,
    schedule: Schedule | undefined,
    type: 'MORNING' | 'AFTERNOON' | 'NIGHT',
  ) => {
    const preset = SHIFT_PRESETS[type];
    try {
      if (schedule) {
        await api.put(`/schedules/${schedule.id}`, {
          shiftType: type,
          startTime: preset.start,
          endTime: preset.end,
          breakMinutes: schedule.breakMinutes ?? 60,
          notes: schedule.notes ?? '',
        });
      } else {
        await api.post('/schedules', {
          employeeId,
          date,
          shiftType: type,
          startTime: preset.start,
          endTime: preset.end,
          breakMinutes: 60,
          notes: '',
        });
      }
      await loadSchedules();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to save shift', 'error');
    }
  };

  const clearShift = async (schedule: Schedule) => {
    try {
      await api.delete(`/schedules/${schedule.id}`);
      await loadSchedules();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to clear shift', 'error');
    }
  };

  const handleCellChange = (
    employeeId: number,
    date: string,
    schedule: Schedule | undefined,
    value: string,
  ) => {
    if (!value) {
      if (schedule) clearShift(schedule);
      return;
    }
    if (value === 'CUSTOM') {
      setCustomCell({ employeeId, date, schedule });
      setCustomForm({
        startTime: schedule?.startTime || SHIFT_PRESETS.CUSTOM.start,
        endTime: schedule?.endTime || SHIFT_PRESETS.CUSTOM.end,
        notes: schedule?.notes || '',
      });
      return;
    }
    savePreset(employeeId, date, schedule, value as 'MORNING' | 'AFTERNOON' | 'NIGHT');
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customCell) return;
    setSaving(true);
    try {
      const payload = {
        shiftType: 'CUSTOM',
        startTime: customForm.startTime,
        endTime: customForm.endTime,
        breakMinutes: customCell.schedule?.breakMinutes ?? 60,
        notes: customForm.notes,
      };
      if (customCell.schedule) {
        await api.put(`/schedules/${customCell.schedule.id}`, payload);
      } else {
        await api.post('/schedules', {
          employeeId: customCell.employeeId,
          date: customCell.date,
          ...payload,
        });
      }
      setCustomCell(null);
      await loadSchedules();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to save custom shift', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAutofill = async () => {
    if (!canEdit || !autofillType) return;
    if (visibleEmployees.length === 0 || workingDates.length === 0) return;

    const preset = SHIFT_PRESETS[autofillType];
    const startTime = autofillType === 'CUSTOM' ? autofillStart : preset.start;
    const endTime = autofillType === 'CUSTOM' ? autofillEnd : preset.end;
    const label = autofillType === 'CUSTOM' ? 'Custom Shift' : preset.label;

    if (
      !confirm(
        `Apply ${label} to ${visibleEmployees.length} employee(s) across ${workingDates.length} working day(s)?\n\nWorking-day shifts will be overwritten and existing rest-day shifts in the range will be cleared.`,
      )
    ) {
      return;
    }

    setApplying(true);
    try {
      const res = await api.post('/schedules/autofill', {
        employeeIds: visibleEmployees.map((employee) => employee.id),
        startDate,
        endDate,
        shiftType: autofillType,
        startTime,
        endTime,
        workDays: customWorkDays,
        daysOff: customDaysOff,
      });
      showNotification(
        `${label} applied — ${res.data.created} created, ${res.data.updated} updated, ${res.data.cleared} rest-day cleared`,
        'success',
      );
      setAutofillType('');
      await loadSchedules();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to autofill shifts', 'error');
    } finally {
      setApplying(false);
    }
  };

  const csvCell = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

  const shiftLabel = (schedule: Schedule) =>
    schedule.shiftType === 'CUSTOM'
      ? `Custom ${schedule.startTime}-${schedule.endTime}`
      : SHIFT_PRESETS[schedule.shiftType]?.label ?? schedule.shiftType;

  const handleExportCsv = () => {
    const header = [
      'Team',
      'Name',
      ...dates.map((d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`),
    ];
    const rows = visibleEmployees.map((employee) => [
      employee.team?.name ?? '',
      employee.user.fullName,
      ...dates.map((d) => {
        const schedule = getScheduleForCell(employee.id, formatDateKey(d));
        if (schedule) return shiftLabel(schedule);
        return settingsOffSet.has(d.getDay()) ? 'Off' : '';
      }),
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `schedules-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    setImporting(true);
    try {
      const table = parseCsv(await file.text());
      if (table.length < 2) {
        alert('That CSV has no data rows.');
        return;
      }

      const header = table[0].map((h) => h.trim());
      const nameIdx = header.findIndex((h) =>
        ['name', 'employee', 'employee name'].includes(h.toLowerCase()),
      );
      const teamIdx = header.findIndex((h) => h.toLowerCase() === 'team');
      if (nameIdx < 0) {
        alert('The CSV must include a "Name" column.');
        return;
      }

      const dateCols = header
        .map((h, i) => ({ i, iso: parseHeaderDate(h) }))
        .filter((col): col is { i: number; iso: string } => col.iso !== null);
      if (dateCols.length === 0) {
        alert('The CSV must include date columns (mm/dd/yyyy).');
        return;
      }

      const byName = new Map<string, Employee[]>();
      employees.forEach((employee) => {
        const key = employee.user.fullName.trim().toLowerCase();
        byName.set(key, [...(byName.get(key) ?? []), employee]);
      });

      const rows: {
        employeeId: number;
        date: string;
        shiftType: string;
        startTime?: string;
        endTime?: string;
      }[] = [];
      const missingEmployees = new Set<string>();
      let unknownCells = 0;

      for (const row of table.slice(1)) {
        const name = (row[nameIdx] ?? '').trim();
        if (!name) continue;
        const team = teamIdx >= 0 ? (row[teamIdx] ?? '').trim().toLowerCase() : '';
        const matches = byName.get(name.toLowerCase()) ?? [];
        const employee =
          matches.find(
            (candidate) =>
              !team || (candidate.team?.name ?? '').toLowerCase() === team,
          ) ?? matches[0];
        if (!employee) {
          missingEmployees.add(name);
          continue;
        }

        for (const { i, iso } of dateCols) {
          const raw = (row[i] ?? '').trim();
          if (!raw) continue;
          const value = raw.toLowerCase();

          if (['off', 'day off', 'rest'].includes(value)) {
            rows.push({ employeeId: employee.id, date: iso, shiftType: 'OFF' });
            continue;
          }

          let type = '';
          if (value.startsWith('morning')) type = 'MORNING';
          else if (value.startsWith('afternoon')) type = 'AFTERNOON';
          else if (value.startsWith('night')) type = 'NIGHT';
          else if (value.startsWith('custom')) type = 'CUSTOM';
          else {
            unknownCells++;
            continue;
          }

          let startTime = '';
          let endTime = '';
          if (type === 'CUSTOM') {
            const times = raw.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
            startTime = times?.[1] ?? SHIFT_PRESETS.CUSTOM.start;
            endTime = times?.[2] ?? SHIFT_PRESETS.CUSTOM.end;
          } else {
            startTime = SHIFT_PRESETS[type].start;
            endTime = SHIFT_PRESETS[type].end;
          }

          rows.push({ employeeId: employee.id, date: iso, shiftType: type, startTime, endTime });
        }
      }

      if (rows.length === 0) {
        alert('No schedule values found in the CSV.');
        return;
      }

      const res = await api.post('/schedules/import', { rows });
      alert(
        `Import finished.\nApplied: ${res.data.applied}\nCleared: ${res.data.cleared}\nSkipped: ${res.data.skipped}` +
          (missingEmployees.size ? `\nEmployees not found: ${[...missingEmployees].join(', ')}` : '') +
          (unknownCells ? `\nUnrecognised cells: ${unknownCells}` : ''),
      );
      await loadSchedules();
    } catch (error: any) {
      alert(error.response?.data?.error || error.message || 'Import failed');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const standardShiftLegend = (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
      <span className="text-[9px] font-black text-zinc-700 uppercase tracking-[0.12em]">
        Standard Shifts:
      </span>
      {[
        { type: 'MORNING', label: 'Morning: 6 AM - 2 PM' },
        { type: 'AFTERNOON', label: 'Afternoon: 2 PM - 10 PM' },
        { type: 'NIGHT', label: 'Night: 10 PM - 6 AM' },
      ].map(({ type, label }) => (
        <span
          key={type}
          className={`rounded-md border px-1.5 py-1 text-[9px] font-semibold whitespace-nowrap ${SHIFT_STYLES[type]}`}
        >
          {label}
        </span>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-4xl md:text-5xl font-black text-on-surface tracking-tighter">Schedules</h1>
        <p className="text-zinc-500 mt-1 whitespace-nowrap">
          {isAdmin
            ? 'Manage shifts and workforce allocation across the organization.'
            : canEdit
              ? 'Manage shifts of your team.'
              : 'View your schedule and shift assignment.'}
        </p>
      </div>

      {/* Filters */}
      <div className="bg-surface-container-lowest editorial-shadow rounded-xl p-4">
        <div className={`grid grid-cols-1 gap-3 ${isEmployee ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-4'}`}>
          {!isEmployee && (
            <>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Team</label>
            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="ALL">All teams</option>
              {teamOptions.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
              {hasUnassigned && <option value="NONE">No team</option>}
            </select>
          </div>
          <div className="space-y-1.5 relative">
            <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Name</label>
            <button
              type="button"
              onClick={() => setNameMenuOpen((open) => !open)}
              className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary flex items-center justify-between gap-2"
            >
              <span className="truncate">
                {nameFilters.length === 0
                  ? 'All employees'
                  : nameFilters.length === 1
                    ? employees.find((employee) => employee.id === nameFilters[0])?.user.fullName ?? '1 selected'
                    : `${nameFilters.length} selected`}
              </span>
              <span className="material-symbols-outlined text-zinc-400 text-base">expand_more</span>
            </button>

            {nameMenuOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setNameMenuOpen(false)} />
                <div className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto bg-white rounded-lg shadow-xl border border-zinc-200 p-1.5">
                  <button
                    type="button"
                    onClick={() => setNameFilters([])}
                    className="w-full text-left px-2 py-1.5 rounded text-[10px] font-bold uppercase tracking-wider text-zinc-500 hover:bg-zinc-50"
                  >
                    All employees
                  </button>
                  {teamScopedEmployees.map((employee) => (
                    <label
                      key={employee.id}
                      className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-zinc-50 cursor-pointer text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={nameFilters.includes(employee.id)}
                        onChange={() => toggleNameFilter(employee.id)}
                        className="rounded border-zinc-300 text-primary focus:ring-primary"
                      />
                      <span className="truncate">{employee.user.fullName}</span>
                    </label>
                  ))}
                  {teamScopedEmployees.length === 0 && (
                    <p className="px-2 py-2 text-xs text-zinc-400">No employees</p>
                  )}
                </div>
              </>
            )}
          </div>
            </>
          )}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        {canEdit && (
          <div className="mt-4 pt-4 border-t border-zinc-100 flex flex-wrap items-start gap-3">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">
                Autofill Shift
              </label>
              <select
                value={autofillType}
                onChange={(e) => setAutofillType(e.target.value)}
                className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer min-w-[190px]"
              >
                <option value="">Select shift…</option>
                <option value="MORNING">Morning</option>
                <option value="AFTERNOON">Afternoon</option>
                <option value="NIGHT">Night</option>
                <option value="CUSTOM">Custom Shift</option>
              </select>

              {autofillType === 'CUSTOM' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="text-[9px] font-bold text-zinc-400 uppercase tracking-[0.15em] block mb-1">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={autofillStart}
                      onChange={(e) => setAutofillStart(e.target.value)}
                      className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-2 focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold text-zinc-400 uppercase tracking-[0.15em] block mb-1">
                      End Time
                    </label>
                    <input
                      type="time"
                      value={autofillEnd}
                      onChange={(e) => setAutofillEnd(e.target.value)}
                      className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-2 focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">
                Custom Work Week
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  value={workFrom}
                  onChange={(e) => setWorkFrom(Number(e.target.value))}
                  className="bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-2 focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  {WEEK_ORDER.map((day) => (
                    <option key={day} value={day}>{WEEK_LABELS[day]}</option>
                  ))}
                </select>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">to</span>
                <select
                  value={workTo}
                  onChange={(e) => setWorkTo(Number(e.target.value))}
                  className="bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-2 focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  {WEEK_ORDER.map((day) => (
                    <option key={day} value={day}>{WEEK_LABELS[day]}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">
                Custom Days Off
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  value={offFrom}
                  onChange={(e) => setOffFrom(Number(e.target.value))}
                  className="bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-2 focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  {WEEK_ORDER.map((day) => (
                    <option key={day} value={day}>{WEEK_LABELS[day]}</option>
                  ))}
                </select>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">to</span>
                <select
                  value={offTo}
                  onChange={(e) => setOffTo(Number(e.target.value))}
                  className="bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-2 focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  {WEEK_ORDER.map((day) => (
                    <option key={day} value={day}>{WEEK_LABELS[day]}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-[0.15em] block invisible">
                Apply
              </span>
              <button
                type="button"
                onClick={handleAutofill}
                disabled={!autofillType || applying || visibleEmployees.length === 0 || workingDates.length === 0}
                className="primary-gradient text-white px-6 py-2 rounded-lg font-bold text-xs uppercase tracking-wider shadow-lg shadow-primary/20 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
              >
                {applying ? 'Applying…' : 'Apply'}
              </button>
            </div>

            <div className="space-y-1.5 ml-auto">
              <span className="text-[10px] font-black uppercase tracking-[0.15em] block invisible">
                Count
              </span>
              <p className="text-[11px] font-medium text-zinc-400 py-2">
                {visibleEmployees.length} employee(s) · {workingDates.length} working day(s)
              </p>
            </div>
          </div>
        )}
      </div>

      {canEdit ? (
        <div className="flex items-center justify-between gap-3">
          {standardShiftLegend}
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportFile(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="btn-toolbar bg-violet-500 hover:bg-violet-600 text-white shadow-lg shadow-violet-500/20 disabled:opacity-50"
            >
              {importing ? 'Importing…' : 'Import CSV'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-toolbar bg-violet-800 hover:bg-violet-900 text-white shadow-lg shadow-violet-900/20"
            >
              Export CSV
            </button>
          </div>
        </div>
      ) : (
        standardShiftLegend
      )}

      {/* Schedule grid */}
      <div className="bg-surface-container-low p-1 rounded-xl">
        <div className="bg-surface-container-lowest editorial-shadow rounded-lg overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center h-40">
              <span className="material-symbols-outlined animate-spin text-primary text-3xl">progress_activity</span>
            </div>
          ) : isEmployee ? (
            <EmployeeScheduleCalendar
              monthDate={employeeMonth}
              schedules={schedules}
              offSet={settingsOffSet}
              weekStart={weekStart}
              onPrev={() => shiftMonth(-1)}
              onNext={() => shiftMonth(1)}
            />
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-zinc-50">
                  {!isEmployee && <th className={th}>Team</th>}
                  {!isEmployee && <th className={th}>Name</th>}
                  {dates.map((d) => {
                    const key = formatDateKey(d);
                    const isToday = key === todayKey;
                    const isOff = settingsOffSet.has(d.getDay());
                    return (
                      <th
                        key={key}
                        title={isOff ? 'Day off' : undefined}
                        className={`${th} text-center min-w-[78px] ${
                          isOff ? 'bg-zinc-100' : isToday ? 'bg-primary/5' : ''
                        }`}
                      >
                        <div className="text-[11px] font-black text-zinc-700 tracking-normal">
                          {pad(d.getMonth() + 1)}/{pad(d.getDate())}
                        </div>
                        <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                          {DAY_NAMES[d.getDay()]}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {visibleEmployees.map((employee) => (
                  <tr key={employee.id} className="hover:bg-zinc-50/50">
                    {!isEmployee && (
                      <td className={`${td} whitespace-nowrap`}>{employee.team?.name || '-'}</td>
                    )}
                    {!isEmployee && (
                      <td className={`${td} font-bold text-on-surface whitespace-nowrap`}>
                        {employee.user.fullName}
                      </td>
                    )}
                    {dates.map((d) => {
                      const dateKey = formatDateKey(d);
                      const schedule = getScheduleForCell(employee.id, dateKey);
                      const isToday = dateKey === todayKey;
                      const isOff = settingsOffSet.has(d.getDay());
                      return (
                        <td
                          key={dateKey}
                          className={`px-1 py-1 text-center align-middle ${
                            isOff ? 'bg-zinc-50' : isToday ? 'bg-primary/5' : ''
                          }`}
                        >
                          {canEdit ? (
                            <select
                              value={schedule?.shiftType ?? ''}
                              onChange={(e) =>
                                handleCellChange(employee.id, dateKey, schedule, e.target.value)
                              }
                              className={`w-full rounded-md border px-1 py-1 text-[11px] font-semibold focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer ${
                                schedule
                                  ? SHIFT_STYLES[schedule.shiftType] ?? 'border-zinc-200 bg-white text-zinc-700'
                                  : 'border-zinc-200 bg-white text-zinc-400'
                              }`}
                              title={
                                schedule
                                  ? `${SHIFT_PRESETS[schedule.shiftType]?.label ?? schedule.shiftType} ${schedule.startTime}–${schedule.endTime}`
                                  : 'Set shift'
                              }
                            >
                              <option value="">{isOff ? 'Off' : '—'}</option>
                              {SHIFT_OPTIONS.map((type) => (
                                <option key={type} value={type}>
                                  {SHIFT_PRESETS[type].label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                                schedule
                                  ? SHIFT_STYLES[schedule.shiftType] ?? 'border-transparent text-zinc-600'
                                  : 'border-transparent text-zinc-400'
                              }`}
                              title={schedule ? `${schedule.startTime}–${schedule.endTime}` : undefined}
                            >
                              {schedule
                                ? SHIFT_PRESETS[schedule.shiftType]?.label ?? schedule.shiftType
                                : isOff
                                  ? 'Off'
                                  : '—'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {visibleEmployees.length === 0 && (
                  <tr>
                    <td colSpan={dates.length + (isEmployee ? 0 : 2)} className="px-6 py-10 text-center text-zinc-400 font-medium">
                      No employees found for these filters.
                    </td>
                  </tr>
                )}
                {dates.length === 0 && (
                  <tr>
                    <td colSpan={isEmployee ? 1 : 2} className="px-6 py-10 text-center text-zinc-400 font-medium">
                      Choose a valid start and end date to view schedules.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Custom shift modal */}
      {customCell && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-surface-container-lowest editorial-shadow-lg rounded-xl p-8 w-full max-w-md">
            <div className="mb-6">
              <h2 className="text-2xl font-black text-on-surface tracking-tighter">Custom Shift</h2>
            </div>
            <form onSubmit={handleCustomSubmit} className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                    Start Time
                  </label>
                  <input
                    type="time"
                    value={customForm.startTime}
                    onChange={(e) => setCustomForm({ ...customForm, startTime: e.target.value })}
                    required
                    className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                    End Time
                  </label>
                  <input
                    type="time"
                    value={customForm.endTime}
                    onChange={(e) => setCustomForm({ ...customForm, endTime: e.target.value })}
                    required
                    className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                  Notes
                </label>
                <textarea
                  value={customForm.notes}
                  onChange={(e) => setCustomForm({ ...customForm, notes: e.target.value })}
                  rows={3}
                  className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none resize-none"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCustomCell(null)}
                  className="px-6 py-2.5 bg-surface-container-low text-zinc-600 rounded-lg font-bold text-sm uppercase tracking-wider hover:bg-surface-container-high transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="primary-gradient text-white px-6 py-2.5 rounded-lg font-bold text-sm uppercase tracking-wider transition-all active:scale-95 shadow-lg shadow-primary/20 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
