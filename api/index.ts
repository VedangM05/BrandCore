// Vercel serverless entrypoint. Vercel's Node runtime calls an exported
// Express app directly as its request handler - no app.listen() needed
// (that stays in src/server.ts for the Docker/traditional deploy path).
// Deliberately NOT importing src/server.ts here: that file also boots
// OpenTelemetry and calls initializeDatabase() at module load, both wrong
// for a cold-started-per-request serverless function.
import app from '../src/app';

export default app;
