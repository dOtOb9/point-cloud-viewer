import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  framework: "@storybook/react-vite",
  stories: ["../src/ui/**/*.stories.tsx"],
  core: { disableTelemetry: true },
  typescript: { reactDocgen: false },
};

export default config;
