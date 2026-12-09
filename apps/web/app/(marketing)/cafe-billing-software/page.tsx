import React from 'react';
import { SeoFeaturePage } from '../_components/SeoFeaturePage';

export default function CafeBillingSoftwarePage() {
  return (
    <SeoFeaturePage
      config={{
        badge: 'Cafe POS & Loyalty Software',
        h1: 'Designed For Cafes, Bakeries & QSRs — Faster Than Any Desktop POS',
        subtitle:
          'Launch Happy Hour afternoon deals, coffee Stamp Cards, combo bundles from your top orders, and counter parcel tokens in under 10 minutes.',
        highlights: [
          {
            title: 'Digital Coffee Stamp Cards & Member Tiers',
            detail:
              'Reward every 5th coffee automatically and unlock Silver, Gold, and Platinum regular discounts linked simply to the diner mobile number.',
          },
          {
            title: 'Free Forever Starter Tier (Up to 5 Tables)',
            detail:
              'Zero risk for independent cafes and dessert bars. Pay ₹499/month only when you scale past 5 tables or want multi-branch ERP.',
          },
        ],
        faqs: [
          {
            q: 'Can counter staff punch walk-in takeaways even if internet glitches?',
            a: 'Yes. PostiKK Aaharr Counter POS caches your menu in IndexedDB offline and syncs queued tokens cleanly when internet resumes.',
          },
        ],
      }}
    />
  );
}
