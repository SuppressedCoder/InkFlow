// Writes the build settings that depend on the signing key: node release-config.mjs out.json
import { writeFileSync } from 'node:fs';

const pubkey = process.env.UPDATE_PUBLIC_KEY?.trim();
if (!pubkey) throw new Error('UPDATE_PUBLIC_KEY is empty. See docs/releasing.md.');
writeFileSync(process.argv[2], JSON.stringify({ plugins: { updater: { pubkey } } }));
