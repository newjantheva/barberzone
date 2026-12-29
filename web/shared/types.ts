/** One entry per weekday, Monday first. Minutes since midnight; null is closed. */
export type Hours = ({ from: number; to: number } | null)[];

export type Shop = {
  id: string;
  slug: string;
  name: string;
  description: string;
  address: string;
  city: string;
  phone: string;
  published: boolean;
};

export type Service = {
  id: string;
  shopId: string;
  name: string;
  description: string;
  minutes: number;
  price: number;
};

export type Chair = { id: string; shopId: string; name: string; hours: Hours };

export type BookingStatus = "booked" | "cancelled" | "no_show";

export type Booking = {
  id: string;
  shopId: string;
  chairId: string;
  /** A block is time the barber has closed: lunch, a day off. */
  kind: "booking" | "block";
  serviceName: string;
  price: number;
  startsAt: number;
  endsAt: number;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  note: string;
  status: BookingStatus;
};

export type User = { id: string; shopId: string; email: string; passwordHash: string };
