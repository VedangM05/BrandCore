import { v2 as cloudinary } from 'cloudinary';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

/**
 * Wraps image storage so callers don't care whether generated/edited image
 * bytes end up on local disk (Docker/local dev - the original and still-
 * default behavior) or Cloudinary (needed once this app started running on
 * Vercel, where the filesystem is read-only outside /tmp - confirmed live:
 * "EROFS: read-only file system, open '/var/task/uploads/...'" from the AI
 * Photoshoot flow). Degrades to local disk whenever CLOUDINARY_URL isn't
 * set, the same "optional infra" pattern used everywhere else in this
 * codebase (Redis, Qdrant, email) - so local dev/CI, which never set that
 * var, are completely unaffected by any of this.
 */

const UPLOADS_DIR = path.join(process.cwd(), 'uploads');

export function isCloudinaryConfigured(): boolean {
  return Boolean(process.env.CLOUDINARY_URL);
}

/**
 * Cloudinary's own "just set CLOUDINARY_URL and the SDK auto-configures"
 * behavior turned out to be unreliable in practice: it lazily parses the
 * env var into a module-level cache on whatever call happens to touch
 * cloudinary.config() first, and that first touch can happen (depending on
 * require/import ordering, which differs between tsx, ts-jest, and the
 * real server boot sequence) before dotenv has actually loaded .env -
 * silently locking in an empty config for the rest of the process, so
 * every later upload fails with a confusing "Must supply api_key" or
 * "Invalid Signature" even though the env var is correctly set. Parsing it
 * ourselves and passing values explicitly sidesteps that entirely - no
 * dependency on caching or call order.
 */
function configureCloudinary(): void {
  const url = new URL(process.env.CLOUDINARY_URL!);
  cloudinary.config({
    cloud_name: url.hostname,
    api_key: url.username,
    api_secret: url.password,
  });
}

// asset.filePath can come from caller-controlled input (POST /api/assets's
// filePath body field is stored close to verbatim - see
// asset.service.ts's assertValidAssetFilePath), so treating "any
// https:// URL" as safe to server-side-fetch (getAssetStream's download/
// raw-background paths) would be a new SSRF hole: an authenticated user
// could point it at an internal/metadata endpoint and read the response
// back through their own download request. Restricting the trusted-remote
// check to Cloudinary's own domain keeps that closed while still allowing
// the URLs this service itself generates.
const CLOUDINARY_HOST_PATTERN = /^https:\/\/res\.cloudinary\.com\//;
export function isTrustedRemoteAssetUrl(filePath: string): boolean {
  return CLOUDINARY_HOST_PATTERN.test(filePath);
}

function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function saveToLocalDisk(buffer: Buffer, extension: string): string {
  ensureUploadsDir();
  const fileName = `${crypto.randomUUID()}.${extension}`;
  const filePath = path.join(UPLOADS_DIR, fileName);
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

function uploadToCloudinary(buffer: Buffer): Promise<string> {
  configureCloudinary();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'brandcore', resource_type: 'image' },
      (err, result) => {
        if (err || !result) return reject(err || new Error('Cloudinary upload returned no result'));
        resolve(result.secure_url);
      }
    );
    stream.end(buffer);
  });
}

/**
 * Persists generated/edited image bytes and returns something that can
 * later be resolved back to those same bytes - a local absolute path when
 * Cloudinary isn't configured (existing behavior, unchanged), a Cloudinary
 * secure_url when it is. Callers (photoshoot.service.ts, asset.service.ts's
 * updateAsset) don't need to know which.
 */
export async function saveImageBuffer(buffer: Buffer, extension: string): Promise<string> {
  if (isCloudinaryConfigured()) {
    return uploadToCloudinary(buffer);
  }
  return saveToLocalDisk(buffer, extension);
}
