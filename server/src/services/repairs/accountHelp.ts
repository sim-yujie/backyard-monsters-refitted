import type { EntityManager } from "@mikro-orm/postgresql";

import { maskEmail } from "../admin/playerPage.js";
import { hashResetToken } from "../auth/resetToken.js";
import { yardRefusedErr } from "../yard/yardErrors.js";
import { alreadyErr, checkPress, isSecondPress, recordRepair, repairByRequest, seenOf, setDelivery, type RepairPreview, type RepairPress, type RepairRecord } from "./record.js";
import { logger } from "../../utils/logger.js";

/**
 * Account help from the owner's dashboard (docs/design/new-dashboard.md
 * "Repairs"): a password reset email, a changed email, and signing out
 * everywhere. Each locks the account's row, and writes its record in the same
 * transaction. The record, the answers and the log only ever hold an email
 * masked.
 */

export type AccountRepair = { readonly kind: "resetEmail" } | { readonly kind: "changeEmail"; readonly email: string } | { readonly kind: "signOut" };

/** What it does outside the database; the tests give their own. */
export interface AccountEffects {
  /** Ends every session kept under this email, and the chat connection. */
  endSessions(user: { userid: number; email: string }): Promise<void>;
  clearLoginFailures(email: string): Promise<void>;
  /** Counts one reset email to this address against the game's own limit; false when it had enough. */
  mayEmailReset(email: string): Promise<boolean>;
  newResetToken(email: string): string;
  sendResetLink(userid: number, email: string, token: string): Promise<void>;
  /** Tells the old address. */
  sendEmailChanged(userid: number, oldEmail: string): Promise<void>;
}

interface Account {
  userid: number;
  username: string;
  email: string;
}

const accountOf = async (em: EntityManager, userid: number, lock: boolean): Promise<Account> => {
  const [row] = await em.execute<Account[]>(`SELECT userid, username, email FROM bym."user" WHERE userid = ?${lock ? " FOR UPDATE" : ""}`, [userid]);
  if (!row) throw yardRefusedErr("noPlayer", "There is no such player.");
  return row;
};

const plan = async (em: EntityManager, account: Account, repair: AccountRepair): Promise<RepairPreview> => {
  const masked = maskEmail(account.email);
  const seen = seenOf([repair, account.email]);
  const same = "The yard, the monsters and the Shiny stay the same.";
  if (repair.kind === "signOut") {
    return {
      kind: "signOut",
      title: "Sign out everywhere",
      yard: null,
      changes: [{ label: "Signed in", before: "On every device they use", after: "Nowhere, until they sign in again" }],
      same: `The email and the password stay the same. ${same}`,
      warnings: [],
      message: null,
      seen,
    };
  }
  if (repair.kind === "resetEmail") {
    return {
      kind: "resetEmail",
      title: "Send a password reset email",
      yard: null,
      changes: [{ label: "Email", before: "None on its way from here", after: `A reset link goes to ${masked}. It works for 20 minutes` }],
      same: `The password stays the same until the player picks a new one. ${same}`,
      warnings: ["An older reset link stops working."],
      message: null,
      seen,
    };
  }
  if (repair.email === account.email) throw yardRefusedErr("sameEmail", "That is already the email of this account.");
  const [taken] = await em.execute<unknown[]>(`SELECT 1 FROM bym."user" WHERE lower(email) = ? AND userid <> ?`, [repair.email, account.userid]);
  if (taken) throw takenErr();
  return {
    kind: "changeEmail",
    title: "Change the email",
    yard: null,
    changes: [
      { label: "Email", before: masked, after: maskEmail(repair.email) },
      { label: "Signed in", before: "On every device they use", after: "Nowhere, until they sign in with the new email" },
    ],
    same: `The password stays the same. ${same}`,
    warnings: ["Whoever reads the new address can take over the account.", "We email the old address that it was changed."],
    message: null,
    seen,
  };
};

const takenErr = () => yardRefusedErr("emailTaken", "Another account already uses that email.");

export const previewAccount = async (em: EntityManager, userid: number, repair: AccountRepair): Promise<RepairPreview> =>
  plan(em, await accountOf(em, userid, false), repair);

/** An error's kind without its text, which can hold the address (a query's values, a mail server's answer). */
const kindOf = (err: unknown): string => {
  const { code, name } = (err ?? {}) as { code?: unknown; name?: unknown };
  return String(code ?? name ?? "unknown");
};

export const confirmAccount = async (
  em: EntityManager,
  userid: number,
  repair: AccountRepair,
  press: RepairPress,
  effects: AccountEffects,
  now: number
): Promise<{ record: RepairRecord; already: boolean }> => {
  let token = "";
  const done = await em
    .transactional(async (tx) => {
      const account = await accountOf(tx, userid, true);
      // Before the plan, which a finished email change would refuse as "already that email".
      if (await repairByRequest(tx, press.requestId)) throw alreadyErr();
      const preview = await plan(tx, account, repair);
      await checkPress(tx, press, preview);
      if (repair.kind === "resetEmail") {
        if (!(await effects.mayEmailReset(account.email))) throw yardRefusedErr("tooMany", "This address already got 3 reset emails in the last hour. Try again later.");
        token = effects.newResetToken(account.email);
        await tx.execute(`UPDATE bym."user" SET reset_token = ? WHERE userid = ?`, [hashResetToken(token), userid]);
      }
      if (repair.kind === "changeEmail") {
        await tx.execute(`UPDATE bym."user" SET email = ?, reset_token = '' WHERE userid = ?`, [repair.email, userid]);
      }
      const record = await recordRepair(tx, account, preview, press, now, repair.kind === "signOut" ? {} : { delivery: "waiting" });
      // Inside the transaction: if the sessions cannot be ended, nothing is changed.
      if (repair.kind !== "resetEmail") await effects.endSessions(account);
      return { account, record };
    })
    .catch((err: unknown) => {
      if (repair.kind === "changeEmail" && isSecondPress(err) && !String(err).includes("player_repair")) throw takenErr();
      throw err;
    });

  const { account, record } = done;
  logger.info(`Dashboard: ${repair.kind} for ${userid} by ${press.by} (repair ${record.id})`);
  if (repair.kind === "signOut") return { record, already: false };

  if (repair.kind === "changeEmail") {
    // Again now the change is saved: a sign-in that slipped in between used the old address.
    // It could not be used anyway, as no account has that address any more.
    await Promise.all([
      effects.endSessions(account),
      effects.endSessions({ userid, email: repair.email }),
      effects.clearLoginFailures(account.email),
      effects.clearLoginFailures(repair.email),
    ]).catch((err: unknown) => logger.warn(`Dashboard: clearing up after repair ${record.id} failed (${kindOf(err)})`));
  }
  const delivery = await (repair.kind === "resetEmail" ? effects.sendResetLink(userid, account.email, token) : effects.sendEmailChanged(userid, account.email)).then(
    () => "sent" as const,
    (err: unknown) => {
      logger.error(`Dashboard: the email of repair ${record.id} failed (${kindOf(err)})`);
      return "failed" as const;
    }
  );
  return { record: await setDelivery(em, record.id, delivery), already: false };
};
