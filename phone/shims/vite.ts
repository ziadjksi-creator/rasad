/** The dev server never runs on the phone. */
export const createServer = async () => ({ middlewares: () => undefined });
export default { createServer };
