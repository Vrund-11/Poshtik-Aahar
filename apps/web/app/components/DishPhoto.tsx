'use client';

import React, { useState, useEffect } from 'react';
import { buildNamedDishAvatarUri, DishDietaryType, NAMED_AVATAR_VALUE } from '@foodmart/shared';

export function DietaryDot({
  dietaryType,
  isVeg,
}: {
  dietaryType?: DishDietaryType | string;
  isVeg?: boolean;
}) {
  const mode: DishDietaryType =
    dietaryType === 'EGG' || dietaryType === 'NON_VEG' || dietaryType === 'VEG'
      ? dietaryType
      : isVeg === false
        ? 'NON_VEG'
        : 'VEG';

  const border =
    mode === 'NON_VEG'
      ? 'border-[#DC2626]'
      : mode === 'EGG'
        ? 'border-[#CA8A04]'
        : 'border-[#16A34A]';
  const dot =
    mode === 'NON_VEG'
      ? 'bg-[#DC2626]'
      : mode === 'EGG'
        ? 'bg-[#CA8A04]'
        : 'bg-[#16A34A]';

  return (
    <span
      title={mode === 'NON_VEG' ? 'Non-Veg' : mode === 'EGG' ? 'Contains Egg' : 'Veg'}
      className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border ${border} bg-white shrink-0`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
    </span>
  );
}

export function DishPhoto({
  imageUrl,
  name,
  dietaryType,
  isVeg,
  className = 'w-14 h-12 rounded-lg object-cover border border-[#E7DDD0] bg-[#FCF9F3] shrink-0',
}: {
  imageUrl?: string | null;
  name: string;
  dietaryType?: DishDietaryType | string;
  isVeg?: boolean;
  className?: string;
}) {
  const resolvedMode: DishDietaryType =
    dietaryType === 'EGG' || dietaryType === 'NON_VEG' || dietaryType === 'VEG'
      ? dietaryType
      : isVeg === false
        ? 'NON_VEG'
        : 'VEG';

  const fallback = buildNamedDishAvatarUri(name, resolvedMode);
  const initialSrc =
    imageUrl && imageUrl.trim() && imageUrl !== NAMED_AVATAR_VALUE ? imageUrl : fallback;
  const [src, setSrc] = useState(initialSrc);

  useEffect(() => {
    setSrc(imageUrl && imageUrl.trim() && imageUrl !== NAMED_AVATAR_VALUE ? imageUrl : fallback);
  }, [imageUrl, fallback]);

  return (
    <img
      src={src}
      alt={name}
      onError={() => {
        if (src !== fallback) setSrc(fallback);
      }}
      className={className}
    />
  );
}

/**
 * Browser canvas WebP compression (max 800px, quality 0.82 -> ~40-60KB) before R2 upload.
 */
export async function compressImageForUpload(file: File): Promise<File> {
  if (typeof window === 'undefined' || file.size <= 80 * 1024) return file;
  try {
    const img = document.createElement('img');
    const url = URL.createObjectURL(file);
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image decode failed'));
      img.src = url;
    });
    URL.revokeObjectURL(url);

    const maxDim = 800;
    const scale = Math.min(1, maxDim / Math.max(img.width || 800, img.height || 800));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.82)
    );
    if (!blob) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'dish';
    return new File([blob], `${baseName}.webp`, { type: 'image/webp' });
  } catch {
    return file;
  }
}
