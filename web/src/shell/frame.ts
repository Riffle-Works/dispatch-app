// The frame's state, for panel headers: whether the sidebar is hidden (then a
// header leaves room for the traffic lights and offers to show it again) and
// the side columns' toggles.
import { createContext, useContext } from 'react';

export type Side = { collapsed: boolean; toggle: () => void; present: boolean };
export type Frame = { sidebarHidden: boolean; toggleSidebar: () => void; left: Side; right: Side };

export const FrameContext = createContext<Frame | null>(null);

const outside: Frame = {
  sidebarHidden: false,
  toggleSidebar: () => {},
  left: { collapsed: true, toggle: () => {}, present: false },
  right: { collapsed: true, toggle: () => {}, present: false },
};

export function useFrame(): Frame {
  return useContext(FrameContext) ?? outside;
}
