// Vite expands the keys at build time, including for the server-rendered home page.
// Keep public media as URLs, never import the bytes into the function.
const files = new Set(Object.keys(import.meta.glob("/public/film/*")));
export function media(file: string) {
  return files.has("/public/film/" + file) ? "/film/" + file : undefined;
}
