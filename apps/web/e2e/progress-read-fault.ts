import { type Database, users } from "@academy/db";
import { eq, sql } from "drizzle-orm";
import { DESTRUCTIVE_E2E, isSwitchOn } from "../playwright.config";
import { withDatabase } from "./fixtures";

// The progress error of the frame pages on a running app: lesson_progress is renamed in the DATABASE_URL database,
// so web's next progress read fails (42P01) and the pages show their progress error, and renamed back after. A REVOKE
// would change nothing: web and the tests connect as the image's POSTGRES_USER, a superuser. The rename takes ACCESS
// EXCLUSIVE, so it runs under a short lock_timeout and fails instead of queueing every web read behind it. The
// isolated-stack.sh progress-restore line and ci.yml's "lesson_progress visible again" step name the same two tables.

const TABLE = "lesson_progress";
const HIDDEN_TABLE = "lesson_progress_hidden_by_e2e";

/*
 * None of these errors is built with a cause or quotes a caught error, a URL, a host or a credential: the
 * Playwright report prints a message and its cause. A failing statement is not caught here; it propagates as the
 * other withDatabase callers' errors do.
 */

export class ProgressFaultRefusedError extends Error {
  constructor(reason: string) {
    super(`the progress read fault runs only in the gated stage on a disposable stack: ${reason}`);
    this.name = "ProgressFaultRefusedError";
  }
}

export class DatabaseIsNotStackError extends Error {
  constructor(found: number) {
    super(
      `the fresh e2e user was found ${found} times in the DATABASE_URL database, not once: it is not the database of the stack under test`,
    );
    this.name = "DatabaseIsNotStackError";
  }
}

interface TablePlaces {
  isTablePresent: boolean;
  isHiddenTablePresent: boolean;
}

function describePlaces({ isTablePresent, isHiddenTablePresent }: TablePlaces): string {
  return `${TABLE} present: ${isTablePresent}, ${HIDDEN_TABLE} present: ${isHiddenTablePresent}`;
}

export class ProgressTableLeftHiddenError extends Error {
  constructor(places: TablePlaces) {
    super(
      `${TABLE} is not in place before this test (${describePlaces(places)}): an earlier undo failed`,
    );
    this.name = "ProgressTableLeftHiddenError";
  }
}

export class ProgressTableHideError extends Error {
  constructor(places: TablePlaces) {
    super(`the rename did not hide ${TABLE} (${describePlaces(places)})`);
    this.name = "ProgressTableHideError";
  }
}

export class ProgressTableRestoreError extends Error {
  constructor(places: TablePlaces) {
    super(`the undo did not put ${TABLE} back (${describePlaces(places)})`);
    this.name = "ProgressTableRestoreError";
  }
}

/** A to_regclass answer that is not one row of two booleans: not what the query below returns. */
class TablePlacesShapeError extends Error {
  constructor() {
    super(`the ${TABLE} lookup did not answer one row of two booleans`);
    this.name = "TablePlacesShapeError";
  }
}

/** Where the table is now. to_regclass reads the catalog and takes no table lock. */
async function tablePlaces(db: Database): Promise<TablePlaces> {
  const { rows } = await db.execute(
    sql`SELECT to_regclass(${`public.${TABLE}`}::text) IS NOT NULL AS "isTablePresent",
      to_regclass(${`public.${HIDDEN_TABLE}`}::text) IS NOT NULL AS "isHiddenTablePresent"`,
  );
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) throw new TablePlacesShapeError();
  const { isTablePresent, isHiddenTablePresent } = row;
  if (typeof isTablePresent !== "boolean" || typeof isHiddenTablePresent !== "boolean") {
    throw new TablePlacesShapeError();
  }
  return { isTablePresent, isHiddenTablePresent };
}

function isInPlace(places: TablePlaces): boolean {
  return places.isTablePresent && !places.isHiddenTablePresent;
}

// Both renames run in their own transaction under `SET LOCAL lock_timeout = '2s'`.

async function hideTable(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = '2s'`);
    await tx.execute(
      sql`ALTER TABLE ${sql.identifier(TABLE)} RENAME TO ${sql.identifier(HIDDEN_TABLE)}`,
    );
  });
}

/** A no-op, with a notice, when the hidden name does not exist: a hide that never renamed undoes nothing. */
async function restoreTable(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = '2s'`);
    await tx.execute(
      sql`ALTER TABLE IF EXISTS ${sql.identifier(HIDDEN_TABLE)} RENAME TO ${sql.identifier(TABLE)}`,
    );
  });
}

export interface ProgressFault {
  /**
   * Hides lesson_progress, after checking that this is the gated stage, that the DATABASE_URL database holds the
   * fresh user `email` the test signed up through the stack, and that the table is in place.
   */
  hide(email: string): Promise<void>;
  /** Puts lesson_progress back and checks it, when this object renamed it; otherwise does nothing. */
  restoreIfHidden(): Promise<void>;
}

/** One fault per test: each object undoes only a rename it started itself. */
export function createProgressFault(): ProgressFault {
  // Set right before the rename, so a rename that committed but whose answer was lost is still undone.
  let hasRenamed = false;

  return {
    async hide(email) {
      if (!DESTRUCTIVE_E2E.isAllowed) throw new ProgressFaultRefusedError(DESTRUCTIVE_E2E.reason);
      if (!isSwitchOn("E2E_COURSE_UNREADABLE")) {
        throw new ProgressFaultRefusedError("E2E_COURSE_UNREADABLE is not 1");
      }
      await withDatabase(async (db) => {
        const found = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
        if (found.length !== 1) throw new DatabaseIsNotStackError(found.length);
        const before = await tablePlaces(db);
        if (!isInPlace(before)) throw new ProgressTableLeftHiddenError(before);
        hasRenamed = true;
        await hideTable(db);
        const after = await tablePlaces(db);
        if (after.isTablePresent || !after.isHiddenTablePresent) {
          throw new ProgressTableHideError(after);
        }
      });
    },
    async restoreIfHidden() {
      if (!hasRenamed) return;
      await withDatabase(async (db) => {
        await restoreTable(db);
        const after = await tablePlaces(db);
        if (!isInPlace(after)) throw new ProgressTableRestoreError(after);
      });
      hasRenamed = false;
    },
  };
}
