/** Who an email comes from when `MAIL_FROM` is not set. */
const DEFAULT_MAIL_FROM = "Backyard Monsters Revamped <noreply@bymrevamped.com>";

/** The sender of every email. The mail service refuses one whose domain it has not verified. */
export const mailFrom = (env: Record<string, string | undefined> = process.env): string =>
  env.MAIL_FROM?.trim() || DEFAULT_MAIL_FROM;
