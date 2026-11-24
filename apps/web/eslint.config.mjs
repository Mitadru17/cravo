import next from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([...next, globalIgnores([".next/**", ".next-*/**", "next-env.d.ts", "playwright-report/**", "test-results/**"])]);
