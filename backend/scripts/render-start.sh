#!/bin/sh
# Start command for a single Render web service: prepares the database, adds
# the course content and, when DEMO_PASSWORD is set, the demo accounts.
set -e
npm run db:migrate
npm run seed:content
if [ -n "$DEMO_PASSWORD" ]; then
  node scripts/seed-demo.js --allow-production
fi
exec node src/server.js
