import { type Database, users } from "@academy/db";
import { eq, sql } from "drizzle-orm";
import { DESTRUCTIVE_E2E, isSwitchOn } from "../playwright.config";
import { withDatabase } from "./fixtures";

// The read faults on a running app: one of ADR-0007's progress tables, lesson_progress or attempts, is renamed in the
// DATABASE_URL database, so web's next read of it fails (42P01), and renamed back after. Hiding lesson_progress gives
// the frame pages their progress error; hiding attempts gives the practice step its check-state error (#491) and the
// dashboard's mentor remarks section its error text (#741), leaves every step dot of the module dialogs empty, on the
// dashboard and the course page (#793), and puts the dashboard's cards in list order (#810).
// A REVOKE would change nothing: web and the tests connect as the image's POSTGRES_USER, a superuser. The rename takes
// ACCESS EXCLUSIVE, so it runs under a short lock_timeout and fails instead of queueing every web read behind it. The
// isolated-stack.sh progress-restore line and ci.yml's "lesson_progress and attempts visible again" step name the same
// tables and hidden names.

// Adding a table here means adding its rename back to ci.yml's restore step and isolated-stack.sh progress-restore:
// both are shell and cannot import this list.
export const PROGRESS_TABLES = ["lesson_progress", "attempts"] as const;
export type ProgressTable = (typeof PROGRESS_TABLES)[number];

function hiddenNameOf(table: ProgressTable): string {
  return `${table}_hidden_by_e2e`;
}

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
  table: ProgressTable;
  isTablePresent: boolean;
  isHiddenTablePresent: boolean;
}

function describePlaces({ table, isTablePresent, isHiddenTablePresent }: TablePlaces): string {
  return `${table} present: ${isTablePresent}, ${hiddenNameOf(table)} present: ${isHiddenTablePresent}`;
}

export class ProgressTableLeftHiddenError extends Error {
  constructor(places: TablePlaces) {
    super(
      `${places.table} is not in place before this hide (${describePlaces(places)}): an earlier undo failed, or this test hid it already`,
    );
    this.name = "ProgressTableLeftHiddenError";
  }
}

export class ProgressTableHideError extends Error {
  constructor(places: TablePlaces) {
    super(`${places.table}: the rename did not hide it (${describePlaces(places)})`);
    this.name = "ProgressTableHideError";
  }
}

export class ProgressTableRestoreError extends Error {
  constructor(places: TablePlaces) {
    super(`${places.table}: the undo did not put it back (${describePlaces(places)})`);
    this.name = "ProgressTableRestoreError";
  }
}

/** A to_regclass answer that is not one row of two booleans: not what the query below returns. */
class TablePlacesShapeError extends Error {
  constructor(table: ProgressTable) {
    super(`${table}: the lookup did not answer one row of two booleans`);
    this.name = "TablePlacesShapeError";
  }
}

/** Where the table is now. to_regclass reads the catalog and takes no table lock. */
async function tablePlaces(db: Database, table: ProgressTable): Promise<TablePlaces> {
  const { rows } = await db.execute(
    sql`SELECT to_regclass(${`public.${table}`}::text) IS NOT NULL AS "isTablePresent",
      to_regclass(${`public.${hiddenNameOf(table)}`}::text) IS NOT NULL AS "isHiddenTablePresent"`,
  );
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) throw new TablePlacesShapeError(table);
  const { isTablePresent, isHiddenTablePresent } = row;
  if (typeof isTablePresent !== "boolean" || typeof isHiddenTablePresent !== "boolean") {
    throw new TablePlacesShapeError(table);
  }
  return { table, isTablePresent, isHiddenTablePresent };
}

function isInPlace(places: TablePlaces): boolean {
  return places.isTablePresent && !places.isHiddenTablePresent;
}

// Both renames run in their own transaction under `SET LOCAL lock_timeout = '2s'`.

async function hideTable(db: Database, table: ProgressTable): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = '2s'`);
    await tx.execute(
      sql`ALTER TABLE ${sql.identifier(table)} RENAME TO ${sql.identifier(hiddenNameOf(table))}`,
    );
  });
}

/** A no-op, with a notice, when the hidden name does not exist: a hide that never renamed undoes nothing. */
async function restoreTable(db: Database, table: ProgressTable): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = '2s'`);
    await tx.execute(
      sql`ALTER TABLE IF EXISTS ${sql.identifier(hiddenNameOf(table))} RENAME TO ${sql.identifier(table)}`,
    );
  });
}

export interface ProgressFault {
  /**
   * Hides `table`, after checking that this is the gated stage, that the DATABASE_URL database holds the fresh user
   * `email` the test signed up through the stack, and that every progress table is in place.
   */
  hide(table: ProgressTable, email: string): Promise<void>;
  /** Puts back the table this object hid and checks it; otherwise does nothing. */
  restoreIfHidden(): Promise<void>;
}

/** One fault per test: each object undoes only a rename it started itself. */
export function createProgressFault(): ProgressFault {
  // Set right before the rename, so a rename that committed but whose answer was lost is still undone.
  let renamedTable: ProgressTable | undefined;

  return {
    async hide(table, email) {
      if (!DESTRUCTIVE_E2E.isAllowed) throw new ProgressFaultRefusedError(DESTRUCTIVE_E2E.reason);
      if (!isSwitchOn("E2E_COURSE_UNREADABLE")) {
        throw new ProgressFaultRefusedError("E2E_COURSE_UNREADABLE is not 1");
      }
      await withDatabase(async (db) => {
        const found = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
        if (found.length !== 1) throw new DatabaseIsNotStackError(found.length);
        // Every progress table, so no test ever runs with two hidden.
        for (const progressTable of PROGRESS_TABLES) {
          const before = await tablePlaces(db, progressTable);
          if (!isInPlace(before)) throw new ProgressTableLeftHiddenError(before);
        }
        renamedTable = table;
        await hideTable(db, table);
        const after = await tablePlaces(db, table);
        if (after.isTablePresent || !after.isHiddenTablePresent) {
          throw new ProgressTableHideError(after);
        }
      });
    },
    async restoreIfHidden() {
      // A const: TypeScript does not keep a let's narrowing inside the callback below.
      const table = renamedTable;
      if (table === undefined) return;
      await withDatabase(async (db) => {
        await restoreTable(db, table);
        const after = await tablePlaces(db, table);
        if (!isInPlace(after)) throw new ProgressTableRestoreError(after);
      });
      renamedTable = undefined;
    },
  };
}
