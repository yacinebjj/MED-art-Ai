/**
 * The free trial counts ANSWERS, not failures (both Copilots).
 *
 * The routes give the free message back themselves when no model could start
 * an answer. This covers what happens after that: the model breaks off before
 * the end, or ends without a visible word. `refund` then runs, once, before
 * the stream ends — the serverless function is still alive.
 *
 * A student who stops the reply, or leaves, is not a failure: a cancelled
 * reply is never refunded.
 */
export function refundFailedReply(reply: ReadableStream<Uint8Array>, refund: () => Promise<void>): ReadableStream<Uint8Array> {
  const reader = reply.getReader();
  const decoder = new TextDecoder();
  let answered = false;
  let settled = false;
  const giveBack = async () => {
    if (settled) return;
    settled = true;
    await refund().catch(() => undefined);
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (!done) {
          answered ||= decoder.decode(value, { stream: true }).trim() !== "";
          controller.enqueue(value);
          return;
        }
        if (!answered) await giveBack();
        controller.close();
      } catch (error) {
        await giveBack();
        controller.error(error);
      }
    },
    cancel(reason) {
      settled = true;
      return reader.cancel(reason);
    },
  });
}
