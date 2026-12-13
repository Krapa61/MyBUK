import React, { useState } from 'react';
import { Plus, Trash2, Pencil } from 'lucide-react';
import { mybukApi, type Organization } from '../services/mybukApi';
import { Modal } from './Modal';
import { ConfirmActionModal } from './Formatters';

const darkInput = 'px-3 py-2 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl focus:outline-none focus:border-[#f5a623]';

export function ContactsView({
  org,
  contacts,
  onRefresh,
}: {
  org: Organization;
  contacts: any[];
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<'all' | 'customer' | 'supplier'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingContact, setEditingContact] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [name, setName] = useState('');
  const [contactType, setContactType] = useState<'customer' | 'supplier' | 'both'>('customer');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [tinNumber, setTinNumber] = useState('');
  const [paymentTermsDays, setPaymentTermsDays] = useState(14);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const q = searchQuery.trim().toLowerCase();
  const visible = contacts.filter((c) => {
    const matchesType = filter === 'all' ? true : c.contactType === filter || c.contactType === 'both';
    if (!matchesType) return false;
    if (!q) return true;
    return [c.name, c.email, c.phone, c.tinNumber, c.address]
      .some((field) => String(field || '').toLowerCase().includes(q));
  });

  const openAddModal = () => {
    setError('');
    setEditingContact(null);
    setName('');
    setContactType('customer');
    setEmail('');
    setPhone('');
    setAddress('');
    setTinNumber('');
    setPaymentTermsDays(14);
    setNotes('');
    setShowFormModal(true);
  };

  const openEditModal = (contact: any) => {
    setError('');
    setEditingContact(contact);
    setName(String(contact.name || ''));
    setContactType(
      ['customer', 'supplier', 'both'].includes(contact.contactType) ? contact.contactType : 'customer'
    );
    setEmail(String(contact.email || ''));
    setPhone(String(contact.phone || ''));
    setAddress(String(contact.address || ''));
    setTinNumber(String(contact.tinNumber || ''));
    setPaymentTermsDays(Number.isFinite(Number(contact.paymentTermsDays)) ? Number(contact.paymentTermsDays) : 14);
    setNotes(String(contact.notes || ''));
    setShowFormModal(true);
  };

  const closeFormModal = () => {
    if (busy) return;
    setShowFormModal(false);
    setEditingContact(null);
    setError('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = {
        name,
        contactType,
        email,
        phone,
        address,
        tinNumber,
        paymentTermsDays,
        notes,
      };
      if (editingContact) {
        await mybukApi.updateContact(org.id, editingContact.id, payload);
      } else {
        await mybukApi.createContact(org.id, payload);
      }
      setShowFormModal(false);
      setEditingContact(null);
      setName('');
      setEmail('');
      setPhone('');
      setAddress('');
      setTinNumber('');
      setNotes('');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Could not save customer or supplier.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      await mybukApi.deleteContact(org.id, deleteTarget.id);
      setDeleteTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Could not delete customer or supplier.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Customers & Suppliers</h1>
          <p className="text-sm text-gray-400 mt-0.5">Business counterparties, IRC TIN numbers, and credit terms</p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
        >
          <Plus className="w-4 h-4" /> Add Contact
        </button>
      </div>

      {error && !showFormModal && (
        <div className="rounded-xl border border-red-800/80 bg-red-950/50 px-4 py-2.5 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-red-300 hover:text-white text-xs font-semibold">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(['all', 'customer', 'supplier'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border capitalize whitespace-nowrap transition ${
                filter === t
                  ? 'bg-[#f5a623] text-gray-950 border-[#f5a623]'
                  : 'bg-[#2b2f36] text-gray-300 border-gray-700 hover:border-gray-500'
              }`}
            >
              {t === 'all' ? 'All' : t === 'customer' ? 'Customers' : 'Suppliers'}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search name, email, phone, TIN..."
          className={`w-full sm:w-64 ${darkInput}`}
        />
      </div>

      <div className="bg-[#2b2f36] border border-gray-700/80 rounded-xl overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
            <tr>
              <th className="text-left px-4 py-2.5 font-semibold">Name</th>
              <th className="text-left px-4 py-2.5 font-semibold">Type</th>
              <th className="text-left px-4 py-2.5 font-semibold">Email</th>
              <th className="text-left px-4 py-2.5 font-semibold">Phone</th>
              <th className="text-left px-4 py-2.5 font-semibold">TIN</th>
              <th className="text-right px-4 py-2.5 font-semibold">Terms</th>
              <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700/60">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                  {contacts.length === 0 ? 'No contacts added yet.' : 'No matching customers or suppliers.'}
                </td>
              </tr>
            ) : (
              visible.map((c) => (
                <tr key={c.id} className="hover:bg-[#343942]/50">
                  <td className="px-4 py-2.5 font-medium text-white">
                    <div>{c.name}</div>
                    {c.address && <div className="text-[11px] text-gray-400 truncate max-w-[240px]">{c.address}</div>}
                  </td>
                  <td className="px-4 py-2.5 uppercase text-gray-400 whitespace-nowrap">{c.contactType}</td>
                  <td className="px-4 py-2.5 text-gray-300">{c.email || '—'}</td>
                  <td className="px-4 py-2.5 text-gray-300 whitespace-nowrap">{c.phone || '—'}</td>
                  <td className="px-4 py-2.5 font-ledger text-gray-300 tabular-nums">{c.tinNumber || '—'}</td>
                  <td className="px-4 py-2.5 text-right font-ledger tabular-nums whitespace-nowrap">{c.paymentTermsDays} days</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        title={`Edit ${c.name}`}
                        aria-label={`Edit ${c.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-gray-500 hover:text-white rounded-lg transition"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setDeleteTarget(c);
                        }}
                        title={`Delete ${c.name}`}
                        aria-label={`Delete ${c.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-300 bg-red-950/30 border border-red-900/60 hover:bg-red-950/70 hover:text-red-200 rounded-lg transition"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        isOpen={showFormModal}
        onClose={closeFormModal}
        title={editingContact ? 'Edit Customer or Supplier' : 'Add Customer or Supplier'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {error && (
            <div className="rounded-xl border border-red-800/80 bg-red-950/50 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Company / Individual Name *</label>
            <input
              type="text"
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl focus:outline-none focus:border-[#f5a623]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Role</label>
              <select value={contactType} onChange={(e) => setContactType(e.target.value as any)} className={`w-full ${darkInput}`}>
                <option value="customer">Customer</option>
                <option value="supplier">Supplier</option>
                <option value="both">Both</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Terms (Days)</label>
              <input
                type="number"
                min={0}
                max={3650}
                value={paymentTermsDays}
                onChange={(e) => setPaymentTermsDays(Number(e.target.value))}
                className={`w-full ${darkInput} font-ledger tabular-nums`}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Email</label>
              <input type="email" maxLength={320} value={email} onChange={(e) => setEmail(e.target.value)} className={`w-full ${darkInput}`} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Phone</label>
              <input type="text" maxLength={60} value={phone} onChange={(e) => setPhone(e.target.value)} className={`w-full ${darkInput}`} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">IRC TIN Number</label>
              <input type="text" maxLength={100} value={tinNumber} onChange={(e) => setTinNumber(e.target.value)} className={`w-full ${darkInput} font-ledger`} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Address</label>
              <input type="text" maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} className={`w-full ${darkInput}`} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Notes</label>
            <textarea
              rows={2}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`w-full ${darkInput}`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={closeFormModal} disabled={busy} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300 hover:text-white disabled:opacity-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl disabled:opacity-50">
              {busy ? 'Saving...' : editingContact ? 'Save Changes' : 'Save Contact'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmActionModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleDelete()}
        title="Delete Customer or Supplier"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}" (${deleteTarget.contactType}) from your contacts directory? Existing posted invoices, bills, and ledger history will keep their recorded names.`
            : ''
        }
        confirmLabel="Delete Contact"
        busyLabel="Deleting..."
        danger
        busy={deleting}
      />
    </div>
  );
}
