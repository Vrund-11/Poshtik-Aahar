import React from 'react';
import Link from 'next/link';
import { MarketingShell } from './MarketingShell';

export interface SeoPageConfig {
  badge: string;
  h1: string;
  subtitle: string;
  highlights: Array<{ title: string; detail: string }>;
  faqs: Array<{ q: string; a: string }>;
}

export function SeoFeaturePage({ config }: { config: SeoPageConfig }) {
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: config.faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  return (
    <MarketingShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <section className="max-w-5xl mx-auto px-5 py-12 md:py-16 space-y-10">
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B02F00]">
            {config.badge}
          </p>
          <h1 className="text-3xl md:text-4xl font-bold text-[#1F1B10] leading-tight tracking-tight">
            {config.h1}
          </h1>
          <p className="text-base text-[#5B4B41] max-w-3xl leading-relaxed">{config.subtitle}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/register" className="px-5 py-2.5 rounded-lg bg-[#B02F00] text-white font-semibold text-sm hover:bg-[#962800] transition-colors">
              Register Free (60s Setup)
            </Link>
            <Link href="/pricing" className="px-5 py-2.5 rounded-lg bg-white border border-[#DDD2C3] text-[#1F1B10] font-semibold text-sm hover:border-[#B02F00] transition-colors">
              View Plans (From ₹0)
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {config.highlights.map((item) => (
            <div key={item.title} className="bg-white border border-[#E7DDD0] rounded-xl p-5 space-y-1.5">
              <h2 className="font-semibold text-base text-[#B02F00]">{item.title}</h2>
              <p className="text-sm text-[#5B4B41] leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>

        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 space-y-4">
          <h2 className="font-bold text-lg text-[#1F1B10]">Frequently Asked Questions</h2>
          <div className="divide-y divide-[#F0E7DA] text-sm">
            {config.faqs.map((faq) => (
              <div key={faq.q} className="py-3 first:pt-0 last:pb-0">
                <p className="font-semibold text-[#1F1B10]">{faq.q}</p>
                <p className="text-[#5B4B41] mt-1">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
