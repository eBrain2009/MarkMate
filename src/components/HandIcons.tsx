import type { ReactNode, SVGProps } from 'react';

export interface HandIconProps extends SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number | string;
}

function InkSvg({
  size,
  strokeWidth = 1.95,
  className = '',
  children,
  viewBox = '0 0 24 24',
  ...props
}: HandIconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={props['aria-hidden'] ?? true}
      className={className}
      {...props}
    >
      {children}
    </svg>
  );
}

/**
 * Iconic hand-drawn AI Examiner emblem — inspired by Claude's organic radiating
 * starburst and ChatGPT's continuous woven knot, sketched with examiner pen strokes.
 */
export function AiCheckMark({
  strokeWidth = 1.9,
  ...props
}: HandIconProps) {
  return (
    <InkSvg strokeWidth={strokeWidth} {...props}>
      {/* Woven organic outer rosette loop (subtle curved petals) */}
      <path d="M12.2 2.9C13.6 3.1 14.3 5.2 14.1 7.1C15.9 5.9 18 5.4 19 6.5C19.9 7.6 18.8 9.6 17.1 10.9C19.2 11.1 21 12.1 20.9 13.5C20.8 14.9 18.8 15.6 16.8 15.3C17.8 17.1 18.1 19.2 16.9 20C15.7 20.8 13.9 19.6 12.6 17.9C12.2 19.9 11.2 21.4 9.8 21.1C8.4 20.8 7.9 18.7 8.4 16.8C6.5 17.9 4.5 18 3.8 16.8C3.1 15.6 4.4 13.9 6.2 12.7C4.2 12.1 2.9 10.9 3.2 9.5C3.6 8.1 5.7 7.7 7.6 8.3C6.8 6.4 6.9 4.4 8.2 3.7C9.4 3.1 11 4.4 12 6.3C11.7 4.4 11.5 2.8 12.2 2.9Z" />
      {/* Inner radiating hand-inked asterisk rays */}
      <path d="M12 8.2C12.1 9.8 11.9 14.1 12 15.8" strokeWidth="1.75" />
      <path d="M8.5 10.2C9.9 11.1 14.1 13 15.5 13.9" strokeWidth="1.75" />
      <path d="M15.4 10.1C14 11.1 9.9 13 8.6 13.9" strokeWidth="1.75" />
      {/* Crisp central dot */}
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </InkSvg>
  );
}

/**
 * Bold filled/solid-petals Claude/ChatGPT-style hand-inked AI rosette for card tiles
 * and hero highlights where maximum brand presence is desired.
 */
export function AiCheckBurstMark({
  size,
  className = '',
  ...props
}: HandIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden={props['aria-hidden'] ?? true}
      className={className}
      {...props}
    >
      {/* 10 organic tapered felt-tip sunburst rays radiating from an open core */}
      <path
        d="M16 3.5C17.2 3.6 17.5 6.8 17.2 10.5C17.1 11.3 15.1 11.3 15 10.5C14.7 6.8 14.9 3.4 16 3.5Z"
        fill="currentColor"
      />
      <path
        d="M23.6 5.6C24.5 6.3 22.9 9 20.6 11.8C20.1 12.4 18.4 11.2 18.8 10.5C20.7 7.5 22.7 4.9 23.6 5.6Z"
        fill="currentColor"
      />
      <path
        d="M28.1 12.1C28.4 13.3 25.4 14.6 21.8 15.4C21 15.6 20.5 13.6 21.2 13.3C24.7 12.1 27.8 11 28.1 12.1Z"
        fill="currentColor"
      />
      <path
        d="M27.9 20.2C27.5 21.3 24.3 20.6 21.1 19.2C20.4 18.9 21.1 17 21.9 17.2C25.3 18.1 28.3 19.1 27.9 20.2Z"
        fill="currentColor"
      />
      <path
        d="M23 26.6C22.1 27.3 19.8 24.9 18 21.8C17.6 21.1 19.3 19.9 19.9 20.6C22.2 23.4 23.9 25.9 23 26.6Z"
        fill="currentColor"
      />
      <path
        d="M15.4 28.6C14.2 28.5 14.1 25.2 14.7 21.6C14.8 20.8 16.8 20.9 16.9 21.7C17 25.4 16.5 28.7 15.4 28.6Z"
        fill="currentColor"
      />
      <path
        d="M7.9 26.1C7 25.3 8.8 22.7 11.2 20C11.7 19.4 13.4 20.7 12.9 21.4C10.9 24.3 8.8 26.8 7.9 26.1Z"
        fill="currentColor"
      />
      <path
        d="M3.7 19.4C3.5 18.2 6.5 17 10.1 16.3C10.9 16.1 11.4 18.1 10.6 18.4C7.1 19.5 4 20.5 3.7 19.4Z"
        fill="currentColor"
      />
      <path
        d="M4.3 11.2C4.8 10.1 7.9 11 11 12.5C11.7 12.9 10.9 14.7 10.2 14.4C6.8 13.4 3.8 12.3 4.3 11.2Z"
        fill="currentColor"
      />
      <path
        d="M9.1 5.3C10.1 4.6 12.3 7.2 13.9 10.3C14.3 11 12.5 12.1 12 11.4C9.9 8.5 8.2 6 9.1 5.3Z"
        fill="currentColor"
      />
      {/* Open hand-drawn ink circle core */}
      <path
        d="M16.1 13.1C18 13.2 19.1 14.5 18.9 16.3C18.7 18 17.3 19.1 15.6 18.9C13.9 18.7 12.9 17.3 13.2 15.6C13.4 14.1 14.6 13.1 16.1 13.1Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
        opacity="0.35"
      />
    </svg>
  );
}

/** Alias so every existing AI Check slot upgrades cleanly to the new emblem. */
export const ClipboardCheck = AiCheckMark;

/* -------------------------------------------------------------------------- */
/* Arrows & Navigation                                                        */
/* -------------------------------------------------------------------------- */

export function ArrowDown(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 4.4C11.9 9.2 12.3 14.2 11.9 19.1" />
      <path d="M6.4 13.9C8.4 15.9 10.2 17.8 11.9 19.4C13.8 17.6 15.6 15.7 17.7 13.7" />
    </InkSvg>
  );
}

export function ArrowUp(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M11.9 19.6C12.2 14.8 11.8 9.8 12.1 4.9" />
      <path d="M6.3 10.2C8.3 8.2 10.2 6.3 12.1 4.6C13.9 6.5 15.7 8.4 17.7 10.4" />
    </InkSvg>
  );
}

