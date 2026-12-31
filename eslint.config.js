import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

const TAURI = {
  regex: "^@tauri-apps/",
  message: "Tauri の npm パッケージを import してよいのは src/datasource/tauri/tauri.ts だけ（規約2、ADR-0001）。",
};
const REACT = {
  regex: "^react(-dom)?($|/)",
  message: "src/renderer と src/app は React を import できない（規約3・5、ADR-0021）。",
};
const STATE_HOOKS = {
  regex: "(^|/)state/use[A-Z]",
  message: "src/app は src/state のフック（use*）を import できない（規約5、ADR-0021）。型だけでも不可。型は src/app 側に置く。",
};
const RENDERER_CLASS = {
  regex: String.raw`(^|/)renderer/point-cloud-renderer(\.[cm]?[jt]sx?)?$`,
  message:
    "src/ui は PointCloudRenderer クラスを import しない（規約3）。純粋な関数・定数・型（screen-project.ts、colormap.ts など）はよい。操作は src/app の関数を呼ぶ。",
};
const UNNORMALIZED = {
  regex: String.raw`/\.(/|$)|^\./\.|(^|/)(?!\.\.?(/|$))[^/]+/\.\.(/|$)`,
  message: "正規化していないパス（./.. や x/../y など）は import しない。層の検査をすり抜けるため。",
};
const JSX_SYNTAX = ["JSXElement", "JSXFragment"].map((selector) => ({
  selector,
  message: "src/renderer と src/app は React を知らない（JSX を書かない）。ADR-0021",
}));
const MODULE_STATE_MESSAGE =
  "src/app のモジュールの最上位に状態を置かない（let・var・createStore）。ストアは生成関数の中で作り、文脈で渡す（ADR-0021、CM-F1 の F-2）。";
const MODULE_STATE_SYNTAX = [
  ...["Program", "Program > ExportNamedDeclaration"].map((parent) => ({
    selector: `${parent} > VariableDeclaration[kind!="const"]`,
    message: MODULE_STATE_MESSAGE,
  })),
  {
    selector: `CallExpression:matches([callee.name="createStore"], [callee.property.name="createStore"]):not(:function CallExpression)`,
    message: MODULE_STATE_MESSAGE,
  },
  {
    selector: `ImportSpecifier[imported.name="createStore"][local.name!="createStore"]`,
    message: MODULE_STATE_MESSAGE,
  },
];
const PLATFORM_SOURCES = {
  regex: String.raw`(^|/)datasource/(tauri/tauri|web/web)(\.[cm]?[jt]sx?)?$`,
  caseInsensitive: true,
  message:
    "src/app は src/datasource/tauri/tauri.ts・web/web.ts を import しない（型も不可）。ツール・保存・キャンセルは DataSource の tools から呼ぶ（RF-2、ADR-0025）。",
};
const VI_MODULE_FUNCTIONS = "/^(mock|doMock|importActual|importMock)$/";
const VI_MODULE_CALL = `CallExpression[callee.object.name="vi"]:matches([callee.property.name=${VI_MODULE_FUNCTIONS}], [callee.property.value=${VI_MODULE_FUNCTIONS}])`;
const PLATFORM_SOURCE_MOCKS = [
  ...staticStringIs("arguments.0", selectorLiteral(PLATFORM_SOURCES)).map((condition) => ({
    selector: VI_MODULE_CALL + condition,
    message:
      "src/app のテストは src/datasource/tauri/tauri・web/web を vi.mock・vi.doMock・vi.importActual・vi.importMock で扱わない。偽の DataSource（src/app/fake-data-source.ts）を渡す（RF-2）。",
  })),
  ...staticStringIs("arguments.0", selectorLiteral(UNNORMALIZED)).map((condition) => ({
    selector: VI_MODULE_CALL + condition,
    message: "vi.mock などに渡すパスも正規化して書く（./.. や x/../y を使わない）。層の検査をすり抜けるため。",
  })),
];
const APP_FILES = ["src/app/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"];
const APP_TEST_FILES = ["src/app/**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"];
const APP_LAYER = [TAURI, REACT, STATE_HOOKS, UNNORMALIZED, PLATFORM_SOURCES];
const PLUGIN_API_REACT = {
  regex: REACT.regex,
  allowTypeImports: true,
  message: "src/plugin-api が React から import してよいのは型だけ（import type。ADR-0023）。",
};
const PLUGIN_API_LAYERS = {
  regex: "(^|/)(ui|state|renderer|datasource)(/|$)",
  message: "src/plugin-api は src/ui・src/state・src/renderer・src/datasource を import しない（ADR-0023）。プラグインに見せる入口なので、コアの中身に依存しない。",
};
const PLUGIN_API_JSX = ["JSXElement", "JSXFragment"].map((selector) => ({
  selector,
  message: "src/plugin-api は型と小さな関数だけで、JSX を書かない。ADR-0023",
}));
const CORE_REACT = {
  regex: REACT.regex,
  message: "src/core は React を import しない（ADR-0023）。React で描くのは src/ui/plugins。",
};
const CORE_LAYERS = {
  regex: "(^|/)(ui|state)(/|$)",
  message: "src/core は src/ui・src/state を import しない（ADR-0023）。ホストは React に依存しないストアとして持つ。",
};
const CORE_JSX = ["JSXElement", "JSXFragment"].map((selector) => ({
  selector,
  message: "src/core は React を知らない（JSX を書かない）。ADR-0023",
}));

