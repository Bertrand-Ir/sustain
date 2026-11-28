// Loads .env for local runs. Imported first so every module sees the values.
// On Render there is no .env file; values come from the dashboard's Environment tab.
import fs from 'node:fs';

if (fs.existsSync('.env')) process.loadEnvFile('.env');
