/**
 * A promise the test resolves or rejects by hand: a server reply that comes
 * late, at the moment the test chooses. Used to check what the interface
 * shows while a request is on its way, and when replies arrive out of order.
 */
export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

export function deferred<T = unknown>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
