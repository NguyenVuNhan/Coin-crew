/** A Cache Storage that keeps bytes in memory. */
export function fakeCaches() {
  const stores = new Map<string, Map<string, Uint8Array<ArrayBuffer>>>();
  const store = (name: string) => {
    let found = stores.get(name);
    if (!found) stores.set(name, (found = new Map()));
    return found;
  };
  return {
    put: (name: string, url: string, bytes: Uint8Array<ArrayBuffer>) => void store(name).set(url, bytes),
    has: (name: string, url: string) => store(name).has(url),
    async open(name: string) {
      const entries = store(name);
      return {
        async match(url: string) {
          const bytes = entries.get(url);
          return bytes ? new Response(bytes.slice()) : undefined;
        },
        async put(url: string, response: Response) {
          entries.set(url, new Uint8Array(await response.arrayBuffer()));
        },
        async delete(url: string) {
          return entries.delete(url);
        },
      };
    },
  };
}
