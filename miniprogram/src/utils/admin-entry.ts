export const ADMIN_LOGIN_URL = process.env.TARO_APP_ADMIN_LOGIN_URL || '';

// Six deliberate taps; unrelated clicks and leaving home reset the sequence.
export function createAdminEntryCounter() {
  let count = 0;
  let firstTap = 0;
  let lastTap = 0;
  const reset = () => { count = 0; firstTap = 0; lastTap = 0; };
  return {
    reset,
    tap(now = Date.now()) {
      if (!count || now - lastTap > 1500 || now - firstTap > 5000 || now < lastTap) {
        count = 0;
        firstTap = now;
      }
      lastTap = now;
      count++;
      if (count < 6) return false;
      reset();
      return true;
    },
  };
}
