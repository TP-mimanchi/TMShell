import React, { useId } from 'react'

interface IconProps {
  className?: string
  active?: boolean
}

/**
 * Premium macOS dark-glass monochrome 3-blade server rack icon.
 * Designed for 30% opacity black-and-white frosted glass surfaces.
 */
export const HostRackIcon: React.FC<IconProps> = ({ className = 'w-10 h-10' }) => {
  const uid = useId().replace(/:/g, '')
  const bgId = `hr-bg-${uid}`
  const rimId = `hr-rim-${uid}`
  const sheenId = `hr-sheen-${uid}`
  const bladeId = `hr-blade-${uid}`
  const bladeTopId = `hr-btop-${uid}`

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="2" x2="34" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#32333A" stopOpacity="0.92" />
          <stop offset="52%" stopColor="#1B1C21" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#0E0F12" stopOpacity="0.98" />
        </linearGradient>
        <linearGradient id={rimId} x1="20" y1="0.75" x2="20" y2="39.25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.10" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id={sheenId} x1="20" y1="2" x2="20" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={bladeId} x1="9" y1="0" x2="31" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4F4F6" stopOpacity="0.96" />
          <stop offset="50%" stopColor="#D4D4DB" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#9E9FA8" stopOpacity="0.88" />
        </linearGradient>
        <linearGradient id={bladeTopId} x1="9" y1="0" x2="31" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.08" />
        </linearGradient>
      </defs>

      {/* Obsidian glass squircle chassis */}
      <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="10.5" fill={`url(#${bgId})`} />
      <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="10.5" stroke={`url(#${rimId})`} strokeWidth="1" />

      {/* Top specular glass reflection */}
      <path
        d="M11 1.5H29C34.25 1.5 38.5 5.75 38.5 11V15.5C32 18.2 26.2 19.2 20 19.2C13.8 19.2 8 18.2 1.5 15.5V11C1.5 5.75 5.75 1.5 11 1.5Z"
        fill={`url(#${sheenId})`}
      />

      {/* Inner recessed rack bay */}
      <rect
        x="7.25"
        y="7.75"
        width="25.5"
        height="24.5"
        rx="4.25"
        fill="#090A0D"
        fillOpacity="0.62"
        stroke="#FFFFFF"
        strokeOpacity="0.07"
        strokeWidth="0.75"
      />

      {/* Blade 1 (Top - Active) */}
      <rect x="9.5" y="10" width="21" height="5.5" rx="1.6" fill={`url(#${bladeId})`} />
      <rect x="9.5" y="10" width="21" height="1.1" rx="0.55" fill={`url(#${bladeTopId})`} />
      <rect x="11.75" y="12.15" width="8.5" height="1.2" rx="0.6" fill="#18191E" fillOpacity="0.72" />
      <circle cx="24.2" cy="12.75" r="0.85" fill="#18191E" fillOpacity="0.5" />
      <circle cx="27.4" cy="12.75" r="1.1" fill="#FFFFFF" />
      <circle cx="27.4" cy="12.75" r="2.2" fill="#FFFFFF" fillOpacity="0.22" />

      {/* Blade 2 (Middle) */}
      <rect x="9.5" y="17.25" width="21" height="5.5" rx="1.6" fill={`url(#${bladeId})`} fillOpacity="0.76" />
      <rect x="11.75" y="19.4" width="6.5" height="1.2" rx="0.6" fill="#18191E" fillOpacity="0.72" />
      <rect x="19.25" y="19.4" width="2.2" height="1.2" rx="0.6" fill="#18191E" fillOpacity="0.48" />
      <circle cx="27.4" cy="20" r="0.95" fill="#E4E4E9" fillOpacity="0.85" />

      {/* Blade 3 (Bottom) */}
      <rect x="9.5" y="24.5" width="21" height="5.5" rx="1.6" fill={`url(#${bladeId})`} fillOpacity="0.52" />
      <rect x="11.75" y="26.65" width="9.5" height="1.2" rx="0.6" fill="#18191E" fillOpacity="0.78" />
      <circle cx="24.2" cy="27.25" r="0.8" fill="#FFFFFF" fillOpacity="0.35" />
      <circle cx="27.4" cy="27.25" r="0.9" fill="#FFFFFF" fillOpacity="0.55" />
    </svg>
  )
}

/**
 * Premium monochrome frosted-glass 4-node matrix icon for "全部主机".
 */
export const AllHostsMatrixIcon: React.FC<IconProps> = ({
  className = 'w-8 h-8',
  active = false,
}) => {
  const uid = useId().replace(/:/g, '')
  const bgId = `am-bg-${uid}`
  const rimId = `am-rim-${uid}`
  const tileId = `am-tile-${uid}`

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={active ? '#3B3C45' : '#292A30'} stopOpacity="0.92" />
          <stop offset="100%" stopColor={active ? '#17181D' : '#121317'} stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id={rimId} x1="16" y1="0.75" x2="16" y2="31.25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={active ? '0.36' : '0.22'} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id={tileId} x1="8" y1="8" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#A1A1AA" stopOpacity="0.88" />
        </linearGradient>
      </defs>

      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.5" fill={`url(#${bgId})`} />
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.5" stroke={`url(#${rimId})`} strokeWidth="0.9" />

      {/* 2x2 precision bento nodes */}
      <rect x="8.25" y="8.25" width="6.75" height="6.75" rx="2" fill={`url(#${tileId})`} />
      <rect x="17" y="8.25" width="6.75" height="6.75" rx="2" fill={`url(#${tileId})`} fillOpacity="0.62" />
      <rect x="8.25" y="17" width="6.75" height="6.75" rx="2" fill={`url(#${tileId})`} fillOpacity="0.62" />
      <rect
        x="17"
        y="17"
        width="6.75"
        height="6.75"
        rx="2"
        fill="#FFFFFF"
        fillOpacity="0.16"
        stroke="#FFFFFF"
        strokeOpacity="0.55"
        strokeWidth="0.9"
      />
    </svg>
  )
}

/**
 * Premium monochrome isometric stacked cluster prism icon for custom host groups.
 */
export const GroupClusterIcon: React.FC<IconProps> = ({
  className = 'w-8 h-8',
  active = false,
}) => {
  const uid = useId().replace(/:/g, '')
  const bgId = `gc-bg-${uid}`
  const rimId = `gc-rim-${uid}`
  const topId = `gc-top-${uid}`

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={active ? '#3B3C45' : '#292A30'} stopOpacity="0.92" />
          <stop offset="100%" stopColor={active ? '#17181D' : '#121317'} stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id={rimId} x1="16" y1="0.75" x2="16" y2="31.25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={active ? '0.36' : '0.22'} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id={topId} x1="8" y1="7" x2="24" y2="17" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#B8B9C2" stopOpacity="0.88" />
        </linearGradient>
      </defs>

      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.5" fill={`url(#${bgId})`} />
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.5" stroke={`url(#${rimId})`} strokeWidth="0.9" />

      {/* Bottom isometric layer */}
      <path
        d="M8.5 19.6L16 23.6L23.5 19.6"
        stroke="#FFFFFF"
        strokeOpacity="0.42"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Middle isometric layer */}
      <path
        d="M8.5 16.2L16 20.2L23.5 16.2"
        stroke="#FFFFFF"
        strokeOpacity="0.72"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Top solid frosted diamond plane */}
      <path
        d="M16 8.3L23.5 12.25L16 16.2L8.5 12.25L16 8.3Z"
        fill={`url(#${topId})`}
      />
    </svg>
  )
}
