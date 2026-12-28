import { Save } from "../../../database/models/save.model.js";
import { postgres } from "../../../server.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { nextLook, VISITOR_YARD_FIELDS, visitorYard, type VisitorYard } from "./visitorYard.js";

/** One indexed read of a watched yard, as a visitor sees it now; null when its row is gone. */
export const readVisitedYard = async (basesaveid: number): Promise<{ yard: VisitorYard; next: number | null } | null> => {
  const save = await postgres.em
    .fork()
    .findOne(Save, { basesaveid }, { fields: [...VISITOR_YARD_FIELDS], disableIdentityMap: true });
  if (!save) return null;
  const now = getCurrentDateTime();
  return { yard: visitorYard(save, now), next: nextLook(save, now) };
};
