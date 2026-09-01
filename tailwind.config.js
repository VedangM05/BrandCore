/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/frontend/index.html',
    './src/frontend/src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // References CSS custom properties (index.css) rather than
        // hardcoded hex, so the light/dark toggle (ThemeToggle.tsx) can
        // swap the actual values at runtime without a rebuild - the hex
        // values themselves still live in exactly one place, index.css's
        // :root / [data-theme='dark'] blocks, not duplicated here.
        brand: {
          bg: 'var(--color-bg)',
          surface: 'var(--color-surface)',
          sunken: 'var(--color-sunken)',
          border: 'var(--color-border)',
          'border-strong': 'var(--color-border-strong)',
          text: 'var(--color-text)',
          muted: 'var(--color-muted)',
          faint: 'var(--color-faint)',
          primary: 'var(--color-primary)',
          'primary-hover': 'var(--color-primary-hover)',
          'primary-soft': 'var(--color-primary-soft)',
          'primary-soft-text': 'var(--color-primary-soft-text)',
          ink: 'var(--color-ink)',
          'ink-hover': 'var(--color-ink-hover)',
          'ink-text': 'var(--color-ink-text)',
        },
        state: {
          success: 'var(--color-state-success)',
          'success-text': 'var(--color-state-success-text)',
          danger: 'var(--color-state-danger)',
          'danger-text': 'var(--color-state-danger-text)',
          warning: 'var(--color-state-warning)',
          'warning-text': 'var(--color-state-warning-text)',
        },
        // shadcn/ui's semantic token names (bg-primary, text-muted-foreground,
        // border-border, etc.) - added by `npx shadcn init`, then remapped by
        // hand from the CLI's own default gray/oklch palette onto the exact
        // same --color-* variables `brand.*` above already uses (see
        // index.css's :root block). Tailwind v3.4+ resolves the /NN opacity
        // modifier (e.g. outline-ring/50) against any CSS color value,
        // hex-via-var() included - no RGB-triplet variable trick needed.
        background: 'var(--background)',
        foreground: 'var(--foreground)',
        card: {
          DEFAULT: 'var(--card)',
          foreground: 'var(--card-foreground)',
        },
        popover: {
          DEFAULT: 'var(--popover)',
          foreground: 'var(--popover-foreground)',
        },
        primary: {
          DEFAULT: 'var(--primary)',
          foreground: 'var(--primary-foreground)',
        },
        secondary: {
          DEFAULT: 'var(--secondary)',
          foreground: 'var(--secondary-foreground)',
        },
        muted: {
          DEFAULT: 'var(--muted)',
          foreground: 'var(--muted-foreground)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          foreground: 'var(--accent-foreground)',
        },
        destructive: {
          DEFAULT: 'var(--destructive)',
          foreground: 'var(--destructive-foreground)',
        },
        border: 'var(--border)',
        input: 'var(--input)',
        ring: 'var(--ring)',
        sidebar: {
          DEFAULT: 'var(--sidebar)',
          foreground: 'var(--sidebar-foreground)',
          primary: 'var(--sidebar-primary)',
          'primary-foreground': 'var(--sidebar-primary-foreground)',
          accent: 'var(--sidebar-accent)',
          'accent-foreground': 'var(--sidebar-accent-foreground)',
          border: 'var(--sidebar-border)',
          ring: 'var(--sidebar-ring)',
        },
      },
      fontFamily: {
        sans: ['"Outfit"', '-apple-system', 'system-ui', 'sans-serif'],
        display: ['"Instrument Serif"', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        // Ultra-diffuse, low-opacity - never a generic drop shadow.
        subtle: '0 1px 2px 0 rgba(23, 22, 15, 0.04)',
        panel: '0 1px 1px 0 rgba(23, 22, 15, 0.03), 0 4px 16px -8px rgba(23, 22, 15, 0.08)',
        lift: '0 8px 24px -12px rgba(23, 22, 15, 0.16)',
      },
      // shadcn components conventionally scale rounded-sm/md/lg off a
      // --radius CSS variable - deliberately NOT wired up that way here
      // (--radius in index.css is set but unused by this block) so
      // rounded-sm/md/lg keep the exact same fixed px values every
      // existing component in this app already depends on. New shadcn
      // components still render with valid, reasonably-sized corners from
      // this same scale, just not radius-variable-driven ones.
      borderRadius: {
        sm: '4px',
        DEFAULT: '6px',
        md: '8px',
        lg: '10px',
        xl: '12px',
      },
      letterSpacing: {
        tightest: '-0.04em',
        tighter: '-0.025em',
      },
    },
  },
  plugins: [],
};
