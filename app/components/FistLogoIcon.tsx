import React from "react";

interface FistLogoIconProps {
  className?: string;
}

export const FistLogoIcon: React.FC<FistLogoIconProps> = ({ className = "w-6 h-6" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Quattro nocche/dita piegate */}
    <rect x="3.8" y="5.4" width="3.5" height="5.8" rx="1.7" />
    <rect x="7.8" y="4.0" width="3.6" height="6.8" rx="1.75" />
    <rect x="11.9" y="4.0" width="3.6" height="6.8" rx="1.75" />
    <rect x="16.0" y="5.1" width="3.5" height="6.1" rx="1.7" />
    {/* Pollice ripiegato */}
    <rect x="4.2" y="11.7" width="9.3" height="2.9" rx="1.45" />
    {/* Palmo e polso */}
    <path d="M4.2 15.5h8.2c1.25 0 2.2-0.95 2.2-2.2v-1.1h4.2c0.4 0 0.7 0.3 0.7 0.7v1.1c0 2.3-1.45 4.25-3.5 4.95V21a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-2.05C5.9 18.25 4.45 16.95 4.2 15.5Z" />
  </svg>
);
