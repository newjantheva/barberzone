/** Danish numbers may be written without a country code. Returns +4512345678, or null when it isn't a number. */
export function parsePhone(input: string): string | null {
  const digits = input.replace(/[\s()-]/g, "").replace(/^00(?=\d{10})/, "+");
  if (/^\d{8}$/.test(digits)) return `+45${digits}`;
  return /^\+\d{8,15}$/.test(digits) ? digits : null;
}

/** +4512345678 becomes 12 34 56 78; foreign numbers stay as they are. */
export function showPhone(phone: string): string {
  return /^\+45\d{8}$/.test(phone) ? phone.slice(3).replace(/(\d\d)(?=\d)/g, "$1 ") : phone;
}
