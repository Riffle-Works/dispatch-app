// Keeps one part of the window from taking the rest down with it. Every view
// that was shown stays mounted, so without this a page that throws while it
// renders unmounts the whole window, and every page is blank until a relaunch.
// Here the failing part says what broke and offers to try again; the others
// carry on.
import { Component, type ReactNode } from 'react';

import { Button } from '@/ui/button';

type Props = { name: string; children: ReactNode };
type State = { error: Error | null };

export class Boundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error(`[${this.props.name}] stopped:`, error, info.componentStack ?? '');
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex h-full min-h-0 flex-col items-start gap-3 p-6" data-boundary={this.props.name}>
        <p className="text-foreground text-[13px]">This page stopped working.</p>
        <pre className="text-muted-foreground max-w-full overflow-auto font-mono text-[11px] leading-[1.45] whitespace-pre-wrap">
          {error.message || String(error)}
        </pre>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void navigator.clipboard?.writeText(`${error.message}\n${error.stack ?? ''}`)}
          >
            Copy the error
          </Button>
        </div>
      </div>
    );
  }
}
