/**
 * What a row of `bym.alliance_pin` is set to when its pin comes off
 * (`alliancePin.ts`); the row and its `rev` stay. On its own, with no imports,
 * so the delete-account script can use it without starting the server.
 */
export const EMPTY_PIN_SET = `rev = rev + 1, message_id = NULL, author_id = NULL, body = NULL, said_at = NULL, pinned_by = NULL, pinned_at = NULL`;
