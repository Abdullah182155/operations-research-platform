import React from 'react';

interface BidiTextProps {
  children: React.ReactNode;
  mono?: boolean;
  className?: string;
  title?: string;
}

/** Wraps identifiers, coordinates, units, phone numbers, hashes, and timestamps
 * so Arabic RTL layouts never invert punctuation or character ordering.
 */
export function BidiText({ children, mono = false, className = '', title }: BidiTextProps) {
  const cls = [mono ? 'mono' : '', className].filter(Boolean).join(' ');
  return (
    <bdi dir="ltr" className={cls || undefined} title={title}>
      {children}
    </bdi>
  );
}

interface NumericCellProps {
  children: React.ReactNode;
  className?: string;
  title?: string;
}

export function NumericCell({ children, className = '', title }: NumericCellProps) {
  return (
    <bdi dir="ltr" className={`numeric ${className}`.trim()} title={title}>
      {children}
    </bdi>
  );
}