export function ArrowLeft(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M19.5 12.1C14.7 11.8 9.6 12.2 4.8 11.9" />
      <path d="M10.2 6.4C8.3 8.3 6.3 10.2 4.6 11.9C6.4 13.8 8.3 15.6 10.3 17.6" />
    </InkSvg>
  );
}

export function ArrowRight(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.5 12.2C9.2 11.8 14.3 12.1 19.2 11.9" />
      <path d="M13.8 6.3C15.8 8.2 17.6 10 19.4 11.9C17.5 13.9 15.6 15.8 13.7 17.7" />
    </InkSvg>
  );
}

export function ArrowUpRight(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.8 17.4C10.1 13.8 13.8 10.2 17.3 6.7" />
      <path d="M8.8 6.6C11.7 6.8 14.7 6.4 17.4 6.6C17.2 9.4 17.6 12.3 17.3 15.3" />
    </InkSvg>
  );
}

export function ChevronDown(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M5.8 9.2C7.9 11.4 10 13.6 12 15.4C14.2 13.4 16.3 11.3 18.4 9.1" />
    </InkSvg>
  );
}

export function ChevronLeft(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M15.1 5.8C12.9 7.9 10.7 10 8.9 12.1C10.9 14.2 13 16.3 15.2 18.4" />
    </InkSvg>
  );
}

export function ChevronRight(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M9.1 5.7C11.2 7.9 13.3 10.1 15.1 12.1C13.2 14.2 11.1 16.3 8.9 18.3" />
    </InkSvg>
  );
}

/* -------------------------------------------------------------------------- */
/* Core Workspace & Study Icons                                               */
/* -------------------------------------------------------------------------- */

export function BookOpen(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M2.8 6.6C5.6 5.8 9.2 6.1 12 8.2C14.8 6 18.4 5.7 21.2 6.7C21 10.6 21.2 14.5 21 18.5C18.2 17.7 14.9 18 12 19.8C9.2 17.9 5.9 17.6 3 18.5C2.8 14.5 2.9 10.6 2.8 6.6Z" />
      <path d="M12 8.3C11.8 12.1 12.1 16 12 19.7" />
      <path d="M5.8 10.2C7.1 10.1 8.5 10.3 9.7 10.8" strokeWidth="1.45" />
      <path d="M14.4 10.8C15.7 10.2 17.1 10 18.3 10.2" strokeWidth="1.45" />
    </InkSvg>
  );
}

export function BookOpenCheck(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M2.8 6.6C5.6 5.8 9.2 6.1 12 8.2C14.8 6 18.4 5.7 21.2 6.7C21 10.6 21.2 14.5 21 18.5C18.2 17.7 14.9 18 12 19.8C9.2 17.9 5.9 17.6 3 18.5C2.8 14.5 2.9 10.6 2.8 6.6Z" />
      <path d="M12 8.3C11.8 12.1 12.1 16 12 19.7" />
      <path d="M14.7 12.5C15.5 13.4 16.1 14.1 16.7 14.8C17.9 13.1 19 11.4 20.1 10" strokeWidth="1.9" />
    </InkSvg>
  );
}

export function BarChart3(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.1 4.2C3.8 9.6 4.1 15 4 20.1C9.5 20.2 15.1 19.9 20.4 20.1" />
      <path d="M8.7 16.7C8.5 14.5 8.8 12.2 8.6 10.1" strokeWidth="2.2" />
      <path d="M13.2 16.6C13.3 12.9 13 9.2 13.2 5.6" strokeWidth="2.2" />
      <path d="M17.7 16.6C17.5 14.8 17.8 12.9 17.6 11.2" strokeWidth="2.2" />
    </InkSvg>
  );
}

export function PenTool(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M14.2 4.1C15.8 5.6 18.2 8 19.9 9.8C18.5 11.2 17.1 12.6 15.8 13.9C13.5 16.2 10.1 17.9 4.2 19.7C6.1 13.9 7.8 10.4 10.2 8C11.6 6.7 12.9 5.4 14.2 4.1Z" />
      <path d="M4.6 19.3C6.9 17.1 9.1 14.9 11.3 12.8" />
      <circle cx="12.6" cy="11.5" r="1.45" />
    </InkSvg>
  );
}

export function CreditCard(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.1 7.2C3 6.2 3.8 5.3 4.9 5.3C9.6 5.1 14.4 5.4 19.1 5.2C20.2 5.2 21 6 21 7.1C21.1 10.4 20.9 13.7 21 17C21 18 20.1 18.9 19 18.9C14.3 19.1 9.6 18.8 4.9 19C3.8 19 3 18.2 3 17.1C2.9 13.8 3.2 10.5 3.1 7.2Z" />
      <path d="M3.1 9.9C9.1 9.7 15.1 10 20.9 9.8" />
      <path d="M6.8 14.5C8.3 14.4 9.8 14.6 11.2 14.4" strokeWidth="1.75" />
    </InkSvg>
  );
}

export function UserRound(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 4.1C14.4 4.2 16 5.9 15.9 8.1C15.8 10.3 14.1 11.9 11.9 11.8C9.7 11.7 8.1 10 8.2 7.9C8.3 5.7 9.9 4 12.1 4.1Z" />
      <path d="M5.1 19.8C5.3 16.5 8.1 14.3 12 14.4C15.9 14.5 18.7 16.6 18.9 19.9" />
    </InkSvg>
  );
}

export function LogIn(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M14.3 4.2C16.2 4.1 18.2 4 19.4 4.5C20 4.9 20.2 6.1 20.1 7.6C20 11.5 20.2 15.4 20 18.6C19.8 19.6 18.5 20 17.2 19.9C16.2 19.9 15.2 19.8 14.2 19.8" />
      <path d="M3.8 12.1C7.4 11.8 11.2 12.2 14.8 11.9" />
      <path d="M11 8.1C12.4 9.5 13.7 10.8 14.9 12C13.6 13.3 12.2 14.6 10.9 15.9" />
    </InkSvg>
  );
}

export function LogOut(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M9.8 4.2C7.9 4.1 5.9 4 4.7 4.5C4.1 4.9 3.9 6.1 4 7.6C4.1 11.5 3.9 15.4 4.1 18.6C4.3 19.6 5.6 20 6.9 19.9C7.9 19.9 8.9 19.8 9.9 19.8" />
      <path d="M9.3 12C12.9 11.8 16.5 12.2 20.1 11.9" />
      <path d="M16.2 8.1C17.6 9.5 18.9 10.8 20.1 12C18.8 13.3 17.5 14.6 16.2 15.9" />
    </InkSvg>
  );
}

