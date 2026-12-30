// Adding a project on the server Dispatch runs on: paste the repository's
// address, and that server clones it (`cloud.clone`).
import { useEffect, useState } from 'react';

import { call } from '@/core/store';
import { repoName } from '@/lib/place';
import { why } from '@/panels/settings/parts';
import { Button } from '@/ui/button';
import {
  Dialog,
  DialogBody,
  DialogChrome,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/ui/dialog';
import { Input } from '@/ui/input';

import { answerRepo, useAskedRepo } from './repo-address';

export default function RepoAddress() {
  const asked = useAskedRepo();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setAddress('');
    setError(null);
    setBusy(false);
  }, [asked]);

  const name = repoName(address);
  const clone = async () => {
    if (!name || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await call('cloud.clone', { url: address.trim(), name });
      answerRepo(r.path);
    } catch (e) {
      setError(why(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open={asked !== null} onOpenChange={(open) => !open && answerRepo(null)}>
      <DialogContent>
        <DialogChrome>
          <DialogTitle className="text-[12px] font-medium">Add a project on {asked?.on}</DialogTitle>
        </DialogChrome>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void clone();
          }}
        >
          <DialogBody>
            <Input
              autoFocus
              aria-label="Repository address"
              placeholder="https://github.com/you/project"
              value={address}
              disabled={busy}
              spellCheck={false}
              onChange={(e) => setAddress(e.target.value)}
              className="font-mono text-[12px]"
            />
            <DialogDescription className="text-[12px]">
              {asked?.on} clones it with the GitHub sign-in it has.
            </DialogDescription>
            {error && (
              <p role="alert" className="text-red text-[12px] break-words">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="submit" size="sm" disabled={!name || busy}>
              {busy ? `Cloning ${name}…` : 'Add project'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
