import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["**/dist/**", "**/coverage/**", "**/.*", "!.github/"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["packages/contracts/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^@nightshift/(?!contracts$)|(^|/)(core|runtime|storage|providers|apps)/",
              message:
                "Public contracts cannot depend on another NightShift package.",
            },
          ],
        },
      ],
    },
  },
];
