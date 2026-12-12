import React from 'react';

/** Platform-level identity. Tenant names are rendered separately as workspace context. */
export const BrandLogo: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`brand-lockup ${className}`.trim()} aria-label="غرس أكاديمي">
    <img className="brand-image" src="/logo-ghars-academy.png" alt="غرس أكاديمي" />
  </span>
);