export function Check(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.6 12.8C6.6 14.8 8.3 16.9 9.8 18.6C12.8 13.9 16.1 9.5 19.6 5.5" />
    </InkSvg>
  );
}

export function CheckCircle2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 3.1C17.3 3.2 21.1 7.1 20.9 12.2C20.7 17.2 16.8 21.1 11.8 20.9C6.8 20.7 3 16.7 3.1 11.7C3.2 6.8 7.2 3 12.2 3.1Z" />
      <path d="M8.3 12.4C9.5 13.6 10.5 14.7 11.3 15.6C13.2 13.1 15 10.6 16.7 8.5" />
    </InkSvg>
  );
}

export function X(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.1 6.2C10.1 10.2 14.2 14.1 18.1 18" />
      <path d="M18.1 6C14.1 10 10.1 14 6.1 18.1" />
    </InkSvg>
  );
}

export function XCircle(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 3.1C17.3 3.2 21.1 7.1 20.9 12.2C20.7 17.2 16.8 21.1 11.8 20.9C6.8 20.7 3 16.7 3.1 11.7C3.2 6.8 7.2 3 12.2 3.1Z" />
      <path d="M9.1 9C11 11 13 13 15 15" />
      <path d="M15 9C13 11 11 13 9.1 15" />
    </InkSvg>
  );
}

export function Plus(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 5C11.8 9.6 12.2 14.4 11.9 19.1" />
      <path d="M5.1 12.1C9.7 11.8 14.5 12.2 19.1 11.9" />
    </InkSvg>
  );
}

export function Minus(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M5.2 12.1C9.7 11.8 14.4 12.2 18.9 11.9" />
    </InkSvg>
  );
}

export function Circle(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.3 3.4C17.2 3.5 20.8 7.3 20.6 12.2C20.4 17 16.6 20.7 11.8 20.5C7 20.3 3.4 16.5 3.5 11.7C3.6 7 7.4 3.3 12.3 3.4Z" />
    </InkSvg>
  );
}

export function Square(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.6 5.6C4.6 4.7 5.3 4.1 6.2 4.1C10 4 13.9 4.3 17.8 4.1C18.8 4.1 19.7 4.9 19.7 5.9C19.8 9.9 19.6 14 19.8 18C19.8 19 19 19.8 18 19.8C14 20 10.1 19.7 6.2 19.9C5.2 19.9 4.3 19.1 4.3 18.1C4.2 13.9 4.6 9.8 4.6 5.6Z" />
    </InkSvg>
  );
}

/* -------------------------------------------------------------------------- */
/* Files, PDF & Export                                                        */
/* -------------------------------------------------------------------------- */

export function FileText(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.2 3.3C8.9 3.1 11.7 3.3 14.3 3.2C15.9 4.9 17.3 6.3 18.8 7.9C18.7 11.8 19 15.8 18.8 19.6C18.7 20.5 17.9 21.1 17 21C13.4 21.1 9.7 20.8 6.2 21C5.3 21 4.6 20.3 4.6 19.4C4.5 14.5 4.8 9.6 4.6 4.8C4.6 3.9 5.3 3.3 6.2 3.3Z" />
      <path d="M14.1 3.3C14 4.9 14.2 6.5 14.1 8.1C15.7 8 17.2 8.2 18.7 8" />
      <path d="M8.3 12.1C10.5 11.9 12.7 12.2 15 12" strokeWidth="1.6" />
      <path d="M8.2 15.8C10.6 15.6 12.9 15.9 15.1 15.7" strokeWidth="1.6" />
    </InkSvg>
  );
}

export function FileDown(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.2 3.3C8.9 3.1 11.7 3.3 14.3 3.2C15.9 4.9 17.3 6.3 18.8 7.9C18.7 11.8 19 15.8 18.8 19.6C18.7 20.5 17.9 21.1 17 21C13.4 21.1 9.7 20.8 6.2 21C5.3 21 4.6 20.3 4.6 19.4C4.5 14.5 4.8 9.6 4.6 4.8C4.6 3.9 5.3 3.3 6.2 3.3Z" />
      <path d="M14.1 3.3C14 4.9 14.2 6.5 14.1 8.1C15.7 8 17.2 8.2 18.7 8" />
      <path d="M12 10.7C11.8 12.7 12.1 14.7 11.9 16.7" />
      <path d="M9.3 14.5C10.2 15.3 11.1 16.2 11.9 17C12.8 16.1 13.7 15.3 14.6 14.4" />
    </InkSvg>
  );
}

export function FileUp(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.2 3.3C8.9 3.1 11.7 3.3 14.3 3.2C15.9 4.9 17.3 6.3 18.8 7.9C18.7 11.8 19 15.8 18.8 19.6C18.7 20.5 17.9 21.1 17 21C13.4 21.1 9.7 20.8 6.2 21C5.3 21 4.6 20.3 4.6 19.4C4.5 14.5 4.8 9.6 4.6 4.8C4.6 3.9 5.3 3.3 6.2 3.3Z" />
      <path d="M14.1 3.3C14 4.9 14.2 6.5 14.1 8.1C15.7 8 17.2 8.2 18.7 8" />
      <path d="M12 17C12.1 15 11.9 13 12 11" />
      <path d="M9.4 13.5C10.3 12.6 11.2 11.8 12 10.9C12.9 11.8 13.8 12.7 14.7 13.6" />
    </InkSvg>
  );
}

export function FileCheck2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.2 3.3C8.9 3.1 11.7 3.3 14.3 3.2C15.9 4.9 17.3 6.3 18.8 7.9C18.7 11.8 19 15.8 18.8 19.6C18.7 20.5 17.9 21.1 17 21C13.4 21.1 9.7 20.8 6.2 21C5.3 21 4.6 20.3 4.6 19.4C4.5 14.5 4.8 9.6 4.6 4.8C4.6 3.9 5.3 3.3 6.2 3.3Z" />
      <path d="M14.1 3.3C14 4.9 14.2 6.5 14.1 8.1C15.7 8 17.2 8.2 18.7 8" />
      <path d="M8.8 14.2C9.8 15.1 10.6 16 11.3 16.7C12.8 14.9 14.2 13.2 15.7 11.7" />
    </InkSvg>
  );
}

