/** Who is signed in, the headers of the request being served, and the notifications sent (tests/support/setup.mjs). */
export const world: {
  user: { id: string; email?: string } | null;
  headers: Headers;
  pushes: { userId: string; title: string; body: string; url: string }[];
  /** What the team's own phones were told. */
  alerts: { title: string; body: string; url: string; tag: string }[];
  /** How many times the flashcard reminders of the whole site were started. */
  sweeps: number;
} = { user: null, headers: new Headers(), pushes: [], alerts: [], sweeps: 0 };

export const getAuthenticatedUser = async () => world.user;
export const getSessionUser = getAuthenticatedUser;

export const headers = () => world.headers;
export const cookies = () => ({ get: () => undefined, getAll: () => [], set: () => undefined });

export const dispatchPushToUser = async (userId: string, message: { title: string; body: string; url: string }) => {
  world.pushes.push({ userId, ...message });
};

export const dispatchAdminAlert = async (alert: (typeof world.alerts)[number]) => {
  world.alerts.push(alert);
};
export const dispatchAdminPaymentAlert = async () => undefined;

export const dispatchFlashcardPushToAllUsers = async () => {
  world.sweeps += 1;
  return { usersNotified: 0, devicesNotified: 0 };
};
