import { useCallback, useEffect, useState } from 'react';
import api from '../services/api';
import Pagination from '../components/Pagination';
import { useAuth } from '../contexts/AuthContext';
import { formatDateTime } from '../utils/helpers';
import type { ActivityCategory, ActivityItem, ActivityResponse } from '../types';

const FILTERS: { key: ActivityCategory; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'leave', label: 'Leave' },
  { key: 'overtime', label: 'Overtime' },
  { key: 'employees', label: 'Employees' },
  { key: 'system', label: 'System' },
];

const PAGE_SIZE = 15;

const th = 'px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] whitespace-nowrap';
const td = 'px-4 py-1.5 text-xs text-zinc-600 align-middle';

export default function Activity() {
  const { user } = useAuth();
  const [category, setCategory] = useState<ActivityCategory>('all');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const fetchActivity = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const res = await api.get<ActivityResponse>('/dashboard/activity', {
        params: { category, page, pageSize: PAGE_SIZE },
        signal,
      });
      setItems(res.data.items);
      setTotal(res.data.total);
    } catch (error: any) {
      if (error?.name !== 'CanceledError' && error?.name !== 'AbortError') {
        console.error('Failed to load activity:', error);
      }
    } finally {
      setLoading(false);
    }
  }, [category, page]);

  useEffect(() => {
    const controller = new AbortController();
    fetchActivity(controller.signal);
    return () => controller.abort();
  }, [fetchActivity]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-4xl md:text-5xl font-black text-on-surface tracking-tighter">Activity Log</h1>
        <p className="text-zinc-500 mt-2 whitespace-nowrap">
          {user?.role === 'ADMIN'
            ? 'Every leave, overtime, people and system change, newest first.'
            : user?.role === 'MANAGER' || user?.role === 'TEAM_LEADER'
              ? "Your activity and your team's, newest first."
              : 'Your own activity, newest first.'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.key}
            onClick={() => {
              setCategory(filter.key);
              setPage(1);
            }}
            className={`px-4 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors ${
              category === filter.key
                ? 'bg-primary/10 text-primary'
                : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100'
            }`}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <div className="bg-surface-container-low p-1 rounded-xl">
        <div className="bg-surface-container-lowest editorial-shadow rounded-lg overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center h-40">
              <span className="material-symbols-outlined animate-spin text-primary text-3xl">progress_activity</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-zinc-50">
                    <th className={th}>Category</th>
                    <th className={th}>Date</th>
                    <th className={th}>Time</th>
                    <th className={th}>User</th>
                    <th className={th}>Activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {items.map((item) => {
                    const [date, time] = formatDateTime(item.at).split(', ');
                    return (
                      <tr key={item.id} className="hover:bg-zinc-50 transition-colors duration-200">
                        <td className={`${td} whitespace-nowrap capitalize`}>{item.category}</td>
                        <td className={`${td} whitespace-nowrap`}>{date}</td>
                        <td className={`${td} whitespace-nowrap`}>{time}</td>
                        <td className={`${td} whitespace-nowrap font-medium text-zinc-700`}>{item.actor}</td>
                        <td className={td}>{item.summary.toLowerCase()}</td>
                      </tr>
                    );
                  })}
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center text-zinc-400 font-medium">
                        No activity yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
        </div>
      </div>
    </div>
  );
}
