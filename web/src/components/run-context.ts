// The message a code block is in, when its commands can be run from it: only
// the Overseer's finished messages give one.
import { createContext } from 'react';

export type RunFrom = {
  /** Names the message: each block in it is this and its first line. */
  message: string;
  /** The conversation told how a command ends; null once it ended. */
  conversation: string | null;
  /** The project the conversation is about. */
  scope: string | null;
  /** The message, to find the project it names. */
  text: string;
};

export const RunContext = createContext<RunFrom | null>(null);
