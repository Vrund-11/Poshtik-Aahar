import Link from 'next/link';
import { MarketingShell } from './_components/MarketingShell';

const flow = [
  { number: '01', icon: 'qr_code_2', title: 'An order comes in', copy: 'Guests browse a QR menu, or your team adds an order at the counter.' },
  { number: '02', icon: 'skillet', title: 'The kitchen gets to work', copy: 'Orders appear on the kitchen board so your team can follow each ticket.' },
  { number: '03', icon: 'receipt_long', title: 'Close out with clarity', copy: 'Bring the bill together, record payment and review the day’s activity.' },
];

const tools = [
  { icon: 'table_restaurant', title: 'Floor & tables', copy: 'See active tables and help your team keep service moving.' },
  { icon: 'point_of_sale', title: 'Counter POS', copy: 'Add orders and manage takeaway from one workspace.' },
  { icon: 'soup_kitchen', title: 'Kitchen display', copy: 'Give the kitchen a clear view of orders and their progress.' },
  { icon: 'receipt_long', title: 'Bills & reports', copy: 'Prepare bills and find the numbers you need at the end of a shift.' },
  { icon: 'inventory_2', title: 'Inventory', copy: 'Organise ingredients and recipes alongside your menu.' },
  { icon: 'groups', title: 'Your team', copy: 'Give owners and staff access to the tools for their work.' },
];

function Icon({ name, className = '' }: { name: string; className?: string }) {
  return <span aria-hidden="true" className={`material-symbols-outlined ${className}`}>{name}</span>;
}

