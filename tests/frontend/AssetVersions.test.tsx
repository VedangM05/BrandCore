import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AssetsLibraryView } from '../../src/frontend/src/components/views/AssetsLibraryView';

const asset = {
  id: 'a1', name: 'Coffee', type: 'image', filePath: 'edited.jpg', mimeType: 'image/jpeg',
  fileSize: 1, tags: [], metaData: {}, createdAt: '2026-12-28T00:00:00Z',
};
const version = { id: 'v1', mimeType: 'image/jpeg', fileSize: 1, replacedAt: '2026-12-28T01:00:00Z' };

describe('Previous versions in the asset library', () => {
  let versions: object[];
  let restoreOk: boolean;
  const calls: string[] = [];

  beforeEach(() => {
    versions = [version];
    restoreOk = true;
    calls.length = 0;
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    global.fetch = (async (input: any, init?: any) => {
      const url = String(input);
      calls.push(`${init?.method || 'GET'} ${url}`);
      const reply = (body: object, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => body, blob: async () => new Blob(['x']) });
      if (url.endsWith('/restore')) {
        if (!restoreOk) return reply({ error: 'Version not found' }, false);
        versions = [{ ...version, id: 'v2' }];
        return reply({ asset: { ...asset, filePath: 'original.jpg' } });
      }
      if (url.endsWith('/versions')) return reply({ versions });
      if (url.includes('/api/assets?')) return reply({ assets: [asset] });
      return reply({});
    }) as any;
  });

  const open = async () => {
    render(<AssetsLibraryView />);
    fireEvent.click(await screen.findByTestId('asset-card'));
  };

  test('restores a version, then shows the restored image and the new list', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: /Restore version/ }));
    expect(await screen.findByText('original.jpg')).toBeInTheDocument();
    expect(calls).toContain('POST /api/assets/a1/versions/v1/restore');
    await waitFor(() => expect(calls).toContain('GET /api/assets/a1/versions/v2/image'));
  });

  test('shows an error and keeps the image when a restore fails', async () => {
    restoreOk = false;
    await open();
    fireEvent.click(await screen.findByRole('button', { name: /Restore version/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Version not found');
    expect(screen.getByText('edited.jpg')).toBeInTheDocument();
  });

  test('shows nothing extra for an image that was never edited', async () => {
    versions = [];
    await open();
    await waitFor(() => expect(calls).toContain('GET /api/assets/a1/versions'));
    expect(screen.queryByText('Previous versions')).not.toBeInTheDocument();
  });
});
