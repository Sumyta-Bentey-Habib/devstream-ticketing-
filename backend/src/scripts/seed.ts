import { config } from '../config';
import { closePool } from '../lib/db';
import { validateSeedOptions, resetAndSeed, ensureSeeded } from '../services/seed';

async function main() {
  const options = {
    customerEmail: config.seed.customerEmail,
    customerPassword: config.seed.customerPassword,
    organizerEmail: config.seed.organizerEmail,
    organizerPassword: config.seed.organizerPassword,
  };
  validateSeedOptions(options);
  const reset = process.argv.includes('--reset');
  const result = reset ? await resetAndSeed(options) : await ensureSeeded(options);
  console.log(
    `${reset ? 'Reset and seeded' : 'Seeded'} event ${result.eventId} ` +
      `(customer id ${result.customerId}, organizer id ${result.organizerId})`,
  );
  await closePool();
}

main().catch(async (error) => {
  console.error(error);
  await closePool().catch(() => undefined);
  process.exit(1);
});
