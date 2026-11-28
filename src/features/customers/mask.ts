/** "9000000001" → "90•••••001". Short numbers are masked entirely except the last two digits. */
export function maskPhone(phone: string | null | undefined) {
  if (!phone) return "";
  const s = phone.replace(/\s+/g, "");
  if (s.length <= 5) return "•".repeat(Math.max(s.length - 2, 0)) + s.slice(-2);
  return s.slice(0, 2) + "•".repeat(s.length - 5) + s.slice(-3);
}
