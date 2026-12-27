import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { App } from '../../src/frontend/src/App';
import { googleRedirectUrl } from '../../src/frontend/src/components/auth/GoogleAuthButton';

/**
 * __GOOGLE_CLIENT_ID__ is a Vite `define`-time global (see vite.config.ts) -
 * it's never present under ts-jest/jsdom, so it's stubbed directly on
 * `global` here. window.google is likewise stubbed rather than loading the
 * real Google Identity Services script, mirroring how Auth.test.tsx mocks
 * fetch instead of hitting a real backend.
 */
function mockGoogleIdentityServices() {
  const requestAccessToken = jest.fn();
  let capturedCallback: ((response: { access_token: string }) => void) | undefined;
  let capturedErrorCallback: ((error: { type: string; message?: string }) => void) | undefined;

  (window as any).google = {
    accounts: {
      oauth2: {
        initTokenClient: (config: any) => {
          capturedCallback = config.callback;
          capturedErrorCallback = config.error_callback;
          return { requestAccessToken };
        },
      },
    },
  };

  return {
    requestAccessToken,
    // capturedCallback is async (GoogleAuthButton awaits onSuccess inside
    // it) - act() must be given (and awaited on) an async function too, or
    // the state updates it triggers escape act's tracking and corrupt later
    // assertions/tests.
    triggerSuccess: (accessToken: string) => act(async () => { await capturedCallback?.({ access_token: accessToken }); }),
    triggerError: (error: { type: string; message?: string }) => act(async () => { await capturedErrorCallback?.(error); }),
  };
}

describe('Google sign-in on the auth pages', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
    (global as any).__GOOGLE_CLIENT_ID__ = 'test-client-id';
  });

  afterEach(() => {
    delete (window as any).google;
    delete (global as any).__GOOGLE_CLIENT_ID__;
  });

  test('does not render the Google button when no client id is configured', async () => {
    delete (global as any).__GOOGLE_CLIENT_ID__;
    render(<App />);
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByTestId('google-auth-button')).not.toBeInTheDocument();
  });

  test('renders the Google button and completes login on a successful token response', async () => {
    const google = mockGoogleIdentityServices();

    const payload = btoa(JSON.stringify({ userId: 'g1', email: 'googleuser@test.com', role: 'user', exp: 9999999999 }));
    const fakeToken = `header.${payload}.sig`;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        accessToken: fakeToken,
        refreshToken: fakeToken,
        user: { userId: 'g1', email: 'googleuser@test.com', role: 'user' },
      }),
    });

    render(<App />);
    const button = await screen.findByTestId('google-auth-button');

    fireEvent.click(button);
    expect(google.requestAccessToken).toHaveBeenCalled();

    // Simulate Google's popup resolving with an access token.
    await google.triggerSuccess('fake-google-access-token');

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/auth/google',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ accessToken: 'fake-google-access-token' }),
        })
      );
    });
  });

  test('shows an error and does not crash when Google reports a real error', async () => {
    const google = mockGoogleIdentityServices();
    render(<App />);
    const button = await screen.findByTestId('google-auth-button');

    fireEvent.click(button);
    await google.triggerError({ type: 'access_denied', message: 'Access was denied' });

    expect(await screen.findByRole('alert')).toHaveTextContent('Access was denied');
  });

  test('treats a user-cancelled popup as silent, not an error banner', async () => {
    const google = mockGoogleIdentityServices();
    render(<App />);
    const button = await screen.findByTestId('google-auth-button');

    fireEvent.click(button);
    await google.triggerError({ type: 'popup_closed' });

    // Give any (incorrect) error state a chance to render, then assert it didn't.
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('goes to Google in the same tab when the popup is blocked', async () => {
    const google = mockGoogleIdentityServices();
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {}); // jsdom can't navigate, it only logs
    render(<App />);
    fireEvent.click(await screen.findByTestId('google-auth-button'));
    await google.triggerError({ type: 'popup_failed_to_open', message: 'Failed to open popup window' });

    expect(consoleError.mock.calls.flat().join(' ')).toContain('navigation');
    expect(sessionStorage.getItem('google_oauth_state')).toBeTruthy();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('completes login when Google redirects back, and removes the token from the URL', async () => {
    mockGoogleIdentityServices();
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: 'stop here' }) });
    const url = new URL(googleRedirectUrl('test-client-id'));
    expect(url.searchParams.get('redirect_uri')).toBe(`${window.location.origin}/login`);
    window.history.pushState({}, '', `/login#access_token=redirect-token&state=${url.searchParams.get('state')}`);
    render(<App />);

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/auth/google',
        expect.objectContaining({ body: JSON.stringify({ accessToken: 'redirect-token' }) })
      )
    );
    expect(window.location.hash).toBe('');
  });

  test('refuses a redirect token this browser did not ask for', async () => {
    mockGoogleIdentityServices();
    global.fetch = jest.fn();
    window.history.pushState({}, '', '/login#access_token=someone-elses-token&state=forged');
    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be verified');
    expect(global.fetch).not.toHaveBeenCalledWith('/api/auth/google', expect.anything());
    expect(window.location.hash).toBe('');
  });

  test('also renders on the signup page', async () => {
    mockGoogleIdentityServices();
    window.history.pushState({}, 'Signup', '/signup');
    render(<App />);

    await screen.findByRole('heading', { name: 'Create account' });
    expect(await screen.findByTestId('google-auth-button')).toHaveTextContent('Sign up with Google');
  });
});
