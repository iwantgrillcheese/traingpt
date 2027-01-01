type SaveResponse = { ok?: unknown; planId?: unknown; validationWarnings?: unknown };

export function planCompletion(httpOk: boolean, payload: SaveResponse | null | undefined) {
  if (!httpOk || payload?.ok !== true || typeof payload.planId !== 'string' || !payload.planId.trim())
    return { action: 'not-confirmed' } as const;

  const count = payload.validationWarnings;
  if (typeof count === 'number' && Number.isSafeInteger(count) && count > 0)
    return {
      action: 'wait-for-athlete',
      message: `Plan checks flagged ${count} ${count === 1 ? 'warning' : 'warnings'}. Review your schedule before you start training.`,
    } as const;

  return { action: 'auto-open', delay: 1600 } as const;
}
