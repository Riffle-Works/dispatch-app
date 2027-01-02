// Answering an ask takes its buttons away, and the focus with them: what the
// person types next would go nowhere. This gives it back to the message box.

/** The message box (`PromptBar`) on screen closest to `from`: its own page's,
 *  else one beside it. Hidden pages stay mounted, so theirs are passed over. */
function boxNear(from: Element): HTMLTextAreaElement | null {
  for (let at = from.parentElement; at !== null; at = at.parentElement) {
    for (const box of at.querySelectorAll<HTMLTextAreaElement>('textarea[data-slot="prompt-input"]')) {
      if (box.getClientRects().length > 0) return box;
    }
  }
  return null;
}

/** Call as the person answers the ask shown in `card`: typing then goes to the
 *  message box, its draft and cursor as they were. Nothing moves when they are
 *  already in another field, or no message box is on screen. */
export function returnToMessageBox(card: Element | null) {
  const box = card && boxNear(card);
  if (!box) return;
  // Once this key or click is over, so the Enter that answered isn't typed too.
  setTimeout(() => {
    const at = document.activeElement;
    // On the card, or nowhere: a click leaves WebKit's focus on what is around the button.
    if (at === null || card.contains(at) || at.contains(card) || at === document.body) box.focus();
  });
}
