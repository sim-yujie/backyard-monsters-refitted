import path from "path";
import { promises as fs } from "fs";
import JWT from "jsonwebtoken";

import { sandboxStartAvailable } from "../../config/GameConfig.js";
import { transporter } from "../../config/MailConfig.js";
import { mailFrom } from "../../config/MailFrom.js";
import { logger } from "../../utils/logger.js";

/**
 * The password reset email, shared by the game's own "Forgot password?"
 * (`controllers/auth/forgotPassword.ts`) and the owner's press on the
 * dashboard (`services/repairs/accountHelp.ts`).
 */

/** A link's token: works for 20 minutes, and only while its hash is the one stored for the account. */
export const newResetToken = (email: string): string => JWT.sign({ user: { email } }, process.env.SECRET_KEY!, { expiresIn: "20m" });

/** Sends the reset link. Resolves once the mail server has the email. */
export const sendResetLink = async (userid: number, email: string, token: string): Promise<void> => {
  if (sandboxStartAvailable(process.env)) {
    // Local development has no mail server, and a test must never email a
    // real address: the link goes to the server log instead.
    const webUrl = process.env.DEV_WEB_URL || "http://localhost:5173";
    logger.info(`ForgotPassword (dev): reset link for user ${userid}: ${webUrl}/reset-password?token=${token}`);
    return;
  }
  const html = await fs.readFile(path.resolve(import.meta.dirname, "../../../public/templates/forgot-password.html"), "utf-8");
  const resetLink = `${process.env.WEB_URL}/reset-password?token=${token}`;
  await transporter.sendMail({
    from: mailFrom(),
    to: email,
    subject: "Reset your Backyard Monsters Revamped password",
    text: `Someone asked to reset the password of your Backyard Monsters Revamped account.\n\nChoose a new password (the link works for 20 minutes):\n${resetLink}\n\nIf you did not ask for this, ignore this email. Your password stays the same.\n`,
    html: html.replace("{{resetLink}}", resetLink),
  });
};

/** Tells an account's old address that the email was changed. Never sent in local development. */
export const sendEmailChanged = async (userid: number, oldEmail: string): Promise<void> => {
  if (sandboxStartAvailable(process.env)) {
    logger.info(`Email change (dev): the old address of user ${userid} would be told`);
    return;
  }
  await transporter.sendMail({
    from: mailFrom(),
    to: oldEmail,
    subject: "Your Backyard Monsters Revamped email was changed",
    text: `The game team changed the email of your Backyard Monsters Revamped account, because someone asked us to. This address no longer signs in to it.\n\nIf you did not ask for this, tell us on our Discord server as soon as you can.\n`,
  });
};
