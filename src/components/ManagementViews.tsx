import React, { useEffect, useState } from 'react';
import { Plus, Calculator, Calendar, Package, ShieldAlert, Printer, Download, Search, FileText } from 'lucide-react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { mybukApi, type Organization } from '../services/mybukApi';
import { getWorkspaceAccessToken, getWorkspaceProvider } from '../lib/firebase';
import { sendWorkspaceEmail, syncDriveFolderInteraction } from '../lib/workspaceClient';
import { Modal } from './Modal';
import { StatusDotLabel, downloadCsv, fileToBase64, formatMoney, triggerPrint } from './Formatters';
import {
  IRC_TIN_BOX_SPECS,
  buildFilledOfficialIrcPdfBytes,
  drawTinDigitsInBoxes,
  stampComputationDateOnPdf,
  stampEntitySignAndSealOnPdf,
} from '../lib/ircFormSigning';

const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

const darkInput = 'px-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg focus:outline-none focus:border-[#f5a623]';

export function PayrollView({
  org,
  employees,
  runs,
  onRefresh,
  onOrgUpdated,
}: {
  org: Organization;
  employees: any[];
  runs: any[];
  onRefresh: () => void;
  onOrgUpdated?: (org: Organization) => void;
}) {
  const [showAddEmp, setShowAddEmp] = useState(false);
  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [baseSalary, setBaseSalary] = useState('');
  const [allowances, setAllowances] = useState('0');
  const [payFrequency, setPayFrequency] = useState<'fortnightly' | 'monthly' | 'weekly'>('fortnightly');
  const [employmentType, setEmploymentType] = useState<'full_time' | 'part_time' | 'casual' | 'trainee' | 'contractor'>('full_time');
  const [tinNumber, setTinNumber] = useState('');
  const [taxResidency, setTaxResidency] = useState<'resident' | 'non_resident'>('resident');
  const [dependantCount, setDependantCount] = useState('0');
  const [s3FormFile, setS3FormFile] = useState<File | null>(null);

  const [showRun, setShowRun] = useState(false);
  const [payPeriodStart, setPayPeriodStart] = useState(new Date(Date.now() - 13 * 86400000).toISOString().slice(0, 10));
  const [payPeriodEnd, setPayPeriodEnd] = useState(new Date().toISOString().slice(0, 10));
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [approveAndPost, setApproveAndPost] = useState(true);
  const [selectedRun, setSelectedRun] = useState<any | null>(null);
  const [empSearch, setEmpSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const filteredEmployees = employees.filter((emp) => {
    if (!empSearch.trim()) return true;
    const q = empSearch.trim().toLowerCase();
    return [emp.employeeCode, emp.fullName, emp.position, emp.department].some((v) =>
      String(v || '').toLowerCase().includes(q)
    );
  });

  const latestRun = runs[0] || null;
  const totalGrossPayrollYtdCents = runs.reduce((acc, r) => acc + Number(r.totalGrossCents || 0), 0);

  const handleExportPayrollCsv = () => {
    downloadCsv(
      `MyBUK_Payroll_Runs_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Pay Date', 'Period Start', 'Period End', 'Status', 'Gross', 'PAYE Tax', 'Net Pay'],
      runs.map((r) => [
        r.payDate,
        r.payPeriodStart,
        r.payPeriodEnd,
        r.status,
        ((Number(r.totalGrossCents) || 0) / 100).toFixed(2),
        ((Number(r.totalPayeCents) || 0) / 100).toFixed(2),
        ((Number(r.totalNetCents) || 0) / 100).toFixed(2),
      ])
    );
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await mybukApi.createEmployee(org.id, {
        fullName,
        position,
        department,
        baseSalary: Number(baseSalary) || 0,
        allowances: Number(allowances) || 0,
        payFrequency,
        employmentType,
        tinNumber,
        taxResidency,
        dependantCount: Number(dependantCount) || 0,
        s3DeclarationFileName: s3FormFile?.name || '',
      });
      if (s3FormFile) {
        await mybukApi.registerDocument(org.id, {
          title: `S3 - ${fullName}`,
          fileName: s3FormFile.name,
          docCategory: 'IRC Employee Declaration',
          fiscalYear: new Date().getUTCFullYear().toString(),
          mimeType: s3FormFile.type || 'application/pdf',
          sizeBytes: s3FormFile.size,
          fileBase64: await fileToBase64(s3FormFile),
          extractedDataJson: { employeeId: result.employee.id, employeeName: fullName, formCode: 'S3' },
          extractionStatus: 'extracted',
        });
      }
      setShowAddEmp(false);
      setFullName('');
      setPosition('');
      setBaseSalary('');
      setAllowances('0');
      setTinNumber('');
      setEmploymentType('full_time');
      setTaxResidency('resident');
      setDependantCount('0');
      setS3FormFile(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to save employee.');
    } finally {
      setBusy(false);
    }
  };

  const handleProcessPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await mybukApi.createPayrollRun(org.id, {
        payPeriodStart,
        payPeriodEnd,
        payDate,
        approveAndPost,
      });
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Payroll Records', (payDate || new Date().toISOString()).slice(0, 4)],
        onRootSynced: (_, upd) => {
          if (upd && onOrgUpdated) onOrgUpdated(upd);
        },
      });
      setShowRun(false);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to process payroll run.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Payroll Management</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            PNG IRC PAYE salary &amp; wages tax and general ledger posting
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPayrollCsv}
            disabled={runs.length === 0}
            className="px-3 py-2 text-xs font-medium bg-[#2b2f36] text-gray-200 border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowAddEmp(true)}
            className="px-3.5 py-2 text-xs font-medium bg-[#1c1f24] text-gray-200 border border-gray-700 rounded-xl hover:bg-gray-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Add Employee
          </button>
          <button
            type="button"
            onClick={() => setShowRun(true)}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <Calculator className="w-3.5 h-3.5" /> Run Payroll
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#f5a623]/30 bg-[#f5a623]/5 px-4 py-3 text-xs text-gray-300">
        <div className="font-semibold text-[#f5a623]">PNG IRC payroll policy</div>
        <div className="mt-1 leading-relaxed">
          Income Tax Act 2025 effective 1 January 2026: resident salary/wages are tax-free through PGK 20,000, then 30%, 35%, 40% and 42%.
          Non-residents pay 30%, 35%, 40% and 42% from the first kina. Resident dependant rebates apply.
          Income Tax (Amendment) Act 2026 (No. 9 of 2026), certified 10 September 2026, raised infrastructure tax credits from 2% to 3% of assessable income and introduced separate project-area allocations; it does not replace the SWT resident/non-resident bands.
          Confirm exceptional cases, employee declarations and current IRC guidance before filing or remitting.
          {' '}
          <a href="https://irc.gov.pg/pages/know-your-taxes/salary-wages-tax/irc-business-processes/salary-wages-tax" target="_blank" rel="noreferrer" className="font-semibold text-[#f5a623] underline">
            Open official IRC guidance
          </a>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Active Employees</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{employees.length}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Processed Pay Runs</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{runs.length}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Latest Net Pay</div>
          <div className="font-ledger text-lg font-bold text-[#f5a623] mt-0.5 tabular-nums">
            {formatMoney(latestRun ? Number(latestRun.totalNetCents || 0) : 0, org.currency)}
          </div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Total Gross Wages</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">
            {formatMoney(totalGrossPayrollYtdCents, org.currency)}
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">
          {error}
        </div>
      )}

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-700 flex flex-wrap items-center justify-between gap-3">
          <div className="font-display text-sm font-semibold text-white">
            Employee Register ({filteredEmployees.length})
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
            <input
              type="search"
              value={empSearch}
              onChange={(e) => setEmpSearch(e.target.value)}
              placeholder="Search name, code, dept..."
              className="pl-8 pr-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg w-52 focus:outline-none focus:border-[#f5a623]"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">Code</th>
                <th className="text-left px-4 py-2.5">Full Name</th>
                <th className="text-left px-4 py-2.5">Position / Dept</th>
                <th className="text-left px-4 py-2.5">Frequency</th>
                <th className="text-left px-4 py-2.5">Tax Status</th>
                <th className="text-left px-4 py-2.5">IRC Documents</th>
                <th className="text-right px-4 py-2.5">Gross Pay / Period</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                    {employees.length === 0 ? 'No employees added yet.' : 'No matching employees.'}
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[#1c1f24]/60 transition">
                    <td className="px-4 py-2.5 font-ledger text-[#f5a623] tabular-nums">{emp.employeeCode}</td>
                    <td className="px-4 py-2.5 font-medium text-white">{emp.fullName}</td>
                    <td className="px-4 py-2.5 text-gray-300">
                      {emp.position || 'Staff'} · {emp.department}
                    </td>
                    <td className="px-4 py-2.5 capitalize text-gray-300">{emp.payFrequency}</td>
                    <td className="px-4 py-2.5 text-gray-300">
                      {emp.taxResidency === 'non_resident' ? 'Non-resident' : 'Resident'}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        <span className={`rounded-md border px-1.5 py-0.5 ${emp.s3DeclarationFileName ? 'border-emerald-700 bg-emerald-950/40 text-emerald-300' : 'border-amber-700 bg-amber-950/40 text-amber-300'}`}>
                          S3 {emp.s3DeclarationFileName ? 'Uploaded' : 'Required'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">
                      {formatMoney(Number(emp.baseSalaryCents) + Number(emp.allowancesCents), org.currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
          Payroll Runs History
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">Pay Date</th>
                <th className="text-left px-4 py-2.5">Period</th>
                <th className="text-left px-4 py-2.5">Status</th>
                <th className="text-right px-4 py-2.5">Gross</th>
                <th className="text-right px-4 py-2.5">PAYE Tax</th>
                <th className="text-right px-4 py-2.5">Net Pay</th>
                <th className="text-right px-4 py-2.5">Payslips</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-gray-400">
                    No payroll runs processed yet.
                  </td>
                </tr>
              ) : (
                runs.map((r) => (
                  <tr key={r.id} className="hover:bg-[#1c1f24]/60 transition">
                    <td className="px-4 py-2.5 font-ledger font-medium text-white tabular-nums">{r.payDate}</td>
                    <td className="px-4 py-2.5 font-ledger text-gray-300 tabular-nums">
                      {r.payPeriodStart} to {r.payPeriodEnd}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusDotLabel tone={r.status === 'posted' ? 'emerald' : 'amber'}>
                        {r.status === 'posted' ? 'Posted' : 'Draft'}
                      </StatusDotLabel>
                    </td>
                    <td className="px-4 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.totalGrossCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-ledger text-gray-300 tabular-nums">{formatMoney(r.totalPayeCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">{formatMoney(r.totalNetCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedRun(r)}
                        className="px-2.5 py-1 bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-lg hover:border-[#f5a623] hover:text-[#f5a623] whitespace-nowrap"
                      >
                        View ({(r.payslipsJson || []).length})
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal isOpen={showAddEmp} onClose={() => setShowAddEmp(false)} title="Add Employee">
        <form onSubmit={handleAddEmployee} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Full Name *</label>
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Position</label>
              <input type="text" value={position} onChange={(e) => setPosition(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Department</label>
              <input type="text" value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Base Pay *</label>
              <input type="number" step="0.01" required value={baseSalary} onChange={(e) => setBaseSalary(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Allowances</label>
              <input type="number" step="0.01" value={allowances} onChange={(e) => setAllowances(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Frequency</label>
              <select value={payFrequency} onChange={(e) => setPayFrequency(e.target.value as any)} className="w-full px-2 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                <option value="fortnightly">Fortnightly</option>
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Employment Type</label>
              <select
                value={employmentType}
                onChange={(e) => {
                  const next = e.target.value as typeof employmentType;
                  setEmploymentType(next);
                }}
                className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                <option value="full_time">Full-time</option>
                <option value="part_time">Part-time</option>
                <option value="casual">Casual</option>
                <option value="trainee">Trainee</option>
                <option value="contractor">Contractor</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Employee TIN</label>
              <input type="text" value={tinNumber} onChange={(e) => setTinNumber(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Tax Residency</label>
              <select value={taxResidency} onChange={(e) => setTaxResidency(e.target.value as 'resident' | 'non_resident')} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                <option value="resident">PNG income tax resident</option>
                <option value="non_resident">Non-resident</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Declared Dependants</label>
              <input type="number" min="0" max="20" value={dependantCount} onChange={(e) => setDependantCount(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Completed IRC Form S3 *</label>
            <input
              type="file"
              required
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => setS3FormFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-gray-300 file:mr-3 file:rounded-lg file:border-0 file:bg-[#f5a623] file:px-3 file:py-2 file:text-xs file:font-bold file:text-gray-950"
            />
            {s3FormFile && (
              <div className="mt-1 text-[11px] text-emerald-300">Uploaded: {s3FormFile.name}</div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button type="button" onClick={() => setShowAddEmp(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">Save Employee</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={showRun} onClose={() => setShowRun(false)} title="Process Payroll Run">
        <form onSubmit={handleProcessPayroll} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Period Start</label>
              <input type="date" value={payPeriodStart} onChange={(e) => setPayPeriodStart(e.target.value)} className="w-full px-2 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Period End</label>
              <input type="date" value={payPeriodEnd} onChange={(e) => setPayPeriodEnd(e.target.value)} className="w-full px-2 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Pay Date</label>
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-full px-2 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-300">
            <input type="checkbox" checked={approveAndPost} onChange={(e) => setApproveAndPost(e.target.checked)} className="rounded border-gray-600 accent-[#f5a623]" />
            Approve & post Wages and PAYE payable to the General Ledger
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button type="button" onClick={() => setShowRun(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">
              {busy ? 'Calculating...' : 'Generate Payroll Run'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(selectedRun)} onClose={() => setSelectedRun(null)} title={`Payslips — ${selectedRun?.payDate || ''}`} size="lg" printable>
        {selectedRun && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                  <tr>
                    <th className="text-left px-3 py-2">Employee</th>
                    <th className="text-right px-3 py-2">Gross</th>
                    <th className="text-right px-3 py-2">PAYE Tax</th>
                    <th className="text-right px-3 py-2">Net Pay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {(selectedRun.payslipsJson || []).map((p: any) => (
                    <tr key={p.employeeId}>
                      <td className="px-3 py-2 font-medium text-white">{p.fullName}</td>
                      <td className="px-3 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(p.grossCents, org.currency)}</td>
                      <td className="px-3 py-2 text-right font-ledger text-gray-300 tabular-nums">{formatMoney(p.payeCents, org.currency)}</td>
                      <td className="px-3 py-2 text-right font-ledger font-semibold text-[#f5a623] tabular-nums">{formatMoney(p.netCents, org.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-700 no-print">
              <button
                type="button"
                onClick={() => triggerPrint({ modalOnly: true })}
                className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-600 rounded-lg inline-flex items-center gap-1.5 text-gray-200 hover:bg-gray-800"
              >
                <Printer className="w-3.5 h-3.5" /> Print Payslips
              </button>
              <button
                type="button"
                onClick={() => setSelectedRun(null)}
                className="px-3.5 py-1.5 text-xs font-medium bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300 hover:bg-gray-800"
              >
                Back
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function FixedAssetsView({
  org,
  assets,
  onRefresh,
  onOrgUpdated,
}: {
  org: Organization;
  assets: any[];
  onRefresh: () => void;
  onOrgUpdated?: (org: Organization) => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('equipment');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [purchaseCost, setPurchaseCost] = useState('');
  const [residualValue, setResidualValue] = useState('0');
  const [usefulLifeYears, setUsefulLifeYears] = useState(5);
  const [depreciationMethod, setDepreciationMethod] = useState<'straight_line' | 'diminishing_value'>('straight_line');
  const [recordPurchaseJournal, setRecordPurchaseJournal] = useState(true);
  const [assetSearch, setAssetSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const totalCostCents = assets.reduce((acc, a) => acc + Number(a.purchaseCostCents || 0), 0);
  const totalDepCents = assets.reduce((acc, a) => acc + Number(a.accumulatedDepCents || 0), 0);
  const totalNbvCents = Math.max(0, totalCostCents - totalDepCents);

  const visibleAssets = assets.filter((a) => {
    if (catFilter !== 'all' && a.category !== catFilter) return false;
    if (assetSearch.trim()) {
      const q = assetSearch.trim().toLowerCase();
      return [a.assetCode, a.name, a.category, a.depreciationMethod].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleExportAssetsCsv = () => {
    downloadCsv(
      `MyBUK_Fixed_Assets_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Code', 'Asset Name', 'Category', 'Purchase Date', 'Method', 'Life (Yrs)', 'Cost', 'Accum. Dep', 'Net Book Value'],
      visibleAssets.map((a) => {
        const nbv = Math.max(0, Number(a.purchaseCostCents) - Number(a.accumulatedDepCents));
        return [
          a.assetCode,
          a.name,
          a.category,
          a.purchaseDate || '',
          a.depreciationMethod,
          a.usefulLifeYears,
          ((Number(a.purchaseCostCents) || 0) / 100).toFixed(2),
          ((Number(a.accumulatedDepCents) || 0) / 100).toFixed(2),
          (nbv / 100).toFixed(2),
        ];
      })
    );
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await mybukApi.createAsset(org.id, {
        name,
        category,
        purchaseDate,
        purchaseCost: Number(purchaseCost),
        residualValue: Number(residualValue) || 0,
        usefulLifeYears,
        depreciationMethod,
        recordPurchaseJournal,
      });
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Business Documents', 'Fixed Assets'],
        onRootSynced: (_, upd) => {
          if (upd && onOrgUpdated) onOrgUpdated(upd);
        },
      });
      setShowAdd(false);
      setName('');
      setPurchaseCost('');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to register asset.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunDepreciation = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await mybukApi.runDepreciation(org.id, new Date().toISOString().slice(0, 10));
      setNotice(`Posted monthly depreciation journal (${res.journal.journalNumber}) for ${formatMoney(res.totalDepCents, org.currency)}.`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Unable to run depreciation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Fixed Assets &amp; Depreciation</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Capital asset register, straight-line &amp; diminishing value schedules, and monthly GL depreciation
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportAssetsCsv}
            disabled={visibleAssets.length === 0}
            className="px-3 py-2 text-xs font-medium bg-[#2b2f36] text-gray-200 border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            disabled={busy || assets.length === 0}
            onClick={handleRunDepreciation}
            className="px-3.5 py-2 text-xs font-medium bg-[#1c1f24] text-gray-200 border border-gray-700 rounded-xl hover:bg-gray-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Run Monthly Depreciation
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <Plus className="w-4 h-4" /> Register Asset
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Registered Assets</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{assets.length}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Total Capital Cost</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{formatMoney(totalCostCents, org.currency)}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Accumulated Depreciation</div>
          <div className="font-ledger text-lg font-bold text-amber-300 mt-0.5 tabular-nums">{formatMoney(totalDepCents, org.currency)}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Net Book Value</div>
          <div className="font-ledger text-lg font-bold text-[#f5a623] mt-0.5 tabular-nums">{formatMoney(totalNbvCents, org.currency)}</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className={darkInput}>
          <option value="all">All Categories</option>
          <option value="vehicles">Vehicles</option>
          <option value="equipment">Equipment</option>
          <option value="machinery">Machinery</option>
          <option value="computers">Computers &amp; IT</option>
          <option value="furniture">Furniture &amp; Fittings</option>
          <option value="buildings">Buildings</option>
          <option value="land">Land</option>
        </select>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
          <input
            type="search"
            value={assetSearch}
            onChange={(e) => setAssetSearch(e.target.value)}
            placeholder="Search asset code or name..."
            className="pl-8 pr-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg w-56 focus:outline-none focus:border-[#f5a623]"
          />
        </div>
      </div>

      {notice && <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs rounded-xl p-3">{notice}</div>}
      {error && <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">{error}</div>}

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">Code</th>
                <th className="text-left px-4 py-2.5">Asset Name</th>
                <th className="text-left px-4 py-2.5">Category</th>
                <th className="text-left px-4 py-2.5">Method / Life</th>
                <th className="text-right px-4 py-2.5">Cost</th>
                <th className="text-right px-4 py-2.5">Accum. Dep</th>
                <th className="text-right px-4 py-2.5">Net Book Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {visibleAssets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                    {assets.length === 0 ? 'No fixed assets registered yet.' : 'No matching fixed assets.'}
                  </td>
                </tr>
              ) : (
                visibleAssets.map((a) => {
                  const nbv = Math.max(0, Number(a.purchaseCostCents) - Number(a.accumulatedDepCents));
                  return (
                    <tr key={a.id} className="hover:bg-[#1c1f24]/60 transition">
                      <td className="px-4 py-2.5 font-ledger text-[#f5a623] tabular-nums">{a.assetCode}</td>
                      <td className="px-4 py-2.5 font-medium text-white">{a.name}</td>
                      <td className="px-4 py-2.5 capitalize text-gray-300">{a.category}</td>
                      <td className="px-4 py-2.5 text-gray-300">
                        {a.depreciationMethod.replace('_', ' ')} ({a.usefulLifeYears}y)
                      </td>
                      <td className="px-4 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(a.purchaseCostCents, org.currency)}</td>
                      <td className="px-4 py-2.5 text-right font-ledger text-gray-400 tabular-nums">{formatMoney(a.accumulatedDepCents, org.currency)}</td>
                      <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">{formatMoney(nbv, org.currency)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal isOpen={showAdd} onClose={() => setShowAdd(false)} title="Register Fixed Asset">
        <form onSubmit={handleAdd} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Asset Name *</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Toyota Hilux Fleet #2" className="w-full px-3 py-2 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder:text-gray-500 focus:border-[#f5a623] focus:outline-none" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                <option value="vehicles">Vehicles</option>
                <option value="equipment">Equipment</option>
                <option value="machinery">Machinery</option>
                <option value="computers">Computers & IT</option>
                <option value="furniture">Furniture & Fittings</option>
                <option value="buildings">Buildings</option>
                <option value="land">Land</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Purchase Date</label>
              <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Cost ({org.currency}) *</label>
              <input type="number" step="0.01" required value={purchaseCost} onChange={(e) => setPurchaseCost(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Residual</label>
              <input type="number" step="0.01" value={residualValue} onChange={(e) => setResidualValue(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Life (Yrs)</label>
              <input type="number" min={1} value={usefulLifeYears} onChange={(e) => setUsefulLifeYears(Number(e.target.value))} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Depreciation Method</label>
            <select value={depreciationMethod} onChange={(e) => setDepreciationMethod(e.target.value as any)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
              <option value="straight_line">Straight Line</option>
              <option value="diminishing_value">Diminishing Value</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-300">
            <input type="checkbox" checked={recordPurchaseJournal} onChange={(e) => setRecordPurchaseJournal(e.target.checked)} className="rounded border-gray-600 accent-[#f5a623]" />
            Capitalize purchase directly to Fixed Assets (1500) & Accounts Payable (2000)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">Save Asset</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function LiabilitiesView({
  org,
  liabilities,
  onRefresh,
}: {
  org: Organization;
  liabilities: any[];
  onRefresh: () => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [lenderName, setLenderName] = useState('');
  const [liabilityType, setLiabilityType] = useState('bank_loan');
  const [principal, setPrincipal] = useState('');
  const [interestRatePercent, setInterestRatePercent] = useState('8.5');
  const [recordDrawdown, setRecordDrawdown] = useState(true);

  const [scheduleLoan, setScheduleLoan] = useState<any | null>(null);
  const [repayLoan, setRepayLoan] = useState<any | null>(null);
  const [principalAmount, setPrincipalAmount] = useState('');
  const [interestAmount, setInterestAmount] = useState('');
  const [loanSearch, setLoanSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const totalPrincipalCents = liabilities.reduce((acc, l) => acc + Number(l.principalCents || 0), 0);
  const totalOutstandingCents = liabilities.reduce((acc, l) => acc + Number(l.outstandingCents || 0), 0);
  const activeLoansCount = liabilities.filter((l) => Number(l.outstandingCents || 0) > 0).length;

  const visibleLiabilities = liabilities.filter((l) => {
    if (!loanSearch.trim()) return true;
    const q = loanSearch.trim().toLowerCase();
    return [l.lenderName, l.liabilityType].some((v) => String(v || '').toLowerCase().includes(q));
  });

  const handleExportLoansCsv = () => {
    downloadCsv(
      `MyBUK_Liabilities_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Lender', 'Type', 'Rate % p.a.', 'Original Principal', 'Outstanding'],
      visibleLiabilities.map((l) => [
        l.lenderName,
        l.liabilityType,
        (Number(l.interestRateBps || 0) / 100).toFixed(2),
        ((Number(l.principalCents) || 0) / 100).toFixed(2),
        ((Number(l.outstandingCents) || 0) / 100).toFixed(2),
      ])
    );
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await mybukApi.createLiability(org.id, {
        lenderName,
        liabilityType,
        principal: Number(principal),
        interestRatePercent: Number(interestRatePercent) || 0,
        recordDrawdown,
      });
      setShowAdd(false);
      setLenderName('');
      setPrincipal('');
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayLoan) return;
    setBusy(true);
    try {
      await mybukApi.repayLiability(org.id, repayLoan.id, {
        principalAmount: Number(principalAmount) || 0,
        interestAmount: Number(interestAmount) || 0,
        paymentDate: new Date().toISOString().slice(0, 10),
      });
      setRepayLoan(null);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Liabilities &amp; Loans</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Track business loans, equipment leases, amortization schedules, and principal/interest splits
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportLoansCsv}
            disabled={visibleLiabilities.length === 0}
            className="px-3 py-2 text-xs font-medium bg-[#2b2f36] text-gray-200 border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <Plus className="w-4 h-4" /> Add Loan / Liability
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Active Facilities</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{activeLoansCount}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Total Original Principal</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{formatMoney(totalPrincipalCents, org.currency)}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Total Outstanding Balance</div>
          <div className="font-ledger text-lg font-bold text-[#f5a623] mt-0.5 tabular-nums">{formatMoney(totalOutstandingCents, org.currency)}</div>
        </div>
      </div>

      <div className="flex justify-end">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
          <input
            type="search"
            value={loanSearch}
            onChange={(e) => setLoanSearch(e.target.value)}
            placeholder="Search lender or facility type..."
            className="pl-8 pr-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg w-56 focus:outline-none focus:border-[#f5a623]"
          />
        </div>
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">Lender</th>
                <th className="text-left px-4 py-2.5">Type</th>
                <th className="text-right px-4 py-2.5">Rate</th>
                <th className="text-right px-4 py-2.5">Original Principal</th>
                <th className="text-right px-4 py-2.5">Outstanding</th>
                <th className="text-right px-4 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {visibleLiabilities.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                    {liabilities.length === 0 ? 'No business loans or long-term liabilities recorded.' : 'No matching loans.'}
                  </td>
                </tr>
              ) : (
                visibleLiabilities.map((l) => (
                  <tr key={l.id} className="hover:bg-[#1c1f24]/60 transition">
                    <td className="px-4 py-2.5 font-medium text-white">{l.lenderName}</td>
                    <td className="px-4 py-2.5 capitalize text-gray-300">{l.liabilityType.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-right font-ledger text-gray-300 tabular-nums">{(l.interestRateBps / 100).toFixed(2)}%</td>
                    <td className="px-4 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(l.principalCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">{formatMoney(l.outstandingCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button type="button" onClick={() => setScheduleLoan(l)} className="px-2.5 py-1 bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-lg hover:border-[#f5a623] hover:text-[#f5a623] inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> Schedule
                      </button>
                      {l.outstandingCents > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRepayLoan(l);
                            const next = l.schedule?.[0];
                            setPrincipalAmount(next ? (next.principalPortionCents / 100).toFixed(2) : '');
                            setInterestAmount(next ? (next.interestPortionCents / 100).toFixed(2) : '');
                          }}
                          className="px-2.5 py-1 bg-[#f5a623] text-gray-950 font-bold rounded-lg hover:bg-[#e0951f]"
                        >
                          Repay
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal isOpen={showAdd} onClose={() => setShowAdd(false)} title="Add Business Loan or Liability">
        <form onSubmit={handleAdd} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Lender / Creditor *</label>
            <input type="text" required value={lenderName} onChange={(e) => setLenderName(e.target.value)} placeholder="e.g. Kina Bank Business Loan" className="w-full px-3 py-2 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder:text-gray-500 focus:border-[#f5a623] focus:outline-none" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Type</label>
              <select value={liabilityType} onChange={(e) => setLiabilityType(e.target.value)} className="w-full px-2 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                <option value="bank_loan">Bank Loan</option>
                <option value="director_loan">Director Loan</option>
                <option value="equipment_lease">Equipment Lease</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Principal *</label>
              <input type="number" step="0.01" required value={principal} onChange={(e) => setPrincipal(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Rate % p.a.</label>
              <input type="number" step="0.1" value={interestRatePercent} onChange={(e) => setInterestRatePercent(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-300">
            <input type="checkbox" checked={recordDrawdown} onChange={(e) => setRecordDrawdown(e.target.checked)} className="rounded border-gray-600 accent-[#f5a623]" />
            Post loan drawdown to Cash (1010) & Loans Payable (2300)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">Save Loan</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(scheduleLoan)} onClose={() => setScheduleLoan(null)} title={`12-Month Repayment Schedule — ${scheduleLoan?.lenderName || ''}`} size="lg" printable>
        {scheduleLoan && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                  <tr>
                    <th className="text-left px-3 py-2">#</th>
                    <th className="text-left px-3 py-2">Due Date</th>
                    <th className="text-right px-3 py-2">Principal</th>
                    <th className="text-right px-3 py-2">Interest</th>
                    <th className="text-right px-3 py-2">Instalment</th>
                    <th className="text-right px-3 py-2">Closing Bal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {(scheduleLoan.schedule || []).map((row: any) => (
                    <tr key={row.installment}>
                      <td className="px-3 py-2 font-ledger text-[#f5a623]">{row.installment}</td>
                      <td className="px-3 py-2 font-ledger text-gray-300">{row.dueDate}</td>
                      <td className="px-3 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(row.principalPortionCents, org.currency)}</td>
                      <td className="px-3 py-2 text-right font-ledger text-gray-300 tabular-nums">{formatMoney(row.interestPortionCents, org.currency)}</td>
                      <td className="px-3 py-2 text-right font-ledger font-semibold text-white tabular-nums">{formatMoney(row.paymentCents, org.currency)}</td>
                      <td className="px-3 py-2 text-right font-ledger text-gray-300 tabular-nums">{formatMoney(row.remainingBalanceCents, org.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-700 no-print">
              <button
                type="button"
                onClick={() => triggerPrint({ modalOnly: true })}
                className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-600 rounded-lg inline-flex items-center gap-1.5 text-gray-200 hover:bg-gray-800"
              >
                <Printer className="w-3.5 h-3.5" /> Print Schedule
              </button>
              <button
                type="button"
                onClick={() => setScheduleLoan(null)}
                className="px-3.5 py-1.5 text-xs font-medium bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300 hover:bg-gray-800"
              >
                Back
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={Boolean(repayLoan)} onClose={() => setRepayLoan(null)} title={`Record Loan Repayment — ${repayLoan?.lenderName || ''}`}>
        <form onSubmit={handleRepay} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Principal ({org.currency})</label>
              <input type="number" step="0.01" required value={principalAmount} onChange={(e) => setPrincipalAmount(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Interest ({org.currency})</label>
              <input type="number" step="0.01" required value={interestAmount} onChange={(e) => setInterestAmount(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button type="button" onClick={() => setRepayLoan(null)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">Post Split Repayment</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function InventoryView({
  org,
  items,
  movements,
  onRefresh,
}: {
  org: Organization;
  items: any[];
  movements: any[];
  onRefresh: () => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [valuationMethod, setValuationMethod] = useState<'weighted_average' | 'fifo'>('weighted_average');
  const [unitCost, setUnitCost] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');

  const [moveTarget, setMoveTarget] = useState<any | null>(null);
  const [movementType, setMovementType] = useState('purchase');
  const [quantity, setQuantity] = useState('1');
  const [moveUnitCost, setMoveUnitCost] = useState('');
  const [invSearch, setInvSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await mybukApi.createInventoryItem(org.id, {
        sku,
        name,
        valuationMethod,
        unitCost: Number(unitCost) || 0,
        sellingPrice: Number(sellingPrice) || 0,
      });
      setShowAdd(false);
      setSku('');
      setName('');
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    setBusy(true);
    setError('');
    try {
      await mybukApi.recordInventoryMovement(org.id, moveTarget.id, {
        movementType,
        quantity: Number(quantity),
        unitCost: Number(moveUnitCost) || Number(moveTarget.unitCostCents) / 100,
      });
      setMoveTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to record stock movement.');
    } finally {
      setBusy(false);
    }
  };

  const totalInventoryValue = items.reduce(
    (acc, it) => acc + Number(it.quantityOnHand) * Number(it.unitCostCents),
    0
  );
  const totalUnits = items.reduce((acc, it) => acc + Number(it.quantityOnHand || 0), 0);

  const visibleItems = items.filter((it) => {
    if (!invSearch.trim()) return true;
    const q = invSearch.trim().toLowerCase();
    return [it.sku, it.name, it.valuationMethod].some((v) => String(v || '').toLowerCase().includes(q));
  });

  const handleExportInventoryCsv = () => {
    downloadCsv(
      `MyBUK_Inventory_${new Date().toISOString().slice(0, 10)}.csv`,
      ['SKU', 'Item Name', 'Valuation', 'Qty On Hand', 'Unit Cost', 'Selling Price', 'Stock Value'],
      visibleItems.map((it) => [
        it.sku,
        it.name,
        it.valuationMethod,
        it.quantityOnHand,
        ((Number(it.unitCostCents) || 0) / 100).toFixed(2),
        ((Number(it.sellingPriceCents) || 0) / 100).toFixed(2),
        ((Number(it.quantityOnHand) * Number(it.unitCostCents)) / 100).toFixed(2),
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Inventory Management</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Stock valuation ({formatMoney(totalInventoryValue, org.currency)} on hand) · Auto-posts Inventory &amp; COGS journals
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportInventoryCsv}
            disabled={visibleItems.length === 0}
            className="px-3 py-2 text-xs font-medium bg-[#2b2f36] text-gray-200 border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <Plus className="w-4 h-4" /> Add SKU Item
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Active SKUs</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{items.length}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Total Units On Hand</div>
          <div className="font-ledger text-lg font-bold text-white mt-0.5 tabular-nums">{totalUnits}</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3.5">
          <div className="text-[11px] text-gray-400">Stock Valuation</div>
          <div className="font-ledger text-lg font-bold text-[#f5a623] mt-0.5 tabular-nums">{formatMoney(totalInventoryValue, org.currency)}</div>
        </div>
      </div>

      <div className="flex justify-end">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
          <input
            type="search"
            value={invSearch}
            onChange={(e) => setInvSearch(e.target.value)}
            placeholder="Search SKU or item name..."
            className="pl-8 pr-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg w-56 focus:outline-none focus:border-[#f5a623]"
          />
        </div>
      </div>

      {error && <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">{error}</div>}

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">SKU</th>
                <th className="text-left px-4 py-2.5">Item Name</th>
                <th className="text-left px-4 py-2.5">Valuation</th>
                <th className="text-right px-4 py-2.5">Qty On Hand</th>
                <th className="text-right px-4 py-2.5">Unit Cost</th>
                <th className="text-right px-4 py-2.5">Stock Value</th>
                <th className="text-right px-4 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                    {items.length === 0 ? 'No inventory SKUs added yet.' : 'No matching SKUs.'}
                  </td>
                </tr>
              ) : (
                visibleItems.map((it) => (
                  <tr key={it.id} className="hover:bg-[#1c1f24]/60 transition">
                    <td className="px-4 py-2.5 font-ledger text-[#f5a623] tabular-nums">{it.sku}</td>
                    <td className="px-4 py-2.5 font-medium text-white">{it.name}</td>
                    <td className="px-4 py-2.5 uppercase text-gray-400">{it.valuationMethod.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">{it.quantityOnHand}</td>
                    <td className="px-4 py-2.5 text-right font-ledger text-gray-300 tabular-nums">{formatMoney(it.unitCostCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">
                      {formatMoney(Number(it.quantityOnHand) * Number(it.unitCostCents), org.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setMoveTarget(it);
                          setMoveUnitCost((Number(it.unitCostCents) / 100).toFixed(2));
                        }}
                        className="px-2.5 py-1 bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-lg hover:border-[#f5a623] hover:text-[#f5a623] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Package className="w-3 h-3" /> Stock Movement
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {movements.length > 0 && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
            Recent Stock Movements
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  <th className="text-left px-4 py-2">Date</th>
                  <th className="text-left px-4 py-2">Type</th>
                  <th className="text-right px-4 py-2">Qty Delta</th>
                  <th className="text-right px-4 py-2">Total Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800">
                {movements.slice(0, 10).map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2 font-ledger text-gray-300">{m.movementDate}</td>
                    <td className="px-4 py-2 capitalize text-gray-200">{m.movementType}</td>
                    <td className={`px-4 py-2 text-right font-ledger tabular-nums ${m.quantityDelta > 0 ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="px-4 py-2 text-right font-ledger text-white tabular-nums">{formatMoney(m.totalCostCents, org.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal isOpen={showAdd} onClose={() => setShowAdd(false)} title="Add Inventory SKU">
        <form onSubmit={handleAdd} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">SKU Code *</label>
              <input type="text" required value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU-101" className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger placeholder:text-gray-500 focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Valuation</label>
              <select value={valuationMethod} onChange={(e) => setValuationMethod(e.target.value as any)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                <option value="weighted_average">Weighted Average</option>
                <option value="fifo">FIFO</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Item Name *</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Unit Cost ({org.currency})</label>
              <input type="number" step="0.01" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Selling Price ({org.currency})</label>
              <input type="number" step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">Save Item</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(moveTarget)} onClose={() => setMoveTarget(null)} title={`Record Stock Movement — ${moveTarget?.name || ''}`}>
        <form onSubmit={handleMovement} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Movement Type</label>
              <select value={movementType} onChange={(e) => setMovementType(e.target.value)} className="w-full px-2 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                <option value="purchase">Purchase (+)</option>
                <option value="sale">Sale / COGS (-)</option>
                <option value="return">Customer Return (+)</option>
                <option value="damaged">Damaged / Write-off (-)</option>
                <option value="adjustment">Adjustment (-)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Quantity</label>
              <input type="number" min={1} required value={quantity} onChange={(e) => setQuantity(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Unit Cost</label>
              <input type="number" step="0.01" value={moveUnitCost} onChange={(e) => setMoveUnitCost(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button type="button" onClick={() => setMoveTarget(null)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">Post Stock & GL Entry</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function TaxationView({
  org,
  configs,
  filings,
  employees,
  liveEstimates,
  onRefresh,
  onOrgUpdated,
  onFilingCreated,
  onOpenProfile,
}: {
  org: Organization;
  configs: any[];
  filings: any[];
  employees?: any[];
  liveEstimates: {
    gstOutputCents: number;
    gstInputCents: number;
    netGstEstimatedCents: number;
    payePayableCents: number;
    incomeTaxEstimatedCents?: number;
    taxableProfitCents?: number;
  } | null;
  onRefresh: () => void;
  onOrgUpdated?: (org: Organization) => void;
  onFilingCreated?: (filing: any) => void;
  onOpenProfile?: () => void;
}) {
  const [startDate, setStartDate] = useState(`${new Date().getUTCFullYear()}-01-01`);
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [periodLabel, setPeriodLabel] = useState(`GST Return ${new Date().toISOString().slice(0, 7)}`);
  const [approveReturn, setApproveReturn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filingType, setFilingType] = useState<'gst' | 'paye' | 'paye_s1' | 'paye_s6' | 'income_tax'>('gst');
  const [selectedS1EmployeeId, setSelectedS1EmployeeId] = useState('');
  const [submissionEmail, setSubmissionEmail] = useState('lodgements@irc.gov.pg');
  const [remittanceFile, setRemittanceFile] = useState<File | null>(null);
  const [submissionBusyId, setSubmissionBusyId] = useState<number | null>(null);
  const [selectedFilingIds, setSelectedFilingIds] = useState<number[]>([]);
  const [bulkSubmissionBusy, setBulkSubmissionBusy] = useState(false);
  const [deletingFilingId, setDeletingFilingId] = useState<number | null>(null);
  const [filingMessage, setFilingMessage] = useState('');
  const [taxTinNumber, setTaxTinNumber] = useState((org.tinNumber || '').trim());
  const [previewFiling, setPreviewFiling] = useState<any | null>(null);
  const [officialPdfUrl, setOfficialPdfUrl] = useState('');
  const [previewUnsaved, setPreviewUnsaved] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [s1PreviewFilings, setS1PreviewFilings] = useState<any[]>([]);
  const [preparedFilings, setPreparedFilings] = useState<any[]>(filings);

  useEffect(() => {
    setTaxTinNumber((org.tinNumber || '').trim());
  }, [org.id, org.tinNumber]);

  useEffect(() => {
    setPreparedFilings((current) => {
      const merged = new Map<string, any>();
      for (const filing of current) merged.set(String(filing.id), filing);
      for (const filing of filings) merged.set(String(filing.id), filing);
      return [...merged.values()].sort((a, b) =>
        String(b.endDate || '').localeCompare(String(a.endDate || ''))
      );
    });
  }, [filings]);

  useEffect(() => {
    let cancelled = false;
    let createdUrl = '';

    const fillOfficialForm = async () => {
      if (!previewFiling) {
        setOfficialPdfUrl('');
        return;
      }

      const templateByType: Record<string, string> = {
        gst: '/official-forms/IRC-G1-Goods-and-Services-Tax-Return.pdf',
        paye: '/official-forms/IRC-S2-Salary-Wages-Tax-Remittance.pdf',
        paye_s1: '/official-forms/IRC-S1-Salary-Wages-Statement.pdf',
        paye_s6: '/official-forms/IRC-S6-Annual-Reconciliation.pdf',
        income_tax: org.entityType === 'company'
          ? '/official-forms/IRC-Form-C-2023.pdf'
          : '/official-forms/IRC-Form-I-2023.pdf',
      };
      const templateUrl = templateByType[String(previewFiling.taxType || '')];
      if (!templateUrl) {
        setOfficialPdfUrl('');
        return;
      }

      try {
        const response = await fetch(templateUrl);
        if (!response.ok) throw new Error(`Official form not found (${response.status})`);
        const taxType = String(previewFiling.taxType || '') as 'gst' | 'paye' | 'paye_s1' | 'paye_s6' | 'income_tax';
        const bytes = await buildFilledOfficialIrcPdfBytes({
          templateBytes: await response.arrayBuffer(),
          taxType,
          entityType: org.entityType === 'company' ? 'company' : 'business',
          orgName: org.legalName || org.name,
          tinNumber: (org.tinNumber || taxTinNumber || '').trim(),
          emailAddress: org.contactEmail || org.driveConnectedEmail || '',
          phoneNumber: org.contactPhone || '',
          mailingAddress: org.mailingAddress || org.streetAddress || '',
          streetAddress: org.streetAddress || '',
          poBox: org.poBox || '',
          province: org.province || '',
          city: org.city || '',
          postalCode: org.postalCode || '',
          country: org.country || 'Papua New Guinea',
          filing: previewFiling,
          employeeName: taxType === 'paye_s1'
            ? String(previewFiling.previewData?.fullName || '')
            : undefined,
          employeeTin: taxType === 'paye_s1'
            ? String(previewFiling.previewData?.tinNumber || '')
            : undefined,
          employeeEmail: taxType === 'paye_s1'
            ? String(previewFiling.previewData?.email || '')
            : undefined,
          employeePhone: taxType === 'paye_s1'
            ? String(previewFiling.previewData?.phone || '')
            : undefined,
          employeeAddress: taxType === 'paye_s1'
            ? String(previewFiling.previewData?.address || '')
            : undefined,
          dependantCount: taxType === 'paye_s1'
            ? Number(previewFiling.previewData?.dependantCount || 0)
            : undefined,
          taxResidency: taxType === 'paye_s1'
            ? String(previewFiling.previewData?.taxResidency || 'resident') as 'resident' | 'non_resident'
            : undefined,
          grossCents: taxType === 'paye_s1'
            ? Number(previewFiling.previewData?.grossCents || 0)
            : undefined,
          payeCents: taxType === 'paye_s1'
            ? Number(previewFiling.previewData?.payeCents || 0)
            : undefined,
          eSignatureDataUrl: org.eSignatureDataUrl || '',
          commonSealDataUrl: org.commonSealDataUrl || '',
        });
        const pdfBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        createdUrl = URL.createObjectURL(new Blob([pdfBuffer], { type: 'application/pdf' }));
        if (!cancelled) setOfficialPdfUrl(createdUrl);
      } catch {
        if (!cancelled) setOfficialPdfUrl('');
      }
    };

    void fillOfficialForm();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [
    previewFiling,
    org.legalName,
    org.name,
    org.tinNumber,
    org.entityType,
    org.eSignatureDataUrl,
    org.commonSealDataUrl,
    taxTinNumber,
  ]);

  const getSubmissionRecipient = (taxType: string) => {

    if (taxType === 'paye') return 'lodgements@irc.gov.pg';
    return 'lodgements@irc.gov.pg';
  };

  const handleFilingTypeChange = (taxType: typeof filingType) => {
    setFilingType(taxType);
    if (taxType !== 'paye_s1') setSelectedS1EmployeeId('');
    setSubmissionEmail(getSubmissionRecipient(taxType));
    setPeriodLabel(
      taxType === 'gst'
        ? `GST Return ${new Date().toISOString().slice(0, 7)}`
        : taxType === 'paye'
          ? `IRC S2 - SWT / PAYE Remittance ${new Date().toISOString().slice(0, 7)}`
          : taxType === 'paye_s1'
            ? `IRC S1 - Employee Salary & Wages Statements ${new Date().toISOString().slice(0, 7)}`
            : taxType === 'paye_s6'
              ? `S6 Annual Salary and Wages Reconciliation ${new Date().getUTCFullYear()}`
              : `Income Tax Return ${new Date().getUTCFullYear()}`
    );
  };

  const buildMappedFormFields = (taxType: typeof filingType, resolvedTin = taxTinNumber.trim() || (org.tinNumber || '').trim()) => {
    const liability = taxType === 'gst'
      ? liveEstimates?.netGstEstimatedCents || 0
      : taxType === 'paye'
        ? liveEstimates?.payePayableCents || 0
        : taxType === 'paye_s1'
          ? 0
          : taxType === 'paye_s6'
          ? liveEstimates?.payePayableCents || 0
          : taxType === 'income_tax'
            ? liveEstimates?.incomeTaxEstimatedCents || 0
            : 0;
    const common = [
      { fieldName: 'Name of Taxpayer', value: org.legalName || org.name, confidence: 'mapped' },
      { fieldName: 'Taxpayer Identification Number (TIN)', value: resolvedTin, confidence: resolvedTin ? 'mapped' : 'review' },
      { fieldName: 'Period / Return Label', value: periodLabel, confidence: 'mapped' },
      { fieldName: 'Period Start Date', value: startDate, confidence: 'mapped' },
      { fieldName: 'Period End Date', value: endDate, confidence: 'mapped' },
      { fieldName: 'Official Submission Email', value: submissionEmail, confidence: 'mapped' },
      { fieldName: 'Payment / Remittance Proof', value: remittanceFile?.name || '', confidence: remittanceFile ? 'mapped' : 'review' },
    ];

    if (taxType === 'gst') {
      return [
        ...common,
        { fieldName: 'FORM G1 - Line 10 Total Sales', value: ((liveEstimates?.gstOutputCents || 0) / 100).toFixed(2), confidence: 'calculated' },
        { fieldName: 'FORM G1 - Line 80 GST Paid on Business Inputs', value: ((liveEstimates?.gstInputCents || 0) / 100).toFixed(2), confidence: 'calculated' },
        { fieldName: 'FORM G1 - Line 120 Input Credits', value: ((liveEstimates?.gstInputCents || 0) / 100).toFixed(2), confidence: 'calculated' },
        { fieldName: 'FORM G1 - Line 150/160 GST Payable or Refundable', value: (liability / 100).toFixed(2), confidence: 'calculated' },
      ];
    }
    if (taxType === 'paye') {
      return [
        ...common,
        { fieldName: 'FORM S2 - SWT / PAYE Remittance Amount', value: (liability / 100).toFixed(2), confidence: 'calculated' },
        { fieldName: 'FORM S2 - Remittance Period Month', value: endDate.slice(0, 7), confidence: 'mapped' },
      ];
    }
    if (taxType === 'paye_s1') {
      return [
        ...common,
        { fieldName: 'FORM S1 - Employee Statements', value: 'Computed individually from payroll by employee', confidence: 'calculated' },
        { fieldName: 'FORM S1 - Income Year', value: endDate.slice(0, 4), confidence: 'mapped' },
      ];
    }
    if (taxType === 'paye_s6') {
      return [
        ...common,
        { fieldName: 'FORM S6 - Annual SWT Reconciliation', value: (liability / 100).toFixed(2), confidence: 'calculated' },
        { fieldName: 'FORM S6 - Deduction Period', value: `1 January to 31 December ${endDate.slice(0, 4)}`, confidence: 'mapped' },
      ];
    }
    return [
      ...common,
      { fieldName: org.entityType === 'company' ? 'IRC Form C 2023' : 'IRC Form I 2023', value: org.entityType === 'company' ? 'Company Income Tax Return' : 'Business / Sole-Trader Income Tax Return', confidence: 'mapped' },
      { fieldName: 'Income Tax - Taxable Profit', value: (((liveEstimates?.taxableProfitCents || 0) / 100).toFixed(2)), confidence: 'calculated' },
      { fieldName: 'Income Tax Liability', value: (liability / 100).toFixed(2), confidence: 'calculated' },
    ];
  };

  const handleToggleRule = async (cfg: any) => {
    await mybukApi.saveTaxConfig(org.id, {
      id: cfg.id,
      ratePercent: cfg.rateBps / 100,
      isActive: !cfg.isActive,
      notes: cfg.notes,
    });
    onRefresh();
  };

  const handleCreateFiling = async (e: React.FormEvent) => {
    e.preventDefault();
    const enteredTin = taxTinNumber.trim();
    if (!enteredTin) {
      setFilingMessage('Enter the organization IRC TIN before preparing or submitting a tax return.');
      return;
    }
    let effectiveOrg = org;
    if (enteredTin !== (org.tinNumber || '').trim()) {
      try {
        const result = await mybukApi.updateOrgSettings(org.id, { tinNumber: enteredTin });
        if (result?.organization) {
          effectiveOrg = { ...org, ...result.organization };
          if (onOrgUpdated) onOrgUpdated(effectiveOrg);
        }
      } catch (err: any) {
        setFilingMessage(err?.message || 'Unable to save the IRC TIN.');
        return;
      }
    }
    setBusy(true);
    setFilingMessage('');
    try {
      if (filingType === 'paye_s1') {
        const selectedEmployee = (employees || []).find((employee) =>
          String(employee.id) === selectedS1EmployeeId
        );
        const aggregate = await mybukApi.createTaxFiling(org.id, {
          taxType: 'paye',
          periodLabel,
          startDate,
          endDate,
          approveReturn,
          submissionEmail: submissionEmail.trim(),
          remittanceFileName: '',
          uploadedFormFileName: '',
          mappedFormFields: buildMappedFormFields('paye', enteredTin),
          persist: false,
        });
        let statements = Array.isArray(aggregate?.filing?.previewData?.s1Statements)
          ? aggregate.filing.previewData.s1Statements
          : [];
        if (selectedEmployee) {
          const employeeId = String(selectedEmployee.id);
          const employeeCode = String(selectedEmployee.employeeCode || '').trim();
          const employeeName = String(selectedEmployee.fullName || '').trim();
          statements = statements.filter((statement: any) =>
            String(statement.employeeId || '') === employeeId ||
            (employeeCode && String(statement.employeeCode || '') === employeeCode) ||
            (employeeName && String(statement.fullName || '').trim() === employeeName)
          );
        }
        if (statements.length === 0) {
          setS1PreviewFilings([]);
          setPreviewFiling(null);
          setFilingMessage('No payroll employee statements are available for the selected period.');
          return;
        }
        const previews: any[] = [];
        for (const statement of statements) {
          const employeeName = String(statement.fullName || 'Employee');
          const employeeResult = await mybukApi.createTaxFiling(org.id, {
            taxType: 'paye_s1',
            periodLabel: `IRC S1 - ${employeeName}`,
            startDate: String(statement.periodStart || startDate),
            endDate: String(statement.periodEnd || endDate),
            approveReturn,
            submissionEmail: submissionEmail.trim(),
            remittanceFileName: '',
            uploadedFormFileName: '',
            mappedFormFields: [
              ...buildMappedFormFields('paye_s1', enteredTin),
              { fieldName: 'Employee Name', value: employeeName, confidence: 'mapped' },
              { fieldName: 'Employee TIN', value: String(statement.tinNumber || ''), confidence: statement.tinNumber ? 'mapped' : 'review' },
            ],
            previewData: statement,
            persist: false,
          });
          if (employeeResult?.filing) previews.push(employeeResult.filing);
        }
        setS1PreviewFilings(previews);
        setPreviewFiling(previews[0] || null);
        setPreviewUnsaved(true);
        setFilingMessage(
          `${previews.length} employee IRC S1 Statement${previews.length === 1 ? '' : 's'} computed. Review and save each statement.`
        );
      } else {
      const result = await mybukApi.createTaxFiling(org.id, {
        taxType: filingType,
        periodLabel,
        startDate,
        endDate,
        approveReturn,
        submissionEmail: submissionEmail.trim(),
        remittanceFileName: remittanceFile?.name || '',
        uploadedFormFileName: '',
        mappedFormFields: buildMappedFormFields(filingType, enteredTin),
        persist: false,
      });
      if (result?.filing) {
        setPreviewFiling(result.filing);
        setPreviewUnsaved(true);
        setFilingMessage(
          'Tax return computed. Review the preview, then choose Save Tax Return.'
        );
      }
      }
      void syncDriveFolderInteraction({
        org: effectiveOrg,
        folderPath: ['Tax Records', (endDate || new Date().toISOString()).slice(0, 4)],
        onRootSynced: (_, upd) => {
          if (upd && onOrgUpdated) onOrgUpdated(upd);
        },
      });
      onRefresh();
    } catch (err: any) {
      setFilingMessage(
        err?.message
          ? `Unable to prepare tax return: ${err.message}`
          : 'Unable to prepare tax return. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSavePreview = async () => {
    if (!previewFiling) return;
    setSaveBusy(true);
    setFilingMessage('');
    try {
      if (
        previewFiling.taxType === 'paye_s1' &&
        s1PreviewFilings.length > 0
      ) {
        const savedFilings: any[] = [];
        for (const preview of s1PreviewFilings) {
          const result = await mybukApi.createTaxFiling(org.id, {
            taxType: 'paye_s1',
            periodLabel: preview.periodLabel,
            startDate: preview.startDate,
            endDate: preview.endDate,
            approveReturn,
            submissionEmail: preview.submissionEmail || submissionEmail.trim(),
            remittanceFileName: '',
            uploadedFormFileName: '',
            mappedFormFields: preview.mappedFormFields || [],
            previewData: preview.previewData,
            persist: true,
          });
          if (result?.filing) savedFilings.push(result.filing);
        }
        if (savedFilings.length > 0) {
          setPreparedFilings((current) =>
            [...savedFilings, ...current.filter((filing) =>
              !savedFilings.some((saved) => Number(saved.id) === Number(filing.id))
            )].sort((a, b) => String(b.endDate || '').localeCompare(String(a.endDate || '')))
          );
          setPreviewFiling(savedFilings[0]);
          setPreviewUnsaved(false);
          onFilingCreated?.(savedFilings[0]);
          setFilingMessage(
            `${savedFilings.length} employee IRC S1 Statement${savedFilings.length === 1 ? '' : 's'} saved.`
          );
        }
        setS1PreviewFilings([]);
      } else {
      const result = await mybukApi.createTaxFiling(org.id, {
        taxType: previewFiling.taxType,
        periodLabel: previewFiling.periodLabel,
        startDate: previewFiling.startDate,
        endDate: previewFiling.endDate,
        approveReturn,
        submissionEmail: previewFiling.submissionEmail || submissionEmail.trim(),
        remittanceFileName: remittanceFile?.name || previewFiling.remittanceFileName || '',
        uploadedFormFileName: '',
        mappedFormFields: previewFiling.mappedFormFields || [],
        persist: true,
      });
      if (result?.filing) {
        setPreparedFilings((current) => [
          result.filing,
          ...current.filter((filing) => Number(filing.id) !== Number(result.filing.id)),
        ].sort((a, b) => String(b.endDate || '').localeCompare(String(a.endDate || ''))));
        setPreviewFiling(result.filing);
        setPreviewUnsaved(false);
        onFilingCreated?.(result.filing);
        setFilingMessage(
          result.filing.status === 'approved_for_filing'
            ? 'Tax return saved and approved for filing.'
            : 'Tax return saved as estimated.'
        );
      }
      }
    } catch (err: any) {
      setFilingMessage(err?.message || 'Unable to save the computed tax return.');
    } finally {
      setSaveBusy(false);
    }
  };

  const handleDeleteFiling = async (filing: any) => {
    if (filing.status === 'submitted') {
      setFilingMessage('Submitted tax returns cannot be deleted.');
      return;
    }
    const confirmed = window.confirm(
      `Delete ${filing.periodLabel || 'this prepared tax return'}? This cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingFilingId(Number(filing.id));
    setFilingMessage('');
    try {
      await mybukApi.deleteTaxFiling(org.id, Number(filing.id));
      setPreparedFilings((current) =>
        current.filter((item) => Number(item.id) !== Number(filing.id))
      );
      if (Number(previewFiling?.id) === Number(filing.id)) setPreviewFiling(null);
      setFilingMessage('Prepared tax return deleted.');
      onRefresh();
    } catch (err: any) {
      setFilingMessage(err?.message || 'Unable to delete the prepared tax return.');
    } finally {
      setDeletingFilingId(null);
    }
  };

  const handleSubmitSelectedFilings = async (mode: 'combined' | 'separate') => {
    const selected = preparedFilings.filter((filing) =>
      selectedFilingIds.includes(Number(filing.id)) &&
      filing.status === 'approved_for_filing'
    );
    if (selected.length === 0) {
      setFilingMessage('Select at least one approved tax return or employee S1 statement.');
      return;
    }
    if (!taxTinNumber.trim()) {
      setFilingMessage('Enter the organization IRC TIN before submitting selected filings.');
      return;
    }
    setBulkSubmissionBusy(true);
    setFilingMessage('');
    try {
      if (mode === 'separate') {
        for (const filing of selected) {
          await handleSubmitFiling(filing);
        }
        setFilingMessage(`${selected.length} selected filing${selected.length === 1 ? '' : 's'} submitted separately.`);
      } else {
        const token = getWorkspaceAccessToken();
        if (!token) throw new Error('Your workspace account session is unavailable. Please sign in again.');
        const attachments: Array<{ fileName: string; mimeType?: string; base64: string }> = [];
        if (remittanceFile) {
          attachments.push({
            fileName: remittanceFile.name,
            mimeType: remittanceFile.type || 'application/octet-stream',
            base64: await fileToBase64(remittanceFile),
          });
        }
        for (const filing of selected) {
          const taxType = String(filing.taxType || 'gst');
          const templateByType: Record<string, { url: string; fileName: string }> = {
            gst: { url: '/official-forms/IRC-G1-Goods-and-Services-Tax-Return.pdf', fileName: `IRC-G1-Return-${filing.endDate}.pdf` },
            paye: { url: '/official-forms/IRC-S2-Salary-Wages-Tax-Remittance.pdf', fileName: `IRC-S2-Remittance-${filing.endDate}.pdf` },
            paye_s1: {
              url: '/official-forms/IRC-S1-Salary-Wages-Statement.pdf',
              fileName: `IRC-S1-${String(filing.previewData?.fullName || filing.periodLabel || 'Employee').replace(/[^a-z0-9_-]+/gi, '-')}-${filing.endDate}.pdf`,
            },
            paye_s6: { url: '/official-forms/IRC-S6-Annual-Reconciliation.pdf', fileName: `IRC-S6-Reconciliation-${filing.endDate}.pdf` },
            income_tax: {
              url: org.entityType === 'company'
                ? '/official-forms/IRC-Form-C-2023.pdf'
                : '/official-forms/IRC-Form-I-2023.pdf',
              fileName: `IRC-Income-Tax-${filing.endDate}.pdf`,
            },
          };
          const template = templateByType[taxType];
          if (!template) continue;
          const response = await fetch(template.url);
          if (!response.ok) continue;
          const officialBytes = await buildFilledOfficialIrcPdfBytes({
            templateBytes: await response.arrayBuffer(),
            taxType: taxType as 'gst' | 'paye' | 'paye_s1' | 'paye_s6' | 'income_tax',
            entityType: org.entityType === 'company' ? 'company' : 'business',
            orgName: org.legalName || org.name,
            tinNumber: taxTinNumber.trim() || org.tinNumber || '',
            emailAddress: org.contactEmail || org.driveConnectedEmail || '',
            phoneNumber: org.contactPhone || '',
            mailingAddress: org.mailingAddress || org.streetAddress || '',
            streetAddress: org.streetAddress || '',
            poBox: org.poBox || '',
            province: org.province || '',
            city: org.city || '',
            postalCode: org.postalCode || '',
            country: org.country || 'Papua New Guinea',
            filing,
            ...(taxType === 'paye_s1'
              ? {
                  employeeName: String(filing.previewData?.fullName || ''),
                  employeeTin: String(filing.previewData?.tinNumber || ''),
                  employeeEmail: String(filing.previewData?.email || ''),
                  employeePhone: String(filing.previewData?.phone || ''),
                  employeeAddress: String(filing.previewData?.address || ''),
                  dependantCount: Number(filing.previewData?.dependantCount || 0),
                  taxResidency: filing.previewData?.taxResidency === 'non_resident'
                    ? 'non_resident'
                    : 'resident',
                  grossCents: Number(filing.previewData?.grossCents || 0),
                  payeCents: Number(filing.previewData?.payeCents || 0),
                }
              : {}),
            eSignatureDataUrl: org.eSignatureDataUrl || '',
            commonSealDataUrl: org.commonSealDataUrl || '',
          });
          attachments.push({
            fileName: template.fileName,
            mimeType: 'application/pdf',
            base64: uint8ArrayToBase64(officialBytes),
          });
        }
        await sendWorkspaceEmail({
          accessToken: token,
          toEmail: submissionEmail.trim() || 'lodgements@irc.gov.pg',
          subject: `${org.name} - ${selected.length} MyBUK IRC Filing${selected.length === 1 ? '' : 's'}`,
          bodyText:
            `Dear Internal Revenue Commission (IRC),\n\n` +
            `Please find ${selected.length} computed IRC filing${selected.length === 1 ? '' : 's'} attached for ${org.name}.\n` +
            `TIN: ${taxTinNumber.trim() || org.tinNumber || 'Not provided'}\n\n` +
            selected.map((filing) => `- ${filing.periodLabel}`).join('\n') +
            `\n\nSubmitted through MyBUK for review and lodgement.`,
          attachments,
          provider: getWorkspaceProvider(),
        });
        for (const filing of selected) {
          await mybukApi.markTaxFilingSubmitted(org.id, Number(filing.id), {
            submittedToEmail: submissionEmail.trim() || 'lodgements@irc.gov.pg',
            remittanceFileName: remittanceFile?.name || filing.remittanceFileName || '',
            uploadedFormFileName: '',
            mappedFormFields: Array.isArray(filing.mappedFormFields) ? filing.mappedFormFields : [],
          });
        }
        setPreviewFiling(null);
        setFilingMessage(`${selected.length} selected filing${selected.length === 1 ? '' : 's'} sent once to IRC.`);
        onRefresh();
      }
    } catch (err: any) {
      setFilingMessage(err?.message || 'Unable to submit selected tax filings.');
    } finally {
      setBulkSubmissionBusy(false);
    }
  };

  const handleSubmitFiling = async (filing: any) => {
    if (filing.status !== 'approved_for_filing') {
      setFilingMessage('Approve and calculate the return before submission.');
      return;
    }
    const enteredTin = taxTinNumber.trim();
    if (!enteredTin) {
      setFilingMessage('Enter the organization IRC TIN before submitting this tax return.');
      return;
    }
    if (enteredTin !== (org.tinNumber || '').trim()) {
      try {
        const result = await mybukApi.updateOrgSettings(org.id, { tinNumber: enteredTin });
        if (result?.organization && onOrgUpdated) onOrgUpdated(result.organization);
      } catch (err: any) {
        setFilingMessage(err?.message || 'Unable to save the IRC TIN.');
        return;
      }
    }
    const taxType = String(filing.taxType || 'gst');
    if (
      !remittanceFile &&
      !filing.remittanceFileName &&
      taxType !== 'paye' &&
      taxType !== 'paye_s1' &&
      taxType !== 'paye_s6'
    ) {
      setFilingMessage('Upload the payment or remittance proof before submitting this return.');
      return;
    }
    setSubmissionBusyId(Number(filing.id));
    setFilingMessage('');
    try {
      let token = getWorkspaceAccessToken();
      if (!token) throw new Error('Your workspace account session is unavailable. Please sign in again.');

      const toEmail = String(filing.submissionEmail || getSubmissionRecipient(taxType)).trim();
      const recipientLabel = 'Internal Revenue Commission (IRC)';
      const liability = Number(filing.estimatedLiabilityCents || 0) / 100;
      const attachments: Array<{ fileName: string; mimeType?: string; base64: string }> = [];
      const submittedMappedFields = Array.isArray(filing.mappedFormFields)
        ? filing.mappedFormFields
        : [];

      if (remittanceFile) {
        attachments.push({
          fileName: remittanceFile.name,
          mimeType: remittanceFile.type || 'application/octet-stream',
          base64: await fileToBase64(remittanceFile),
        });
      }

      const resolvedTin = (org.tinNumber || enteredTin || '').trim();
      const templateByType: Record<string, { url: string; fileName: string }> = {
        gst: {
          url: '/official-forms/IRC-G1-Goods-and-Services-Tax-Return.pdf',
          fileName: `IRC-G1-Return-${filing.endDate}.pdf`,
        },
        paye: {
          url: '/official-forms/IRC-S2-Salary-Wages-Tax-Remittance.pdf',
          fileName: `IRC-S2-Remittance-${filing.endDate}.pdf`,
        },
        paye_s1: {
          url: '/official-forms/IRC-S1-Salary-Wages-Statement.pdf',
          fileName: `IRC-S1-${String(filing.previewData?.fullName || filing.periodLabel || 'Employee').replace(/[^a-z0-9_-]+/gi, '-')}-${filing.endDate}.pdf`,
        },
        paye_s6: {
          url: '/official-forms/IRC-S6-Annual-Reconciliation.pdf',
          fileName: `IRC-S6-Reconciliation-${filing.endDate}.pdf`,
        },
        income_tax: {
          url:
            org.entityType === 'company'
              ? '/official-forms/IRC-Form-C-2023.pdf'
              : '/official-forms/IRC-Form-I-2023.pdf',
          fileName:
            org.entityType === 'company'
              ? `IRC-Form-C-2023-${filing.endDate}.pdf`
              : `IRC-Form-I-2023-${filing.endDate}.pdf`,
        },
      };
      const formTemplate = templateByType[taxType];
      if (formTemplate) {
        try {
          const response = await fetch(formTemplate.url);
          if (response.ok) {
            const officialBytes = await buildFilledOfficialIrcPdfBytes({
              templateBytes: await response.arrayBuffer(),
              taxType: taxType as 'gst' | 'paye' | 'paye_s1' | 'paye_s6' | 'income_tax',
              entityType: org.entityType === 'company' ? 'company' : 'business',
              orgName: org.legalName || org.name,
              tinNumber: resolvedTin,
              emailAddress: org.contactEmail || org.driveConnectedEmail || '',
              phoneNumber: org.contactPhone || '',
              mailingAddress: org.mailingAddress || org.streetAddress || '',
              streetAddress: org.streetAddress || '',
              poBox: org.poBox || '',
              province: org.province || '',
              city: org.city || '',
              postalCode: org.postalCode || '',
              country: org.country || 'Papua New Guinea',
              filing,
              ...(taxType === 'paye_s1'
                ? {
                    employeeName: String(filing.previewData?.fullName || ''),
                    employeeTin: String(filing.previewData?.tinNumber || ''),
                    employeeEmail: String(filing.previewData?.email || ''),
                    employeePhone: String(filing.previewData?.phone || ''),
                    employeeAddress: String(filing.previewData?.address || ''),
                    dependantCount: Number(filing.previewData?.dependantCount || 0),
                    taxResidency: filing.previewData?.taxResidency === 'non_resident'
                      ? 'non_resident'
                      : 'resident',
                    grossCents: Number(filing.previewData?.grossCents || 0),
                    payeCents: Number(filing.previewData?.payeCents || 0),
                  }
                : {}),
              eSignatureDataUrl: org.eSignatureDataUrl || '',
              commonSealDataUrl: org.commonSealDataUrl || '',
            });
            attachments.push({
              fileName: formTemplate.fileName,
              mimeType: 'application/pdf',
              base64: uint8ArrayToBase64(officialBytes),
            });
          }
        } catch {
          // Proceed with CSV & S1 attachments if template fetch is unavailable
        }
      }

      if (taxType === 'paye') {
        const s1Statements = Array.isArray(filing.previewData?.s1Statements)
          ? filing.previewData.s1Statements
          : [];
        if (s1Statements.length > 0) {
          try {
            const templateResponse = await fetch('/official-forms/IRC-S1-Salary-Wages-Statement.pdf');
            if (templateResponse.ok) {
              const templateBytes = await templateResponse.arrayBuffer();
              for (const statement of s1Statements) {
                const s1Bytes = await buildFilledOfficialIrcPdfBytes({
                  templateBytes,
                  taxType: 'paye_s1',
                  orgName: org.legalName || org.name,
                  tinNumber: resolvedTin,
                  emailAddress: org.contactEmail || org.driveConnectedEmail || '',
                  phoneNumber: org.contactPhone || '',
                  mailingAddress: org.mailingAddress || org.streetAddress || '',
                  streetAddress: org.streetAddress || '',
                  poBox: org.poBox || '',
                  province: org.province || '',
                  city: org.city || '',
                  postalCode: org.postalCode || '',
                  country: org.country || 'Papua New Guinea',
                  employeeName: String(statement.fullName || 'Employee'),
                  employeeTin: String(statement.tinNumber || ''),
                  employeeEmail: String(statement.email || ''),
                  employeePhone: String(statement.phone || ''),
                  employeeAddress: String(statement.address || ''),
                  dependantCount: Number(statement.dependantCount || 0),
                  taxResidency: statement.taxResidency === 'non_resident'
                    ? 'non_resident'
                    : 'resident',
                  grossCents: Number(statement.grossCents || 0),
                  payeCents: Number(statement.payeCents || 0),
                  filing: {
                    startDate: String(statement.periodStart || filing.startDate),
                    endDate: String(statement.periodEnd || filing.endDate),
                    estimatedLiabilityCents: Number(statement.payeCents || 0),
                  },
                  eSignatureDataUrl: org.eSignatureDataUrl || '',
                  commonSealDataUrl: org.commonSealDataUrl || '',
                });
                attachments.push({
                  fileName: `IRC-S1-${String(statement.employeeCode || statement.fullName || 'Employee').replace(/[^a-z0-9_-]+/gi, '-')}-${filing.endDate}.pdf`,
                  mimeType: 'application/pdf',
                  base64: uint8ArrayToBase64(s1Bytes),
                });
              }
            }
          } catch {
            setFilingMessage('S2 prepared, but the monthly S1 attachments could not be generated.');
          }
        }
      }

      const csv = [
        ['Field', 'Value'],
        ['Organisation', org.name],
        ['TIN', resolvedTin],
        ['Return type', taxType],
        ['Period', filing.periodLabel],
        ['Start date', filing.startDate],
        ['End date', filing.endDate],
        ['Output tax', ((Number(filing.outputTaxCents) || 0) / 100).toFixed(2)],
        ['Input tax / credits', ((Number(filing.inputTaxCents) || 0) / 100).toFixed(2)],
        ['Assessed liability', liability.toFixed(2)],
        ...submittedMappedFields
          .filter((field: any) => String(field?.fieldName || '').trim())
          .map((field: any) => [
            `Mapped: ${String(field.fieldName).trim()}`,
            String(field.value ?? '').trim(),
          ]),
      ].map((row: string[]) => row.map((cell: string) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
      attachments.push({
        fileName: `MyBUK-${taxType}-return-${filing.endDate}.csv`,
        mimeType: 'text/csv',
        base64: `data:text/csv;base64,${(() => {
          const bytes = new TextEncoder().encode(csv);
          let binary = '';
          for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
          return btoa(binary);
        })()}`,
      });

      await sendWorkspaceEmail({
        accessToken: token,
        toEmail,
        subject: `${filing.periodLabel} - ${org.name}`,
        bodyText:
          `Dear ${recipientLabel},\n\n` +
          `Please find the ${filing.periodLabel} filing prepared through MyBUK for ${org.name}.` +
          (liability > 0 ? `\nCalculated liability/remittance: ${org.currency} ${liability.toFixed(2)}.` : '') +
          `\nTIN: ${resolvedTin || 'Not provided'}\n\n` +
          `This submission should be reviewed against the official authority portal and lodged only after approval.`,
        attachments,
        provider: getWorkspaceProvider(),
      });
      await mybukApi.markTaxFilingSubmitted(org.id, Number(filing.id), {
        submittedToEmail: toEmail,
        remittanceFileName: remittanceFile?.name || filing.remittanceFileName || '',
        uploadedFormFileName: '',
        mappedFormFields: submittedMappedFields,
      });
      setFilingMessage(
        taxType === 'paye'
          ? `S2 return and computed employee S1 statements submitted to ${toEmail}.`
          : taxType === 'paye_s1'
            ? `Computed employee IRC S1 Statement submitted to ${toEmail}.`
          : `Return submitted to ${toEmail}.`
      );
      setPreviewFiling(null);
      onRefresh();
    } catch (err: any) {
      setFilingMessage(err?.message || 'Could not submit the return.');
    } finally {
      setSubmissionBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Taxation & Compliance (PNG IRC)</h1>
        <p className="text-sm text-gray-400 mt-0.5">
          Configurable GST (10%), Corporate Tax (30%), PAYE, and Withholding Tax · Clear separation of Estimated vs Approved Returns
        </p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4">
          <div className="text-xs text-gray-400">Output GST Collected (2100)</div>
          <div className="font-ledger text-lg font-semibold text-white mt-1 tabular-nums">
            {formatMoney(liveEstimates?.gstOutputCents || 0, org.currency)}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">Estimated from posted GL</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4">
          <div className="text-xs text-gray-400">Input GST Credits (1300)</div>
          <div className="font-ledger text-lg font-semibold text-white mt-1 tabular-nums">
            {formatMoney(liveEstimates?.gstInputCents || 0, org.currency)}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">Estimated from posted GL</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4">
          <div className="text-xs text-gray-400">Net GST Payable / (Refund)</div>
          <div className="font-ledger text-lg font-semibold text-[#f5a623] mt-1 tabular-nums">
            {formatMoney(liveEstimates?.netGstEstimatedCents || 0, org.currency)}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">Estimate pending IRC return</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4">
          <div className="text-xs text-gray-400">IRC S2 — SWT / PAYE Remittance (2200)</div>
          <div className="font-ledger text-lg font-semibold text-white mt-1 tabular-nums">
            {formatMoney(liveEstimates?.payePayableCents || 0, org.currency)}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">Withheld from payroll runs</div>
        </div>
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4">
          <div className="text-xs text-gray-400">Estimated Corporate Income Tax</div>
          <div className="font-ledger text-lg font-semibold text-white mt-1 tabular-nums">
            {formatMoney(liveEstimates?.incomeTaxEstimatedCents || 0, org.currency)}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            30% of taxable profit {formatMoney(liveEstimates?.taxableProfitCents || 0, org.currency)}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
            Configured Tax Rules
          </div>
          <div className="divide-y divide-gray-800">
            {configs.map((c) => (
              <div key={c.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#1c1f24]/40 transition">
                <div>
                  <div className="text-xs font-semibold text-white">
                    {c.name} ({(c.rateBps / 100).toFixed(2)}%)
                  </div>
                  <div className="text-[11px] text-gray-400">{c.authority} · {c.notes}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleRule(c)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border whitespace-nowrap ${
                    c.isActive
                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/80'
                      : 'bg-[#1c1f24] text-gray-400 border-gray-700'
                  }`}
                >
                  {c.isActive ? 'Active' : 'Inactive'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleCreateFiling} className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#f5a623] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-sm font-semibold text-white">Tax Return</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                MyBUK prepares tax calculations from verified Trial Balance figures. Returns are never auto-submitted without explicit approval.
              </p>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Organization IRC TIN *</label>
            <input
              type="text"
              required
              maxLength={100}
              value={taxTinNumber}
              onChange={(e) => setTaxTinNumber(e.target.value)}
              placeholder="Enter the IRC Taxpayer Identification Number"
              className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none"
            />
            {!taxTinNumber.trim() && (
              <div className="mt-1 text-[11px] text-amber-300">TIN is required before a tax return can be prepared or submitted.</div>
            )}
            <div className="mt-1.5 text-[11px] text-gray-400">
              {org.eSignatureDataUrl || org.commonSealDataUrl ? (
                <span>
                  IRC form signing ready:{' '}
                  {[
                    org.eSignatureDataUrl ? 'e-Signature' : null,
                    org.commonSealDataUrl ? 'Common Seal' : null,
                  ]
                    .filter(Boolean)
                    .join(' & ')}{' '}
                  from{' '}
                  {onOpenProfile ? (
                    <button
                      type="button"
                      onClick={onOpenProfile}
                      className="text-[#f5a623] hover:underline font-medium"
                    >
                      Profile
                    </button>
                  ) : (
                    'Profile'
                  )}{' '}
                  will be applied.
                </span>
              ) : (
                <span>
                  Upload entity e-Signature and Common Seal in{' '}
                  {onOpenProfile ? (
                    <button
                      type="button"
                      onClick={onOpenProfile}
                      className="text-[#f5a623] hover:underline font-medium"
                    >
                      Profile
                    </button>
                  ) : (
                    'Profile'
                  )}{' '}
                  to auto-stamp prepared IRC forms.
                </span>
              )}
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Return Period Label</label>
            <input type="text" required value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Return / Remittance Type</label>
              <select
                value={filingType}
                onChange={(e) => handleFilingTypeChange(e.target.value as typeof filingType)}
                className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                <option value="gst">IRC GST Return</option>
                <option value="paye">IRC S2 — SWT / PAYE Remittance</option>
                <option value="paye_s1">IRC S1 — Employee Salary &amp; Wages Statements</option>
                <option value="paye_s6">IRC S6 Annual Reconciliation</option>
                <option value="income_tax">IRC Income Tax Return</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Official Submission Email</label>
              <input
                type="email"
                required
                value={submissionEmail}
                onChange={(e) => setSubmissionEmail(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              />
            </div>
          </div>
          {filingType === 'paye_s1' && (
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">
                Employee for Statement of Earnings
              </label>
              <select
                value={selectedS1EmployeeId}
                onChange={(e) => setSelectedS1EmployeeId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                <option value="">All employees</option>
                {(employees || [])
                  .filter((employee) => String(employee.status || 'active') !== 'inactive')
                  .map((employee) => (
                    <option key={String(employee.id)} value={String(employee.id)}>
                      {employee.fullName} - {employee.employeeCode}
                    </option>
                  ))}
              </select>
            </div>
          )}
          {(filingType === 'gst' || filingType === 'paye' || filingType === 'paye_s1' || filingType === 'paye_s6' || filingType === 'income_tax') && (
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">
                Tax Payment Remittance
              </label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.csv,.xlsx"
                onChange={(e) => setRemittanceFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-gray-300 file:mr-3 file:rounded-lg file:border-0 file:bg-[#f5a623] file:px-3 file:py-2 file:text-xs file:font-bold file:text-gray-950"
              />
              {remittanceFile && (
                <div className="mt-1 text-[11px] text-emerald-300">Attached: {remittanceFile.name}</div>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">End Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-300">
            <input type="checkbox" checked={approveReturn} onChange={(e) => setApproveReturn(e.target.checked)} className="rounded border-gray-600 accent-[#f5a623]" />
            Mark as Approved for Filing (otherwise saved as Estimated)
          </label>
          <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl transition">
            {busy ? 'Computing...' : 'Compute'}
          </button>
        </form>
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          {filingMessage && (
            <div className="px-4 py-2 text-[11px] text-emerald-300 border-b border-gray-700">{filingMessage}</div>
          )}
          <div className="px-4 py-3 border-b border-gray-700 flex items-center justify-between gap-2">
            <div className="font-display text-sm font-semibold text-white">
              Prepared Tax Returns
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {selectedFilingIds.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={bulkSubmissionBusy}
                    onClick={() => void handleSubmitSelectedFilings('combined')}
                    className="px-2.5 py-1.5 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    Send Selected Once
                  </button>
                  <button
                    type="button"
                    disabled={bulkSubmissionBusy}
                    onClick={() => void handleSubmitSelectedFilings('separate')}
                    className="px-2.5 py-1.5 text-xs font-semibold text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623] disabled:opacity-50 whitespace-nowrap"
                  >
                    Send Each Separately
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `MyBUK_Tax_Returns_${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Period Label', 'Start Date', 'End Date', 'Output Tax', 'Input Tax', 'Net Liability', 'Status'],
                    preparedFilings.map((f) => [
                      f.periodLabel,
                      f.startDate,
                      f.endDate,
                      ((Number(f.outputTaxCents) || 0) / 100).toFixed(2),
                      ((Number(f.inputTaxCents) || 0) / 100).toFixed(2),
                      ((Number(f.estimatedLiabilityCents) || 0) / 100).toFixed(2),
                      f.status,
                    ])
                  )
                }
                className="px-2.5 py-1 text-xs font-medium text-gray-200 bg-[#1c1f24] border border-gray-700 rounded-lg hover:bg-gray-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  <th className="w-10 px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label="Select all approved filings"
                      checked={preparedFilings.filter((f) => f.status === 'approved_for_filing').every((f) =>
                        selectedFilingIds.includes(Number(f.id))
                      ) && preparedFilings.some((f) => f.status === 'approved_for_filing')}
                      onChange={(e) => {
                        const approvedIds = preparedFilings
                          .filter((f) => f.status === 'approved_for_filing')
                          .map((f) => Number(f.id));
                        setSelectedFilingIds(e.target.checked ? approvedIds : []);
                      }}
                      className="rounded border-gray-600 accent-[#f5a623]"
                    />
                  </th>
                  <th className="text-left px-4 py-2.5">Period Label</th>
                  <th className="text-left px-4 py-2.5">Return Type</th>
                  <th className="text-left px-4 py-2.5">Dates</th>
                  <th className="text-right px-4 py-2.5">Output Tax</th>
                  <th className="text-right px-4 py-2.5">Input Tax</th>
                  <th className="text-right px-4 py-2.5">Net Liability</th>
                  <th className="text-left px-4 py-2.5">Status</th>
                  <th className="text-right px-4 py-2.5">Submission</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800">
                {preparedFilings.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-gray-400">
                      No tax returns prepared yet. Select a tax type, enter the filing period, and click Compute &amp; Save Tax Return.
                    </td>
                  </tr>
                ) : preparedFilings.map((f) => (
                  <tr key={f.id} className="hover:bg-[#1c1f24]/60 transition">
                    <td className="w-10 px-3 py-2.5 text-center">
                      {f.status === 'approved_for_filing' ? (
                        <input
                          type="checkbox"
                          aria-label={`Select ${f.periodLabel}`}
                          checked={selectedFilingIds.includes(Number(f.id))}
                          onChange={(e) => {
                            const id = Number(f.id);
                            setSelectedFilingIds((current) =>
                              e.target.checked
                                ? [...current.filter((currentId) => currentId !== id), id]
                                : current.filter((currentId) => currentId !== id)
                            );
                          }}
                          className="rounded border-gray-600 accent-[#f5a623]"
                        />
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-white">{f.periodLabel}</td>
                    <td className="px-4 py-2.5 text-gray-300">
                      {String(f.taxType || 'gst').toLowerCase() === 'paye'
                        ? 'IRC S2 — SWT / PAYE'
                        : String(f.taxType || 'gst').toLowerCase() === 'paye_s1'
                          ? 'IRC S1 — Employee Earnings Statement'
                        : String(f.taxType || 'gst').toLowerCase() === 'paye_s6'
                          ? 'IRC S6 — Annual Reconciliation'
                          : String(f.taxType || 'gst').toLowerCase() === 'income_tax'
                            ? (org.entityType === 'company' ? 'IRC Form C — Company Income Tax' : 'IRC Form I — Business Income Tax')
                            : String(f.taxType || 'gst').toUpperCase()}
                    </td>
                    <td className="px-4 py-2.5 font-ledger text-gray-300 tabular-nums">{f.startDate} to {f.endDate}</td>
                    <td className="px-4 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(f.outputTaxCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-ledger text-gray-300 tabular-nums">{formatMoney(f.inputTaxCents, org.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">{formatMoney(f.estimatedLiabilityCents, org.currency)}</td>
                    <td className="px-4 py-2.5">
                      <StatusDotLabel tone={f.status === 'submitted' ? 'emerald' : f.status === 'approved_for_filing' ? 'emerald' : 'amber'}>
                        {f.status === 'submitted'
                          ? 'Submitted'
                          : f.status === 'approved_for_filing'
                            ? 'Approved for Filing'
                            : 'Estimated'}
                      </StatusDotLabel>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {f.status === 'submitted' ? (
                          <span className="text-[11px] text-emerald-300">
                            Sent to {f.submittedToEmail || f.submissionEmail || 'authority'}
                          </span>
                        ) : f.status === 'approved_for_filing' ? (
                          <button
                            type="button"
                            disabled={submissionBusyId === Number(f.id)}
                            onClick={() => {
                              setPreviewUnsaved(false);
                              setPreviewFiling(f);
                            }}
                            className="px-2.5 py-1.5 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-lg disabled:opacity-50 whitespace-nowrap"
                          >
                            Preview & Submit
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewUnsaved(false);
                              setPreviewFiling(f);
                            }}
                            className="px-2.5 py-1.5 text-xs font-semibold text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623] whitespace-nowrap"
                          >
                            Preview
                          </button>
                        )}
                        {f.status !== 'submitted' && (
                          <button
                            type="button"
                            disabled={deletingFilingId === Number(f.id)}
                            onClick={() => void handleDeleteFiling(f)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-red-300 bg-red-950/30 border border-red-800/70 rounded-lg hover:bg-red-950/60 disabled:opacity-50 whitespace-nowrap"
                          >
                            {deletingFilingId === Number(f.id) ? 'Deleting...' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      <Modal
        isOpen={Boolean(previewFiling)}
        onClose={() => {
          setPreviewUnsaved(false);
          setPreviewFiling(null);
        }}
        title={previewFiling ? `${String(previewFiling.taxType || 'Tax').toUpperCase()} Form Preview - ${previewFiling.periodLabel}` : 'Tax Form Preview'}
        size="xl"
        printable
      >
        {previewFiling && (() => {
          const previewFields = Array.isArray(previewFiling.mappedFormFields) ? previewFiling.mappedFormFields : [];
          const previewData = previewFiling.previewData || {};
          const money = (cents: number) => formatMoney(Math.trunc(Number(cents) || 0), org.currency);
          const fieldValue = (name: string) => previewFields.find((field: any) =>
            String(field.fieldName || '').toLowerCase().includes(name.toLowerCase())
          )?.value || '';
          const renderHtmlSignOffBlock = () => (
            <div className="grid grid-cols-2 border-t border-gray-700 bg-gray-50 text-xs">
              <div className="border-r border-gray-400 p-3">
                <div className="font-semibold text-[11px] text-gray-700">AUTHORISED E-SIGNATURE</div>
                <div className="mt-2 h-16 flex items-center justify-start">
                  {org.eSignatureDataUrl ? (
                    <img
                      src={org.eSignatureDataUrl}
                      alt="Authorised Entity e-Signature"
                      className="max-h-14 max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-gray-400 italic">Not uploaded in Profile</span>
                  )}
                </div>
              </div>
              <div className="p-3">
                <div className="font-semibold text-[11px] text-gray-700">ENTITY COMMON SEAL</div>
                <div className="mt-2 h-16 flex items-center justify-start">
                  {org.commonSealDataUrl ? (
                    <img
                      src={org.commonSealDataUrl}
                      alt="Entity Common Seal"
                      className="max-h-16 max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-gray-400 italic">Not uploaded in Profile</span>
                  )}
                </div>
              </div>
            </div>
          );
          return (
            <div className="space-y-4 printable-modal-content">
              {previewFiling.taxType === 'paye_s1' && s1PreviewFilings.length > 0 && (
                <div className="no-print flex flex-wrap gap-2 rounded-xl border border-gray-700 bg-[#25282d] p-3">
                  <span className="w-full text-xs font-semibold text-gray-300">
                    Employee S1 Statements
                  </span>
                  {s1PreviewFilings.map((s1Preview, index) => (
                    <button
                      type="button"
                      key={`${s1Preview.periodLabel}-${index}`}
                      onClick={() => setPreviewFiling(s1Preview)}
                      className={`rounded-lg border px-3 py-2 text-xs transition ${
                        previewFiling.periodLabel === s1Preview.periodLabel
                          ? 'border-[#f5a623] bg-[#f5a623]/15 text-[#f5a623]'
                          : 'border-gray-700 bg-[#1c1f24] text-gray-300 hover:border-gray-500'
                      }`}
                    >
                      {String(s1Preview.previewData?.fullName || s1Preview.periodLabel)}
                    </button>
                  ))}
                </div>
              )}
              {officialPdfUrl ? (
                <div className="official-irc-preview">
                  <object
                    key={officialPdfUrl}
                    data={`${officialPdfUrl}#toolbar=0&navpanes=0&view=FitH`}
                    type="application/pdf"
                    aria-label={`${String(previewFiling.taxType).toUpperCase()} official IRC form`}
                    className="official-irc-pdf"
                  >
                    <div className="flex h-full min-h-[760px] items-center justify-center bg-[#52565d] p-6 text-center text-sm text-white">
                      <a
                        href={officialPdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-[#f5a623] px-4 py-3 font-semibold text-[#f5a623]"
                      >
                        Open the official IRC PDF preview
                      </a>
                    </div>
                  </object>
                  <div className="official-irc-filename no-print">
                    Official IRC form with MyBUK-computed values
                    {org.eSignatureDataUrl || org.commonSealDataUrl ? ' (e-Signature / Common Seal applied)' : ''}
                  </div>
                </div>
              ) : previewFiling.taxType === 'gst' ? (
                <div className="overflow-hidden border-2 border-gray-500 bg-white text-gray-950">
                  <div className="grid grid-cols-[1fr_220px] border-b-2 border-gray-700">
                    <div className="p-4">
                      <div className="text-2xl font-bold">FORM G1</div>
                      <div className="mt-1 text-sm font-semibold">PAPUA NEW GUINEA INTERNAL REVENUE COMMISSION</div>
                      <div className="mt-1 text-sm">GOODS AND SERVICES TAX RETURN</div>
                    </div>
                    <div className="border-l border-gray-500 p-3 text-xs">
                      <div className="font-semibold">IRC OFFICE USE ONLY</div>
                      <div className="mt-3">Taxpayer Identification Number (TIN)</div>
                      <div className="mt-1 border-b border-gray-700 px-1 font-ledger">{org.tinNumber || taxTinNumber.trim() || '—'}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_240px] border-b border-gray-700 text-xs">
                    <div className="border-r border-gray-700 p-2 overflow-hidden">
                      <b>NAME OF TAXPAYER:</b>
                      <div className="mt-0.5 max-w-full truncate whitespace-nowrap text-[10px]">{org.legalName || org.name}</div>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-gray-400">
                      <div className="px-2 py-2"><b>FROM:</b> <span className="font-ledger">{previewFiling.startDate.slice(0, 7)}</span></div>
                      <div className="px-2 py-2"><b>TO:</b> <span className="font-ledger">{previewFiling.endDate.slice(0, 7)}</span></div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 border-b border-gray-700 text-xs">
                    <div className="border-r border-gray-700 p-2"><b>TIN:</b> {org.tinNumber || taxTinNumber.trim() || '—'}</div>
                    <div className="grid grid-cols-2 gap-2 p-2">
                      <div className="min-w-0">
                        <b>E-MAIL:</b>
                        <div className="mt-0.5 max-w-full truncate whitespace-nowrap text-[9px] leading-tight">{org.contactEmail || org.driveConnectedEmail || '—'}</div>
                      </div>
                      <div className="min-w-0 border-l border-gray-300 pl-2">
                        <b>CONTACT:</b>
                        <div className="mt-0.5 break-words text-[10px] leading-tight">{(org as any).phone || '—'}</div>
                      </div>
                    </div>
                  </div>
                  <div className="border-b border-gray-700 bg-gray-100 px-3 py-2 text-xs font-bold">BLOCK 1 — CALCULATION OF OUTPUT DEBITS</div>
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      {[
                        ['10', 'Total Sales', Number(previewData.totalSalesCents || previewData.taxableSalesCents || 0)],
                        ['20', 'Less Exempt Sales', Number(previewData.exemptSalesCents || 0)],
                        ['30', 'Zero Rated Sales', Number(previewData.zeroRatedSalesCents || 0)],
                        ['40', 'Add lines 20 and 30', Number(previewData.exemptSalesCents || 0) + Number(previewData.zeroRatedSalesCents || 0)],
                        ['50', 'Total GST Taxable Sales', Number(previewData.taxableSalesCents || 0)],
                        ['60', 'Output Debits — taxable sales divided by eleven', Number(previewFiling.outputTaxCents || 0)],
                        ['70', 'Deferred Import Liabilities', Number(previewData.deferredImportLiabilitiesCents || 0)],
                      ].map(([line, label, cents]) => (
                        <tr key={String(line)} className="border-b border-gray-400">
                          <td className="w-12 border-r border-gray-400 px-2 py-1.5 font-bold">{line}</td>
                          <td className="px-2 py-1.5">{label}</td>
                          <td className="w-36 border-l border-gray-400 px-2 py-1.5 text-right font-ledger">K {money(Number(cents))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="border-y border-gray-700 bg-gray-100 px-3 py-2 text-xs font-bold">BLOCK 2 — CALCULATION OF INPUT CREDITS</div>
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      {[
                        ['80', 'GST paid on business inputs', Number(previewData.gstPaidOnInputsCents || previewFiling.inputTaxCents || 0)],
                        ['90', 'Less GST paid for exempt sales', Number(previewData.gstPaidExemptSalesCents || 0)],
                        ['100', 'GST paid for private purposes', Number(previewData.gstPaidPrivatePurposesCents || 0)],
                        ['110', 'Add lines 90 and 100', Number(previewData.gstPaidExemptSalesCents || 0) + Number(previewData.gstPaidPrivatePurposesCents || 0)],
                        ['120', 'Input Credits', Math.max(
                          0,
                          Number(previewFiling.inputTaxCents || 0)
                            - Number(previewData.gstPaidExemptSalesCents || 0)
                            - Number(previewData.gstPaidPrivatePurposesCents || 0)
                        )],
                      ].map(([line, label, cents]) => (
                        <tr key={String(line)} className="border-b border-gray-400">
                          <td className="w-12 border-r border-gray-400 px-2 py-1.5 font-bold">{line}</td>
                          <td className="px-2 py-1.5">{label}</td>
                          <td className="w-36 border-l border-gray-400 px-2 py-1.5 text-right font-ledger">K {money(Number(cents))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="border-y border-gray-700 bg-gray-100 px-3 py-2 text-xs font-bold">BLOCK 3 — GST PAYABLE OR REFUNDABLE</div>
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      <tr className="border-b border-gray-400"><td className="w-12 border-r border-gray-400 px-2 py-2 font-bold">130</td><td>Output Debits</td><td className="w-36 border-l border-gray-400 px-2 py-2 text-right font-ledger">K {money(previewFiling.outputTaxCents)}</td></tr>
                      <tr className="border-b border-gray-400"><td className="w-12 border-r border-gray-400 px-2 py-2 font-bold">140</td><td>Deduct Input Credits</td><td className="w-36 border-l border-gray-400 px-2 py-2 text-right font-ledger">K {money(previewFiling.inputTaxCents)}</td></tr>
                      <tr className="border-b-2 border-gray-700"><td className="w-12 border-r border-gray-400 px-2 py-2 font-bold">150/160</td><td className="font-bold">GST Payable (remittance enclosed) or Refundable</td><td className="w-36 border-l border-gray-400 px-2 py-2 text-right font-ledger font-bold">K {money(previewFiling.estimatedLiabilityCents)}</td></tr>
                      <tr><td className="w-12 border-r border-gray-400 px-2 py-2 font-bold">16</td><td>GST Section 65A Credit Allowable</td><td className="w-36 border-l border-gray-400 px-2 py-2 text-right font-ledger">K {money(previewData.section65aCreditCents)}</td></tr>
                    </tbody>
                  </table>
                  <div className="border-y border-gray-700 bg-gray-100 px-3 py-2 text-xs font-bold">SALES BY PROVINCE</div>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-gray-700">
                        <th className="px-2 py-1.5 text-left">PROVINCE OF SALE</th>
                        <th className="w-44 border-l border-gray-400 px-2 py-1.5 text-right">GST TAXABLE SALES</th>
                        <th className="w-36 border-l border-gray-400 px-2 py-1.5 text-right">GST IN THE PROVINCE</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-gray-400">
                        <td className="px-2 py-1.5">{previewData.province || 'National Capital District'}</td>
                        <td className="border-l border-gray-400 px-2 py-1.5 text-right font-ledger">K {money(previewData.provinceSalesCents || previewData.taxableSalesCents)}</td>
                        <td className="border-l border-gray-400 px-2 py-1.5 text-right font-ledger">K {money(previewData.provinceGstCents || previewFiling.outputTaxCents)}</td>
                      </tr>
                    </tbody>
                  </table>
                  {renderHtmlSignOffBlock()}
                </div>
              ) : previewFiling.taxType === 'paye' ? (
                <div className="overflow-hidden border-2 border-gray-500 bg-white text-gray-950">
                  <div className="grid grid-cols-[1fr_220px] border-b-2 border-gray-700">
                    <div className="p-4">
                      <div className="text-2xl font-bold">FORM S2</div>
                      <div className="mt-1 text-sm font-semibold">PAPUA NEW GUINEA INTERNAL REVENUE COMMISSION</div>
                      <div className="mt-1 text-sm">REMITTANCE BY GROUP EMPLOYER — SALARY AND WAGES WITHHOLDING TAX</div>
                    </div>
                    <div className="border-l border-gray-500 p-3 text-xs">
                      <div className="font-semibold">IRC OFFICE USE ONLY</div>
                      <div className="mt-3">Taxpayer Identification Number (TIN)</div>
                      <div className="mt-1 border-b border-gray-700 px-1 font-ledger">{org.tinNumber || taxTinNumber.trim() || '—'}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_240px] border-b border-gray-700 text-xs">
                    <div className="border-r border-gray-700 p-2 overflow-hidden">
                      <b>NAME OF TAXPAYER:</b>
                      <div className="mt-0.5 max-w-full truncate whitespace-nowrap text-[10px]">{org.legalName || org.name}</div>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-gray-400">
                      <div className="px-2 py-2"><b>MONTH:</b> <span className="font-ledger">{previewFiling.endDate.slice(5, 7)}</span></div>
                      <div className="px-2 py-2"><b>YEAR:</b> <span className="font-ledger">{previewFiling.endDate.slice(0, 4)}</span></div>
                    </div>
                  </div>
                  <div className="border-b border-gray-700 bg-gray-100 px-3 py-2 text-xs font-bold">INSTALMENT DEDUCTIONS</div>
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      {[
                        ['1', 'Establishment / payroll location', String(previewData.establishment || 'Head Office')],
                        ['2', 'Number of employees on payroll at month end', String(previewData.employeeCount || 0)],
                        ['3', 'Total salary and wages paid to all employees', money(previewData.totalGrossCents || 0)],
                        ['4', 'Number of employees for whom SWT was deducted', String(previewData.employeesWithPayeCount || 0)],
                        ['5', 'Total salary and wages paid to employees for whom SWT was deducted', money(previewData.totalSalaryWithPayeCents || previewData.totalGrossCents || 0)],
                        ['6', 'Total salary and wages tax deductions made', money(previewData.payeDeductionsCents || previewFiling.estimatedLiabilityCents || 0)],
                      ].map(([line, label, value]) => (
                        <tr key={String(line)} className="border-b border-gray-400">
                          <td className="w-12 border-r border-gray-400 px-2 py-2 font-bold">{line}</td>
                          <td className="px-2 py-2">{label}</td>
                          <td className="w-44 border-l border-gray-400 px-2 py-2 text-right font-ledger">{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="border-y border-gray-700 bg-gray-100 px-3 py-2 text-xs font-bold">
                    MONTHLY EMPLOYEE IRC S1 STATEMENTS
                  </div>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-gray-500 bg-gray-50">
                        <th className="px-2 py-1.5 text-left">Employee</th>
                        <th className="px-2 py-1.5 text-left">TIN</th>
                        <th className="px-2 py-1.5 text-right">Gross / Allowances</th>
                        <th className="px-2 py-1.5 text-right">SWT / PAYE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(Array.isArray(previewData.s1Statements) ? previewData.s1Statements : []).map((statement: any, index: number) => (
                        <tr key={`${statement.employeeId || statement.fullName || 'employee'}-${index}`} className="border-b border-gray-400">
                          <td className="px-2 py-2">
                            <div className="font-semibold">{statement.fullName || 'Employee'}</div>
                            <div className="text-[10px] text-gray-600">{statement.employeeCode || ''}</div>
                          </td>
                          <td className="px-2 py-2 font-ledger">{statement.tinNumber || '—'}</td>
                          <td className="px-2 py-2 text-right font-ledger">{money(Number(statement.grossCents || 0))}</td>
                          <td className="px-2 py-2 text-right font-ledger">{money(Number(statement.payeCents || 0))}</td>
                        </tr>
                      ))}
                      {(!Array.isArray(previewData.s1Statements) || previewData.s1Statements.length === 0) && (
                        <tr><td colSpan={4} className="px-2 py-3 text-center text-gray-500">No monthly S1 statements available from payroll.</td></tr>
                      )}
                    </tbody>
                  </table>
                  <div className="px-3 py-3 text-xs">
                    <b>DECLARATION:</b> I declare that the information provided is true and complete. The remittance must be forwarded to the Commissioner General in accordance with IRC requirements.
                  </div>
                  {renderHtmlSignOffBlock()}
                </div>
              ) : previewFiling.taxType === 'paye_s6' ? (
                <div className="overflow-hidden border-2 border-gray-500 bg-white text-gray-950">
                  <div className="grid grid-cols-[1fr_220px] border-b-2 border-gray-700">
                    <div className="p-4">
                      <div className="text-2xl font-bold">FORM S6</div>
                      <div className="mt-1 text-sm font-semibold">PAPUA NEW GUINEA INTERNAL REVENUE COMMISSION</div>
                      <div className="mt-1 text-sm">GROUP EMPLOYER RECONCILIATION STATEMENT</div>
                    </div>
                    <div className="border-l border-gray-500 p-3 text-xs">
                      <div className="font-semibold">TAXPAYER IDENTIFICATION NUMBER (TIN)</div>
                      <div className="mt-2 border-b border-gray-700 px-1 font-ledger">{org.tinNumber || taxTinNumber.trim() || '—'}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 border-b border-gray-700 text-xs">
                    <div className="border-r border-gray-700 p-2 overflow-hidden">
                      <b>NAME OF TAXPAYER:</b>
                      <div className="mt-0.5 max-w-full truncate whitespace-nowrap text-[10px]">{org.legalName || org.name}</div>
                    </div>
                    <div className="p-2"><b>DEDUCTION PERIOD:</b> 1 January to 31 December {previewFiling.endDate.slice(0, 4)}</div>
                  </div>
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      {(previewData.monthly || []).map((row: any) => (
                        <tr key={row.month} className="border-b border-gray-400">
                          <td className="w-32 border-r border-gray-400 px-2 py-1.5 font-semibold">
                            {new Date(2000, Number(row.month) - 1, 1).toLocaleString('en', { month: 'long' })}
                          </td>
                          <td className="px-2 py-1.5">Amount Paid</td>
                          <td className="w-44 border-l border-gray-400 px-2 py-1.5 text-right font-ledger">K {money(row.amountCents)}</td>
                        </tr>
                      ))}
                      <tr className="border-t-2 border-gray-700">
                        <td className="border-r border-gray-400 px-2 py-2 font-bold" colSpan={2}>TOTAL (1)</td>
                        <td className="w-44 border-l border-gray-400 px-2 py-2 text-right font-ledger font-bold">K {money(previewData.totalDeductionsCents)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="px-3 py-3 text-xs">
                    <b>DECLARATION:</b> I declare that the information provided is true and complete and discloses a full statement of the facts.
                  </div>
                  {renderHtmlSignOffBlock()}
                </div>
              ) : (
                <div className="overflow-hidden border-2 border-gray-500 bg-white text-gray-950">
                  <div className="border-b-2 border-gray-700 p-4">
                    <div className="text-xl font-bold">IRC INCOME TAX RETURN</div>
                    <div className="mt-2 text-xs"><b>Name:</b> {org.legalName || org.name}</div>
                    <div className="text-xs"><b>TIN:</b> {org.tinNumber || taxTinNumber.trim() || '—'} <b className="ml-4">Period:</b> {previewFiling.startDate} to {previewFiling.endDate}</div>
                  </div>
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      {previewFields.map((field: any, index: number) => (
                        <tr key={`${field.fieldName}-${index}`} className="border-b border-gray-400">
                          <td className="px-3 py-2">{String(field.fieldName || '')}</td>
                          <td className="w-44 border-l border-gray-400 px-3 py-2 text-right font-ledger">{String(field.value || '—')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {renderHtmlSignOffBlock()}
                </div>
              )}
              {!previewUnsaved && previewFiling.status === 'approved_for_filing' && (
                <div className="no-print mb-3 rounded-lg border border-gray-700 bg-[#25282d] p-3">
                  <label className="mb-1 block text-xs font-medium text-gray-300">
                    Payment or Remittance Proof
                  </label>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.csv,.xlsx"
                    onChange={(e) => setRemittanceFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-gray-300 file:mr-3 file:rounded-lg file:border-0 file:bg-[#f5a623] file:px-3 file:py-2 file:text-xs file:font-bold file:text-gray-950"
                  />
                  {remittanceFile && (
                    <div className="mt-1 text-[11px] text-emerald-300">
                      Attached: {remittanceFile.name}
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 no-print">
                {previewUnsaved && (
                  <button
                    type="button"
                    disabled={saveBusy}
                    onClick={() => void handleSavePreview()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {saveBusy ? 'Saving...' : 'Save Tax Return'}
                  </button>
                )}
                {officialPdfUrl && (
                  <button
                    type="button"
                    onClick={() => window.open(officialPdfUrl, '_blank', 'noopener,noreferrer')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#f5a623] bg-[#1c1f24] px-3 py-2 text-xs font-semibold text-gray-100 hover:bg-gray-800"
                  >
                    <Download className="h-3.5 w-3.5" /> Open Official PDF
                  </button>
                )}
                <button type="button" onClick={() => triggerPrint({ modalOnly: true })} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-700 bg-[#1c1f24] px-3 py-2 text-xs font-semibold text-gray-200 hover:border-[#f5a623]">
                  <Printer className="h-3.5 w-3.5" /> Print / Save Preview
                </button>
                {!previewUnsaved && previewFiling.status === 'approved_for_filing' && (
                  <button
                    type="button"
                    disabled={submissionBusyId === Number(previewFiling.id)}
                    onClick={() => void handleSubmitFiling(previewFiling)}
                    className="rounded-lg bg-[#f5a623] px-3 py-2 text-xs font-bold text-gray-950 hover:bg-[#e0951f] disabled:opacity-50"
                  >
                    {submissionBusyId === Number(previewFiling.id) ? 'Submitting...' : 'Confirm & Submit'}
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
