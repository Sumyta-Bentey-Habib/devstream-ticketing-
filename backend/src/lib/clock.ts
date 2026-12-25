import { AsyncLocalStorage } from 'node:async_hooks';

// Every business rule asks this module for the time. Tests can freeze it.
const requestStore = new AsyncLocalStorage<Date>();
let fixedNow: Date | null = null;

export function now(): Date {
  const requestTime = requestStore.getStore();
  if (requestTime) return new Date(requestTime);
  return fixedNow ? new Date(fixedNow) : new Date();
}

export function setNow(value: Date | string | null): void {
  fixedNow = value === null ? null : new Date(value);
}

export function withNow<T>(value: Date, fn: () => T): T {
  return requestStore.run(value, fn);
}
