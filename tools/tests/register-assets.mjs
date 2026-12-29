// node --import ./tools/tests/register-assets.mjs <test>: asset imports load as their URL (asset-hooks.mjs).
import { register } from "node:module";
register("./asset-hooks.mjs", import.meta.url);