export function FilePlus2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.2 3.3C8.9 3.1 11.7 3.3 14.3 3.2C15.9 4.9 17.3 6.3 18.8 7.9C18.7 11.8 19 15.8 18.8 19.6C18.7 20.5 17.9 21.1 17 21C13.4 21.1 9.7 20.8 6.2 21C5.3 21 4.6 20.3 4.6 19.4C4.5 14.5 4.8 9.6 4.6 4.8C4.6 3.9 5.3 3.3 6.2 3.3Z" />
      <path d="M14.1 3.3C14 4.9 14.2 6.5 14.1 8.1C15.7 8 17.2 8.2 18.7 8" />
      <path d="M12 11.4C11.9 13.2 12.1 15 11.9 16.8" />
      <path d="M9.3 14.1C11.1 13.9 12.9 14.2 14.7 14" />
    </InkSvg>
  );
}

export function Download(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 3.8C11.8 7.5 12.2 11.3 12 15" />
      <path d="M7.5 11.2C9.1 12.6 10.6 14.1 12 15.3C13.5 13.9 15 12.5 16.6 11.1" />
      <path d="M4.2 15.8C4 17.2 4.1 18.7 4.7 19.4C5.4 20 8.8 19.9 12 19.8C15.2 19.8 18.5 20.1 19.3 19.4C20 18.7 19.9 17.2 19.8 15.8" />
    </InkSvg>
  );
}

export function Upload(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12 15.4C12.2 11.6 11.9 7.8 12.1 4.1" />
      <path d="M7.4 8.2C9 6.7 10.6 5.2 12.1 3.9C13.6 5.3 15.1 6.7 16.7 8.1" />
      <path d="M4.2 15.8C4 17.2 4.1 18.7 4.7 19.4C5.4 20 8.8 19.9 12 19.8C15.2 19.8 18.5 20.1 19.3 19.4C20 18.7 19.9 17.2 19.8 15.8" />
    </InkSvg>
  );
}

export function FolderOpen(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.3 7.1C3.2 5.9 4.1 5.1 5.2 5.1C6.7 5.2 8.2 5 9.5 5.6C10.1 6 10.6 7 11.3 7.3C14 7.5 16.7 7.2 19.3 7.4C20.2 7.5 20.8 8.3 20.7 9.2" />
      <path d="M3.3 7.2C3 10.9 3.2 14.8 3.2 18.3C3.3 18.9 3.9 19.3 4.6 19.3C9.2 19.5 13.8 19.2 18.3 19.4C19.2 19.4 19.9 18.7 20.2 17.8C20.7 15.8 21.1 13.7 21.4 11.8C21.5 11.1 20.9 10.5 20.2 10.5C15.6 10.4 11 10.7 6.5 10.6C5.6 10.6 4.9 11.2 4.6 12C4.1 14 3.7 16.1 3.3 18.1" />
    </InkSvg>
  );
}

export function Layers(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 3.6C15.3 5.2 18.2 6.7 21 8.4C18 10.1 15 11.6 12 13.1C9 11.5 6 10 3.1 8.3C6.1 6.7 9.2 5.1 12.2 3.6Z" />
      <path d="M3.4 12.4C6.3 14.1 9.2 15.5 12 16.9C15 15.5 17.9 14 20.7 12.3" />
      <path d="M3.5 16.2C6.4 17.9 9.2 19.3 12 20.6C15 19.2 17.8 17.7 20.6 16.1" />
    </InkSvg>
  );
}

/* -------------------------------------------------------------------------- */
/* Media, Camera, Editing Tools                                               */
/* -------------------------------------------------------------------------- */

export function Camera(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.4 9.1C3.4 8 4.2 7.2 5.3 7.2C6.4 7.1 7.6 7.3 8.5 6.8C9.1 6.3 9.4 5.1 10.2 4.8C11.4 4.6 12.7 4.6 13.9 4.8C14.7 5.1 15 6.3 15.6 6.8C16.5 7.3 17.7 7.1 18.8 7.2C19.8 7.2 20.6 8 20.6 9.1C20.8 12.1 20.5 15.1 20.6 18.1C20.6 19.1 19.8 19.9 18.7 19.9C14.2 20.1 9.8 19.8 5.3 20C4.2 20 3.4 19.2 3.4 18.1C3.2 15.1 3.5 12.1 3.4 9.1Z" />
      <path d="M12.1 10.1C14 10.2 15.4 11.6 15.3 13.5C15.2 15.3 13.8 16.7 11.9 16.6C10.1 16.5 8.7 15.1 8.8 13.3C8.9 11.5 10.3 10 12.1 10.1Z" />
    </InkSvg>
  );
}

export function ImagePlus(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.7 6.3C3.7 5 4.7 4.1 6 4.1C9 4 12 4.2 15 4.1" />
      <path d="M3.8 6.4C3.6 10.5 3.9 14.7 3.7 18.8C3.7 19.8 4.5 20.5 5.5 20.5C9.8 20.6 14.1 20.3 18.4 20.5C19.4 20.5 20.2 19.7 20.2 18.7C20.3 15.5 20.1 12.3 20.2 9.1" />
      <path d="M17.5 3.4C17.4 5.1 17.6 6.8 17.4 8.5" />
      <path d="M14.9 5.9C16.6 5.8 18.4 6.1 20.1 5.9" />
      <path d="M4.2 17.2C6.4 14.8 8.3 13.1 9.6 12.9C11.1 12.7 12.4 14.6 13.7 16C14.8 14.8 15.9 13.8 16.8 13.8C17.9 13.8 19 15.4 20.1 17.1" />
    </InkSvg>
  );
}

export function RotateCw(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M19.8 12.3C19.6 16.6 16.2 20 11.9 19.8C7.6 19.6 4.2 16.2 4.3 11.9C4.4 7.6 7.8 4.2 12.1 4.3C14.8 4.4 17.2 5.7 18.9 7.8" />
      <path d="M19.3 3.9C19.1 5.4 19 6.8 18.9 8.1C17.4 8 16 7.9 14.5 7.9" />
    </InkSvg>
  );
}

