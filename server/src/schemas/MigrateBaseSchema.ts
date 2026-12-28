import z from "zod";
import { BaseType } from "../enums/Base.js";
import { optionalJsonField } from "./jsonField.js";

/**
 * Request schema for migrate base.
 *
 * @type {z.ZodObject}
 */
export const MigrateBaseSchema = z.object({
  /**
   * The baseMode type sent by the client.
   * @type {string}
   */
  type: z.nativeEnum(BaseType),

  /**
   * The base ID of the base which is migration.
   * @type {string}
   */
  baseid: z.string(),

  /**
   * The resources the client offers for the migration. Ignored: the server charges its own price (issue #181).
   * @type {object | undefined}
   */
  resources: optionalJsonField("resources"),

  /**
   * A positive value says the player pays in Shiny. The amount is the server's (issue #181).
   * @type {number | undefined}
   */
  shiny: z
    .string()
    .transform((shiny) => parseInt(shiny))
    .optional(),

  /**
   * The price the player was shown, in the way they chose to pay. The server
   * charges its own, and refuses when that is higher. Left out by a page from
   * before Beta 13.
   * @type {number | undefined}
   */
  price: z.coerce.number().nonnegative().optional(),
});
