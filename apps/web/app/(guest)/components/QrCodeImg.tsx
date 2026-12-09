'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QrCodeImg({
  value,
  size = 180,
  alt = 'QR Code',
  className = '',
}: {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!value) return;
    QRCode.toDataURL(value, { width: size, margin: 1 })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`bg-surface-container rounded-xl animate-pulse mx-auto ${className}`}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={alt}
      width={size}
      height={size}
      className={`rounded-xl border border-outline-variant/30 bg-white p-2 mx-auto ${className}`}
    />
  );
}