export function Edit3(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 19.8C14.9 19.6 17.6 19.9 20.2 19.7" />
      <path d="M15.8 4.1C16.7 3.3 18.2 3.3 19 4.2C19.9 5.1 19.9 6.5 19.1 7.4C15.5 11.1 11.7 14.7 8 18.2C6.6 18.6 5.2 19 3.9 19.3C4.3 17.9 4.7 16.5 5.1 15.1C8.7 11.4 12.2 7.7 15.8 4.1Z" />
    </InkSvg>
  );
}

export function Eraser(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M7.2 20.1C11.3 19.9 15.4 20.2 19.4 20" />
      <path d="M14.2 4.2C15.2 3.4 16.6 3.5 17.5 4.4C18.6 5.4 19.6 6.4 20.4 7.4C21.2 8.3 21.1 9.7 20.2 10.6C17.2 13.7 14 16.8 10.9 19.9C9.3 20 7.7 20 6.1 19.9C5 18.8 3.9 17.6 2.9 16.5C2.2 15.7 2.3 14.3 3.2 13.4C6.8 10.3 10.5 7.2 14.2 4.2Z" />
      <path d="M6.4 10.5C8.5 12.6 10.6 14.8 12.8 16.9" strokeWidth="1.65" />
    </InkSvg>
  );
}

export function Highlighter(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M9.6 11.4C12.3 8.6 15 5.8 17.7 3.2C18.7 4.2 19.8 5.2 20.8 6.3C18.1 9.1 15.4 11.9 12.6 14.6" />
      <path d="M9.6 11.4C10.7 12.5 11.7 13.6 12.6 14.6C10.6 16.2 8.6 17.7 6.5 19.2C5.2 18.4 4.1 17.5 3.1 16.3C5.3 14.6 7.4 13 9.6 11.4Z" />
      <path d="M3.1 20.5C5.2 20.4 7.4 20.6 9.5 20.4" strokeWidth="2.1" />
    </InkSvg>
  );
}

export function Type(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.8 7.1C4.7 6 5.1 5 5.6 4.7C9.8 4.5 14.2 4.8 18.4 4.6C19 5 19.3 6 19.2 7.2" />
      <path d="M12.1 4.7C11.9 9.5 12.2 14.4 11.9 19.2" />
      <path d="M8.9 19.4C11 19.2 13.1 19.5 15.2 19.3" />
    </InkSvg>
  );
}

export function Bold(props: HandIconProps) {
  return (
    <InkSvg strokeWidth="2.4" {...props}>
      <path d="M6.8 4.6C9.1 4.4 11.6 4.5 13.7 4.8C15.9 5.2 16.9 6.6 16.8 8.4C16.7 10.2 15.5 11.5 13.5 11.8C11.3 12 9 11.9 6.8 12" />
      <path d="M6.9 12C9.4 11.8 12 11.9 14.3 12.2C16.6 12.6 17.8 14.1 17.7 16C17.6 18 16.2 19.4 13.8 19.6C11.4 19.8 9.1 19.6 6.8 19.7C6.6 14.7 6.9 9.6 6.8 4.6Z" />
    </InkSvg>
  );
}

export function Italic(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M10.4 4.6C13.2 4.4 16 4.7 18.8 4.5" />
      <path d="M5.4 19.5C8.2 19.3 11 19.6 13.8 19.4" />
      <path d="M14.7 4.7C13 9.7 11.3 14.6 9.5 19.4" />
    </InkSvg>
  );
}

export function MousePointer2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M5.2 4.6C6.9 9.6 8.6 14.7 10.3 19.7C11.1 17.7 12 15.7 12.9 13.7C14.9 12.7 17 11.9 19 11.1C14.4 8.9 9.8 6.7 5.2 4.6Z" />
    </InkSvg>
  );
}

export function Undo2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M8.8 13.4C7 11.7 5.3 10 3.7 8.4C5.4 6.8 7.1 5.2 8.9 3.6" />
      <path d="M4.1 8.5C7.9 8.2 11.7 8.3 15.3 8.5C18.2 8.7 20.1 10.9 20 13.7C19.9 16.5 17.9 18.6 15.1 18.7C13.2 18.8 11.3 18.7 9.4 18.7" />
    </InkSvg>
  );
}

export function Redo2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M15.2 13.4C17 11.7 18.7 10 20.3 8.4C18.6 6.8 16.9 5.2 15.1 3.6" />
      <path d="M19.9 8.5C16.1 8.2 12.3 8.3 8.7 8.5C5.8 8.7 3.9 10.9 4 13.7C4.1 16.5 6.1 18.6 8.9 18.7C10.8 18.8 12.7 18.7 14.6 18.7" />
    </InkSvg>
  );
}

export function Trash2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.2 6.6C9.4 6.4 14.6 6.7 19.8 6.5" />
      <path d="M8.8 6.4C8.9 4.9 9.5 3.9 10.6 3.8C11.7 3.7 12.8 3.7 13.7 3.9C14.7 4.2 15.1 5.1 15.2 6.4" />
      <path d="M6.2 6.7C6.4 11.1 6.7 15.4 6.9 19.2C7 20 7.7 20.5 8.5 20.5C10.9 20.7 13.3 20.4 15.6 20.5C16.4 20.5 17 19.9 17.1 19.1C17.4 15 17.6 10.9 17.8 6.7" />
      <path d="M10.2 10.6C10.1 12.8 10.3 15 10.1 17.1" strokeWidth="1.6" />
      <path d="M13.9 10.6C14 12.8 13.8 15 13.9 17.1" strokeWidth="1.6" />
    </InkSvg>
  );
}

export function GripHorizontal(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <circle cx="6" cy="9" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="8.9" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="18" cy="9.1" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="6.1" cy="15" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="15.1" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="17.9" cy="14.9" r="1.25" fill="currentColor" stroke="none" />
    </InkSvg>
  );
}

/* -------------------------------------------------------------------------- */
/* Zoom, View & Layout Controls                                               */
/* -------------------------------------------------------------------------- */

export function Maximize2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M14.3 4.1C16.2 4 18.1 4.1 19.8 4.1C19.9 5.9 19.8 7.8 19.9 9.7" />
      <path d="M13.9 10.1C15.9 8.1 17.8 6.1 19.7 4.2" />
      <path d="M9.7 19.9C7.8 20 5.9 19.9 4.2 19.9C4.1 18.1 4.2 16.2 4.1 14.3" />
      <path d="M10.1 13.9C8.1 15.9 6.2 17.9 4.3 19.8" />
    </InkSvg>
  );
}

