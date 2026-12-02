import handleRequest from "../src/server";

/**
 * Einstieg für Vercel. Wird mit esbuild zu `api/index.mjs` gebündelt
 * (`bun run build:vercel`), damit Vercel keine TypeScript-Importe auflösen
 * und keine Pakete nachladen muss – genau wie die Netlify-Function.
 *
 * `handleRequest` ist ein Web-Standard-Handler (Request -> Response) und
 * routet intern anhand des Pfads.
 */
export default { fetch: handleRequest };
