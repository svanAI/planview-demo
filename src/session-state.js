// Everything the tour remembers while the tab is open, and nothing more.
// Memory only: no storage, no cookies, no network. Closing the tab forgets
// all of it (the approved session-only posture until E3's compliance design).

/**
 * @param {'day'|'evening'} [initialSun]
 */
export function createSessionState(initialSun = 'day') {
  let sun = initialSun === 'evening' ? 'evening' : 'day';
  /** @type {Map<string, { bedId: string }>} roomId → answer */
  const answers = new Map();
  const listeners = new Set();
  const notify = () => {
    for (const listener of listeners) listener();
  };

  return {
    get sun() {
      return sun;
    },
    setSun(next) {
      const value = next === 'evening' ? 'evening' : 'day';
      if (value === sun) return;
      sun = value;
      notify();
    },
    toggleSun() {
      sun = sun === 'day' ? 'evening' : 'day';
      notify();
    },
    /** @param {string} roomId */
    getAnswer(roomId) {
      return answers.get(roomId) ?? null;
    },
    /**
     * @param {string} roomId
     * @param {string} bedId
     */
    setAnswer(roomId, bedId) {
      answers.set(roomId, { bedId });
      notify();
    },
    get answers() {
      return [...answers.entries()].map(([roomId, answer]) => ({ roomId, ...answer }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
