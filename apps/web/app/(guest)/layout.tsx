import React from 'react';
import Providers from './providers';
import LayoutWrapper from './components/LayoutWrapper';

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="guest-scope">
      <Providers>
        <LayoutWrapper>{children}</LayoutWrapper>
      </Providers>
    </div>
  );
}
