import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  {
    ignores: [
      ".react-router/**",
      "build/**",
      "node_modules/**",
      "worker-configuration.d.ts",
      "coverage/**",
      ".wrangler/**",
      ".artifacts/**",
      // The Expo app has its own toolchain (tsc + Metro) and its own globals
      // (React Native, JSX transformation). Linting it with the web config would
      // only produce noise about `React` being undefined.
      "mobile/**",
      // Gradle and Playwright output under the Android project. `.eslintignore`
      // declared this exclusion, but flat config does not read it — so without
      // this line a local `android/app/build` left behind by a test run fails the
      // repo-wide `eslint .` hook.
      "android/app/build/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // React Compiler diagnostic: it warns when a manual `useMemo` cannot be
      // carried through compilation. It is advice about optimisation, not a
      // correctness problem, and the flagged memo (the variant combination
      // grid) is deliberate — so keep it visible as a warning rather than
      // failing lint and the pre-commit hook on it.
      "react-hooks/preserve-manual-memoization": "warn",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
