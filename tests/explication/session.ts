/** Who is signed in, for the routes under test (tests/explication/setup.mjs). */
export const session: { userId: string | null } = { userId: null };
export const getAuthenticatedUser = async () => (session.userId ? { id: session.userId } : null);
