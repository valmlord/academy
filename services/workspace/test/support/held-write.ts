import type { FileHandle } from "node:fs/promises";
import { deferred } from "./fake-check.js";

export interface HeldWrite {
  /** The capture's write seam: its first call waits for `release()`, every call writes its whole chunk. */
  write: (handle: FileHandle, chunk: Buffer) => Promise<void>;
  /** Resolves when the first write was entered, so the capture holds the archive read from then on. */
  entered: Promise<void>;
  release: () => void;
  isReleased: () => boolean;
}

export function heldFirstWrite(): HeldWrite {
  const [entered, released] = [deferred(), deferred()];
  let isReleased = false;
  let isFirst = true;
  const write = async (handle: FileHandle, chunk: Buffer): Promise<void> => {
    if (isFirst) {
      isFirst = false;
      entered.resolve();
      await released.promise;
    }
    let offset = 0;
    while (offset < chunk.length) {
      offset += (await handle.write(chunk, offset, chunk.length - offset)).bytesWritten;
    }
  };
  const release = (): void => {
    isReleased = true;
    released.resolve();
  };
  return { write, entered: entered.promise, release, isReleased: () => isReleased };
}
