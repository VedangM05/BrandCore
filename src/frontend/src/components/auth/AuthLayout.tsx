import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { LogoMark } from '../icons';
import { prefersReducedMotion } from '../../lib/motion';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}

export const AuthLayout: React.FC<AuthLayoutProps> = ({ title, subtitle, children, footer }) => {
  const formRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion() || !formRef.current) return;
      gsap.fromTo(
        formRef.current,
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }
      );
    },
    { scope: formRef }
  );

  return (
    <div className="min-h-dvh bg-brand-bg flex">
      <a href="#auth-form" className="skip-link">Skip to form</a>

      {/* Was flex-col justify-between with the heading block pinned to the
          top - fine at typical laptop heights, but on a tall/large monitor
          it left a growing dead zone between the heading and the copyright
          line pinned at the bottom, with nothing scaling to fill it. Logo
          and copyright stay pinned top/bottom (shrink-0); the heading block
          now lives in a flex-1 wrapper that vertically centers it in
          whatever space is actually available, so it uses the panel
          instead of floating in the top-left corner of it. */}
      <aside className="hidden lg:flex lg:w-[44%] relative bg-brand-ink text-brand-ink-text flex-col p-12 overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(60% 50% at 20% 15%, rgba(231,238,233,0.10) 0%, rgba(23,22,15,0) 70%)',
          }}
          aria-hidden="true"
        />
        <div className="relative flex items-center gap-2.5 shrink-0">
          <LogoMark className="w-8 h-8 text-brand-bg" />
          <span className="text-base font-semibold tracking-tight">BrandCore</span>
        </div>
        <div className="relative flex-1 flex flex-col justify-center">
          <h1 className="font-display text-[2.75rem] 2xl:text-[3.25rem] leading-[1.08] tracking-tightest text-brand-bg max-w-md 2xl:max-w-lg">
            Your brand&rsquo;s voice, read once and reused everywhere.
          </h1>
          <p className="text-white/50 mt-5 leading-relaxed max-w-sm 2xl:max-w-md text-[15px] 2xl:text-base">
            Scan a website to extract its identity, then plan and draft on-brand campaign copy from that
            single source of truth.
          </p>
        </div>
        <p className="relative text-xs text-white/35 font-mono shrink-0">&copy; {new Date().getFullYear()} BrandCore</p>
      </aside>

      <main className="flex-1 flex items-center justify-center p-6 sm:p-10">
        {/* max-w-[26rem] alone never grew past that regardless of how much
            room the panel actually had - widened (and the card given a
            touch more breathing room) at 2xl+ only, same "don't touch
            normal desktop widths" rule DashboardShell's own max-width fix
            already follows. */}
        <div className="w-full max-w-[26rem] 2xl:max-w-[30rem]" ref={formRef} id="auth-form">
          <div className="lg:hidden flex items-center gap-2 mb-10">
            <LogoMark className="w-7 h-7 text-brand-primary" />
            <span className="text-base font-semibold text-brand-text">BrandCore</span>
          </div>

          <div className="panel p-8 2xl:p-10">
            <h2 className="font-display text-3xl 2xl:text-4xl tracking-tighter text-brand-text">{title}</h2>
            <p className="text-sm text-brand-muted mt-2 mb-7 leading-relaxed">{subtitle}</p>
            {children}
          </div>

          <p className="text-sm text-brand-muted text-center mt-6">{footer}</p>
        </div>
      </main>
    </div>
  );
};

export const AuthLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link to={to} className="font-medium text-brand-primary hover:text-brand-primary-hover transition-colors">
    {children}
  </Link>
);
