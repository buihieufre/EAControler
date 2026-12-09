// Remove the Next.js build output before every production build.
//
// Render (and other CI hosts) may restore a cached `.next` directory from a
// previous deploy. When the source has changed since that cache was written,
// stale server chunks get mixed with fresh ones and static prerendering fails
// with non-deterministic worker errors (e.g. "Cannot read properties of null
// (reading 'useState')" or "<Html> should not be imported outside of
// pages/_document") even though a clean build passes. Deleting `.next` here
// makes every build start from a clean slate; the cost is a full recompile.
import { rmSync } from "node:fs";

rmSync(new URL("../.next", import.meta.url), { recursive: true, force: true });
