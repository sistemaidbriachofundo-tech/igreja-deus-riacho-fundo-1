import { register } from "node:module";

register("./ts-resolve.mjs", { parentURL: import.meta.url });
