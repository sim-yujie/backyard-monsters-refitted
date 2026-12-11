import React from "react";
import { Composition } from "remotion";
import { Edit } from "./edit";
import { BETA11, FPS } from "./cuts";

// The v2.0.0-beta.11 site trailer (2026-12-11), in the beta 3 trailer's style (one-word slams over real footage,
// then the green logo card). Source of the look: the beta 3 Remotion project (launch/trailer, src/hype + src/beta3).
export const Root: React.FC = () => (
  <Composition id="Beta11" component={Edit} defaultProps={{ spec: BETA11 }} durationInFrames={BETA11.total} fps={FPS} width={1920} height={1080} />
);
