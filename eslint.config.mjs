import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["**/dist/**", "**/coverage/**", "**/.*", "!.github/"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["packages/contracts/**/*.ts", "packages/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^@nightshift/|(^|/)(core|contracts|runtime|storage|providers|apps)/",
              message:
                "Core and public contracts cannot depend on another NightShift package.",
            },
          ],
        },
      ],
    },
  },
];
