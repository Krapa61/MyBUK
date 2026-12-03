import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { INDUSTRY_PROFILES, isIndustryId, type IndustryId, type IndustryProfile } from '../lib/industryProfiles';

export function IndustrySelectorList({
  industries,
  onChange,
  selectClassName,
}: {
  industries: IndustryId[];
  onChange: (industries: IndustryId[]) => void;
  selectClassName: string;
}) {
  const [pendingIndustry, setPendingIndustry] = useState<IndustryId | ''>('');
  const selectedProfiles = industries
    .map((industry) => INDUSTRY_PROFILES.find((profile) => profile.id === industry))
    .filter((profile): profile is IndustryProfile => profile !== undefined);

  const addIndustry = () => {
    if (!pendingIndustry || industries.includes(pendingIndustry)) return;
    onChange([...industries, pendingIndustry]);
    setPendingIndustry('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <select
          aria-label="Select industry to add"
          value={pendingIndustry}
          onChange={(event) => {
            const value = event.target.value;
            setPendingIndustry(isIndustryId(value) ? value : '');
          }}
          className={selectClassName}
        >
          <option value="">Select an industry to add</option>
          {INDUSTRY_PROFILES
            .filter((profile) => !industries.includes(profile.id))
            .map((profile) => (
              <option key={profile.id} value={profile.id}>{profile.label}</option>
            ))}
        </select>
        <button
          type="button"
          aria-label="Add industry"
          title="Add industry"
          disabled={!pendingIndustry}
          onClick={addIndustry}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-600 text-gray-300 transition hover:border-[#f5a623] hover:text-[#f5a623] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      {selectedProfiles.length > 0 && (
        <div aria-label="Added industries" className="flex flex-wrap gap-2">
          {selectedProfiles.map((profile) => (
            <div
              key={profile.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-700 bg-[#1c1f24] px-2.5 py-1.5 text-xs text-gray-200"
            >
              <span>{profile.label}</span>
              <button
                type="button"
                aria-label={`Remove ${profile.label}`}
                title="Remove industry"
                onClick={() => onChange(industries.filter((industry) => industry !== profile.id))}
                className="inline-flex items-center justify-center text-gray-400 transition hover:text-red-300"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
