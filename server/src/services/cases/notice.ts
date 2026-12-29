/** Tells the open dashboards and the case helper to look again (the trigger's own channel, `20270212_AddDashboardNotices`). Takes the topic. */
export const DESK_NOTICE = `SELECT pg_notify('bym_desk', ?)`;
