import { config } from '../config';
import { closePool } from '../lib/db';
import { closeRedis, connectRedis } from '../lib/redis';
import { createAppendixBBookings } from '../services/appendixB';
import { resetAndSeed } from '../services/seed';

// Resets the database, loads the venue and creates the six paid bookings from
// Appendix B. Meant for a development or test database.
async function main() {
  await connectRedis();
  const seeded = await resetAndSeed({
    customerEmail: config.seed.customerEmail,
    customerPassword: config.seed.customerPassword,
    organizerEmail: config.seed.organizerEmail,
    organizerPassword: config.seed.organizerPassword,
  });
  const bookings = await createAppendixBBookings(seeded.eventId, seeded.customerId);
  console.log('Appendix B bookings created:');
  for (const booking of bookings) {
    console.log(`${booking.name}: booking ${booking.bookingId}, ${booking.payableBdt} BDT`);
  }
  await closePool();
  await closeRedis();
}

main().catch(async (error) => {
  console.error(error);
  await closePool().catch(() => undefined);
  await closeRedis().catch(() => undefined);
  process.exit(1);
});
