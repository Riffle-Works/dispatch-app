// A watch's firing, as the core writes it into the conversation: a first line
// naming the watch, then what its command printed inside a marked fence.

/** The first line, and the command's output with the core's fence taken off. */
export function watchFired(text: string): { head: string; output: string } {
  const [head = '', ...rest] = text.split('\n');
  const body = rest.join('\n');
  const m = /^\[dispatch:watch-output (\S+)\][^\n]*\n([\s\S]*)\n\[dispatch:end \1\]$/.exec(body);
  return { head, output: m ? m[2] : body };
}
