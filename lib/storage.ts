import type { Shift } from "./shift";

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("swiftroute-dispatch", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("shift");
      request.onsuccess = () => {
        const connection = request.result;
        connection.onversionchange = () => {
          connection.close();
          database = undefined;
        };
        resolve(connection);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      database = undefined;
      throw error;
    });
  }
  return database;
}

export async function readShift(): Promise<Shift | undefined> {
  const connection = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = connection.transaction("shift").objectStore("shift").get("current");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class ShiftChangedError extends Error {}

export async function saveShift(shift: Shift, expectedRevision: number) {
  const connection = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = connection.transaction("shift", "readwrite");
    const store = transaction.objectStore("shift");
    let conflict = false;
    const request = store.get("current");
    request.onsuccess = () => {
      const saved = request.result as Shift | undefined;
      if ((saved?.revision ?? 0) !== expectedRevision) {
        conflict = true;
        transaction.abort();
        return;
      }
      store.put(shift, "current");
    };
    // A request can succeed before its transaction commits.
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(conflict
      ? new ShiftChangedError("The shift changed in another tab.")
      : transaction.error ?? new Error("The save was interrupted."));
  });
}
