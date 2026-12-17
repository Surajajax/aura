import {
  ProjectSchema,
  type Project,
} from "../../contracts/project";

const DB_NAME = "aura-projects";
const STORE_NAME = "projects";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error("Project database is blocked"));
  });
}

export async function saveProject(project: Project): Promise<void> {
  const validated = ProjectSchema.parse(project);
  const db = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");

      transaction.objectStore(STORE_NAME).put(validated);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Save aborted"));
    });
  } finally {
    db.close();
  }
}

export async function loadProject(id: string): Promise<Project | null> {
  const db = await openDatabase();

  try {
    const result = await new Promise<unknown>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(id);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Load aborted"));
    });

    if (result === undefined) return null;

    return ProjectSchema.parse(result);
  } finally {
    db.close();
  }
}