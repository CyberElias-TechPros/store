import type { SVGProps } from "react";

/**
 * Inline icon set.
 *
 * No icon library: the reference design ships its own, and a dependency for
 * twenty paths is 30 KB of gzipped JS on a budget that is already tight. Every
 * icon is `currentColor` with no fixed size, so a caller sets colour and size
 * with the same utilities it uses for text (`text-green-deep`, `size-4`).
 *
 * All decorative — `aria-hidden` by default. An icon that carries meaning needs
 * a text label next to it, not an `aria-label` on the svg.
 */

type IconProps = SVGProps<SVGSVGElement>;

function Stroke({ className = "size-5", children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {children}
    </svg>
  );
}

export function WhatsAppIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </Stroke>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4 10.5 12 4l8 6.5" />
      <path d="M6.5 10v9h11v-9" />
      <path d="M10 19v-4.5h4V19" />
    </Stroke>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m9 6 6 6-6 6" />
    </Stroke>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m6 9 6 6 6-6" />
    </Stroke>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4 12h15" />
      <path d="m13 6 6 6-6 6" />
    </Stroke>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M20 12H5" />
      <path d="m11 6-6 6 6 6" />
    </Stroke>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m5 13 4.5 4.5L19 7" />
    </Stroke>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Stroke>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Stroke>
  );
}

/** A shopping bag: reads as "shop" at 16px, which a storefront icon does not. */
export function StoreIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4.5 9h15l-1 11h-13l-1-11Z" />
      <path d="M8.5 9V6.5a3.5 3.5 0 0 1 7 0V9" />
    </Stroke>
  );
}

export function BoltIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M13 2.5 4.5 14H11l-1 7.5L19.5 10H13l0-7.5Z" />
    </Stroke>
  );
}

export function SparkIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m12 3 1.9 5.4L19 10.3l-5.1 1.9L12 17.6l-1.9-5.4L5 10.3l5.1-1.9L12 3Z" />
      <path d="M18.5 16.5 19 18l1.5.5L19 19l-.5 1.5L18 19l-1.5-.5L18 18l.5-1.5Z" />
    </Stroke>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M12 21s6.8-5.6 6.8-10.6A6.8 6.8 0 0 0 5.2 10.4C5.2 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10.2" r="2.4" />
    </Stroke>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M2.5 12S6 6.2 12 6.2 21.5 12 21.5 12 18 17.8 12 17.8 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </Stroke>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M12 4.2 2.8 20h18.4L12 4.2Z" />
      <path d="M12 10v4" />
      <path d="M12 17.2h.01" />
    </Stroke>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 11v5.2" />
      <path d="M12 7.9h.01" />
    </Stroke>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V4.8h5V7" />
      <path d="m6.5 7 .9 13h9.2l.9-13" />
      <path d="M10.5 10.5v6M13.5 10.5v6" />
    </Stroke>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M12 16.5V4.2" />
      <path d="m7.2 9 4.8-4.8L16.8 9" />
      <path d="M4.5 19.8h15" />
    </Stroke>
  );
}

export function ChartIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4 20V11M10 20V4.5M16 20v-6.5M21.5 20h-19" />
    </Stroke>
  );
}

export function ShieldIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M12 3.2 19.5 6v5.6c0 4.6-3.2 7.6-7.5 8.7-4.3-1.1-7.5-4.1-7.5-8.7V6L12 3.2Z" />
      <path d="m9 12 2.2 2.2L15.4 10" />
    </Stroke>
  );
}

export function FlagIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M5.5 21V3.8" />
      <path d="M5.5 4.6h11l-1.6 3.7 1.6 3.7h-11" />
    </Stroke>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M12 5.2v13.6M5.2 12h13.6" />
    </Stroke>
  );
}

export function EditIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4.5 19.5h4L20 8l-4-4L4.5 15.5v4Z" />
      <path d="m14.5 5.5 4 4" />
    </Stroke>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2.2" />
      <path d="M15 6.2V5.4A1.4 1.4 0 0 0 13.6 4H5.4A1.4 1.4 0 0 0 4 5.4v8.2A1.4 1.4 0 0 0 5.4 15h.8" />
    </Stroke>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="17.5" cy="6" r="2.6" />
      <circle cx="17.5" cy="18" r="2.6" />
      <path d="m8.4 10.8 6.8-3.5M8.4 13.2l6.8 3.5" />
    </Stroke>
  );
}

export function ExternalIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M14 4.2h5.8V10" />
      <path d="M19.8 4.2 11 13" />
      <path d="M18 14.4v4.4a1.4 1.4 0 0 1-1.4 1.4H5.4A1.4 1.4 0 0 1 4 18.8V7.6a1.4 1.4 0 0 1 1.4-1.4h4.4" />
    </Stroke>
  );
}

export function TagIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M20.4 13.3 13.3 20.4a1.6 1.6 0 0 1-2.3 0l-7.4-7.4V4.4h8.6l7.4 7.4a1.6 1.6 0 0 1 0 2.3Z" />
      <path d="M7.8 7.8h.01" />
    </Stroke>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.2V12l3.2 2" />
    </Stroke>
  );
}

export function GridIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="4" y="4" width="6.6" height="6.6" rx="1.6" />
      <rect x="13.4" y="4" width="6.6" height="6.6" rx="1.6" />
      <rect x="4" y="13.4" width="6.6" height="6.6" rx="1.6" />
      <rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.6" />
    </Stroke>
  );
}

export function ArchiveIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="3.6" y="4.4" width="16.8" height="4.2" rx="1.4" />
      <path d="M5.4 8.6v9.6a1.6 1.6 0 0 0 1.6 1.6h10a1.6 1.6 0 0 0 1.6-1.6V8.6" />
      <path d="M10 12.6h4" />
    </Stroke>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="3.6" y="4.6" width="16.8" height="14.8" rx="2" />
      <circle cx="9" cy="9.6" r="1.6" />
      <path d="m4.4 17.4 4.8-4.4 3.4 3 2.8-2.4 4.2 3.8" />
    </Stroke>
  );
}

export function LogoutIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M14.5 4.5h3.1A1.9 1.9 0 0 1 19.5 6.4v11.2a1.9 1.9 0 0 1-1.9 1.9h-3.1" />
      <path d="M10 8 6 12l4 4" />
      <path d="M6 12h9" />
    </Stroke>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9" />
      <circle cx="15" cy="7.5" r="2" />
      <circle cx="9" cy="16.5" r="2" />
    </Stroke>
  );
}

export function PackageIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m12 3.2 8 4.3v9L12 20.8 4 16.5v-9l8-4.3Z" />
      <path d="m4 7.5 8 4.3 8-4.3M12 11.8v9" />
    </Stroke>
  );
}

export function TruckIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M2.8 6.6h10.4v9.2H2.8z" />
      <path d="M13.2 9.6h3.6l3.4 3.1v3.1h-7z" />
      <circle cx="7" cy="17.6" r="1.7" />
      <circle cx="16.6" cy="17.6" r="1.7" />
    </Stroke>
  );
}

export function ChatIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M20.2 12.2c0 3.9-3.7 7-8.2 7-1 0-2-.15-2.9-.42L4.3 20.4l1.3-3.5A6.6 6.6 0 0 1 3.8 12.2c0-3.9 3.7-7 8.2-7s8.2 3.1 8.2 7Z" />
    </Stroke>
  );
}

export function WalletIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M3.6 7.8h13.2a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2z" />
      <path d="M3.6 7.8 5.4 4.6h9.6" />
      <path d="M15.4 13.4h1.8" />
    </Stroke>
  );
}