export function Minimize2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.2 14.3C6.1 14.2 7.9 14.3 9.7 14.2C9.8 16.1 9.7 18 9.8 19.8" />
      <path d="M9.5 14.5C7.6 16.4 5.8 18.2 4 20" />
      <path d="M19.8 9.7C17.9 9.8 16.1 9.7 14.3 9.8C14.2 7.9 14.3 6 14.2 4.2" />
      <path d="M14.5 9.5C16.4 7.6 18.2 5.8 20 4" />
    </InkSvg>
  );
}

export function ZoomIn(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M10.9 3.6C14.7 3.7 17.7 6.8 17.5 10.6C17.4 14.4 14.2 17.4 10.4 17.2C6.6 17 3.6 13.9 3.8 10.1C3.9 6.3 7.1 3.5 10.9 3.6Z" />
      <path d="M15.8 15.6C17.3 17.2 18.9 18.7 20.4 20.3" />
      <path d="M10.7 7.6C10.6 9.4 10.8 11.3 10.6 13.1" strokeWidth="1.75" />
      <path d="M7.9 10.4C9.7 10.2 11.6 10.5 13.4 10.3" strokeWidth="1.75" />
    </InkSvg>
  );
}

export function ZoomOut(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M10.9 3.6C14.7 3.7 17.7 6.8 17.5 10.6C17.4 14.4 14.2 17.4 10.4 17.2C6.6 17 3.6 13.9 3.8 10.1C3.9 6.3 7.1 3.5 10.9 3.6Z" />
      <path d="M15.8 15.6C17.3 17.2 18.9 18.7 20.4 20.3" />
      <path d="M7.9 10.4C9.7 10.2 11.6 10.5 13.4 10.3" strokeWidth="1.75" />
    </InkSvg>
  );
}

export function Search(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M11 3.7C14.8 3.8 17.7 6.9 17.5 10.7C17.3 14.5 14.2 17.4 10.4 17.2C6.6 17 3.7 13.9 3.8 10.1C4 6.4 7.2 3.5 11 3.7Z" />
      <path d="M15.9 15.7C17.4 17.2 18.9 18.8 20.4 20.3" />
    </InkSvg>
  );
}

export function SlidersHorizontal(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.6 6.7C5.4 6.6 7.3 6.8 9.1 6.6" />
      <path d="M13.2 6.7C15.6 6.5 18 6.8 20.4 6.6" />
      <path d="M11.2 4.6C12.3 4.7 13.2 5.6 13.1 6.7C13 7.8 12.1 8.7 11 8.6C9.9 8.5 9.1 7.6 9.2 6.5C9.3 5.4 10.1 4.6 11.2 4.6Z" />
      <path d="M3.6 12.2C7.4 12 11.2 12.3 15 12.1" />
      <path d="M19 12.2C19.5 12.1 20 12.2 20.4 12.1" />
      <path d="M17.1 10.1C18.2 10.2 19 11.1 18.9 12.2C18.8 13.3 17.9 14.1 16.8 14C15.7 13.9 14.9 13 15 11.9C15.1 10.8 16 10.1 17.1 10.1Z" />
      <path d="M3.6 17.7C4.8 17.6 6 17.8 7.2 17.6" />
      <path d="M11.2 17.7C14.3 17.5 17.4 17.8 20.4 17.6" />
      <path d="M9.2 15.6C10.3 15.7 11.1 16.6 11 17.7C10.9 18.8 10 19.6 8.9 19.5C7.8 19.4 7 18.5 7.1 17.4C7.2 16.3 8.1 15.6 9.2 15.6Z" />
    </InkSvg>
  );
}

export function ExternalLink(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M14.2 3.8C16.2 3.7 18.1 3.9 20 3.8C20.1 5.7 19.9 7.7 20.1 9.6" />
      <path d="M11.2 12.8C14.1 9.8 17 6.8 19.8 3.9" />
      <path d="M10.1 5.6C8.1 5.5 6.1 5.6 4.7 5.8C4.1 6.2 4 7.4 4.1 8.8C4 12.4 4.2 16 4 19.1C4.1 19.8 4.8 20.2 5.7 20.1C9.5 20.2 13.3 19.9 17 20.1C17.8 20 18.3 19.4 18.3 18.5C18.4 16.7 18.2 15 18.3 13.2" />
    </InkSvg>
  );
}

/* -------------------------------------------------------------------------- */
/* Social, Feedback, Status & Trust                                           */
/* -------------------------------------------------------------------------- */

export function Heart(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 19.8C10.2 18.3 6.2 15.2 4.3 12.4C2.9 10.3 3.2 7.2 5.2 5.6C7 4.2 9.6 4.5 11.4 6.5C11.7 6.8 11.9 7.2 12.1 7.5C12.3 7.1 12.6 6.8 12.9 6.4C14.6 4.5 17.2 4.2 19 5.7C21 7.3 21.2 10.4 19.8 12.4C17.9 15.2 13.9 18.3 12.1 19.8Z" />
    </InkSvg>
  );
}

export function MessageSquare(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M4.2 6.3C4.1 5 5 4.2 6.3 4.2C10.2 4 14 4.3 17.8 4.1C19.2 4.1 20.1 5 20.1 6.3C20.2 9.2 20 12.1 20.1 15C20.1 16.2 19.2 17.1 17.9 17.1C14.9 17.2 11.9 17 8.9 17.2C7.1 18.3 5.5 19.5 3.9 20.5C4.1 18.6 4.2 16.7 4.2 14.9C4.1 12 4.3 9.2 4.2 6.3Z" />
    </InkSvg>
  );
}

export function Send(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M20.8 3.6C14.9 5.9 9.1 8.3 3.4 10.7C5.9 11.9 8.3 13 10.8 14C11.9 16.5 13 18.9 14.1 21.2C16.3 15.3 18.6 9.5 20.8 3.6Z" />
      <path d="M10.9 13.9C14.1 10.6 17.3 7.3 20.4 4" strokeWidth="1.65" />
    </InkSvg>
  );
}

export function Flag(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M5.1 20.4C4.9 15.2 5.2 9.9 5 4.6" />
      <path d="M5.3 5.4C7.9 4.2 10.5 6.4 13.1 5.6C15.1 4.9 17 4.3 18.8 5.2C18.6 8 18.9 10.9 18.7 13.8C16.8 13.1 14.9 13.8 12.9 14.4C10.3 15.1 7.8 13.2 5.2 14.3" />
    </InkSvg>
  );
}

