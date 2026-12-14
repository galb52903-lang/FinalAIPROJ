# public/vendor

`supabase-js.mjs` is a single ESM bundle of `@supabase/supabase-js` **2.120.0**, built by
`node scripts/vendor-supabase.mjs` (esbuild 0.28.2, minified, target es2020). It is committed so the app needs no CDN and the
Content Security Policy can stay `script-src 'self'`.

- Package: https://www.npmjs.com/package/@supabase/supabase-js/v/2.120.0
- sha256 of `supabase-js.mjs`: `e5c21575dbf442b8450bbc934abe2232b30ae48c129ea7ec173bb0bb1a854474`

To upgrade: change the pinned version in `package.json`, run `npm install`, run the script, review the diff, and
commit both files. Do not edit the bundle by hand. Agents cannot edit `scripts/**` (decision 0007).