function selectorRegex(regex) {
  let out = "";
  let inClass = false;
  for (let i = 0; i < regex.length; i++) {
    const c = regex[i];
    if (c === "\\") {
      out += c + regex[++i];
      continue;
    }
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    out += c === "/" && !inClass ? "[/]" : c;
  }
  return out;
}

function selectorLiteral(pattern) {
  return `/${selectorRegex(pattern.regex)}/${pattern.caseInsensitive ? "i" : ""}`;
}

function staticStringIs(path, literal) {
  return [
    `[${path}.value=${literal}]`,
    `[${path}.type="TemplateLiteral"][${path}.expressions.length=0][${path}.quasis.0.value.cooked=${literal}]`,
  ];
}

function layerRules(patterns, extraSyntax = []) {
  const syntax = [...extraSyntax];
  for (const pattern of patterns) {
    const { message } = pattern;
    const literal = selectorLiteral(pattern);
    for (const condition of staticStringIs("source", literal)) syntax.push({ selector: `ImportExpression${condition}`, message });
    if (!pattern.allowTypeImports) syntax.push({ selector: `TSImportType[source.value=${literal}]`, message });
    for (const condition of staticStringIs("arguments.0", literal)) {
      syntax.push({ selector: `CallExpression[callee.name="require"]${condition}`, message });
    }
  }
  return {
    "no-restricted-imports": [
      "error",
      { patterns: patterns.map(({ caseInsensitive, ...pattern }) => ({ ...pattern, caseSensitive: !caseInsensitive })) },
    ],
    "no-restricted-syntax": ["error", ...syntax],
  };
}

const SRC_FILES = ["src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"];
const GENERATED_WASM = "src/wasm/**";

const MAX_PLUGIN_DEPTH = 8;
const PLUGIN_MESSAGE =
  "プラグイン（src/plugins/**）が import してよいのは src/plugin-api・自分のフォルダ・react・lucide-react・src/ui/kit だけ。他のプラグインやコアを直接 import しない（ADR-0023）。";
function pluginBare(isTest) {
  const bare = isTest ? "react($|/)|lucide-react($|/)|vitest$" : "react($|/)|lucide-react($|/)";
  return { regex: String.raw`^(?!\.{1,2}(/|$)|${bare})`, message: PLUGIN_MESSAGE };
}
function pluginPatterns(depth, isTest) {
  const outOfFolder = Math.max(depth, 1);
  return [
    pluginBare(isTest),
    UNNORMALIZED,
    {
      regex: String.raw`^(?!(\.\./){${depth + 1}}(plugin-api|ui/kit)(/|$))(\.\.(/|$)){${outOfFolder},}`,
      message: PLUGIN_MESSAGE,
    },
  ];
}

function pluginZones() {
  const zones = [
    { files: ["src/plugins/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], rules: layerRules([pluginBare(false), UNNORMALIZED]) },
    {
      files: ["src/plugins/**/*.test.{ts,tsx}"],
      rules: layerRules([pluginBare(true), UNNORMALIZED]),
    },
  ];
  for (let depth = 0; depth <= MAX_PLUGIN_DEPTH; depth++) {
    const dir = "src/plugins/" + (depth === 0 ? "" : "*/".repeat(depth));
    const tests = [dir + "*.test.{ts,tsx}"];
    zones.push({
      files: [dir + "*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
      ignores: tests,
      rules: layerRules(pluginPatterns(depth, false)),
    });
    zones.push({ files: tests, rules: layerRules(pluginPatterns(depth, true)) });
  }
  return zones;
}

const AGENT_WORKTREES = ".claude";

export default tseslint.config(
  { ignores: ["dist", "storybook-static", "src-tauri", "target", AGENT_WORKTREES, "**/*.generated.tsx"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  { files: SRC_FILES, ignores: ["src/datasource/tauri/tauri.ts", GENERATED_WASM], rules: layerRules([TAURI]) },
  { files: ["src/renderer/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], rules: layerRules([TAURI, REACT], JSX_SYNTAX) },
  { files: APP_FILES, ignores: APP_TEST_FILES, rules: layerRules(APP_LAYER, [...JSX_SYNTAX, ...MODULE_STATE_SYNTAX]) },
  { files: APP_TEST_FILES, rules: layerRules(APP_LAYER, [...JSX_SYNTAX, ...PLATFORM_SOURCE_MOCKS]) },
  { files: ["src/ui/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], rules: layerRules([TAURI, RENDERER_CLASS]) },
  {
    files: ["src/plugin-api/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    rules: layerRules([TAURI, PLUGIN_API_REACT, PLUGIN_API_LAYERS, UNNORMALIZED], PLUGIN_API_JSX),
  },
  { files: ["src/core/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], rules: layerRules([TAURI, CORE_REACT, CORE_LAYERS, UNNORMALIZED], CORE_JSX) },
  ...pluginZones(),
);
