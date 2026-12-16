import { defineLayoutSuite } from "./suite";

// One spec file per group of screens; each screen is its own test, so the screens spread over the workers.
defineLayoutSuite(["phone-upright", "phone-upright-bars", "phone-side"]);
