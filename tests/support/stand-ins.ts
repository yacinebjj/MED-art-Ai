/** Who is signed in, the headers of the request being served, and the notifications sent (tests/support/setup.mjs). */
export const world: {
  user: { id: string; email?: string } | null;
  headers: Headers;
  pushes: { userId: string; title: string; body: string; url: string }[];
} = { user: null, headers: new Headers(), pushes: [] };

export const getAuthenticatedUser = async () => world.user;
export const getSessionUser = getAuthenticatedUser;

export const headers = () => world.headers;
export const cookies = () => ({ get: () => undefined, getAll: () => [], set: () => undefined });

export const dispatchPushToUser = async (userId: string, message: { title: string; body: string; url: string }) => {
  world.pushes.push({ userId, ...message });
};
