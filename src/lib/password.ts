/** Shared rules for a new password. Returns an error sentence, or null when it's fine. */
export function checkNewPassword(password: string, confirm: string): string | null {
  if (password.length < 10) return "Use at least 10 characters.";
  if (password.length > 72) return "Use 72 characters or fewer.";
  if (password !== confirm) return "The passwords don't match.";
  return null;
}