export function Globe(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 3.1C17.2 3.2 21 7.1 20.9 12.2C20.7 17.2 16.8 21.1 11.8 20.9C6.8 20.7 3 16.7 3.1 11.7C3.2 6.8 7.2 3 12.2 3.1Z" />
      <path d="M3.4 12.1C9.1 11.9 14.9 12.2 20.6 12" strokeWidth="1.6" />
      <path d="M12 3.4C14.3 6.2 15.1 9.1 15 12C15 14.9 14.2 17.8 12 20.6" strokeWidth="1.6" />
      <path d="M12 3.4C9.7 6.2 8.9 9.1 9 12C9 14.9 9.8 17.8 12 20.6" strokeWidth="1.6" />
    </InkSvg>
  );
}

export function Lock(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M5.6 11.4C5.5 10.6 6.2 9.9 7.1 9.9C10.4 9.7 13.8 10 17.1 9.8C18 9.8 18.7 10.5 18.7 11.4C18.8 13.8 18.6 16.2 18.7 18.6C18.7 19.6 17.9 20.4 16.9 20.4C13.7 20.6 10.5 20.3 7.3 20.5C6.3 20.5 5.5 19.7 5.5 18.7C5.4 16.3 5.7 13.8 5.6 11.4Z" />
      <path d="M8.3 9.7C8.2 7.2 8.5 4.2 12.1 4.1C15.7 4 15.9 7.1 15.8 9.6" />
    </InkSvg>
  );
}

export function Mail(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.4 7.1C3.3 6 4.2 5.2 5.3 5.2C9.8 5 14.3 5.3 18.8 5.1C19.9 5.1 20.8 6 20.8 7.1C20.9 10.4 20.7 13.7 20.8 17C20.8 18.1 19.9 18.9 18.8 18.9C14.3 19.1 9.8 18.8 5.3 19C4.2 19 3.3 18.2 3.3 17.1C3.2 13.8 3.5 10.4 3.4 7.1Z" />
      <path d="M3.8 6.8C6.6 9.1 9.3 11.2 12 13C14.8 11.1 17.6 9 20.3 6.7" />
    </InkSvg>
  );
}

export function MailCheck(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M19.8 11.9C19.9 10.2 19.8 8.5 19.8 6.9C19.8 5.9 19 5.2 18 5.2C13.7 5 9.4 5.3 5.1 5.1C4.1 5.1 3.3 5.9 3.3 6.9C3.2 10.3 3.4 13.6 3.3 17C3.3 18 4.1 18.8 5.1 18.8C7.8 18.9 10.4 18.8 13.1 18.8" />
      <path d="M3.7 6.8C6.3 8.8 8.9 10.8 11.6 12.6C14.2 10.7 16.9 8.7 19.4 6.7" />
      <path d="M15 16.9C15.9 17.8 16.7 18.6 17.4 19.4C18.8 17.7 20.2 16 21.4 14.5" strokeWidth="2.05" />
    </InkSvg>
  );
}

export function Eye(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M2.6 12.1C5.2 7.5 8.5 5.4 12.1 5.5C15.7 5.6 18.9 7.8 21.4 12C18.8 16.5 15.6 18.6 12 18.5C8.4 18.4 5.1 16.2 2.6 12.1Z" />
      <path d="M12.1 9.1C13.7 9.2 14.9 10.4 14.8 12.1C14.7 13.7 13.5 14.9 11.9 14.8C10.3 14.7 9.1 13.5 9.2 11.9C9.3 10.3 10.5 9.1 12.1 9.1Z" />
    </InkSvg>
  );
}

export function EyeOff(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M10.4 5.7C11 5.6 11.5 5.5 12.1 5.5C15.7 5.6 18.9 7.8 21.4 12C20.5 13.6 19.4 15 18.3 16" />
      <path d="M14.1 18.2C13.4 18.4 12.7 18.5 12 18.5C8.4 18.4 5.1 16.2 2.6 12.1C3.7 10.1 5.1 8.6 6.6 7.5" />
      <path d="M4.1 4.1C9.5 9.5 14.8 14.8 20.1 20.1" />
    </InkSvg>
  );
}

export function Shield(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 2.9C14.9 4.5 17.6 5.4 19.9 5.8C20 11.6 18.4 16.8 12 20.9C5.6 16.8 4 11.6 4.1 5.9C6.4 5.5 9.2 4.6 12.1 2.9Z" />
    </InkSvg>
  );
}

export function ShieldCheck(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 2.9C14.9 4.5 17.6 5.4 19.9 5.8C20 11.6 18.4 16.8 12 20.9C5.6 16.8 4 11.6 4.1 5.9C6.4 5.5 9.2 4.6 12.1 2.9Z" />
      <path d="M8.8 11.9C9.8 12.9 10.6 13.9 11.3 14.7C12.9 12.7 14.4 10.8 15.8 9.1" />
    </InkSvg>
  );
}

export function Scale(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12 4.1C11.9 9.5 12.1 14.8 12 20.1" />
      <path d="M8 20.2C10.7 20 13.4 20.3 16 20.1" />
      <path d="M4.2 7.3C9.4 6.7 14.7 6.8 19.8 7.3" />
      <path d="M5.6 7.5C4.5 9.9 3.6 12.2 2.8 14.2C4.6 15.6 6.8 15.6 8.5 14.1C7.6 12.1 6.7 9.9 5.6 7.5Z" />
      <path d="M18.4 7.5C17.3 9.9 16.4 12.2 15.6 14.2C17.4 15.6 19.6 15.6 21.3 14.1C20.4 12.1 19.5 9.9 18.4 7.5Z" />
    </InkSvg>
  );
}

export function Info(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 3.1C17.3 3.2 21.1 7.1 20.9 12.2C20.7 17.2 16.8 21.1 11.8 20.9C6.8 20.7 3 16.7 3.1 11.7C3.2 6.8 7.2 3 12.2 3.1Z" />
      <path d="M12.1 11.4C11.9 13.1 12.2 14.8 12 16.5" strokeWidth="2" />
      <circle cx="12" cy="8.1" r="1.05" fill="currentColor" stroke="none" />
    </InkSvg>
  );
}

