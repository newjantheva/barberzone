import type { Booking, BookingStatus, Chair, Service, Shop, User } from "./types";

/** Thrown when a unique value (email, slug) or a time in a chair is already taken. */
export class Taken extends Error {
  constructor(public what: "email" | "slug" | "time") {
    super(`taken: ${what}`);
  }
}

/** Everything the app needs from a database. PostgreSQL in production, memory in tests and the demo. */
export interface Store {
  createShop(shop: Shop, owner: User, chair: Chair): Promise<void>;
  updateShop(shop: Shop): Promise<void>;
  shopById(id: string): Promise<Shop | null>;
  shopBySlug(slug: string): Promise<Shop | null>;
  publishedShops(query: string): Promise<Shop[]>;

  userByEmail(email: string): Promise<User | null>;
  setPassword(userId: string, hash: string): Promise<void>;
  createSession(tokenHash: string, userId: string, expiresAt: number): Promise<void>;
  userBySession(tokenHash: string, now: number): Promise<User | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsOf(userId: string): Promise<void>;
  createReset(tokenHash: string, userId: string, expiresAt: number): Promise<void>;
  /** Returns the user and uses up the token, so a link works once. */
  consumeReset(tokenHash: string, now: number): Promise<string | null>;

  services(shopIds: string[]): Promise<Service[]>;
  saveService(service: Service): Promise<void>;
  removeService(shopId: string, id: string): Promise<void>;

  chairs(shopIds: string[]): Promise<Chair[]>;
  saveChair(chair: Chair): Promise<void>;
  removeChair(shopId: string, id: string): Promise<void>;

  /** Bookings that touch the period, cancelled ones left out. */
  bookings(shopIds: string[], from: number, to: number): Promise<Booking[]>;
  /** Throws Taken("time") when the chair is busy. This is what prevents double booking. */
  addBooking(booking: Booking, tokenHash: string | null): Promise<void>;
  bookingByToken(tokenHash: string): Promise<Booking | null>;
  /** Changes the status only when it is `from`; false when it wasn't. */
  setStatus(shopId: string, id: string, from: BookingStatus, to: BookingStatus): Promise<Booking | null>;
  hasUpcoming(chairId: string, now: number): Promise<boolean>;
}
