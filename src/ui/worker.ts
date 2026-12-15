// Some file viewers expose Worker but reject the constructor for local or blob URLs.
export function tryWorker(WorkerClass: new () => Worker) {
  try {
    return new WorkerClass()
  } catch {
    return undefined
  }
}
