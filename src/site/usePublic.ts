import { useCallback, useEffect, useState } from 'react';
import type { Ctx } from '../lib/engine.ts';
import { addDays, clock } from '../lib/time.ts';
import { errText, store } from '../util.ts';

/** Settings, floor plan and the anonymous "which tables are taken" list for the booking window. */
export function usePublic() {
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const info = await store.info();
      const today = clock(new Date(), info.settings.timeZone).date;
      const holds = await store.holds(today, addDays(today, info.settings.bookingWindowDays));
      setCtx({ settings: info.settings, floor: info.floor, holds });
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  useEffect(() => {
    // Async load; state is only set once the data arrives.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return { ctx, error, reload: load };
}
