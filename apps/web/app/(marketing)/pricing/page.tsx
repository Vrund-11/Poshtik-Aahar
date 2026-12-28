import Link from 'next/link';
import { MarketingShell } from '../_components/MarketingShell';

export default function PricingPage() {
  return <MarketingShell>
    <section className="mx-auto max-w-5xl px-5 py-16 md:py-24">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#AD4A2A]">Plans &amp; pricing</p>
      <h1 className="mt-4 max-w-2xl text-3xl font-bold tracking-tight text-[#211A16] sm:text-4xl">Find the right setup for your restaurant.</h1>
      <p className="mt-5 max-w-2xl text-base leading-7 text-[#74645A]">Plan availability and pricing are configured for your restaurant. Review the current options during setup before making a decision.</p>
      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-[#E9DFD1] bg-white p-6"><h2 className="text-lg font-bold">Start with your workflow</h2><p className="mt-2 text-sm leading-6 text-[#74645A]">Explore ordering, kitchen and billing tools for your team.</p><Link href="/features" className="mt-5 inline-block font-semibold text-[#A93112] hover:underline">Explore features →</Link></div>
        <div className="rounded-2xl border border-[#E9DFD1] bg-white p-6"><h2 className="text-lg font-bold">Set up your restaurant</h2><p className="mt-2 text-sm leading-6 text-[#74645A]">Create your restaurant workspace and review the available setup options.</p><Link href="/register" className="mt-5 inline-block font-semibold text-[#A93112] hover:underline">Get started →</Link></div>
      </div>
    </section>
  </MarketingShell>;
}
