// The core, as the rules in model.ts call it (they take it as an argument
// so their tests can pass a fake).
import type { CoreMethod } from '@/core/methods.gen';
import { call } from '@/core/store';

import type { Caller } from './model';

export const core: Caller = (method, params) => call(method as CoreMethod, params as never);
