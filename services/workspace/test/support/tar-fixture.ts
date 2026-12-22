import { extract, type Header, pack } from "tar-stream";

const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;

export interface FixtureEntry {
  name: string;
  type: Header["type"];
  uid: number;
  mtime: Date;
  /** Give content to a `file` row only: `tarOf` writes `size: content.length` whatever the type. */
  content?: Buffer;
  linkname?: string;
  /** PAX records written before the entry; tar-stream's extract applies a `path` record over the header's name. */
  pax?: Readonly<Record<string, string>>;
}

/** A tar of `entries` in order, gid equal to uid, mode 0700 for a directory and 0600 otherwise. */
export async function tarOf(entries: readonly FixtureEntry[]): Promise<Buffer> {
  const archive = pack();
  for (const entry of entries) {
    const content = entry.content ?? Buffer.alloc(0);
    archive.entry(
      {
        name: entry.name,
        type: entry.type,
        uid: entry.uid,
        gid: entry.uid,
        mtime: entry.mtime,
        mode: entry.type === "directory" ? DIRECTORY_MODE : FILE_MODE,
        size: content.length,
        linkname: entry.linkname,
        pax: entry.pax,
      },
      content,
    );
  }
  archive.finalize();
  return bytesOf(archive);
}

/** Every byte of a stream (a response, a tar-stream pack), refusing a non-binary chunk. */
export async function bytesOf(source: AsyncIterable<unknown>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of source) {
    if (!(chunk instanceof Uint8Array)) throw new TypeError("non-binary stream chunk");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** The decoded headers and contents of a tar, in archive order. */
export async function tarEntries(tar: Buffer): Promise<{ header: Header; content: Buffer }[]> {
  const extractor = extract();
  const entries: { header: Header; content: Buffer }[] = [];
  const reading = (async () => {
    for await (const entry of extractor) {
      entries.push({ header: entry.header, content: await bytesOf(entry) });
    }
  })();
  extractor.end(tar);
  await reading;
  return entries;
}
