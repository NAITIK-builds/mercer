import React from 'react';
import { ShieldCheck, PhoneCall } from 'lucide-react';

interface BrandHeaderProps {
  rightSlot?: React.ReactNode;
  showSupportBadge?: boolean;
}

export const BrandHeader: React.FC<BrandHeaderProps> = ({
  rightSlot,
  showSupportBadge = false,
}) => {
  return (
    <header className="mettl-topbar no-print">
      <div className="mettl-brand">
        {/* Mercer Mettl Style Wordmark */}
        <div className="mettl-logo-badge">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="mettlGrad" x1="0" y1="0" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#0B1F44" />
                <stop offset="100%" stopColor="#1248A8" />
              </linearGradient>
            </defs>
            <rect width="28" height="28" rx="7" fill="url(#mettlGrad)" />
            <path d="M6 20V8h3.2l4.8 7.4L18.8 8H22v12h-3v-7.1l-4.2 6.3h-1.6L9 12.9V20H6z" fill="#00B4D8" />
          </svg>
          <span>
            mercer <span style={{ fontWeight: 500, color: '#1248a8' }}>| mettl</span>
          </span>
        </div>

        <div className="mettl-logo-divider" />

        {/* Cognizant Campus Hiring Badge */}
        <div className="cognizant-tag">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <polygon points="12,2 22,7.5 22,16.5 12,22 2,16.5 2,7.5" fill="#0B1F44" />
            <polygon points="12,5 19,9 12,13 5,9" fill="#00B4D8" />
            <polygon points="12,13 19,9 19,15 12,19" fill="#2563EB" />
          </svg>
          <span>Cognizant Campus Hiring 2027 — Analyst Trainee</span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {showSupportBadge && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              color: '#475569',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              padding: '5px 11px',
              borderRadius: '8px',
              fontWeight: 500,
            }}
            title="Official Cognizant / Mercer Mettl Support"
          >
            <PhoneCall size={13} color="#1248a8" />
            <span>Support: +91-8047189190</span>
          </div>
        )}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '12px',
            fontWeight: 600,
            color: '#15803d',
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            padding: '5px 11px',
            borderRadius: '999px',
          }}
        >
          <ShieldCheck size={14} />
          <span>MSB Simulator</span>
        </div>
        {rightSlot}
      </div>
    </header>
  );
};
