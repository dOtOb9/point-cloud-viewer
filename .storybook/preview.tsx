import type { Preview } from "@storybook/react-vite";
import "../src/index.css";

const preview: Preview = {
  parameters: { layout: "fullscreen" },
  globalTypes: {
    theme: {
      description: "テーマ",
      toolbar: {
        title: "テーマ",
        items: [
          { value: "light", title: "明るい" },
          { value: "dark", title: "暗い" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light" },
  decorators: [
    (Story, context) => {
      document.documentElement.dataset.theme = context.globals.theme;
      return (
        <div className="fixed inset-0 overflow-auto bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <Story />
        </div>
      );
    },
  ],
};

export default preview;
