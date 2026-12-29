import { Taken, type Store } from "./store";
import type { Booking, Chair, Service, Shop, User } from "./types";

export function memoryStore(): Store {
  const shops = new Map<string, Shop>();
  const users = new Map<string, User>();
  const sessions = new Map<string, { userId: string; expiresAt: number }>();
  const resets = new Map<string, { userId: string; expiresAt: number }>();
  const services = new Map<string, Service>();
  const chairs = new Map<string, Chair>();
  const bookings = new Map<string, Booking>();
  const tokens = new Map<string, string>();

  const copy = <T>(x: T | undefined | null): T | null => (x ? structuredClone(x) : null);
  const overlaps = (b: Booking) =>
    [...bookings.values()].some(
      (x) => x.id !== b.id && x.chairId === b.chairId && x.status === "booked" && x.startsAt < b.endsAt && x.endsAt > b.startsAt,
    );

  return {
    async createShop(shop, owner, chair) {
      if ([...users.values()].some((u) => u.email === owner.email)) throw new Taken("email");
      if ([...shops.values()].some((s) => s.slug === shop.slug)) throw new Taken("slug");
      shops.set(shop.id, copy(shop)!);
      users.set(owner.id, copy(owner)!);
      chairs.set(chair.id, copy(chair)!);
    },
    async updateShop(shop) {
      shops.set(shop.id, copy(shop)!);
    },
    async shopById(id) {
      return copy(shops.get(id));
    },
    async shopBySlug(slug) {
      return copy([...shops.values()].find((s) => s.slug === slug));
    },
    async publishedShops(query) {
      const q = query.toLowerCase();
      return [...shops.values()]
        .filter((s) => s.published && `${s.name} ${s.address} ${s.city}`.toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name, "da"))
        .map((s) => copy(s)!);
    },

    async userByEmail(email) {
      return copy([...users.values()].find((u) => u.email === email));
    },
    async setPassword(userId, hash) {
      users.get(userId)!.passwordHash = hash;
    },
    async createSession(hash, userId, expiresAt) {
      sessions.set(hash, { userId, expiresAt });
    },
    async userBySession(hash, now) {
      const s = sessions.get(hash);
      return s && s.expiresAt > now ? copy(users.get(s.userId)) : null;
    },
    async deleteSession(hash) {
      sessions.delete(hash);
    },
    async deleteSessionsOf(userId) {
      for (const [k, s] of sessions) if (s.userId === userId) sessions.delete(k);
    },
    async createReset(hash, userId, expiresAt) {
      resets.set(hash, { userId, expiresAt });
    },
    async consumeReset(hash, now) {
      const r = resets.get(hash);
      resets.delete(hash);
      return r && r.expiresAt > now ? r.userId : null;
    },

    async services(shopIds) {
      return [...services.values()].filter((s) => shopIds.includes(s.shopId)).map((s) => copy(s)!);
    },
    async saveService(service) {
      services.set(service.id, copy(service)!);
    },
    async removeService(shopId, id) {
      if (services.get(id)?.shopId === shopId) services.delete(id);
    },
    async chairs(shopIds) {
      return [...chairs.values()].filter((c) => shopIds.includes(c.shopId)).map((c) => copy(c)!);
    },
    async saveChair(chair) {
      chairs.set(chair.id, copy(chair)!);
    },
    async removeChair(shopId, id) {
      if (chairs.get(id)?.shopId === shopId) chairs.delete(id);
    },

    async bookings(shopIds, from, to) {
      return [...bookings.values()]
        .filter((b) => shopIds.includes(b.shopId) && b.status !== "cancelled" && b.startsAt < to && b.endsAt > from)
        .sort((a, b) => a.startsAt - b.startsAt)
        .map((b) => copy(b)!);
    },
    async addBooking(booking, tokenHash) {
      if (overlaps(booking)) throw new Taken("time");
      bookings.set(booking.id, copy(booking)!);
      if (tokenHash) tokens.set(tokenHash, booking.id);
    },
    async bookingByToken(hash) {
      return copy(bookings.get(tokens.get(hash) ?? ""));
    },
    async setStatus(shopId, id, from, to) {
      const b = bookings.get(id);
      if (!b || b.shopId !== shopId || b.status !== from) return null;
      if (to === "booked" && overlaps(b)) throw new Taken("time");
      b.status = to;
      return copy(b);
    },
    async hasUpcoming(chairId, now) {
      return [...bookings.values()].some(
        (b) => b.chairId === chairId && b.kind === "booking" && b.status === "booked" && b.endsAt > now,
      );
    },
  };
}