export function Lightbulb(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M9.1 17.1C9 15.1 7.6 13.8 6.8 11.9C5.9 9.5 6.8 6.5 9.1 5C11.4 3.6 14.6 4.1 16.4 6.2C18.2 8.2 18.3 11.4 16.6 13.6C15.8 14.7 15.1 15.7 15 17.1" />
      <path d="M9.2 17.6C11.1 17.5 13 17.7 14.9 17.5" />
      <path d="M9.9 20.4C11.3 20.3 12.7 20.5 14.1 20.3" />
    </InkSvg>
  );
}

export function Compass(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.2 3.1C17.3 3.2 21.1 7.1 20.9 12.2C20.7 17.2 16.8 21.1 11.8 20.9C6.8 20.7 3 16.7 3.1 11.7C3.2 6.8 7.2 3 12.2 3.1Z" />
      <path d="M15.8 8.3C14.6 10.6 13.5 12.8 12.5 14.3C11 15.2 9.4 15.7 8.1 15.9C9.3 13.7 10.5 11.6 11.5 10.1C13 9.2 14.5 8.7 15.8 8.3Z" />
    </InkSvg>
  );
}

export function TrendingUp(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.4 17.1C5.9 14.4 8.2 11.8 10.2 9.9C11.5 11.2 12.8 12.4 14.1 13.6C16.3 11.3 18.4 9.1 20.5 7.1" />
      <path d="M15.2 6.9C17.1 7 18.9 6.8 20.7 7C20.6 8.8 20.7 10.6 20.5 12.4" />
    </InkSvg>
  );
}

export function TrendingDown(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.4 7.1C5.9 9.7 8.2 12.3 10.2 14.2C11.5 12.9 12.8 11.7 14.1 10.5C16.3 12.8 18.4 15 20.5 17" />
      <path d="M15.2 17.2C17.1 17.1 18.9 17.3 20.7 17.1C20.6 15.3 20.7 13.5 20.5 11.7" />
    </InkSvg>
  );
}

/* -------------------------------------------------------------------------- */
/* Theme, Refresh & Loading                                                   */
/* -------------------------------------------------------------------------- */

export function Sun(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 7.8C14.5 7.9 16.3 9.7 16.2 12.1C16.1 14.4 14.3 16.2 11.9 16.1C9.6 16 7.8 14.2 7.9 11.9C8 9.6 9.8 7.8 12.1 7.8Z" />
      <path d="M12 2.9C11.9 3.7 12.1 4.5 12 5.2" />
      <path d="M12 18.9C12.1 19.6 11.9 20.4 12 21.1" />
      <path d="M2.9 12C3.7 11.9 4.5 12.1 5.2 12" />
      <path d="M18.9 12C19.6 12.1 20.4 11.9 21.1 12" />
      <path d="M5.4 5.4C6 6 6.6 6.6 7.1 7.1" />
      <path d="M16.9 16.9C17.4 17.5 18 18 18.6 18.6" />
      <path d="M18.6 5.4C18 6 17.4 6.6 16.9 7.1" />
      <path d="M7.1 16.9C6.5 17.5 6 18 5.4 18.6" />
    </InkSvg>
  );
}

export function Moon(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M19.8 14.2C18.5 17.8 15 20.4 11 20.1C6.8 19.8 3.6 16.4 3.8 12.1C3.9 8.2 6.7 5.1 10.4 4.1C9.2 6.3 9.1 9.2 10.6 11.5C12.2 13.8 15.2 14.9 18.1 14.3C18.7 14.2 19.3 14.2 19.8 14.2Z" />
    </InkSvg>
  );
}

export function RefreshCw(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M19.6 10.1C18.9 6.6 15.8 4.1 12.1 4.2C8.9 4.3 6.2 6.2 5 9.1" />
      <path d="M19.9 4.6C19.8 6.5 19.7 8.3 19.6 10.1C17.8 10 16.1 10 14.3 10" />
      <path d="M4.4 13.9C5.1 17.4 8.2 19.9 11.9 19.8C15.1 19.7 17.8 17.8 19 14.9" />
      <path d="M4.1 19.4C4.2 17.5 4.3 15.7 4.4 13.9C6.2 14 7.9 14 9.7 14" />
    </InkSvg>
  );
}

export function Loader2(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M12.1 3.3C16.8 3.4 20.6 7.1 20.7 11.9C20.8 16.6 17.1 20.6 12.2 20.7C7.5 20.8 3.6 17.2 3.3 12.6" />
    </InkSvg>
  );
}

export function Bookmark(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M6.4 4.1C8.8 3.8 15.1 3.9 17.5 4.2C18.1 4.3 18.4 4.9 18.3 5.6C18.1 10.1 18.3 15.1 18.1 19.7C18 20.3 17.3 20.5 16.8 20.1C15.1 18.7 13.5 17.2 12 16C10.4 17.3 8.8 18.8 7.1 20.2C6.6 20.6 5.9 20.3 5.9 19.7C5.8 15.1 5.9 10.2 5.8 5.6C5.8 4.8 6 4.2 6.4 4.1Z" />
    </InkSvg>
  );
}

export function Folder(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.5 7.4C3.5 6.2 4.3 5.4 5.4 5.4C7 5.4 8.5 5.3 9.7 5.8C10.4 6.1 11 7.1 11.7 7.4C14.3 7.6 16.9 7.4 19.4 7.6C20.3 7.7 20.9 8.5 20.8 9.4C20.7 12.4 20.9 15.5 20.6 18.2C20.5 19 19.8 19.6 18.9 19.6C14.1 19.8 9.3 19.6 4.9 19.5C4.1 19.4 3.4 18.8 3.4 17.9C3.3 14.4 3.5 10.9 3.5 7.4Z" />
    </InkSvg>
  );
}

export function FolderPlus(props: HandIconProps) {
  return (
    <InkSvg {...props}>
      <path d="M3.5 7.4C3.5 6.2 4.3 5.4 5.4 5.4C7 5.4 8.5 5.3 9.7 5.8C10.4 6.1 11 7.1 11.7 7.4C14.3 7.6 16.9 7.4 19.4 7.6C20.3 7.7 20.9 8.5 20.8 9.4C20.7 12.4 20.9 15.5 20.6 18.2C20.5 19 19.8 19.6 18.9 19.6C14.1 19.8 9.3 19.6 4.9 19.5C4.1 19.4 3.4 18.8 3.4 17.9C3.3 14.4 3.5 10.9 3.5 7.4Z" />
      <path d="M12 10.6C12.1 12.2 11.9 14.3 12 16" />
      <path d="M9.4 13.3C11 13.2 13.1 13.4 14.7 13.3" />
    </InkSvg>
  );
}
