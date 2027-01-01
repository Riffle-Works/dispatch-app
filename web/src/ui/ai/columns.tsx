import type { ComponentPropsWithRef } from 'react';

import { cn } from '../lib/utils';

/** A list whose rows share their columns, each as wide as its widest cell: for cells no fixed
 * width fits (a button whose words vary). Its `ColumnsRow`s take `template`'s tracks; anything
 * else in it spans them with `col-span-full`. A virtualized list cannot use it, as its rows are
 * laid out one by one: there, and in a `ListRow`, every row draws the same `RowCell`s. */
export function Columns({ template, className, style, ...rest }: { template: string } & ComponentPropsWithRef<'div'>) {
  return (
    <div data-columns className={cn('grid gap-x-2', className)} style={{ gridTemplateColumns: template, ...style }} {...rest} />
  );
}

/** One row of `Columns`. Give it a child per track, empty ones too. `name` tells two kinds of row apart. */
export function ColumnsRow({ name = 'row', className, ...rest }: { name?: string } & ComponentPropsWithRef<'div'>) {
  return <div data-columns-row={name} className={cn('col-span-full grid grid-cols-subgrid items-center', className)} {...rest} />;
}

/** One column's cell. In a `ListRow`'s `trailing` give it a width (`w-20`) and draw it on every
 * row, empty or not, so what is beside it stays put; only the first may be left out. */
export function RowCell({ col, className, ...rest }: { col: string } & ComponentPropsWithRef<'span'>) {
  return <span data-col={col} className={cn('block min-w-0 shrink-0 truncate', className)} {...rest} />;
}