export default function LandingPage() {
  return (
    <MarketingShell>
      <section className="overflow-hidden bg-[#F8F4E9]">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-14 sm:px-8 md:pb-24 md:pt-24 lg:grid-cols-2 lg:gap-16">
          <div className="max-w-xl">
            <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#DCCFC0] bg-white/70 px-3 py-1.5 text-xs font-semibold tracking-wide text-[#795244]">
              <span className="h-2 w-2 rounded-full bg-[#B02F00]" /> MADE FOR RESTAURANT TEAMS
            </p>
            <h1 className="text-[2.8rem] font-bold leading-[1.04] tracking-[-0.045em] text-[#211A16] sm:text-6xl xl:text-[4.3rem]">
              Good food deserves <span className="text-[#B02F00]">a smoother service.</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-8 text-[#66574D]">
              From the first order to the final bill, bring your floor, counter and kitchen together in one place.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/register" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#A93112] px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-[#86250D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A93112]">
                Get started <Icon name="arrow_forward" className="text-lg" />
              </Link>
              <a href="#how-it-works" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#D8C9B9] bg-white/60 px-6 text-sm font-semibold text-[#3E302A] transition hover:bg-white">
                See how it works <Icon name="south" className="text-lg" />
              </a>
            </div>
            <div className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-sm text-[#66574D]">
              <span className="inline-flex items-center gap-2"><Icon name="check_circle" className="text-lg text-[#50745C]" /> QR ordering</span>
              <span className="inline-flex items-center gap-2"><Icon name="check_circle" className="text-lg text-[#50745C]" /> Kitchen & counter</span>
              <span className="inline-flex items-center gap-2"><Icon name="check_circle" className="text-lg text-[#50745C]" /> Billing & reports</span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[600px]" aria-label="Illustration of a restaurant order moving from the floor to the kitchen">
            <div className="absolute -left-8 -top-8 h-32 w-32 rounded-full bg-[#EECDB9]/60 blur-2xl" />
            <div className="relative rounded-[1.8rem] border border-[#E8D9C9] bg-[#F0E5D6] p-3 shadow-[0_24px_70px_rgba(85,54,38,0.12)] sm:p-5">
              <div className="overflow-hidden rounded-[1.2rem] border border-[#E8DFD2] bg-[#FFFCF7]">
                <div className="flex items-center justify-between border-b border-[#EEE6DB] px-5 py-4">
                  <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#A56B53]">SERVICE OVERVIEW</p><p className="mt-1 text-base font-bold text-[#2A211B]">A busy day, in view.</p></div>
                  <span className="rounded-full bg-[#E6EFE4] px-3 py-1 text-[11px] font-semibold text-[#46644B]">Example view</span>
                </div>
                <div className="grid gap-4 p-4 sm:grid-cols-[1.05fr_.95fr] sm:p-5">
                  <div className="rounded-xl border border-[#EAE1D5] bg-white p-4">
                    <div className="mb-4 flex items-center justify-between"><div><p className="text-sm font-bold text-[#2C211B]">Your floor</p><p className="mt-1 text-xs text-[#88766B]">Tables at a glance</p></div><Icon name="grid_view" className="text-xl text-[#B76A4F]" /></div>
                    <div className="grid grid-cols-2 gap-2">
                      {[['01', 'Seated'], ['02', 'Order in'], ['03', 'Available'], ['04', 'Bill requested']].map(([number, status]) => (
                        <div key={number} className="rounded-lg border border-[#EEE5DB] bg-[#FBF8F2] p-3">
                          <p className="text-[11px] text-[#9B897D]">TABLE</p><p className="mt-1 text-xl font-bold text-[#372C26]">{number}</p><p className="mt-2 text-[11px] font-medium text-[#81533F]">{status}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#382B25] p-4 text-white">
                    <div className="flex items-center justify-between"><div><p className="text-sm font-bold">Kitchen queue</p><p className="mt-1 text-xs text-[#D6C6BB]">Orders in progress</p></div><Icon name="skillet" className="text-xl text-[#EAB596]" /></div>
                    <div className="mt-4 space-y-2">
                      {[['Table 02', 'Preparing'], ['Table 04', 'New order'], ['Takeaway', 'Ready']].map(([name, state]) => (
                        <div key={name} className="rounded-lg border border-white/10 bg-white/10 px-3 py-3"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{name}</span><span className="text-[10px] text-[#F0BDA4]">{state}</span></div><div className="mt-2 h-1 w-3/4 rounded-full bg-white/20" /><div className="mt-1.5 h-1 w-1/2 rounded-full bg-white/10" /></div>
                      ))}
                    </div>
                  </div>
                </div>
                <p className="border-t border-[#EEE6DB] px-5 py-3 text-[11px] text-[#8A786D]">Illustrative workflow · example orders and table states</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-20 sm:px-8 md:py-24">
        <div className="max-w-2xl"><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#AD4A2A]">A MORE CONNECTED SERVICE</p><h2 className="mt-4 text-3xl font-bold tracking-tight text-[#211A16] sm:text-4xl">One order. A clearer path from start to finish.</h2><p className="mt-4 text-base leading-7 text-[#74645A]">Give every part of your team the context they need, without piecing the day together from separate screens.</p></div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {flow.map((step) => <article key={step.number} className="rounded-2xl border border-[#E9DFD1] bg-white p-6 shadow-[0_4px_20px_rgba(60,35,20,0.035)]"><div className="flex items-start justify-between"><div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FAEEE6] text-[#A93212]"><Icon name={step.icon} className="text-2xl" /></div><span className="text-sm font-semibold text-[#C1B2A5]">{step.number}</span></div><h3 className="mt-8 text-lg font-bold text-[#2C211B]">{step.title}</h3><p className="mt-2 text-sm leading-6 text-[#74645A]">{step.copy}</p></article>)}
        </div>
      </section>

      <section className="bg-[#EEE7DB] py-20 md:py-24">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 sm:px-8 lg:grid-cols-[.8fr_1.2fr] lg:gap-16">
          <div className="max-w-md"><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#AD4A2A]">BUILT AROUND YOUR DAY</p><h2 className="mt-4 text-3xl font-bold tracking-tight text-[#211A16] sm:text-4xl">The essentials, together.</h2><p className="mt-5 text-base leading-7 text-[#74645A]">Whether you’re welcoming a table, managing the rush or reviewing a shift, there’s a place for the work.</p><Link href="/features" className="mt-7 inline-flex items-center gap-2 text-sm font-bold text-[#A93112] hover:underline">Explore the features <Icon name="arrow_forward" className="text-lg" /></Link></div>
          <div className="grid gap-3 sm:grid-cols-2">{tools.map((tool) => <article key={tool.title} className="rounded-2xl border border-white/80 bg-[#FFFCF7] p-5"><Icon name={tool.icon} className="text-2xl text-[#A93112]" /><h3 className="mt-4 font-bold text-[#30241E]">{tool.title}</h3><p className="mt-2 text-sm leading-6 text-[#74645A]">{tool.copy}</p></article>)}</div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 md:py-24">
        <div className="flex flex-col items-start justify-between gap-8 rounded-[1.75rem] bg-[#3A2B24] px-7 py-10 text-white sm:px-10 md:flex-row md:items-center md:px-14 md:py-12">
          <div className="max-w-2xl"><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E6AF94]">LET’S GET STARTED</p><h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Make room for better service.</h2><p className="mt-3 text-sm leading-6 text-[#E0D2C8]">Explore how PostiKK Aaharr can fit the way your restaurant works.</p></div>
          <Link href="/register" className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-[#F7E6D5] px-6 text-sm font-bold text-[#452B20] transition hover:bg-white">Get started <Icon name="arrow_forward" className="text-lg" /></Link>
        </div>
      </section>
    </MarketingShell>
  );
}
