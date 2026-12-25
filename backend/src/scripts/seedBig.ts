import { config } from '../config';
import { closePool } from '../lib/db';
import { seedLoadTestEvent } from '../services/loadData';

// CLI wrapper: creates 200,000 paid bookings for a large synthetic event.
async function main() {
  const result = await seedLoadTestEvent({
    customerEmail: config.seed.customerEmail,
    customerPassword: config.seed.customerPassword,
    organizerEmail: config.seed.organizerEmail,
    organizerPassword: config.seed.organizerPassword,
  });
  if (result.created) {
    console.log(`Load event ${result.eventId}: ${result.bookings} paid bookings created`);
  } else {
    console.log(
      `Load event already exists: event ${result.eventId} with ${result.bookings} bookings`,
    );
  }
  await closePool();
}

main().catch(async (error) => {
  console.error(error);
  await closePool().catch(() => undefined);
  process.exit(1);
});
