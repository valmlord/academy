import type { FastifyInstance } from "fastify";
import { userIdOf } from "../http/routes.js";
import type { TranscriptStore } from "./store.js";

// The transcript routes of ADR-0010 item 15. Fastify logs this route's URL, which holds the user id, so the
// delete's own line names only its outcome, never a store path.

export const TRANSCRIPTS_ROUTE = "/v1/users/:userId/transcripts";

const NO_CONTENT = 204;

export function registerTranscriptRoutes(app: FastifyInstance, store: TranscriptStore): void {
  app.delete(TRANSCRIPTS_ROUTE, async (request, reply) => {
    const userId = userIdOf(request.params);
    const outcome = await store.deleteUser(userId);
    request.log.info(`transcript delete: user directory ${outcome}`);
    return reply.code(NO_CONTENT).send();
  });
}
