import React from 'react';
import Link from 'next/link';

export function MarketingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-[#FCF9F3] text-[#1F1B10] font-sans">
      <header className="sticky top-0 z-50 bg-[#FCF9F3]/95 backdrop-blur-sm border-b border-[#E7DDD0]">
        <div className="max-w-6xl mx-auto px-5 h-14 flex items-center justify-between">
          <Link href="/" className="text-lg font-bold tracking-tight text-[#B02F00]">
            PostiKK Aaharr
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#5B4B41]">
            <Link href="/features" className="hover:text-[#1F1B10] transition-colors">Features</Link>
            <Link href="/pricing" className="hover:text-[#1F1B10] transition-colors">Pricing</Link>
            <Link href="/qr-menu-ordering" className="hover:text-[#1F1B10] transition-colors">QR Menu</Link>
            <Link href="/kot-software" className="hover:text-[#1F1B10] transition-colors">KOT Display</Link>
            <Link href="/restaurant-billing-software" className="hover:text-[#1F1B10] transition-colors">GST Billing</Link>
          </nav>
          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="text-[13px] font-medium text-[#5B4B41] hover:text-[#1F1B10] px-3 py-1.5 rounded-lg transition-colors"
            >
              POS Login
            </Link>
            <Link
              href="/register"
              className="px-4 py-1.5 rounded-lg bg-[#B02F00] text-white text-[13px] font-semibold hover:bg-[#962800] transition-colors"
            >
              Start Free
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-[#E7DDD0] bg-[#FBF7EF] py-10 px-5 text-xs text-[#5B4B41]">
        <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-8">
          <div className="space-y-2">
            <p className="text-base font-bold text-[#B02F00]">PostiKK Aaharr</p>
            <p className="leading-relaxed text-[#7C665B]">
              QR Ordering, Offline Counter POS, Bilingual Kitchen Display, GST Billing & Retention CRM built for Indian outlets.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#1F1B10]">Product</p>
            <Link href="/features" className="block hover:text-[#B02F00]">All Features</Link>
            <Link href="/qr-menu-ordering" className="block hover:text-[#B02F00]">QR Code Menu Ordering</Link>
            <Link href="/kot-software" className="block hover:text-[#B02F00]">Kitchen Display & KOT</Link>
            <Link href="/restaurant-billing-software" className="block hover:text-[#B02F00]">Restaurant GST Billing</Link>
            <Link href="/cafe-billing-software" className="block hover:text-[#B02F00]">Cafe POS & Loyalty</Link>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#1F1B10]">Get Started</p>
            <Link href="/pricing" className="block hover:text-[#B02F00]">Pricing (₹0 Forever Tier)</Link>
            <Link href="/register" className="block hover:text-[#B02F00]">60-Second Setup</Link>
            <Link href="/login" className="block hover:text-[#B02F00]">Partner POS Login</Link>
            <Link href="/discover" className="block hover:text-[#B02F00]">Customer Discovery</Link>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#1F1B10]">Legal &amp; Reliability</p>
            <Link href="/privacy" className="block hover:text-[#B02F00]">Privacy Policy (DPDP)</Link>
            <Link href="/terms" className="block hover:text-[#B02F00]">Terms of Service</Link>
            <Link href="/refund-policy" className="block hover:text-[#B02F00]">Refund &amp; Cancellation Policy</Link>
            <p className="pt-1 text-[#7C665B]">0% commission on direct UPI payments</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
