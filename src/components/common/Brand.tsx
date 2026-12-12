import React from 'react';

/** Platform-level identity. Tenant names are rendered separately as workspace context. */
export const BrandLogo: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`brand-lockup ${className}`.trim()} aria-label="حضانتي، إدارة الحضانات">
    <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="46" height="46" rx="14" fill="currentColor" opacity="0.12" />
      <path d="M24 36V17" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M24 24c-7.6 0-11.5-4.2-11.5-10.2C19.1 13.8 24 17.5 24 24Z" fill="currentColor" opacity="0.9" />
      <path d="M24 18c0-6.1 4.1-10.1 10.8-10.8C35.4 13.6 31.4 18 24 18Z" fill="currentColor" opacity="0.62" />
      <path d="M16.5 37.5h15" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
    <span className="brand-copy">
      <strong>حضانتي</strong>
      <small>إدارة الحضانات</small>
    </span>
  </span>
);
