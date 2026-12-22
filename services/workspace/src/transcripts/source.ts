import type { Readable } from "node:stream";
import type { WorkspaceKey } from "../identity.js";

// What a capture reads from a workspace (ADR-0013 item 3): the port and the archive stream it hands over.
// `watchArchive` is a generic stream helper; it sits with the port so a capture's tests load no dockerode.

/** An archive response whose errors are kept, not raised. */
export interface WatchedArchive {
  readonly stream: Readable;
  /** The first error the stream emitted; `undefined` while it emitted none. */
  readonly error: () => unknown;
}

/**
 * Attaches the error listener before it returns, so an error the stream emits at any later point is kept (the first
 * one) and never raised as unhandled.
 */
export function watchArchive(stream: Readable): WatchedArchive {
  let first: unknown;
  stream.on("error", (error: unknown) => {
    first ??= error;
  });
  return { stream, error: () => first };
}

/**
 * `close` releases what the read used (the capture helper, ADR-0013 item 10). Called once, after the stream was
 * destroyed; it may reject, and after an early end it may take as long as Docker takes to stop sending.
 */
export type ProjectsArchive =
  | { readonly kind: "no-container" }
  | { readonly kind: "no-projects" }
  | ({ readonly kind: "archive"; readonly close: () => Promise<void> } & WatchedArchive);

/** What a capture needs from the workspace runtime. */
export interface TranscriptSource {
  /**
   * The archive of the learner's agent CLI session tree, after the label-checked inspect of the key: `no-container`
   * when only the volume exists, `no-projects` when Docker answers 404 for the read. Throws `WorkspaceNotFoundError`
   * when neither object exists. Precondition: one capture of a key at a time (the store's user lock), so no second
   * open of the key meets a read that still streams.
   */
  openProjectsArchive(key: WorkspaceKey): Promise<ProjectsArchive>;
}
