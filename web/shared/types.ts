/** One entry per weekday, Monday first. Minutes since midnight; null is closed. */
export type Hours = ({ from: number; to: number } | null)[];

export type Shop = {
  id: string;
  slug: string;
  name: string;
  description: string;
  address: string;
  zip: string;
  city: string;
  phone: string;
  cvr: string;
  instagram: string;
  /** The shop's MobilePay number, empty when it doesn't take MobilePay. */
  mobilepay: string;
  card: boolean;
  cash: boolean;
  dropIn: boolean;
  closedHolidays: boolean;
  /** Customers can move or cancel online until this many hours before. */
  cancelHours: number;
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
  /** What was booked, for booking the same again. The name and price are copies from that day. */
  serviceIds: string[];
  serviceName: string;
  price: number;
  startsAt: number;
  endsAt: number;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  note: string;
  status: BookingStatus;
  /** True when the customer has had, or doesn't need, a reminder. */
  reminded: boolean;
  createdAt: number;
};

export type Review = {
  id: string;
  shopId: string;
  bookingId: string;
  chairId: string;
  name: string;
  rating: number;
  text: string;
  createdAt: number;
};

export type PhotoKind = "cover" | "work" | "chair";
export type Photo = { id: string; shopId: string; kind: PhotoKind; chairId: string | null };

export type User = { id: string; shopId: string; email: string; passwordHash: string };
