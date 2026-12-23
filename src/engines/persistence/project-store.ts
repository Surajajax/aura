import {
  ProjectSchema,
  type Project,
} from "../../contracts/project";

const DB_NAME = "aura-projects";
const DB_VERSION = 2;

const STORE_NAME = "projects";
const METADATA_STORE = "project-metadata";

export interface ProjectMetadata {
  id: string;
  updatedAt: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  revision: number;
  durationUs: number;
  clipCount: number;
  updatedAt: number | null;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(
      DB_NAME,
      DB_VERSION
    );

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {
          keyPath: "id",
        });
      }

      if (!db.objectStoreNames.contains(METADATA_STORE)) {
        db.createObjectStore(METADATA_STORE, {
          keyPath: "id",
        });
      }
    };

    request.onsuccess = () => {
      const db = request.result;

      db.onversionchange = () => db.close();

      resolve(db);
    };

    request.onerror = () => reject(request.error);

    request.onblocked = () => {
      reject(
        new Error("Close other AURA tabs and retry.")
      );
    };
  });
}

function transactionComplete(
  transaction: IDBTransaction
): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();

    transaction.onerror = () => {
      reject(
        transaction.error ??
          new Error("Database transaction failed")
      );
    };

    transaction.onabort = () => {
      reject(
        transaction.error ??
          new Error("Database transaction aborted")
      );
    };
  });
}

export async function saveProject(
  project: Project
): Promise<void> {
  const validated = ProjectSchema.parse(project);

  const db = await openDatabase();

  try {
    const transaction = db.transaction(
      [STORE_NAME, METADATA_STORE],
      "readwrite"
    );

    const completed =
      transactionComplete(transaction);

    transaction
      .objectStore(STORE_NAME)
      .put(validated);

    transaction
      .objectStore(METADATA_STORE)
      .put({
        id: validated.id,
        updatedAt: Date.now(),
      } satisfies ProjectMetadata);

    await completed;
  } finally {
    db.close();
  }
}

export async function loadProject(
  id: string
): Promise<Project | null> {
  const db = await openDatabase();

  try {
    const transaction = db.transaction(
      STORE_NAME,
      "readonly"
    );

    const request = transaction
      .objectStore(STORE_NAME)
      .get(id);

    const result = await new Promise<unknown>(
      (resolve, reject) => {
        request.onsuccess = () => {
          resolve(request.result);
        };

        request.onerror = () => {
          reject(request.error);
        };
      }
    );

    if (result === undefined) return null;

    return ProjectSchema.parse(result);
  } finally {
    db.close();
  }
}

export async function listProjects(): Promise<
  ProjectSummary[]
> {
  const db = await openDatabase();

  try {
    const transaction = db.transaction(
      [STORE_NAME, METADATA_STORE],
      "readonly"
    );

    const completed =
      transactionComplete(transaction);

    const projectsRequest = transaction
      .objectStore(STORE_NAME)
      .getAll();

    const metadataRequest = transaction
      .objectStore(METADATA_STORE)
      .getAll();

    await completed;

    const projects = ProjectSchema.array().parse(
      projectsRequest.result
    );

    const metadata =
      metadataRequest.result as ProjectMetadata[];

    const modifiedTimes = new Map(
      metadata.map((item) => [
        item.id,
        item.updatedAt,
      ])
    );

    return projects
      .map((project): ProjectSummary => ({
        id: project.id,
        name: project.name,
        revision: project.revision,
        durationUs: project.timeline.durationUs,
        clipCount: project.timeline.clips.length,
        updatedAt:
          modifiedTimes.get(project.id) ?? null,
      }))
      .sort(
        (a, b) =>
          (b.updatedAt ?? 0) -
          (a.updatedAt ?? 0)
      );
  } finally {
    db.close();
  }
}

export async function renameProject(
  id: string,
  name: string
): Promise<void> {
  const trimmedName = name.trim();

  if (!trimmedName || trimmedName.length > 120) {
    throw new Error(
      "Project name must contain 1–120 characters."
    );
  }

  const db = await openDatabase();

  try {
    const transaction = db.transaction(
      [STORE_NAME, METADATA_STORE],
      "readwrite"
    );

    const completed =
      transactionComplete(transaction);

    const store =
      transaction.objectStore(STORE_NAME);

    const request = store.get(id);

    let validationError: Error | undefined;

    request.onsuccess = () => {
      const parsed = ProjectSchema.safeParse(
        request.result
      );

      if (!parsed.success) {
        validationError = new Error(
          "Project missing or invalid."
        );

        transaction.abort();
        return;
      }

      const project: Project = {
        ...parsed.data,
        name: trimmedName,
      };

      store.put(project);

      transaction
        .objectStore(METADATA_STORE)
        .put({
          id,
          updatedAt: Date.now(),
        } satisfies ProjectMetadata);
    };

    try {
      await completed;
    } catch (error) {
      throw validationError ?? error;
    }
  } finally {
    db.close();
  }
}

export async function deleteProject(
  id: string
): Promise<void> {
  const db = await openDatabase();

  try {
    const transaction = db.transaction(
      [STORE_NAME, METADATA_STORE],
      "readwrite"
    );

    const completed =
      transactionComplete(transaction);

    transaction
      .objectStore(STORE_NAME)
      .delete(id);

    transaction
      .objectStore(METADATA_STORE)
      .delete(id);

    await completed;
  } finally {
    db.close();
  }
}