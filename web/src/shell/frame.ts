// The frame's state, for panel headers: whether the sidebar is hidden (then a
// header leaves room for the traffic lights and offers to show it again) and
// the right column's toggle.
import { createContext, useContext } from 'react';

export type Side = {
  collapsed: boolean;
  toggle: () => void;
  present: boolean;
  /** What waits in it (its meta's `count`). */
  count: number;
};
export type Frame = { sidebarHidden: boolean; toggleSidebar: () => void; right: Side };

export const FrameContext = createContext<Frame | null>(null);

const outside: Frame = {
  sidebarHidden: false,
  toggleSidebar: () => {},
  right: { collapsed: true, toggle: () => {}, present: false, count: 0 },
};

export function useFrame(): Frame {
  return useContext(FrameContext) ?? outside;
}
