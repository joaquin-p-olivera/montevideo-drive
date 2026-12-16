// Keep explicit choices stable across quality changes and page reloads.
export function useRapier(params, mobile) {
  const mode = params.get('physics');
  return mode === 'rapier' || (mode !== 'js' && !mobile);
}

// A late module must never replace the active controller mid-drive.
export async function loadPhysicsModule(request, timeoutMs = 10000) {
  let timer;
  try {
    return await Promise.race([
      request(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Physics module timed out')), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
