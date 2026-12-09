'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@foodmart/shared';

const STATUSES = [
  { code: 'PRESENT', label: 'P' },
  { code: 'HALF_DAY', label: '1/2' },
  { code: 'ABSENT', label: 'A' },
  { code: 'LEAVE', label: 'L' },
  { code: 'WEEK_OFF', label: 'Off' },
] as const;

export default function OwnerHrPage() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [staffRows, setStaffRows] = useState<any[]>([]);
  const [slips, setSlips] = useState<any[]>([]);
  const [msg, setMsg] = useState('');

  const loadAttendance = async (d = date) => {
    const res: any = await api.get(`/hr/attendance?date=${d}`).catch(() => ({ success: false }));
    if (res.success && res.data) setStaffRows(res.data.staff || []);
  };

  const loadPayroll = async (m = month) => {
    const res: any = await api.get(`/hr/payroll?month=${m}`).catch(() => ({ success: false }));
    if (res.success && res.data) setSlips(res.data.slips || []);
  };

  useEffect(() => {
    loadAttendance(date);
  }, [date]);

  useEffect(() => {
    loadPayroll(month);
  }, [month]);

  const setStatus = async (staffId: string, status: string) => {
    setStaffRows((prev) => prev.map((s) => (s.id === staffId ? { ...s, status } : s)));
    await api.post('/hr/attendance', {
      date,
      entries: [{ staffId, status }],
    });
    loadPayroll(month);
  };

  return (
    <div className="space-y-lg">
      <div>
        <h2 className="font-headline-lg text-headline-lg text-primary">Staff Attendance & Payroll</h2>
        <p className="text-sm text-on-surface-variant">
          Mark daily shifts, track staff advances, and compute net monthly salary slips automatically.
        </p>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-100 text-emerald-900 text-xs font-bold">{msg}</div>}

      <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-4">
        <div className="flex justify-between items-center">
          <h3 className="font-headline-sm text-sm uppercase text-primary">Daily Attendance Sheet</h3>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="bg-surface border rounded-xl px-3 py-1.5 text-xs" />
        </div>
        <div className="space-y-2 text-xs">
          {staffRows.map((s) => (
            <div key={s.id} className="flex flex-wrap justify-between items-center gap-2 p-3 rounded-xl bg-surface border border-outline-variant/30">
              <div>
                <p className="font-bold text-sm">{s.name} ({s.role})</p>
                <p className="text-on-surface-variant">Base Salary: ₹{s.baseMonthlySalary}/mo</p>
              </div>
              <div className="flex flex-wrap gap-1.5 items-center">
                {STATUSES.map((st) => (
                  <button
                    key={st.code}
                    onClick={() => setStatus(s.id, st.code)}
                    className={`px-3 py-1 rounded-full font-bold ${
                      s.status === st.code ? 'bg-primary text-on-primary' : 'bg-surface-container'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
                <button
                  onClick={async () => {
                    const val = prompt(`Base Monthly Salary (₹) for ${s.name}:`, String(s.baseMonthlySalary || 15000));
                    if (val) {
                      await api.patch(`/hr/staff/${s.id}/salary`, { baseMonthlySalary: Number(val) });
                      setMsg('Salary updated');
                      loadAttendance(date);
                      loadPayroll(month);
                    }
                  }}
                  className="px-2.5 py-1 rounded-full border font-bold"
                >
                  Set ₹
                </button>
                <button
                  onClick={async () => {
                    const amt = prompt(`Salary Advance paid to ${s.name} (₹):`, '500');
                    if (amt) {
                      await api.post('/hr/advances', { staffId: s.id, amount: Number(amt), type: 'ADVANCE' });
                      setMsg('Advance recorded');
                      loadPayroll(month);
                    }
                  }}
                  className="px-2.5 py-1 rounded-full border font-bold"
                >
                  + Advance
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-4">
        <div className="flex justify-between items-center">
          <h3 className="font-headline-sm text-sm uppercase text-primary">Monthly Payroll Summary</h3>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="bg-surface border rounded-xl px-3 py-1.5 text-xs" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-outline-variant/40 text-on-surface-variant uppercase">
              <tr>
                <th className="p-2">Staff</th>
                <th className="p-2">Paid Days</th>
                <th className="p-2">Gross Earned</th>
                <th className="p-2">Advances</th>
                <th className="p-2">Net Payable</th>
              </tr>
            </thead>
            <tbody>
              {slips.map((sl) => (
                <tr key={sl.staffId} className="border-b border-outline-variant/20">
                  <td className="p-2 font-bold">{sl.name} ({sl.role})</td>
                  <td className="p-2">{sl.paidDays} / {sl.daysInMonth}</td>
                  <td className="p-2">₹{sl.grossEarned}</td>
                  <td className="p-2 text-error">-₹{sl.deductions}</td>
                  <td className="p-2 font-bold text-primary">₹{sl.netPayable}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
